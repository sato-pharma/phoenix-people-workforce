import { resolveAccessContext } from "@/lib/auth/server";
import { answerAsFino, bodyOf } from "@/lib/fino/http";
import { saveFinoQuestions } from "@/lib/fino/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The questions this person keeps at the top of their own list. */
export async function POST(request: Request) {
  const refused = assertSameOriginMutation(request);
  if (refused) return refused;
  return answerAsFino(resolveAccessContext(request), async (access) => saveFinoQuestions(access.hrId, (await bodyOf(request)).ids));
}
