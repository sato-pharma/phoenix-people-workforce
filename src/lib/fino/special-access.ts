import type { AccessContext } from "@/lib/auth/permissions";
import { canonicalHrIdKey } from "@/lib/hr-id";

type Viewer = Pick<AccessContext, "source" | "hrId" | "loginId" | "role" | "seatView" | "testPersona">;
export type SpecialAccountRow = {
  login_id: string;
  hr_id: string | null;
  role: string;
  is_active: boolean;
  is_test_persona?: boolean | null;
};

/**
 * Whose special edition this is, or null when it is off. The repository is public, so the person is named only in the
 * server's own settings, never in code, a test or a document. Both settings are needed: the switch alone turns on
 * nobody's, and the id alone turns on nothing. Only a plain id is taken, because the account is looked up by it.
 */
export function specialTarget(settings: { edition?: string; hrId?: string }): string | null {
  if (settings.edition !== "true") return null;
  const key = canonicalHrIdKey(settings.hrId);
  return key && /^[a-z0-9-]+$/.test(key) ? key : null;
}

export function specialCandidate(target: string | null, viewer: Viewer): boolean {
  return Boolean(target) && viewer.source === "session" && !viewer.seatView && !viewer.testPersona &&
    Boolean(viewer.loginId) && canonicalHrIdKey(viewer.hrId) === target &&
    viewer.role !== "Super Admin" && viewer.role !== "CEO";
}

/** No display name, client-supplied identity, mirrored seat, or ambiguous mapping can qualify. */
export function specialAllowed(target: string | null, viewer: Viewer, rows: readonly SpecialAccountRow[]): boolean {
  if (!specialCandidate(target, viewer) || rows.length !== 1) return false;
  const row = rows[0];
  return row.is_active === true && row.is_test_persona === false && row.role === viewer.role &&
    canonicalHrIdKey(row.hr_id) === target && row.login_id === viewer.loginId;
}
