// Pure helpers for the mailbox monitor's connection step. No imapflow/mailparser imports here on
// purpose: the app-password normaliser and the error describer are both pure string logic, so they
// can be unit-tested without pulling a mail client (or a live socket) into the test suite.

// imapflow reports every server rejection (NO/BAD) with the generic message "Command failed" and
// puts the real detail on side fields. See node_modules/imapflow/lib/commands/login.js: a rejected
// LOGIN sets `authenticationFailed` + `serverResponseCode`, and the human-readable server text
// lands on `responseText`. A socket that never gets that far throws a Node error with a `code`.
export interface ImapErrorLike {
  authenticationFailed?: boolean;
  code?: string;
  message?: string;
  responseText?: string;
  serverResponseCode?: string;
}

// Network-level failure codes → a plain-English reason. These fire when the socket never reaches a
// working IMAP login (bad host, wrong port, firewall, DNS), as opposed to the server answering the
// LOGIN command with a rejection.
const NETWORK_ERROR_REASONS: Record<string, string> = {
  EAI_AGAIN: "the mail server host could not be resolved (temporary DNS failure)",
  ECONNREFUSED: "the mail server refused the connection (wrong host or port)",
  ECONNRESET: "the connection to the mail server was reset",
  ENOTFOUND: "the mail server host was not found (check the IMAP host)",
  ETIMEDOUT: "the connection to the mail server timed out",
};

/**
 * Yahoo/Turbify displays an app password as four space-separated blocks ("abcd efgh ijkl mnop"),
 * but the IMAP LOGIN must receive the 16 characters with no spaces. Strip ALL whitespace, not just
 * the ends, so a value pasted straight from the "Manage app passwords" screen still authenticates.
 *
 * The invisible formatting characters (\p{Cf}: zero-width spaces and joiners, direction marks, soft
 * hyphens) go too. `\s` does not cover them, a copy from a web page can carry one, and the box shows
 * dots, so nobody could see why Turbify refused a password that looked right.
 */
export function normalizeAppPassword(raw: string): string {
  return (raw ?? "").replace(/[\s\p{Cf}]+/gu, "");
}

/** The two company mailboxes Phoenix reads every day both hold 16 small letters (23 Dec 2026). */
const APP_PASSWORD_LENGTH = 16;

/**
 * What a refused app password LOOKED like, in one sentence: its length and kinds of character, never
 * a character of it. Three refusals in a row on 23 Dec 2026 could not be told apart, because nothing
 * recorded whether the value was a real app password, the normal sign-in password or half a copy.
 * It only explains a refusal; it never decides one, so a new Turbify format would still be tried.
 */
export function describeRefusedAppPassword(input: { address: string; error: string; password: string }): string {
  return `${input.error.replace(/\.$/, "")}. ${appPasswordShape(input.password, input.address)}`;
}

function appPasswordShape(password: string, address: string): string {
  const length = [...password].length;
  if (/^[a-z]+$/.test(password) && length === APP_PASSWORD_LENGTH) {
    return `Phoenix received ${length} small letters, which is the right form, so nothing was lost in copying. `
      + `Turbify does not accept it for ${address}: it was made inside another mailbox, or it has been removed.`;
  }
  const kinds = [
    /[a-z]/.test(password) ? "small letters" : null,
    /[A-Z]/.test(password) ? "capital letters" : null,
    /[0-9]/.test(password) ? "digits" : null,
    /[^A-Za-z0-9]/.test(password) ? "other characters" : null,
  ].filter((kind): kind is string => kind !== null);
  return `Phoenix received ${length} characters (${kinds.join(", ")}). A Turbify app password is `
    + `${APP_PASSWORD_LENGTH} small letters, so this is not the one Generate showed.`;
}

/** RFC 5530's codes for "the server cannot do it now", none of which is about the password. */
const TEMPORARY_SERVER_CODES = new Set(["INUSE", "SERVERBUG", "UNAVAILABLE"]);

/**
 * Did the server refuse the password itself, rather than the connection failing?
 *
 * imapflow sets `authenticationFailed` on EVERY login the server turns down. On 24 Dec 2026 Yahoo turned
 * down both company mailboxes with "AUTHENTICATE Server error - Please try again later": its own trouble,
 * and no reason to tell anybody that their app password was deleted.
 */
export function isPasswordRefusal(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as ImapErrorLike;
  if (e.serverResponseCode === "AUTHENTICATIONFAILED") return true;
  if (TEMPORARY_SERVER_CODES.has(e.serverResponseCode ?? "")) return false;
  return e.authenticationFailed === true && !/\bserver error\b/i.test(e.responseText ?? "");
}

/**
 * Turn an imapflow error into a reason a human can act on, instead of the opaque "Command failed".
 * Order matters: an authentication rejection is reported as such (the common case — a bad app
 * password) before we fall back to network codes or the raw server text.
 */
