import { resolveAccessContext } from "@/lib/auth/server";
import { readForFino } from "@/lib/fino/ai-reader";
import { answerAsFino, bodyOf } from "@/lib/fino/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Which of the person's own questions their words mean, when he is not sure. It names one, and answers nothing. */
export async function POST(request: Request) {
  const refused = assertSameOriginMutation(request);
  if (refused) return refused;
  return answerAsFino(resolveAccessContext(request), async (access) => {
    const { guesses, text } = await bodyOf(request);
    return readForFino(access, text, guesses);
  });
}
