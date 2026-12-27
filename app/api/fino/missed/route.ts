import { resolveAccessContext } from "@/lib/auth/server";
import { answerAsFino, bodyOf } from "@/lib/fino/http";
import { keepMissedQuestion } from "@/lib/fino/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A question he has no answer to, kept only because the person pressed Enter on it. The box tells them so first. */
export async function POST(request: Request) {
  const refused = assertSameOriginMutation(request);
  if (refused) return refused;
  return answerAsFino(resolveAccessContext(request), async (access) => keepMissedQuestion(access.hrId, (await bodyOf(request)).text));
}
