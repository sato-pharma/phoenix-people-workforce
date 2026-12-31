/**
 * THE RULES OF THE ERROR SCREENSHOT — what a refusal or a failure a person met is, which requests are
 * never photographed, how a path is masked, and how often one tab may send a picture.
 *
 * Owner's decision, 23 Oct 2026: "every single type of error or block" a person meets leaves a
 * screenshot of exactly what they saw, shown as-is to the Super Admin only on the System Audit page,
 * kept 90 days. A BLOCK is the person trying to do something and being refused (a visit save refused,
 * a validation refused); an ERROR is a request that failed or an error screen that was shown. The
 * in-progress "checking…" state is neither — only the outcome is photographed.
 *
 * PURE AND SHARED. No DOM, no clock, no I/O: the browser half (screen-capture.ts), the intake route
 * (app/api/errors/screen) and the nightly detector (src/lib/system-audit/detectors/user-screens.ts)
 * all read these, and tests/user-error-screens.test.ts pins every rule without a browser.
 */

import { isUuid } from "@/lib/http/uuid";

const SCREEN_KINDS = ["error_screen", "refused_request", "failed_request"] as const;
export type ScreenKind = (typeof SCREEN_KINDS)[number];

export function isScreenKind(value: unknown): value is ScreenKind {
  return typeof value === "string" && (SCREEN_KINDS as readonly string[]).includes(value);
}

/** The same (kind, masked api path, status) is photographed at most once in this window, per tab. */
export const SAME_SCREEN_GAP_MS = 2 * 60 * 1000;
/** And one tab sends at most this many pictures in any rolling hour. */
export const MAX_SCREENS_PER_TAB_PER_HOUR = 12;
const HOUR_MS = 60 * 60 * 1000;
/**
 * A refusal kept on record names its row in this header (a blocked fake location; owner, 26 Dec 2026: "screenshot to be
 * taken and saved in the admin account of his screen"). Its picture is outside the two limits above,
 * because a second try inside two minutes is exactly the one that matters, and it is filed with that row.
 */
export const REFUSAL_ID_HEADER = "x-phoenix-refusal";
/** How long after the refusal arrives the picture is taken, so the page has drawn it. */
export const CAPTURE_DELAY_MS = 900;
/** The words read off a refused response, as the browser keeps them. The server keeps up to 1,000. */
const CLIENT_MESSAGE_CAP = 500;
/** A refusal body bigger than this is not read for its words (it is not a refusal sentence). */
export const MAX_REFUSAL_BODY_BYTES = 64 * 1024;

/**
 * Requests that are NEVER photographed, whatever they answer. Each is either part of the capture
 * itself (a refusal of the capture would photograph itself), or a background poll the person did not
 * ask for and would not see fail — a refused badge count is not a block anyone met.
 *
 *   prefix — the path is this, or starts with this followed by `/`
 *   exact  — the path is exactly this
 *   suffix — the path ends with this (the sidebar badge counts all end the same way)
 */
export const SCREEN_CAPTURE_SKIP_LIST: ReadonlyArray<{ match: "prefix" | "exact" | "suffix"; path: string; why: string }> = [
  { match: "prefix", path: "/api/errors", why: "The error reporters themselves, this capture's own endpoint included" },
  { match: "prefix", path: "/api/auth", why: "Sign-in, sign-out, the idle-session heartbeat and the session pulse that carries it" },
  { match: "prefix", path: "/api/activity", why: "Page-view tracking, sent from every page" },
  { match: "exact", path: "/api/admin/activity/live", why: "Activity Control's live poll" },
  { match: "exact", path: "/api/notifications/in-app", why: "The notification bell's poll" },
  { match: "exact", path: "/api/notifications/push/register", why: "The push-subscription sync every page sends on load; a test account is refused it, and 8 of its 9 pictures in two days were this call nobody pressed" },
  { match: "prefix", path: "/api/navigation", why: "Sidebar layout, read by every page" },
  { match: "prefix", path: "/api/employee-portals/navigation", why: "Portal sidebar layout, read by every page" },
  { match: "exact", path: "/api/approvals/badge-counts", why: "Sidebar badge counts, polled by every page" },
  { match: "suffix", path: "/pending-count", why: "Sidebar badge counts, polled by every page" },
  { match: "suffix", path: "/needs-action-count", why: "Sidebar badge counts, polled by every page" },
  { match: "suffix", path: "/unbooked-count", why: "Sidebar badge counts, polled by every page" },
  { match: "prefix", path: "/api/health", why: "Health check" },
  { match: "prefix", path: "/api/healthz", why: "Health check" },
  { match: "prefix", path: "/api/readyz", why: "Health check" },
];

