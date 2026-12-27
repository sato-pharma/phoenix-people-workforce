import { resolveAccessContext } from "@/lib/auth/server";
import { answerAsFino } from "@/lib/fino/http";
import { answerFinoQuestion } from "@/lib/fino/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One answer, from the page's own function and as the signed-in person. A question not on their list is refused. */
export async function GET(request: Request) {
  const question = new URL(request.url).searchParams.get("question") ?? "";
  return answerAsFino(resolveAccessContext(request), (access) => answerFinoQuestion(access, question));
}
