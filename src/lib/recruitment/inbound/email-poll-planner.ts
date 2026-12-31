// Recruitment / ATS — pure decision logic for the inbound-CV IMAP poll (no I/O, no imapflow
// runtime dependency — safe to unit-test with plain fixture objects, same split as
// email-message-parser.ts).
//
// Four decisions live here because each one has already caused, or would cause, a silent loss of
// real candidates:
//   - WHICH FOLDERS to read. An INBOX-only poll loses every CV the provider files as spam, and
//     applicant mail (unknown sender + attachment) is exactly what spam filters act on.
//   - WHICH MESSAGES to read. A first-ever poll of a folder must not walk its whole history, and
//     a capped run must leave the remainder for the next run instead of skipping past it.
//   - WHICH MESSAGES ARE NEVER AN APPLICANT. LinkedIn's own automatic mail, and nothing else.
//   - WHAT COUNTS AS FAILURE. A mailbox that cannot be reached is an outage, not a quiet 200.

export type FolderPollSummary = {
  folderPath: string;
  cursorLabel: string;
  messagesSeen: number;
  /** True when the per-run cap left messages behind — they are picked up by the next run. */
  backlogRemaining: boolean;
  // The poll only ENQUEUES now (the durable worker does the fetch + AI + candidate creation), so a
  // result is "enqueued" (a new queue row), "duplicate" (already queued — an idempotent re-poll) or
  // "skipped_linkedin" (LinkedIn's own automatic mail, never queued).
  results: Array<{ uid: number; outcome: "enqueued" | "duplicate" | "skipped_linkedin" }>;
  error?: string;
};

export type MailboxPollSummary = {
  mailboxLabel: string;
  folders: FolderPollSummary[];
  connectionError?: string;
};

/**
 * The junk folder keeps its own cursor row so INBOX's cursor — which on the live mailbox is
 * already tens of thousands of UIDs deep — is never disturbed by adding spam coverage.
 */
export function junkCursorLabel(mailboxLabel: string): string {
  return `${mailboxLabel}:junk`;
}

// The queue dedupe key for an email. UIDVALIDITY is included so a server-side mailbox rebuild
// (which resets UIDs to 1) can't map a brand-new message onto an old message's key and have the
// queue's unique index silently drop it as a duplicate.
export function emailQueueKey(cursorLabel: string, uidValidity: bigint | number, uid: number): string {
  return `email:${cursorLabel}:${String(uidValidity)}:${uid}`;
}

// Yahoo (the live provider here) names its spam folder "Bulk Mail"; Gmail uses "[Gmail]/Spam",
// Outlook "Junk Email". SPECIAL-USE \Junk is the reliable signal when the server advertises it,
// so prefer that and fall back to name matching only when it does not.
const JUNK_NAME_PATTERN = /^(bulk(\s+mail)?|junk(\s+e-?mail)?|spam)$/i;

export function pickJunkFolder(
  folders: ReadonlyArray<{ path: string; specialUse?: string; name?: string }>,
): string | null {
  const bySpecialUse = folders.find((folder) => folder.specialUse === "\\Junk");
  if (bySpecialUse) return bySpecialUse.path;
  const byName = folders.find((folder) => JUNK_NAME_PATTERN.test((folder.name ?? folder.path).trim()));
  return byName ? byName.path : null;
}

/**
 * Decides which UIDs this run should fetch and where the cursor lands afterwards.
 *
 * `baselineUid` is the subtle part. It is where the cursor must be written when this run fetches
 * nothing. On a normal run that is simply the existing cursor. On a FIRST run it is
 * `uidNext - 1` — everything already sitting in the folder is older than the backfill window and
 * has to be written off, because otherwise the next run would find a cursor of 0, no longer look
 * like a first run, and re-walk the entire folder from UID 1.
 */