/** The path with its query, hash and trailing slash removed; null when it is not a path. */
export function pathWithoutQuery(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim();
  if (!raw.startsWith("/")) return null;
  const path = raw.split("#")[0].split("?")[0];
  if (!path) return null;
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
}

/** Whether a same-origin API path is on the skip list. */
export function isSkippedScreenPath(apiPath: string | null | undefined): boolean {
  const path = pathWithoutQuery(apiPath);
  if (!path) return true;
  for (const entry of SCREEN_CAPTURE_SKIP_LIST) {
    if (entry.match === "exact" && path === entry.path) return true;
    if (entry.match === "prefix" && (path === entry.path || path.startsWith(`${entry.path}/`))) return true;
    if (entry.match === "suffix" && path.endsWith(entry.path)) return true;
  }
  return false;
}


/**
 * Does this path segment name a RECORD (an id, an HR id, a date, a token) rather than a route? A
 * route word with a digit in it (`ireports360`) is not one; `B-10`, `123`, a UUID or `2026-10-23` is.
 */
function isIdentifierPathSegment(segment: string): boolean {
  let value = segment;
  try {
    value = decodeURIComponent(segment);
  } catch {
    // A malformed escape is still a segment; judged as written.
  }
  if (!value) return false;
  if (isUuid(value)) return true;
  if (/^\d+$/.test(value)) return true;
  if (/^[A-Za-z]{0,4}-?\d+$/.test(value)) return true;
  if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(value)) return true;
  if (/[@:\s]/.test(value)) return true;
  return value.length >= 16 && /\d/.test(value) && /^[A-Za-z0-9_-]+$/.test(value);
}

/**
 * `/api/phoenix-crm/visits/3f2…/validate?x=1` → `/api/phoenix-crm/visits/:id/validate`. The same
 * refusal on two records is one kind of screen; the path keeps the route and drops the record.
 */
export function maskApiPath(path: string | null | undefined): string | null {
  const clean = pathWithoutQuery(path);
  if (!clean) return null;
  return clean
    .split("/")
    .map((segment) => (segment && isIdentifierPathSegment(segment) ? ":id" : segment))
    .join("/");
}

/**
 * Which kind of screen an answer is, or null when it is not one. 5xx or no answer at all (the
 * network failed) is a FAILED request; any other 4xx is a REFUSED one — the person was blocked.
 *
 * A GET or HEAD answered 404 is not photographed: a read that finds nothing (an optional photo, a
 * record that does not exist yet) is how pages ask "is there one?", not a block anyone met.
 */
export function classifyScreenKind(input: { status: number | null; networkFailure: boolean; method?: string | null }): ScreenKind | null {
  if (input.networkFailure) return "failed_request";
  const status = input.status;
  if (typeof status !== "number" || !Number.isFinite(status)) return null;
  if (status >= 500 && status <= 599) return "failed_request";
  if (status >= 400 && status <= 499) {
    const method = String(input.method ?? "GET").toUpperCase();
    if (status === 404 && (method === "GET" || method === "HEAD")) return null;
    // A 401 means there is no signed-in session — a visitor on a public page, or a session that just
    // ended. The intake only files a picture under a signed-in person, so it would refuse this one with
    // the same 401 after the browser had already drawn and sent it (risk review, 23 Oct 2026).
    if (status === 401) return null;
    return "refused_request";
  }
  return null;
}

