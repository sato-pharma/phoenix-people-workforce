import { resolveAccessContext } from "@/lib/auth/server";
import { askFino } from "@/lib/fino/asked";
import { answerAsFino, bodyOf } from "@/lib/fino/http";
import { answerFinoQuestion } from "@/lib/fino/service";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One answer, from the page's own function and as the signed-in person. A question not on their list is refused.
 * Nothing is kept: this is how Fino reads ahead to offer an answer, and how the owner looks at a seat.
 */
export async function GET(request: Request) {
  const question = new URL(request.url).searchParams.get("question") ?? "";
  return answerAsFino(resolveAccessContext(request), (access) => answerFinoQuestion(access, question));
}

/** The person asked it. The same answer, and a medical rep's question is kept with it (src/lib/fino/asked.ts). */
export async function POST(request: Request) {
  const refused = assertSameOriginMutation(request);
  if (refused) return refused;
  return answerAsFino(resolveAccessContext(request), async (access) => askFino(access, await bodyOf(request)));
}
