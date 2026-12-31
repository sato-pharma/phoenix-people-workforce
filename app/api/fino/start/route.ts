import { resolveAccessContext } from "@/lib/auth/server";
import { answerAsFino } from "@/lib/fino/http";
import { startFinoFor } from "@/lib/fino/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Who this is, what they may ask, and what changed since the last day they opened Phoenix. */
export async function GET(request: Request) {
  return answerAsFino(resolveAccessContext(request), startFinoFor);
}
