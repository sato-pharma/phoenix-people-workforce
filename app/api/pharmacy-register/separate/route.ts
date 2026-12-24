import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { registerRefusal } from "@/lib/pharmacy-register/server/register-refusals";
import { separateRegisterCode } from "@/lib/pharmacy-register/server/register-reads";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Takes a distributor's code off a pharmacy it does not belong to (owner, 24 Dec 2026). The Super Admin alone, and in the
 * pharmacy register alone.
 */
export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "customer_identity", "update");
    const actor = access.hrId ?? access.loginId ?? "";
    if (!actor) return Response.json({ error: "The answer needs a named person behind it." }, { status: 400 });

    const { company, codeKey } = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof company !== "string" || typeof codeKey !== "string" || !company || !codeKey) {
      return Response.json({ error: "Say which code to take off." }, { status: 400 });
    }
    return Response.json(await separateRegisterCode(company, codeKey, actor), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return registerRefusal(error);
  }
}