/**
 * Whether a request that got NO ANSWER failed in front of the person, and so may be photographed.
 *
 * Not when the page was out of sight as it was sent, is out of sight now, or went out of sight at
 * any moment while the request was on its way (`hiddenEpoch` moved). A phone that locks or switches
 * app kills the requests in flight, and the rejection reaches the page only when it is back in sight
 * — so the picture showed a working page, of a failure nobody met. Measured on the Phoenix CRM plan
 * board (29 Oct 2026): the failed saves never reached the server, and one phone saved with 200 three
 * seconds after its picture landed — the board's own retry once it was back in sight.
 *
 * Only the no-answer case: a refusal or a 5xx is an ANSWER the page drew, and is photographed as before.
 */
export function noAnswerHappenedInSight(input: {
  sentHidden: boolean;
  hiddenNow: boolean;
  epochAtSend: number;
  epochNow: number;
}): boolean {
  if (input.sentHidden || input.hiddenNow) return false;
  return input.epochAtSend === input.epochNow;
}

function stringField(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const nested = (value as Record<string, unknown>).message;
    if (typeof nested === "string" && nested.trim()) return nested.trim();
  }
  return null;
}

/**
 * The words a refused or failed response carried for the person — `message`, else `error`, else
 * `detail` of a JSON body (each may be a string or `{ message }`). A body that is not JSON carries no
 * words we can trust as what the page showed, so it yields null. Capped at `cap` characters.
 */
