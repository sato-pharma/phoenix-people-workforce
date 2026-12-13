// The Field Coaching Report's morning reminder (owner, 13 Dec 2026): each District Manager who still owes a
// report, or a reason, before his next weekly plan is told at 06:55 Cairo, on the bell and on Telegram, as
// the Rep Development Settings tab switches them. NEVER by email, whatever that tab says
// (src/lib/coaching/rep-development/notify.ts strips "email" before it sends).
//
// Stripping it at the call site is not enough. The Telegram-failure fallback in system.ts re-sends a failed
// Telegram notice as ["email", "in_app", "push"], and for a manager who never linked Telegram that is every
// morning: he would receive the reminder by email after all. The bell already carries the same notice, so
// the whole fallback is skipped for it, the same shape as approvedRequestsBlocksTelegramFallback.

export const REP_DEVELOPMENT_OWED_MODULE = "rep_development";
export const REP_DEVELOPMENT_OWED_EVENT = "coaching_report_owed";

/** Whether a FAILED Telegram delivery may be covered by the email/in-app/push re-send. False for this notice. */
export function repDevelopmentOwedBlocksTelegramFallback(module: string | null | undefined, eventType?: string | null): boolean {
  return (
    String(module ?? "").trim().toLowerCase() === REP_DEVELOPMENT_OWED_MODULE &&
    String(eventType ?? "").trim().toLowerCase() === REP_DEVELOPMENT_OWED_EVENT
  );
}
