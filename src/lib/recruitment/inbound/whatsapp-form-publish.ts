// Recruitment / ATS — the screening form on Meta: found by its name, created when it is not there.
//
// A form belongs to ONE business account, and the two hiring lines sit in two, so each account holds
// its own copy. The name carries a fingerprint of the design (whatsapp-form-definition.ts): after a
// design change the new name is simply not found, and is published once. Older forms are left where
// they are — a form already in somebody's chat must still open.
//
// AN APPLICANT NEVER WAITS FOR A PUBLISH. Creating and publishing is for the switch on the Screening
// Questions screen and for the intake tick (keepScreeningFormReady); sending only looks the form up, and
// until it is there the chat asks.
//
// NEVER THROWS. No form id means the chat asks its questions one by one.

import { logError, logWarning } from "@/lib/observability/log";
import { screeningFormJson, screeningFormName } from "@/lib/recruitment/inbound/whatsapp-form-definition";
import { graphApiVersion } from "@/lib/recruitment/inbound/whatsapp-health";
import { whatsAppInboxLines, type WhatsAppInboxLine } from "@/lib/whatsapp-inbox/lines";

const TIMEOUT_MS = 10_000;
const FOUND_FOR_MS = 60 * 60 * 1000;
/** After a failure Meta is asked again only this much later, so no applicant waits on each attempt. */
const FAILED_FOR_MS = 5 * 60 * 1000;

type Known = { at: number; id: string | null; problem: string | null; publishTried: boolean };
const known = new Map<string, Known>();

/** Test seam. */
export function resetScreeningFormIds(): void {
  known.clear();
}

type MetaForm = { id?: string; name?: string; status?: string };
type MetaAnswer = {
  data?: MetaForm[];
  id?: string;
  success?: boolean;
  validation_errors?: Array<{ message?: string }>;
  error?: { message?: string; error_user_msg?: string };
};