export function extractRefusalMessage(contentType: string | null | undefined, body: string | null | undefined, cap = CLIENT_MESSAGE_CAP): string | null {
  const text = String(body ?? "").trim();
  if (!text) return null;
  const type = String(contentType ?? "").toLowerCase();
  if (!type.includes("json") && !text.startsWith("{")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const words = stringField(record.message) ?? stringField(record.error) ?? stringField(record.detail);
  if (!words) return null;
  return words.length > cap ? words.slice(0, cap) : words;
}

/** The throttle's memory for one tab: when each key was last photographed, and every send this hour. */
export type ScreenThrottleState = {
  lastByKey: Readonly<Record<string, number>>;
  sentAt: readonly number[];
};

export const EMPTY_SCREEN_THROTTLE: ScreenThrottleState = { lastByKey: {}, sentAt: [] };

/** The throttle key: the kind, the masked path (or the page for an error screen) and the status. */
export function screenThrottleKey(input: { kind: ScreenKind; apiPath: string | null; pagePath?: string | null; status: number | null }): string {
  const where = input.apiPath ? maskApiPath(input.apiPath) : maskApiPath(input.pagePath ?? null);
  return `${input.kind}|${where ?? "-"}|${input.status ?? "-"}`;
}

/**
 * May this tab photograph `key` at `nowMs`? Returns the decision and the state to keep — the state
 * changes only when the answer is yes, so a refused attempt never pushes the window forward.
 */
export function decideScreenThrottle(state: ScreenThrottleState, key: string, nowMs: number): { allowed: boolean; state: ScreenThrottleState } {
  const recent = state.sentAt.filter((at) => nowMs - at < HOUR_MS);
  const last = state.lastByKey[key];
  if (typeof last === "number" && nowMs - last < SAME_SCREEN_GAP_MS) {
    return { allowed: false, state: { lastByKey: state.lastByKey, sentAt: recent } };
  }
  if (recent.length >= MAX_SCREENS_PER_TAB_PER_HOUR) {
    return { allowed: false, state: { lastByKey: state.lastByKey, sentAt: recent } };
  }
  const lastByKey: Record<string, number> = {};
  for (const [known, at] of Object.entries(state.lastByKey)) {
    if (nowMs - at < SAME_SCREEN_GAP_MS) lastByKey[known] = at;
  }
  lastByKey[key] = nowMs;
  return { allowed: true, state: { lastByKey, sentAt: [...recent, nowMs] } };
}

/**
 * THE OUTAGE PAUSE (owner, 23 Oct 2026: "pause screenshot uploads while the server cannot store
 * them"). During a database outage every request a person makes fails, so every open tab — a rep's
 * phone on mobile data included — drew and sent up to 12 pictures an hour, each up to 1.6 MB on the
 * wire, that the server answered 503 and threw away. Now an answer that says THE SERVER cannot store
 * a picture pauses the tab: nothing is drawn or sent until the pause ends. The first pause is
 * 5 minutes and each refusal after it doubles it, up to an hour; a `Retry-After` the server gave is
 * honoured up to that hour; one picture stored ends it.
 *
 * What pauses: no answer at all (the server is unreachable), 429 (the person's 40 an hour are used
 * up), and any 5xx. What does not: 400 and 413 (that picture was wrong, the next may not be), 401 and
 * 403 (this session may not store one; the trigger rules already skip a 401).
 */
export const UPLOAD_PAUSE_FIRST_MS = 5 * 60 * 1000;
export const UPLOAD_PAUSE_MAX_MS = HOUR_MS;

/** When the tab may send again, and how many refusals in a row led here. */
export type UploadPauseState = { pausedUntil: number; strikes: number };

export const EMPTY_UPLOAD_PAUSE: UploadPauseState = { pausedUntil: 0, strikes: 0 };

/** Does this answer to an upload say the SERVER cannot store pictures now? `status: null` is no answer at all. */
export function isServerCannotStore(status: number | null): boolean {
  if (status === null) return true;
  return status === 429 || (status >= 500 && status <= 599);
}

/** A `Retry-After` in seconds (the only form the intake sends), or null. An HTTP date is not read. */
export function retryAfterMs(header: string | null | undefined): number | null {
  const text = String(header ?? "").trim();
  if (!/^\d+$/.test(text)) return null;
  const seconds = Number(text);
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds * 1000 : null;
}

/** Is the tab paused at `nowMs`? */
export function uploadPaused(state: UploadPauseState, nowMs: number): boolean {
  return nowMs < state.pausedUntil;
}

/**
 * The pause after an upload was answered. Stored (2xx) clears it; an answer about this one picture
 * or this session leaves it as it was; the server unable to store pauses for the next, longer step.
 * A pause never ends EARLIER than the one already running.
 */
export function nextUploadPause(
  state: UploadPauseState,
  answer: { status: number | null; retryAfter?: string | null },
  nowMs: number,
): UploadPauseState {
  if (answer.status !== null && answer.status >= 200 && answer.status <= 299) return EMPTY_UPLOAD_PAUSE;
  if (!isServerCannotStore(answer.status)) return state;
  const strikes = Math.min(state.strikes + 1, 16);
  const backoff = Math.min(UPLOAD_PAUSE_FIRST_MS * 2 ** (strikes - 1), UPLOAD_PAUSE_MAX_MS);
  const asked = retryAfterMs(answer.retryAfter);
  const wait = asked === null ? backoff : Math.max(backoff, Math.min(asked, UPLOAD_PAUSE_MAX_MS));
  return { pausedUntil: Math.max(state.pausedUntil, nowMs + wait), strikes };
}

/**
 * The pause is SHARED by every tab of the browser, through localStorage: the outage one tab met is
 * the outage every tab would meet, so one refused upload pauses them all and one stored picture ends
 * it for them all. Anything that does not read as a pause reads as none.
 */
export const UPLOAD_PAUSE_STORAGE_KEY = "phoenix:screen-upload-pause";

/** A run of refusals is forgotten this long after its pause ended: the next refusal starts at 5 minutes again. */
export const UPLOAD_PAUSE_FORGET_AFTER_MS = HOUR_MS;

/**
 * A stored pause, read at `nowMs` (17 Nov 2026). Two corrections, because the state lives in the
 * browser and outlasts the clock that wrote it:
 *
 *   - the end is never further off than the longest pause (an hour). A pause written while the phone's
 *     clock ran ahead — a year, say — read as a year once the clock was put right, and since nothing is
 *     sent while paused, no stored picture could ever end it. The caller writes the corrected state
 *     back (screen-capture.ts), so it ends an hour later rather than moving forward with every read;
 *   - the run of refusals is forgotten an hour after its pause ended. It used to be reset only by a
 *     stored picture, so a tab that met one outage last week began the next at an hour, not 5 minutes.
 */
export function settleUploadPause(state: UploadPauseState, nowMs: number): UploadPauseState {
  if (state.pausedUntil === 0 && state.strikes === 0) return EMPTY_UPLOAD_PAUSE;
  const pausedUntil = Math.min(state.pausedUntil, nowMs + UPLOAD_PAUSE_MAX_MS);
  if (nowMs - pausedUntil >= UPLOAD_PAUSE_FORGET_AFTER_MS) return EMPTY_UPLOAD_PAUSE;
  if (pausedUntil === state.pausedUntil) return state;
  return { pausedUntil, strikes: state.strikes };
}

export function parseUploadPause(raw: string | null | undefined, nowMs: number): UploadPauseState {
  if (!raw) return EMPTY_UPLOAD_PAUSE;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const pausedUntil = Number(value?.pausedUntil);
    const strikes = Number(value?.strikes);
    if (!Number.isFinite(pausedUntil) || !Number.isInteger(strikes) || strikes < 0) return EMPTY_UPLOAD_PAUSE;
    return settleUploadPause({ pausedUntil, strikes: Math.min(strikes, 16) }, nowMs);
  } catch {
    return EMPTY_UPLOAD_PAUSE;
  }
}

