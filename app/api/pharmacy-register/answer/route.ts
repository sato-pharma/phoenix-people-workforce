import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage, errorMessageOf } from "@/lib/http/api-errors";
import { answerRegisterQuestion } from "@/lib/pharmacy-register/server/register-reads";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the database refuses, in words. Anything else is a fault and is logged as one. */
const REFUSALS: Readonly<Record<string, string>> = {
  pharmacy_register_question_already_answered: "This pair was already answered. Refresh the list.",
  pharmacy_register_question_not_found: "This pair is no longer on the list. Refresh it.",
};

/**
 * Whether a pair of distributor codes is one pharmacy (owner, 24 Dec 2026). The Super Admin alone answers, as he alone
 * says who a customer is (`customer_identity:update`). An answer ties codes in the pharmacy register and nowhere else: no
 * order, visit, customer or territory moves.
 */
export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "customer_identity", "update");
    const actor = access.hrId ?? access.loginId ?? "";
    if (!actor) return Response.json({ error: "The answer needs a named person behind it." }, { status: 400 });

    const body = (await request.json().catch(() => null)) as { questionId?: unknown; same?: unknown } | null;
    const questionId = Number(body?.questionId);
    if (!Number.isSafeInteger(questionId) || questionId < 1 || typeof body?.same !== "boolean") {
      return Response.json({ error: "Say which pair, and whether it is one pharmacy." }, { status: 400 });
    }
    return Response.json(await answerRegisterQuestion(questionId, body.same, actor), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isForbiddenError(error)) {
      return Response.json({ error: "Only the system administrator can say two codes are one pharmacy." }, { status: 403 });
    }
    const refusal = Object.entries(REFUSALS).find(([code]) => errorMessageOf(error).includes(code));
    if (refusal) return Response.json({ error: refusal[1] }, { status: 409 });
    return Response.json({ error: clientSafeErrorMessage(error, "The answer could not be saved.") }, { status: 500 });
  }
}