export function describeImapError(error: unknown): string {
  if (!error || typeof error !== "object") return "IMAP connection failed.";
  const e = error as ImapErrorLike;

  // The server answered LOGIN with a rejection — almost always a bad/expired app password, or one
  // pasted with spaces. Yahoo/Turbify sends AUTHENTICATIONFAILED.
  if (isPasswordRefusal(e)) {
    const detail = (e.responseText || "").trim();
    return detail
      ? `the mailbox rejected the app password — ${detail}`
      : "the mailbox rejected the app password (generate a fresh app password and paste it with no spaces)";
  }

  if (typeof e.code === "string" && NETWORK_ERROR_REASONS[e.code]) {
    return NETWORK_ERROR_REASONS[e.code];
  }

  // Any other server NO/BAD carries its own text (e.g. IMAP disabled for the mailbox).
  const responseText = (e.responseText || "").trim();
  if (responseText) return responseText;
  if (e.serverResponseCode) return `the mail server returned ${e.serverResponseCode}`;
  return typeof e.message === "string" && e.message.trim() ? e.message.trim() : "IMAP connection failed.";
}

// A failure reason is capped before it is stored anywhere: a chatty server response should not
// bloat the jsonb column, and 400 characters is far more than any IMAP rejection text needs.
export const MAX_FAILURE_REASON_LENGTH = 400;

/**
 * Normalise anything a caller has in hand into ONE storable, displayable reason — or null.
 *
 * This is the single gate every reason passes through, because a reason has two sinks and they had
 * drifted apart: the jsonb `detail` on an access-log row, and the `last_error` column the admin
 * dashboard renders. Capping only the first left the copy a human actually reads uncapped.
 *
 * Three things happen here, and each is a real defect closed rather than tidiness:
 *
 * 1. CONTROL CHARACTERS become a space. Postgres refuses a NUL byte in text and in jsonb alike, so a
 *    server response carrying one made the insert fail — and an audit write that fails is the
 *    silence this module exists to prevent. The dashboard also renders this on a single
 *    non-wrapping line, so a newline had nothing to do there either.
 * 2. LONE SURROGATES are dropped. They cannot be encoded as UTF-8 and postgres rejects them as
 *    jsonb outright. `for...of` walks code points, so a well-formed pair arrives as one character
 *    and is untouched; a lone surrogate only appears when the input was already broken — or when a
 *    naive `.slice()` cut a pair in half, which is why the cap below counts code points.
 * 3. TRUNCATION IS MARKED. A silently clipped reason reads as the server's complete answer. Same
 *    "…" convention as truncate() in src/lib/error-monitor/service.ts, and the result is never
 *    longer than the cap.
 */
export function failureReason(reason: unknown): string | null {
  const text = sanitizeReason(reasonText(reason));
  if (!text) return null;
  const points = [...text];
  if (points.length <= MAX_FAILURE_REASON_LENGTH) return text;
  return `${points.slice(0, MAX_FAILURE_REASON_LENGTH - 1).join("")}…`;
}

/** One pass over the code points — see the numbered notes on failureReason. */
function sanitizeReason(value: string): string {
  let out = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) {
      out += " ";
      continue;
    }
    if (code >= 0xd800 && code <= 0xdfff) continue;
    out += character;
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Build the `detail` payload for an access-log row that records a failure.
 *
 * The reason is the whole point. A failed enrolment never creates a monitor row, so there is no
 * `last_error` column to fall back on, and a MailboxMonitorError is returned to the browser as a
 * plain 4xx that the error monitor never sees — so without the reason here, the only surviving
 * trace of a refused mailbox is `failed: true`, and *why* it was refused dies with the HTTP
 * response. Measured 2026-08-28: two failed enrolments, neither recoverable afterwards.
 *
 * `extra` is spread first so a caller can never overwrite `failed` or `reason`.
 */
export function failureDetail(reason: unknown, extra?: Record<string, unknown>): Record<string, unknown> {
  return {
    ...extra,
    failed: true,
    reason: failureReason(reason),
  };
}

/**
 * Coerce whatever the caller has in hand into storable text.
 *
 * `reason` is typed `unknown` because the natural call from inside a catch block is
 * `failureDetail(error)` — so that shape has to work. Dropping a non-string to null would rebuild
 * the exact `failed: true` and nothing else state this helper exists to prevent, silently and at
 * the one call site a maintainer is most likely to write. An object goes through
 * describeImapError, which already reads an imapflow rejection and falls back to an Error's own
 * message; only a genuinely absent or blank reason becomes null.
 */
function reasonText(reason: unknown): string {
  if (typeof reason === "string") return reason.trim();
  if (reason === null || reason === undefined) return "";
  if (typeof reason === "object") return describeImapError(reason).trim();
  return String(reason).trim();
}