export function planFolderPoll(input: {
  candidateUids: readonly number[];
  isFirstRun: boolean;
  lastProcessedUid: number;
  maxMessages: number;
  uidNext: number;
}): { uids: number[]; baselineUid: number; backlogRemaining: boolean } {
  const floor = input.isFirstRun ? 0 : input.lastProcessedUid;
  const ordered = [...input.candidateUids].filter((uid) => uid > floor).sort((left, right) => left - right);
  const uids = ordered.slice(0, Math.max(0, input.maxMessages));

  const emptyBaseline = input.isFirstRun ? Math.max(0, input.uidNext - 1) : input.lastProcessedUid;
  // When messages ARE fetched the cursor is driven by the highest UID actually processed (the
  // caller tracks that); this baseline only has to guarantee it never moves backwards.
  const baselineUid = uids.length > 0 ? Math.min(...uids) - 1 : emptyBaseline;

  return { backlogRemaining: ordered.length > uids.length, baselineUid, uids };
}

// LinkedIn's automatic senders, each one seen in hr@ or careers@ since September 2026: 591 emails, not
// one CV. An exact list on purpose. "messaging-digest-noreply@" is left out because that email carries a
// person's own words, which can hold a link to a CV, and an address not listed here is read as before.
const LINKEDIN_AUTOMATIC_SENDERS: ReadonlySet<string> = new Set([
  "billing-noreply@linkedin.com",
  "invitations@linkedin.com",
  "jobalerts-noreply@linkedin.com",
  "jobs-listings@linkedin.com",
  "jobs-noreply@linkedin.com",
  "linkedin@em.linkedin.com",
  "messages-noreply@linkedin.com",
  "newsletters-noreply@linkedin.com",
  "notifications-noreply@linkedin.com",
  "security-noreply@linkedin.com",
  "updates-noreply@linkedin.com",
]);

type MessagePart = { type?: string; disposition?: string; childNodes?: readonly MessagePart[] };

/** True only when every part is known to be plain message text. An unreadable structure is not. */
function isTextOnly(part: MessagePart | undefined): boolean {
  const type = part?.type?.toLowerCase() ?? "";
  if (type.startsWith("multipart/")) {
    const children = part?.childNodes ?? [];
    return children.length > 0 && children.every(isTextOnly);
  }
  return (type === "text/plain" || type === "text/html") && part?.disposition?.toLowerCase() !== "attachment";
}

/**
 * Whether a message is one of LinkedIn's own automatic emails with no file on it, which the poll leaves
 * out of the CV queue. A file, an unknown sender or a header that could not be read all answer false:
 * the message is queued and read like any other, because a skipped applicant is lost without a trace.
 */
export function isAutomaticLinkedInEmail(message: {
  bodyStructure?: MessagePart;
  envelope?: { from?: ReadonlyArray<{ address?: string }> };
}): boolean {
  const from = message.envelope?.from ?? [];
  const address = from.length === 1 ? from[0]?.address?.trim().toLowerCase() : undefined;
  return address !== undefined && LINKEDIN_AUTOMATIC_SENDERS.has(address) && isTextOnly(message.bodyStructure);
}

/**
 * Human-readable failures across a poll run — empty means everything worked.
 *
 * This exists because a swallowed failure is worse than no poller at all: before it, a mailbox
 * whose password had expired produced a summary with `connectionError` set, an HTTP 200, and a
 * green cron monitor, so inbound CV intake could be dead for days while every dashboard said it
 * was healthy. "No mailboxes configured" is deliberately NOT a failure — that is the documented
 * inert state before RECRUITMENT_EMAIL_INBOXES_JSON is set.
 */
export function summarizePollFailures(summaries: readonly MailboxPollSummary[]): string[] {
  const failures: string[] = [];
  for (const mailbox of summaries) {
    if (mailbox.connectionError) {
      // A connection failure already explains every folder under it — listing them too would
      // just repeat one outage N times.
      failures.push(`${mailbox.mailboxLabel}: ${mailbox.connectionError}`);
      continue;
    }
    for (const folder of mailbox.folders) {
      if (folder.error) failures.push(`${mailbox.mailboxLabel}/${folder.folderPath}: ${folder.error}`);
    }
  }
  return failures;
}
