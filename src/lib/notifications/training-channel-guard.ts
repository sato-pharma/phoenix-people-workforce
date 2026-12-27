// Every training notice (src/lib/training-courses/notices.ts) already goes out as one email of its own, beside the bell and
// Telegram copies. The Telegram-failure fallback in system.ts re-sends a failed Telegram notice as ["email", "in_app",
// "push"]: for a new joiner who has not linked Telegram that would be the same email twice, three times a day in the last
// days of the month. So the whole fallback is skipped for this module, the same shape as closingPublishBlocksTelegramFallback.

/** Whether a FAILED Telegram delivery may be covered by the email/in-app/push re-send. False for a training notice. */
export function trainingBlocksTelegramFallback(module: string | null | undefined): boolean {
  return String(module ?? "").trim().toLowerCase() === "training";
}
