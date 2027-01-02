import { resolveAccessContext } from "@/lib/auth/server";
import { answerAsFino } from "@/lib/fino/http";
import { specialEditionAllowed } from "@/lib/fino/special-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Revalidate an already-open special edition without returning dialogue. */
export async function GET(request: Request) {
  return answerAsFino(resolveAccessContext(request), async (access) => ({ allowed: await specialEditionAllowed(access, request) }));
}
