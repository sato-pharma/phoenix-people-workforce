import { resolveAccessContext } from "@/lib/auth/server";
import { answerAsFino, bodyOf } from "@/lib/fino/http";
import { rateFinoAnswer } from "@/lib/fino/store";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The stars under an answer, and the reason when the person chose to give one. */
export async function POST(request: Request) {
  const refused = assertSameOriginMutation(request);
  if (refused) return refused;
  return answerAsFino(resolveAccessContext(request), async (access) => rateFinoAnswer(access.hrId, await bodyOf(request), currentCairoDateOnlyIso()));
}
