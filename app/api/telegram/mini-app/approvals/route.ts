import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { listMiniAppItems } from "@/lib/notifications/telegram-mini-app/service";
import { liveMiniAppDeps } from "@/lib/notifications/telegram-mini-app/server";

import { miniAppJson, miniAppViewerFor } from "@/app/api/telegram/mini-app/_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Telegram Mini App's list: every leave and excuse request waiting for the person who opened it.
 * POST, because Telegram's signed initData travels in the body, never in an address a log keeps.
 * No Phoenix session: the signature and the connected private chat say who this is (service.ts).
 */
export async function POST(request: Request) {
  const deps = liveMiniAppDeps();
  const gate = await miniAppViewerFor(request, "telegram-mini-app-list", deps);
  if ("response" in gate) return gate.response;
  try {
    const items = await listMiniAppItems(gate.viewer, deps);
    return miniAppJson({ items, ok: true });
  } catch (error) {
    logError("Telegram Mini App list failed", { error, labels: { event: "telegram_mini_app_list_failed", hrId: gate.viewer.hrId } });
    return miniAppJson({ message: clientSafeErrorMessage(error, "Your requests could not be read. Open Phoenix to see them."), ok: false }, 500);
  }
}
