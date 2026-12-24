import { askForExcuse, askForLeave } from "@/lib/notifications/telegram-mini-app/ask";
import { liveAskDeps } from "@/lib/notifications/telegram-mini-app/ask-server";
import { liveMiniAppDeps } from "@/lib/notifications/telegram-mini-app/server";
import { logInfo } from "@/lib/observability/log";

import { miniAppJson, miniAppPersonLimit, miniAppViewerFor } from "@/app/api/telegram/mini-app/_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One leave request or excuse from the Telegram Mini App, filed through the leave or excuse service as the
 * person who opened it (telegram-mini-app/ask.ts, rules 1 to 5). Never for anybody else.
 */
export async function POST(request: Request) {
  const gate = await miniAppViewerFor(request, "telegram-mini-app-ask", liveMiniAppDeps());
  if ("response" in gate) return gate.response;
  const { body, viewer } = gate;
  const kind = body.kind === "leave" || body.kind === "excuse" ? body.kind : null;
  if (!kind) return miniAppJson({ message: "Only leave and excuses are sent from here.", ok: false }, 400);
  // The website's own limit for this submit, counted on the person rather than the phone network's address.
  const limited = await miniAppPersonLimit(request, "telegram-mini-app-ask-person", viewer, 12);
  if (limited) return limited;
  const result = kind === "leave" ? await askForLeave(viewer, body, liveAskDeps()) : await askForExcuse(viewer, body, liveAskDeps());
  // Kind and outcome only: never the type of leave, the days, the note or the person's chat.
  logInfo("Telegram Mini App request.", {
    labels: { event: "telegram_mini_app_ask", kind, outcome: result.ok ? "filed" : `refused_${result.status}` },
  });
  if (!result.ok) return miniAppJson({ message: result.message, ok: false }, result.status);
  return miniAppJson({ ok: true, receipt: result.receipt });
}
