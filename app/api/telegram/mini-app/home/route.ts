import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { ensureTelegramMiniAppMenuButton } from "@/lib/notifications/telegram";
import { readAskHome } from "@/lib/notifications/telegram-mini-app/ask";
import { liveAskDeps } from "@/lib/notifications/telegram-mini-app/ask-server";
import { liveMiniAppDeps } from "@/lib/notifications/telegram-mini-app/server";
import { logError } from "@/lib/observability/log";

import { miniAppJson, miniAppViewerFor } from "@/app/api/telegram/mini-app/_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What the Telegram Mini App opens with: this person's own leave balance, excuses left and last requests
 * (telegram-mini-app/ask.ts). The person is whoever Telegram's signature names, never a value in the body.
 */
export async function POST(request: Request) {
  const gate = await miniAppViewerFor(request, "telegram-mini-app-home", liveMiniAppDeps());
  if ("response" in gate) return gate.response;
  // The button beside the message box still says its old word until one server start has corrected it.
  void ensureTelegramMiniAppMenuButton();
  try {
    return miniAppJson({ home: await readAskHome(gate.viewer, liveAskDeps()), ok: true });
  } catch (error) {
    logError("Telegram Mini App home failed", { error, labels: { event: "telegram_mini_app_home_failed", hrId: gate.viewer.hrId } });
    return miniAppJson({ message: clientSafeErrorMessage(error, "Your requests could not be read. Open Phoenix to see them."), ok: false }, 500);
  }
}
