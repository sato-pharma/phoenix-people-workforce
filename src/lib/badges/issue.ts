// Issues an Open Badges 3.0 credential when an employee earns one (see open-badges.ts). Never throws: a
// badge must never fail the save that earned it. Without the owner's signing key nothing is issued.

import { randomUUID } from "node:crypto";

import { systemDeployment } from "@/config/system-settings";
import { hrIdForStorage } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { badgeSigningKey, buildCredential, signCredential, type BadgeAchievementId } from "./open-badges";

/**
 * What earned a badge: a field coaching report, a training pass HR recorded (employee_training_passes.id),
 * one signed PV training sheet (its serial and page, e.g. "01/2026#p2"), or a project the Super Admin
 * awarded (employee_project_awards.id).
 */
export type BadgeSourceType = "field_coaching_report" | "training_pass" | "project_award" | "pv_training_sheet";

export type IssueBadgeInput = {
  achievement: BadgeAchievementId;
  hrId: string;
  sourceType: BadgeSourceType;
  sourceId: string;
  /** Shown on the badge, e.g. "Field coaching, 12 Dec 2026". */
  title: string;
};

export type IssueBadgeOutcome = "issued" | "already" | "no_key" | "no_employee" | "failed";

export async function issueBadge(input: IssueBadgeInput, now: Date = new Date()): Promise<IssueBadgeOutcome> {
  const key = badgeSigningKey();
  if (!key) return "no_key";
  const hrId = hrIdForStorage(input.hrId);
  if (!hrId) return "no_employee";
  try {
    const supabase = getSupabaseAdmin();
    const { data: employee, error: employeeError } = await supabase
      .from("employees")
      .select("full_name, work_email")
      .eq("hr_id", hrId)
      .maybeSingle<{ full_name: string | null; work_email: string | null }>();
    if (employeeError) throw employeeError;
    if (!employee?.full_name) return "no_employee";

    const id = randomUUID();
    const credential = buildCredential(
      { achievement: input.achievement, detail: input.title, id, issuedAt: now, recipientEmail: employee.work_email, recipientName: employee.full_name },
      systemDeployment.productionUrl,
    );
    const jwt = signCredential(credential, key);
    const { error } = await supabase.from("employee_open_badges").insert({
      achievement: input.achievement,
      credential,
      hr_id: hrId,
      id,
      issued_at: now.toISOString(),
      jwt,
      key_id: key.publicJwk.kid,
      source_id: input.sourceId,
      source_type: input.sourceType,
      title: input.title,
    });
    // The unique (achievement, source, employee) makes a repeated event a no-op, never a second badge.
    if (error?.code === "23505") return "already";
    if (error) throw error;
    return "issued";
  } catch (error) {
    logError("An Open Badge could not be issued", { error, labels: { achievement: input.achievement, event: "open_badge_issue_failed" } });
    return "failed";
  }
}

export type PublicBadge = {
  id: string;
  achievement: BadgeAchievementId;
  title: string;
  issuedAt: string;
  recipientName: string;
  jwt: string;
  keyId: string;
  revokedAt: string | null;
};

/** One badge for its public page. Only what the badge itself already shows — never the HR id. */
export async function loadPublicBadge(id: string): Promise<PublicBadge | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("employee_open_badges")
    .select("id, achievement, title, issued_at, credential, jwt, key_id, revoked_at")
    .eq("id", id)
    .maybeSingle<{ id: string; achievement: BadgeAchievementId; title: string; issued_at: string; credential: { credentialSubject?: { name?: string } }; jwt: string; key_id: string; revoked_at: string | null }>();
  if (error || !data) return null;
  return {
    achievement: data.achievement,
    id: data.id,
    issuedAt: data.issued_at,
    jwt: data.jwt,
    keyId: data.key_id,
    recipientName: data.credential?.credentialSubject?.name ?? "",
    revokedAt: data.revoked_at,
    title: data.title,
  };
}
