import { handleAegisEntryRequest } from "@/lib/aegis/entry";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A signed-in person typed their Phoenix password again to choose an AEGIS password. Answers the address
// of AEGIS with a signed ticket, good once within two minutes. Rules: src/lib/aegis/entry.ts.
export async function POST(request: Request) {
  const csrf = assertSameOriginMutation(request);
  if (csrf) return csrf;
  return handleAegisEntryRequest(request, { access: resolveAccessContext });
}