async function askMeta(path: string, body?: Record<string, unknown>): Promise<MetaAnswer> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token) throw new Error("There is no WhatsApp access token.");
  const response = await fetch(`https://graph.facebook.com/${graphApiVersion()}/${path}`, {
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    method: body ? "POST" : "GET",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const answer = (await response.json().catch(() => null)) as MetaAnswer | null;
  if (!response.ok || !answer) {
    throw new Error(answer?.error?.error_user_msg ?? answer?.error?.message ?? `Meta answered HTTP ${response.status}.`);
  }
  return answer;
}

/** A throttled form still opens, a limited number of times an hour; past that Meta refuses the send and the chat asks. */
const USABLE = new Set(["PUBLISHED", "THROTTLED"]);

async function findForm(businessAccountId: string, name: string): Promise<MetaForm | null> {
  const answer = await askMeta(`${encodeURIComponent(businessAccountId)}/flows?fields=id,name,status&limit=200`);
  return (answer.data ?? []).find((form) => form.name === name) ?? null;
}

/** Meta's own reasons for refusing a design, which its publish error leaves out. */
async function validationReasons(formId: string): Promise<string> {
  const answer = await askMeta(`${encodeURIComponent(formId)}?fields=validation_errors`).catch(() => null);
  return (answer?.validation_errors ?? []).map((problem) => problem.message).filter(Boolean).join(" ");
}

function usableId(form: MetaForm | null): string | null {
  if (!form) return null;
  if (form.status === "DEPRECATED") throw new Error("This form was retired by hand in WhatsApp Manager, and a retired form cannot be sent.");
  if (form.status === "BLOCKED") throw new Error("Meta has blocked this form.");
  return form.id && USABLE.has(form.status ?? "") ? form.id : null;
}

/**
 * One form's id on one account: found by its name, or created and published. Throws with Meta's own reason. Exported for
 * Satoslim's address form (src/lib/satoslim-orders/whatsapp), which its owner publishes by a press.
 */
export async function publishWhatsAppForm(businessAccountId: string, design: { name: string; json: Record<string, unknown> }): Promise<string> {
  const { name } = design;
  let form = await findForm(businessAccountId, name);
  if (!form) {
    try {
      const created = await askMeta(`${encodeURIComponent(businessAccountId)}/flows`, {
        categories: ["OTHER"],
        flow_json: JSON.stringify(design.json),
        name,
      });
      form = { id: created.id, name, status: "DRAFT" };
    } catch (error) {
      // Two servers can create it in the same second; the second is refused, and finds the first's.
      form = await findForm(businessAccountId, name);
      if (!form) throw error;
    }
  }
  const ready = usableId(form);
  if (ready) return ready;
  if (!form.id) throw new Error("Meta returned no form.");
  try {
    await askMeta(`${encodeURIComponent(form.id)}/publish`, {});
    return form.id;
  } catch (error) {
    // Published a moment ago by the other server, or published while the answer was lost.
    const now = usableId(await findForm(businessAccountId, name));
    if (now) return now;
    const reasons = await validationReasons(form.id);
    throw reasons ? new Error(reasons) : error;
  }
}

async function lookUp(businessAccountId: string): Promise<string> {
  const id = usableId(await findForm(businessAccountId, screeningFormName()));
  if (!id) throw new Error("The form is not published on this account yet.");
  return id;
}

async function resolveForm(
  businessAccountId: string,
  options: { publish: boolean; fresh?: boolean },
): Promise<Known> {
  const cached = known.get(businessAccountId);
  // "Not there yet", found while sending to an applicant, must not stop the tick from publishing it.
  if (cached && !options.fresh && (cached.id || cached.publishTried || !options.publish)) {
    if (Date.now() - cached.at < (cached.id ? FOUND_FOR_MS : FAILED_FOR_MS)) return cached;
  }
  const find = options.publish ? (id: string) => publishWhatsAppForm(id, { json: screeningFormJson(), name: screeningFormName() }) : lookUp;
  let next: Known;
  try {
    next = { at: Date.now(), id: await find(businessAccountId), problem: null, publishTried: options.publish };
  } catch (error) {
    next = {
      at: Date.now(),
      id: null,
      problem: error instanceof Error ? error.message : "Meta did not answer.",
      publishTried: options.publish,
    };
    logError("The WhatsApp screening form is not ready on an account", {
      error,
      labels: { businessAccountId, event: "whatsapp_screening_form_publish_failed" },
    });
  }
  known.set(businessAccountId, next);
  return next;
}

/** The form to send from this line, or null when it is not published there. Never publishes. */
export async function publishedScreeningFormId(line: WhatsAppInboxLine): Promise<string | null> {
  return (await resolveForm(line.businessAccountId, { publish: false })).id;
}

/**
 * Keeps the form published on every hiring line, for the intake tick while the switch is on: after a
 * design change the new form is published here, not while an applicant waits. Costs nothing once found.
 */
export async function keepScreeningFormReady(): Promise<void> {
  for (const line of whatsAppInboxLines()) await resolveForm(line.businessAccountId, { publish: true });
}

/** Publishes the form on every hiring line and says, line by line, what went wrong. For the switch. */
export async function publishScreeningFormOnEveryLine(): Promise<{ ready: number; problems: string[] }> {
  const lines = whatsAppInboxLines();
  const answers = await Promise.all(lines.map((line) => resolveForm(line.businessAccountId, { fresh: true, publish: true })));
  const problems = lines.flatMap((line, index) =>
    answers[index].id ? [] : [`${line.label} (${line.displayNumber}): ${answers[index].problem}`],
  );
  if (problems.length > 0) {
    logWarning("The screening form is not ready on every WhatsApp line", {
      context: { problems },
      labels: { event: "whatsapp_screening_form_line_not_ready" },
    });
  }
  return { problems, ready: lines.length - problems.length };
}
