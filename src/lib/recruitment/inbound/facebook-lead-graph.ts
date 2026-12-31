// Recruitment / ATS — reading Facebook lead forms from Meta's Graph API.
//
// Every request carries its key in the Authorization header, never in the address, and every message
// Meta sends back is scrubbed of the key before it can reach a log, a screen or a notice.

import {
  parseFacebookForm,
  parseFacebookLead,
  type FacebookForm,
  type FacebookLead,
  type FacebookLeadsConfig,
} from "@/lib/recruitment/inbound/facebook-lead-parse";
import { scrubMetaToken, type MetaFetch } from "@/lib/satoslim-orders/meta/health";
import { graphApiVersion } from "@/lib/whatsapp-inbox/graph";

const GRAPH_TIMEOUT_MS = 20_000;
const PAGE_SIZE = 100;
/** A list longer than this is refused rather than cut: a cut list would lose applicants in silence. */
const MAX_PAGES = 20;

/**
 * One allowance of time for a whole run of requests. The leads share a tick with the emailed and WhatsApp
 * CVs, so a Meta that answers slowly may cost that tick this long and no longer: what is left over is
 * retried on a later one.
 */
export function metaFetchWithin(
  totalMs: number,
  fetcher: MetaFetch = fetch as unknown as MetaFetch,
  clock: () => number = Date.now,
): MetaFetch {
  const deadline = clock() + totalMs;
  return async (url, init) => {
    const left = deadline - clock();
    if (left <= 0) throw new Error("this run's time for Meta is used up");
    const signals = [init.signal, AbortSignal.timeout(left)].filter((signal): signal is AbortSignal => Boolean(signal));
    return fetcher(url, { ...init, signal: AbortSignal.any(signals) });
  };
}

