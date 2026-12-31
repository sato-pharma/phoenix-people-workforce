import { resolveAccessContext } from "@/lib/auth/server";
import { answerAsFino, bodyOf } from "@/lib/fino/http";
import { markFinoSeen } from "@/lib/fino/store";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Today's news, birthday or New Year wish was shown, so no other tab or computer shows it again today. */
export async function POST(request: Request) {
  const refused = assertSameOriginMutation(request);
  if (refused) return refused;
  return answerAsFino(resolveAccessContext(request), async (access) => markFinoSeen(access.hrId, (await bodyOf(request)).what, currentCairoDateOnlyIso()));
}
