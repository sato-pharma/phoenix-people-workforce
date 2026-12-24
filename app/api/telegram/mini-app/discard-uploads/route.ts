import { discardOwnUploads } from "@/lib/notifications/telegram-mini-app/ask";
import { liveAskDeps } from "@/lib/notifications/telegram-mini-app/ask-server";
import { liveMiniAppDeps } from "@/lib/notifications/telegram-mini-app/server";

import { miniAppJson, miniAppPersonLimit, miniAppViewerFor } from "@/app/api/telegram/mini-app/_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The page gives back upload slots it filled and never sent with a request (telegram-mini-app/ask.ts, rule 4). */
export async function POST(request: Request) {
  const gate = await miniAppViewerFor(request, "telegram-mini-app-discard", liveMiniAppDeps());
  if ("response" in gate) return gate.response;
  const limited = await miniAppPersonLimit(request, "telegram-mini-app-discard-person", gate.viewer, 24);
  if (limited) return limited;
  const result = await discardOwnUploads(gate.viewer, gate.body.paths, liveAskDeps());
  if (!result.ok) return miniAppJson({ message: result.message, ok: false }, result.status);
  return miniAppJson({ ok: true });
}