/** The text a pause is stored as — null for no pause, which is stored as no key at all. */
export function serialiseUploadPause(state: UploadPauseState): string | null {
  return state.pausedUntil === 0 && state.strikes === 0 ? null : JSON.stringify(state);
}

/**
 * Is `url` (as fetch was given it) a same-origin `/api/` request? Returns its path, or null. Never
 * throws: a URL that will not parse is simply not ours.
 */
export function sameOriginApiPath(url: string, origin: string): string | null {
  try {
    const parsed = new URL(url, origin);
    if (parsed.origin !== origin) return null;
    if (parsed.pathname !== "/api" && !parsed.pathname.startsWith("/api/")) return null;
    return parsed.pathname;
  } catch {
    return null;
  }
}

/**
 * WHAT THE PICTURE COPIES. html-to-image copies every computed style of every node it keeps, on the
 * main thread, so what lies off screen is not copied in full — but it must still TAKE ITS SPACE.
 *
 * Until 23 Oct 2026 an off-screen element was dropped whole. Its space went with it, so everything
 * after it moved up by its height, and THEN the picture moved the page up by the scroll position: a
 * person scrolled down a long list was photographed with the page shifted up twice, out of the
 * picture. A-2's refusal on Phoenix CRM at 18:51 Cairo, the first real one, was
 * a white card with nothing on it but the sidebar and the top bar around it (System Audit,
 * 84aae968-c5ea-4a1a-afbd-b7abf25938d7).
 *
 * Now an off-screen BOX stays, EMPTY: the library writes its computed width and height onto the copy,
 * so it holds its place exactly, and only what is INSIDE it is left out — still most of the cost.
 * Only a box that keeps its own size is emptied. An inline element's size IS its text, and a table
 * part's widths are decided by its cells (a fixed table reads them off the first row), so emptying
 * either would move what is on screen; their contents are copied.
 *
 * A box with no width OR no height is never emptied: it may hold visible children positioned outside
 * it. Until 17 Nov 2026 only a box with neither was spared, and the toast went missing from the
 * pictures — Sonner's toaster is a fixed list inside a `<section>` of zero height and full width at
 * the end of `<body>`, so on any page taller than the screen that section sits below the fold, was
 * emptied, and the error toast showing on screen inside it was left out of the picture of it.
 */
