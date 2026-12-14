// PRODUCT ANALYTICS — PostHog, EU cloud only (owner's free-integrations list, item 28, 15 Dec 2026).
//
// What it is for: which screens HR and the managers actually open, and per-role feature switches.
// What it must never do:
//   - record or count a MEDICAL REP. Phoenix CRM golden rule #1 — the rep's app is blind, and it never
//     lets him feel checked (.claude/rules/phoenix-crm.md). A rep's browser sends NO event and NO
//     recording; it still reads the feature switches, which is a read and changes nothing he sees.
//   - record any screen of the employee portal (where every rep screen lives), for anyone.
//   - send personal data: no names, phones, e-mails, national IDs or HR IDs. There is no identify() call
//     at all (person profiles are off), autocapture is off (it would carry the text of what was clicked,
//     which is often a person's name), every URL is reduced to its page shape, and recordings mask all
//     text and every input.
//   - leave the EU: the host below is written out, never read from a variable.
//   - do anything without a key: no key, no script, no request.
//
// The key is read on the SERVER at request time (POSTHOG_PROJECT_KEY) and handed to the client as a
// prop, so the one Railway variable works without a rebuild. A PostHog project key is public by design
// (it can only send events), so passing it to the browser exposes nothing.

export const POSTHOG_EU_API_HOST = "https://eu.i.posthog.com";
export const POSTHOG_EU_ASSETS_HOST = "https://eu-assets.i.posthog.com";
export const POSTHOG_KEY_ENV = "POSTHOG_PROJECT_KEY";

/** The employee portal: every Medical Rep screen lives under it, so no recording runs anywhere in it. */
export const NO_RECORDING_PATH_PREFIXES = ["/employee-portals", "/employee", "/r/", "/share", "/join", "/login"] as const;

const REP_ROLE = "Medical Rep";

type Env = Record<string, string | undefined>;

/** The project key, or null when it is not set (or does not look like a PostHog project key). */
export function resolvePostHogKey(env: Env = process.env): string | null {
  const raw = env[POSTHOG_KEY_ENV]?.trim();
  if (!raw) return null;
  // A project key starts phc_. A personal API key (phx_) must never reach a browser.
  return /^phc_[A-Za-z0-9_-]{10,}$/.test(raw) ? raw : null;
}

export function isRepRole(role: string | null | undefined): boolean {
  return (role ?? "").trim() === REP_ROLE;
}

/** Whether this viewer's browser may send events at all. */
export function mayCaptureEvents(role: string | null | undefined): boolean {
  return !isRepRole(role);
}

function pathOf(pathname: string): string {
  const bare = pathname.split(/[?#]/)[0] ?? "";
  return bare.startsWith("/") ? bare : `/${bare}`;
}

/** Whether a session recording may run on this page for this viewer. Off for a rep, everywhere. */
export function mayRecordSession(role: string | null | undefined, pathname: string): boolean {
  if (isRepRole(role)) return false;
  const path = pathOf(pathname);
  return !NO_RECORDING_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix || path.startsWith(`${prefix}/`),
  );
}

// A path segment that names a record rather than a page: a UUID, a number, an HR ID (B-10, CN-0013,
// AA), an e-mail, a phone, a national ID (14 digits), or any long token. Replaced by ":id".
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HR_ID = /^[A-Za-z]{1,3}-?\d{1,6}$/;
const BARE_CODE = /^[A-Z]{2,3}$/;
const HAS_DIGIT = /\d/;

function isRecordSegment(segment: string): boolean {
  if (segment.length === 0) return false;
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return true;
  }
  if (UUID.test(decoded) || HR_ID.test(decoded) || BARE_CODE.test(decoded)) return true;
  if (decoded.includes("@") || decoded.includes("+")) return true;
  if (HAS_DIGIT.test(decoded)) return true;
  // Anything that is not a plain lowercase route word (an Arabic name, a mixed-case token) is data.
  return !/^[a-z][a-z-]*$/.test(decoded) || decoded.length > 40;
}

/** A URL or path reduced to its page shape: no origin data beyond the host, no query, no hash, no IDs. */
export function scrubUrl(value: string): string {
  if (typeof value !== "string" || value.length === 0) return value;
  let origin = "";
  let path = value;
  const match = /^(https?:\/\/[^/?#]+)(.*)$/i.exec(value);
  if (match) {
    origin = match[1] ?? "";
    path = match[2] || "/";
  }
  const bare = pathOf(path);
  const shaped = bare
    .split("/")
    .map((segment) => (isRecordSegment(segment) ? ":id" : segment))
    .join("/");
  return `${origin}${shaped}`;
}

const URL_PROPERTIES = new Set([
  "$current_url",
  "$pathname",
  "$referrer",
  "$initial_current_url",
  "$initial_pathname",
  "$initial_referrer",
  "$prev_pageview_pathname",
  "$prev_pageview_url",
  "$session_entry_url",
  "$session_entry_pathname",
  "$session_entry_referrer",
  "url",
]);

// Properties that can carry what a person typed or read, or who they are. Dropped outright.
const DROPPED_PROPERTIES = new Set([
  "$el_text",
  "$elements_chain",
  "$elements",
  "$ip",
  "$set",
  "$set_once",
  "$search_engine",
  "$referring_domain_query",
  "email",
  "name",
  "phone",
  "national_id",
  "hr_id",
]);

/** The properties of one event with every URL shaped and every personal field removed. */
export function scrubEventProperties(properties: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (DROPPED_PROPERTIES.has(key)) continue;
    if (URL_PROPERTIES.has(key) && typeof value === "string") {
      out[key] = scrubUrl(value);
      continue;
    }
    if (key.startsWith("utm_") || key.startsWith("$initial_utm_") || key.startsWith("$search")) continue;
    out[key] = value;
  }
  return out;
}

/** The options handed to posthog.init. Pure, so the test reads exactly what the browser is given. */
export function buildPostHogOptions(input: { role: string | null | undefined; pathname: string }) {
  const capture = mayCaptureEvents(input.role);
  return {
    api_host: POSTHOG_EU_API_HOST,
    ui_host: "https://eu.posthog.com",
    // No person profiles, no identify: events are anonymous and carry only the viewer's role.
    person_profiles: "never" as const,
    persistence: "localStorage" as const,
    autocapture: false,
    capture_pageview: capture ? ("history_change" as const) : false,
    capture_pageleave: capture,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_exceptions: false,
    capture_performance: false,
    disable_surveys: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    mask_personal_data_properties: true,
    // A rep's browser is opted out of capturing before anything can be sent; it still reads the switches.
    opt_out_capturing_by_default: !capture,
    // Recording never starts from the project's remote setting; this module starts it page by page.
    disable_session_recording: true,
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: "*",
      recordHeaders: false,
      recordBody: false,
    },
  };
}

/** The one property every event carries: the viewer's role (a seat name, never a person). */
export function roleProperties(role: string | null | undefined): { phoenix_role: string } {
  return { phoenix_role: (role ?? "").trim() || "Unknown" };
}
