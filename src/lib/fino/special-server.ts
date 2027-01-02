import "server-only";

import type { AccessContext } from "@/lib/auth/permissions";
import { resolveSessionState } from "@/lib/auth/server";
import { getCookieValue, phoenixSessionCookieName } from "@/lib/auth/session";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { specialAllowed, specialCandidate, specialTarget, type SpecialAccountRow } from "./special-access";
import { SPECIAL_EDITION } from "./special-dialogue";
import type { SpecialEdition } from "./special-types";

/** Off unless explicitly enabled by server configuration. A failed lookup is ordinary Fino, not a refusal. */
export async function specialEditionAllowed(access: AccessContext, request: Request): Promise<boolean> {
  const target = specialTarget({ edition: process.env.PHOENIX_FINO_SPECIAL_EDITION, hrId: process.env.PHOENIX_FINO_SPECIAL_HR_ID });
  if (!target || !specialCandidate(target, access)) return false;
  try {
    // The normal read-only page resolver can use a recent accepted bundle during an outage.
    // Private extra content requires a freshly verified, real browser session instead.
    const token = getCookieValue(request.headers.get("cookie"), phoenixSessionCookieName);
    const fresh = await resolveSessionState(token, { allowRecentCopy: false, shareLiveRead: false, refreshIdle: false });
    if (!fresh || !specialCandidate(target, fresh.access) || fresh.access.loginId !== access.loginId) return false;
    const { data, error } = await getSupabaseAdmin().from("app_auth_users")
      .select("login_id, hr_id, role, is_active, is_test_persona")
      .ilike("hr_id", target).limit(2);
    return !error && specialAllowed(target, fresh.access, (data ?? []) as SpecialAccountRow[]);
  } catch {
    return false;
  }
}

export async function specialEditionFor(access: AccessContext, request: Request): Promise<SpecialEdition | undefined> {
  return await specialEditionAllowed(access, request) ? SPECIAL_EDITION : undefined;
}
