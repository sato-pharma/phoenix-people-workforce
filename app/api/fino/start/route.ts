import { resolveAccessContext } from "@/lib/auth/server";
import { answerAsFino } from "@/lib/fino/http";
import { startFinoFor } from "@/lib/fino/service";
import { specialEditionFor } from "@/lib/fino/special-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Who this is, what they may ask, and what changed since the last day they opened Phoenix. */
export async function GET(request: Request) {
  return answerAsFino(resolveAccessContext(request), async (access) => {
    const [start, special] = await Promise.all([startFinoFor(access), specialEditionFor(access, request)]);
    return special ? { ...start, special } : start;
  });
}
