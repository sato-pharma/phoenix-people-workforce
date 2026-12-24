import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { registerRefusal } from "@/lib/pharmacy-register/server/register-refusals";
import { answerRegisterQuestion } from "@/lib/pharmacy-register/server/register-reads";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Whether a pair of distributor codes is one pharmacy (owner, 24 Dec 2026). The Super Admin alone answers, as he alone says
 * who a customer is. An answer ties codes in the pharmacy register and nowhere else: no order, visit, customer or territory
 * moves.
 */
export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "customer_identity", "update");
    const actor = access.hrId ?? access.loginId ?? "";
    if (!actor) return Response.json({ error: "The answer needs a named person behind it." }, { status: 400 });

    const { questionId, same } = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof questionId !== "number" || !Number.isSafeInteger(questionId) || questionId < 1 || typeof same !== "boolean") {
      return Response.json({ error: "Say which pair, and whether it is one pharmacy." }, { status: 400 });
    }
    return Response.json(await answerRegisterQuestion(questionId, same, actor), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return registerRefusal(error);
  }
}