export class FacebookGraphError extends Error {
  readonly code: number | null;
  constructor(message: string, code: number | null) {
    super(message);
    this.name = "FacebookGraphError";
    this.code = code;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function graph(
  path: string,
  token: string,
  options: { fetcher?: MetaFetch; form?: Record<string, string>; secret?: string | null } = {},
): Promise<Record<string, unknown>> {
  const scrub = (message: string) => {
    const withoutToken = scrubMetaToken(message, token);
    return options.secret ? withoutToken.split(options.secret).join("[secret]") : withoutToken;
  };
  const request = options.fetcher ?? (fetch as unknown as MetaFetch);
  let response: Awaited<ReturnType<MetaFetch>>;
  try {
    response = await request(`https://graph.facebook.com/${graphApiVersion()}/${path}`, {
      ...(options.form ? { body: new URLSearchParams(options.form), method: "POST" } : {}),
      cache: "no-store",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "no answer";
    throw new FacebookGraphError(scrub(`Meta could not be reached: ${reason}`).slice(0, 400), null);
  }
  const body = record(await response.json().catch(() => null));
  const failure = record(body?.error);
  if (!response.ok || failure || !body) {
    const code = typeof failure?.code === "number" ? failure.code : null;
    throw new FacebookGraphError(scrub(text(failure?.message) ?? `Meta answered ${response.status}.`).slice(0, 400), code);
  }
  return body;
}

export type FacebookPage = { id: string; name: string | null; token: string };

/** The Page, with its own key: Meta gives leads to a Page's key, and a system user's key can ask for one. */
export async function readFacebookPage(config: FacebookLeadsConfig, fetcher?: MetaFetch): Promise<FacebookPage> {
  const body = await graph(`${config.pageId}?fields=name,access_token`, config.accessToken, { fetcher });
  return { id: config.pageId, name: text(body.name), token: text(body.access_token) ?? config.accessToken };
}

const LEAD_FIELDS = "id,created_time,form_id,field_data";
const LEAD_FIELDS_WITH_AD = `${LEAD_FIELDS},platform,ad_name,adset_name,campaign_name`;

/** 10 and 200–299 are "you may not read that", which is what the advert's names answer without ads access. */
function isPermissionError(error: unknown): boolean {
  if (!(error instanceof FacebookGraphError) || error.code === null) return false;
  return error.code === 10 || (error.code >= 200 && error.code < 300);
}

export async function readFacebookLead(leadId: string, page: FacebookPage, fetcher?: MetaFetch): Promise<FacebookLead> {
  const read = (fields: string) => graph(`${leadId}?fields=${fields}`, page.token, { fetcher });
  // The advert's names are worth having and never worth losing an applicant for.
  const body = await read(LEAD_FIELDS_WITH_AD).catch((error) => {
    if (isPermissionError(error)) return read(LEAD_FIELDS);
    throw error;
  });
  const lead = parseFacebookLead(body);
  if (!lead) throw new FacebookGraphError("Meta answered with a lead Phoenix could not read.", null);
  return lead;
}

export async function readFacebookForm(formId: string, page: FacebookPage, fetcher?: MetaFetch): Promise<FacebookForm> {
  const form = parseFacebookForm(await graph(`${formId}?fields=id,name,questions`, page.token, { fetcher }));
  if (!form) throw new FacebookGraphError("Meta answered with a form Phoenix could not read.", null);
  return form;
}

/** Every item of a paged list. Throws when the list is longer than Phoenix will follow. */
async function readList(path: string, token: string, fetcher?: MetaFetch): Promise<unknown[]> {
  const items: unknown[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const cursor: string = after ? `&after=${encodeURIComponent(after)}` : "";
    const body: Record<string, unknown> = await graph(`${path}&limit=${PAGE_SIZE}${cursor}`, token, { fetcher });
    items.push(...(Array.isArray(body.data) ? body.data : []));
    const paging = record(body.paging);
    after = paging?.next ? text(record(paging.cursors)?.after) : null;
    if (!after) return items;
  }
  throw new FacebookGraphError(`Meta's list is longer than ${MAX_PAGES * PAGE_SIZE} items.`, null);
}

export async function listFacebookForms(page: FacebookPage, fetcher?: MetaFetch): Promise<FacebookForm[]> {
  const items = await readList(`${page.id}/leadgen_forms?fields=id,name,questions`, page.token, fetcher);
  return items.map(parseFacebookForm).filter((form): form is FacebookForm => form !== null);
}

/** Whether the Page accepted Meta's lead form terms. Without them Meta takes no new form. Null = Meta did not say. */
export async function facebookLeadTermsAccepted(page: FacebookPage, fetcher?: MetaFetch): Promise<boolean | null> {
  const answer = (await graph(`${page.id}?fields=leadgen_tos_accepted`, page.token, { fetcher })).leadgen_tos_accepted;
  return typeof answer === "boolean" ? answer : null;
}

/** Makes one lead form on the Page and answers its id. Meta offers no way to change or delete it afterwards. */
export async function createFacebookForm(page: FacebookPage, fields: Record<string, string>, fetcher?: MetaFetch): Promise<string> {
  const id = text((await graph(`${page.id}/leadgen_forms`, page.token, { fetcher, form: fields })).id);
  if (!id) throw new FacebookGraphError("Meta did not answer with the new form's id.", null);
  return id;
}

/** The leads one form took since a moment: ids and times only. */
export async function listFacebookLeadsSince(
  formId: string,
  since: Date,
  page: FacebookPage,
  fetcher?: MetaFetch,
): Promise<FacebookLead[]> {
  const filter = JSON.stringify([
    { field: "time_created", operator: "GREATER_THAN", value: Math.floor(since.getTime() / 1000) },
  ]);
  const items = await readList(`${formId}/leads?fields=id,created_time&filtering=${encodeURIComponent(filter)}`, page.token, fetcher);
  return items.map(parseFacebookLead).filter((lead): lead is FacebookLead => lead !== null);
}

// ── Being told at once ───────────────────────────────────────────────────────────────────────────

function subscribedFields(value: unknown): string[] {
  return (Array.isArray(value) ? value : [])
    .map((item) => text(item) ?? text(record(item)?.name))
    .filter((name): name is string => name !== null);
}

/**
 * Makes sure Meta tells Phoenix about a new lead the moment it is made: the app listens to the Page, and
 * the app's own notification address is this one. Both keep whatever was already switched on. An address
 * that points anywhere else is reported and left exactly as it is.
 *
 * Returns null when it is in place, or the plain reason it is not. Applicants arrive either way: the
 * regular check picks up whatever nobody told us about.
 */
export async function ensureInstantFacebookLeads(
  config: FacebookLeadsConfig,
  page: FacebookPage,
  callbackUrl: string,
  fetcher?: MetaFetch,
): Promise<string | null> {
  if (!config.appSecret || !config.verifyToken) return "The Meta app's secret and verify token are not set in Phoenix.";
  const appId = text((await graph("app?fields=id", config.accessToken, { fetcher })).id);
  if (!appId) return "Meta did not say which app this key belongs to.";

  const appToken = `${appId}|${config.appSecret}`;
  const appCall = { fetcher, secret: config.appSecret };
  const subscriptions = await graph(`${appId}/subscriptions`, appToken, appCall);
  const onPages = (Array.isArray(subscriptions.data) ? subscriptions.data : []).map(record).find((item) => item?.object === "page");
  const currentUrl = text(onPages?.callback_url);
  if (currentUrl && currentUrl !== callbackUrl) {
    return "The Meta app already sends its Page events to another address, so Phoenix left it as it is.";
  }
  const appFields = subscribedFields(onPages?.fields);
  if (!currentUrl || onPages?.active === false || !appFields.includes("leadgen")) {
    await graph(`${appId}/subscriptions`, appToken, {
      ...appCall,
      form: {
        callback_url: callbackUrl,
        fields: Array.from(new Set([...appFields, "leadgen"])).join(","),
        object: "page",
        verify_token: config.verifyToken,
      },
    });
  }

  const apps = await graph(`${page.id}/subscribed_apps`, page.token, { fetcher });
  const ours = (Array.isArray(apps.data) ? apps.data : []).map(record).find((item) => text(item?.id) === appId);
  const pageFields = subscribedFields(ours?.subscribed_fields);
  if (!pageFields.includes("leadgen")) {
    await graph(`${page.id}/subscribed_apps`, page.token, {
      fetcher,
      form: { subscribed_fields: Array.from(new Set([...pageFields, "leadgen"])).join(",") },
    });
  }
  return null;
}