export type PictureBox = { top: number; right: number; bottom: number; left: number; width: number; height: number };
export type PictureViewport = { width: number; height: number };

const BOXES_THAT_KEEP_THEIR_SIZE = new Set(["block", "flex", "grid", "flow-root", "list-item", "inline-block", "inline-flex", "inline-grid"]);

/** Can this box stand in, empty, for everything inside it? Only when it cannot appear in the picture. */
export function emptiesInPicture(box: PictureBox, display: string, viewport: PictureViewport): boolean {
  if (box.width === 0 || box.height === 0) return false;
  const outside = box.bottom < 0 || box.right < 0 || box.top > viewport.height || box.left > viewport.width;
  return outside && BOXES_THAT_KEEP_THEIR_SIZE.has(display);
}

/**
 * The `filter` html-to-image calls on every node it is about to copy: a node is left out only when
 * the box it sits in is being kept empty. The off-screen box itself is always copied — that is what
 * holds the layout. Each box is measured once per picture.
 */
export function createPictureFilter<N extends { parentElement: E | null }, E extends object>(
  measure: (element: E) => { box: PictureBox; display: string },
  viewport: PictureViewport,
): (node: N) => boolean {
  const emptied = new WeakMap<E, boolean>();
  return (node) => {
    const parent = node.parentElement;
    if (!parent) return true;
    let empty = emptied.get(parent);
    if (empty === undefined) {
      const { box, display } = measure(parent);
      empty = emptiesInPicture(box, display, viewport);
      emptied.set(parent, empty);
    }
    return !empty;
  };
}

/**
 * WHICH STYLES THE PICTURE COPIES. html-to-image writes the page's whole list of style values onto every
 * node it copies, and builds the picture out of that text, on the main thread. On 26 Dec 2026 a browser
 * listed 934 of them: 454 are the app's own `--names`, which the browser has already turned into real
 * colours and sizes in the other 480, and 110 more either say a physical value again (`inline-size` beside
 * `width`) or describe movement, scrolling and touch, which a still picture has none of.
 *
 * Measured on the reps' visit page at 412x892 on a laptop, 781 nodes, one run after the other: 10.4 seconds
 * and 21 MB of text with all of them, 3.3 seconds and 6.4 MB without these, and not one of the picture's
 * 826,884 pixels different. A phone is slower than a laptop, so the draw ran past its limit and the picture
 * was dropped: of 750 visits refused for their distance in 30 days, 77 left one, and none of the four fake
 * locations refused that morning did.
 *
 * Only what cannot change a still picture is named here, so a style a browser adds later is copied.
 */
const NOT_IN_A_STILL_PICTURE: readonly RegExp[] = [
  /^--/,
  // Said again by the physical property beside it: width, margin-left, border-top-width, top, …
  /(^|-)(block|inline)-size$/,
  /-(block|inline)(-(start|end|color|style|width))*$/,
  /^border-(start|end)-(start|end)-radius$/,
  // Movement, scrolling, touch and printing.
  /^(animation|transition|scroll|overscroll|view-timeline|timeline)-/,
  /^(cursor|pointer-events|touch-action|user-select|page|orphans|widows|speak|interactivity)$/,
  /^-webkit-(user-|tap-)/,
  /^break-/,
];

/** Does this style belong in the picture? */
export function isPictureStyle(name: string): boolean {
  return !NOT_IN_A_STILL_PICTURE.some((skip) => skip.test(name));
}

/** What a decoration laid over every page carries (the falling snow), so that the picture leaves it out. */
export const NOT_IN_PICTURES_ATTRIBUTE = "data-not-in-pictures";
