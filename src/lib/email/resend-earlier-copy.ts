import { createHash } from "node:crypto";

/**
 * WHAT BECAME OF THE COPY RESEND ALREADY TOOK UNDER THIS KEY (24 Dec 2026).
 *
 * Resend keeps an idempotency key for 24 hours, whatever happened to the email — a letter it accepted
 * and then FAILED included. The same key with a different body is refused: 409
 * `invalid_idempotent_request`. A job offer pressed twice is always a different body, because its accept
 * link and its PDF are minted afresh on each press, so once the first press had failed every later one
 * was refused as a hard error and the backup provider was never tried (23 Dec 2026, five refusals).
 *
 * The refusal alone does not say whether the earlier copy reached the person, so this asks Resend, which
 * lists what it was given: the copies of this email (same From, same subject, same people on To) in the
 * last 24 hours.
 *
 *   all_failed    → every copy is marked `failed`: none left, so the email may be sent under a new key.
 *   may_have_gone → at least one copy is not marked failed: never sent a second time.
 *   unknown       → no copy found, or Resend could not be asked: the refusal stands, as it always did.
 *
 * Read-only, and it never throws.
 */
export type EarlierResendCopy =
  | { state: "all_failed"; lastId: string }
  | { state: "may_have_gone" }
  | { state: "unknown" };

const resendListEndpoint = "https://api.resend.com/emails";
const keyLifetimeMs = 24 * 60 * 60 * 1000;
const pageSize = 100;
const maxPages = 5;
const listTimeoutMs = 10000;

type ListedEmail = { created_at?: string; from?: string; id?: string; last_event?: string; subject?: string; to?: string[] | string };

/** Resend writes `2026-12-24 08:20:50.972000+00`, which `Date.parse` does not read as it stands. */
export function parseResendTimestamp(value: string | undefined): number {
  return Date.parse(String(value ?? "").trim().replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
}

function addressKey(value: string[] | string | undefined): string {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.map((address) => address.trim().toLowerCase()).sort().join(",");
}

export async function findEarlierResendCopy(
  email: { from: string; subject: string; to: string[] },
  options: { apiKey: string; fetchImpl?: typeof fetch; nowMs?: number },
): Promise<EarlierResendCopy> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const oldest = (options.nowMs ?? Date.now()) - keyLifetimeMs;
  const people = addressKey(email.to);
  const from = email.from.trim().toLowerCase();
  let lastId = "";
  let after = "";

  try {
    for (let page = 0; page < maxPages; page += 1) {
      const response = await fetchImpl(`${resendListEndpoint}?limit=${pageSize}${after ? `&after=${encodeURIComponent(after)}` : ""}`, {
        headers: { Authorization: `Bearer ${options.apiKey}` },
        method: "GET",
        signal: AbortSignal.timeout(listTimeoutMs),
      });
      if (!response.ok) return { state: "unknown" };
      const payload = (await response.json().catch(() => null)) as { data?: ListedEmail[]; has_more?: boolean } | null;
      const rows = payload?.data;
      if (!Array.isArray(rows)) return { state: "unknown" };

      // Newest first, so the first copy met is the latest one, and a row past 24 hours ends the search.
      for (const row of rows) {
        if (parseResendTimestamp(row.created_at) < oldest) return lastId ? { lastId, state: "all_failed" } : { state: "unknown" };
        if (row.subject !== email.subject || addressKey(row.to) !== people || String(row.from ?? "").trim().toLowerCase() !== from) continue;
        if (String(row.last_event ?? "").trim().toLowerCase() !== "failed") return { state: "may_have_gone" };
        if (!lastId) lastId = String(row.id ?? "");
      }

      after = String(rows[rows.length - 1]?.id ?? "");
      if (!payload?.has_more || !after) return lastId ? { lastId, state: "all_failed" } : { state: "unknown" };
    }
  } catch {
    return { state: "unknown" };
  }
  // The day was longer than we read, so an older copy may exist that nobody looked at.
  return { state: "unknown" };
}

/**
 * The key for the send that follows a failed copy. Built from that copy's id, so two presses at the same
 * moment share it and only one email leaves, while a press after a further failure gets a new one.
 */
export function keyAfterFailedCopy(idempotencyKey: string, failedId: string): string {
  return `after-failed:${createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 16)}:${failedId}`;
}
