import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { conflictError } from "@/lib/http/api-errors";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 🔴 RETIRED — THIS DOOR FILES NOTHING (owner, 9 Dec 2026: "retire this module visists must meet requirmeents to be
// approved"). From 24 Nov to 9 Dec 2026 a phone filed here a held visit that missed its window, or one pressed with no
// location, and the Super Admin approved it by hand onto its pressed day. No screen files one any more
// (`visit-outbox.ts`), and nothing reads the body.
//
// It stays for ONE reason: a phone still running a screen loaded before that day posts here, and "Not filed." is the
// answer that screen already understands — it shows the visit as not sent, with Log it again. With no route at all the
// answer would be whatever a missing page returns. It writes nothing and reads no table; remove it once no such screen
// can be left open.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "create");
    throw conflictError("Not filed.", "late_visit_not_filed");
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save this visit.");
  }
}
