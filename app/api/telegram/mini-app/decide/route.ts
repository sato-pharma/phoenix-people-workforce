import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError, logInfo } from "@/lib/observability/log";
import { decideMiniAppItem } from "@/lib/notifications/telegram-mini-app/service";
import { liveMiniAppDeps } from "@/lib/notifications/telegram-mini-app/server";

import { miniAppJson, miniAppViewerFor } from "@/app/api/telegram/mini-app/_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One decision from the Telegram Mini App, through the module's own service as the person who opened it
 * (service.ts, rules 4 to 6). Leave and excuse only; a rejection carries the reason they typed.
 */
export async function POST(request: Request) {
  const deps = liveMiniAppDeps();
  const gate = await miniAppViewerFor(request, "telegram-mini-app-decide", deps);
  if ("response" in gate) return gate.response;
  const { body, viewer } = gate;
  try {
    const result = await decideMiniAppItem(viewer, { decision: body.decision, id: body.id, kind: body.kind, reason: body.reason }, deps);
    // Kind and outcome only — never the request, the reason or the person's chat.
    logInfo("Telegram Mini App decision.", {
      labels: { event: "telegram_mini_app_decision", kind: String(body.kind ?? ""), outcome: result.ok ? result.decision : `refused_${result.status}` },
    });
    if (!result.ok) return miniAppJson({ message: result.message, ok: false }, result.status);
    return miniAppJson({ decision: result.decision, ok: true });
  } catch (error) {
    logError("Telegram Mini App decision failed", { error, labels: { event: "telegram_mini_app_decide_failed", hrId: viewer.hrId } });
    return miniAppJson({ message: clientSafeErrorMessage(error, "This could not be decided here. Decide it in Phoenix."), ok: false }, 500);
  }
}
