/**
 * Fino on or off for one medical rep (owner, 28 Dec 2026: "make in the admin page an option of a toggle per rep to be
 * able to turn off fino for a rep and back turn it on anytime"). The Super Admin presses it on /admin/fino-questions.
 *
 * He is on until somebody switches him off. The one place that asks is `answerAsFino`, which every door under /api/fino
 * goes through, so a rep who is off has no Fino on any page, and neither does the owner looking at that rep's seat.
 */
import { writeAuditLog } from "@/lib/admin/audit";
import type { AccessContext } from "@/lib/auth/permissions";
import { getEmployeeDirectoryRows, isActiveDirectoryEmployee, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey, hrIdForStorage } from "@/lib/hr-id";
import { ApiError } from "@/lib/http/api-errors";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FinoRep } from "./asked-shape.ts";

/** The reps the page lists, and the only people he can be switched off for. */
export const repsOf = (rows: EmployeeDirectoryRow[]) =>
  rows.filter((row) => /medical rep/i.test(row.jobTitle ?? "") && isActiveDirectoryEmployee(row)).sort((a, b) => a.displayName.localeCompare(b.displayName));

const idOf = (row: EmployeeDirectoryRow) => hrIdForStorage(row.hrId) ?? row.hrId;

/** A failed read throws: he is a guest on every page, so no answer means no Fino, never one that was switched off. */
export async function finoIsSwitchedOff(access: Pick<AccessContext, "hrId" | "role">): Promise<boolean> {
  const hrId = hrIdForStorage(access.hrId);
  if (access.role !== "Medical Rep" || !hrId) return false;
  const { data, error } = await getSupabaseAdmin().from("fino_people").select("off_since").eq("hr_id", hrId).maybeSingle();
  if (error) throw error;
  return Boolean((data as { off_since?: string | null } | null)?.off_since);
}

/** Every active rep, and whether he is on for each. The caller has checked that this is the Super Admin. */
export async function loadFinoReps(): Promise<FinoRep[]> {
  const [people, { data, error }] = await Promise.all([
    getEmployeeDirectoryRows({ includeInactive: true }),
    getSupabaseAdmin().from("fino_people").select("hr_id").not("off_since", "is", null),
  ]);
  if (error) throw error;
  const off = new Set(((data ?? []) as Array<{ hr_id: string }>).map((row) => canonicalHrIdKey(row.hr_id)));
  return repsOf(people).map((row) => ({ area: row.areaName ?? null, hrId: idOf(row), name: row.displayName, on: !off.has(canonicalHrIdKey(row.hrId)) }));
}

/** The caller has checked that this is the Super Admin. */
export async function switchFino(access: AccessContext, input: { hrId?: unknown; on?: unknown }): Promise<{ on: boolean }> {
  const wanted = typeof input.hrId === "string" ? canonicalHrIdKey(input.hrId) : null;
  if (!wanted || typeof input.on !== "boolean") throw new ApiError(400, "invalid_request", "Choose a rep, and on or off.");
  const on = input.on;
  const rep = repsOf(await getEmployeeDirectoryRows({ includeInactive: true })).find((row) => canonicalHrIdKey(row.hrId) === wanted);
  if (!rep) throw new ApiError(404, "not_a_rep", "This person is not an active medical rep.");
  const now = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from("fino_people")
    .upsert({ hr_id: idOf(rep), off_by: on ? null : hrIdForStorage(access.hrId), off_since: on ? null : now, updated_at: now }, { onConflict: "hr_id" });
  if (error) throw error;
  await writeAuditLog({
    actorLoginId: access.loginId ?? null,
    entityId: idOf(rep),
    entityType: "fino_switch",
    newValues: { on },
    summary: `Fino was turned ${on ? "on" : "off"} for ${rep.displayName}.`,
  });
  return { on };
}
