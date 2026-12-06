// Phoenix Support — is this webhook call really Telegram's, for THIS bot?
//
// FAIL CLOSED, DEVELOPMENT INCLUDED. A call is accepted only when the bot has a key, a secret exists, and
// the header Telegram sends back carries exactly that secret. No key, no secret or no header is a refusal —
// never "let it through because nothing is configured". The compare is constant-time and lives here rather
// than in the route (tests/cron-auth-single-guard.test.ts keeps that helper out of app/api).

import { secretMatches } from "@/lib/security/constant-time";
import { supportBotToken, supportBotWebhookSecretToken } from "@/lib/support-bot/telegram-api";

/** The header Telegram echoes the registered secret in. */
export const SUPPORT_WEBHOOK_SECRET_HEADER = "x-telegram-bot-api-secret-token";

export type SupportWebhookVerdict = "accepted" | "not_configured" | "refused";

export function supportWebhookVerdict(header: string | null | undefined, env: NodeJS.ProcessEnv = process.env): SupportWebhookVerdict {
  const expected = supportBotWebhookSecretToken(env);
  if (!supportBotToken(env) || !expected) return "not_configured";
  return secretMatches(header, expected) ? "accepted" : "refused";
}
