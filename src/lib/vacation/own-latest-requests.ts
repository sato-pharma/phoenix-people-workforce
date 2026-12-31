/**
 * The person's OWN latest leave requests, newest first, for a small screen that shows what they asked for
 * and where it stands (the Telegram Mini App, 24 Dec 2026). The full report enriches every request ever
 * filed; this reads five rows by the person's own HR ID and nothing about anybody else.
 *
 * Throws on a failed read: "could not be read" and "you have asked for nothing" are different sentences.
 */
import { ownAndEarlierRecordHrIds } from "@/lib/employees/continuous-service";
import { hrIdForStorage } from "@/lib/hr-id";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { normalizeVacationRequestStatus, vacationRequestStatusLabel, vacationTypeLabel } from "@/lib/vacation/calculations";
import type { VacationRequestStatus } from "@/lib/vacation/types";

export type OwnLatestLeaveRequest = {
  createdAt: string;
  durationDays: number;
  endDate: string;
  id: string;
  requestCode: string;
  startDate: string;
  status: VacationRequestStatus;
  statusLabel: string;
  typeLabel: string;
};

export async function getOwnLatestLeaveRequests(employeeHrId: string, limit = 5): Promise<OwnLatestLeaveRequest[]> {
  // Leave is stored under the canonical upper-case HR ID, and a re-hired person's earlier record is theirs too.
  const hrIds = ownAndEarlierRecordHrIds(hrIdForStorage(employeeHrId));
  if (hrIds.length === 0) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("v2_vacation_requests")
    .select("id,request_code,vacation_type,start_date,end_date,duration_days,status,created_at")
    .in("employee_hr_id", hrIds)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    createdAt: String(row.created_at ?? ""),
    durationDays: Number(row.duration_days ?? 0),
    endDate: String(row.end_date ?? ""),
    id: String(row.id ?? ""),
    requestCode: String(row.request_code ?? ""),
    startDate: String(row.start_date ?? ""),
    status: normalizeVacationRequestStatus(row.status),
    statusLabel: vacationRequestStatusLabel(row.status),
    typeLabel: vacationTypeLabel(String(row.vacation_type ?? "")),
  }));
}

export type OwnLeaveRequestStep = {
  approverHrId: string | null;
  decidedAt: string | null;
  order: number;
  status: string;
  stepKey: string;
};

/**
 * Who a request of the person's OWN waits for, step by step. Sick leave has no ordered steps, so an empty list means
 * "no steps", and a failed read throws. A request that is not theirs answers as one that does not exist.
 */
export async function getOwnLeaveRequestSteps(employeeHrId: string, requestId: string): Promise<OwnLeaveRequestStep[]> {
  const hrIds = ownAndEarlierRecordHrIds(hrIdForStorage(employeeHrId));
  if (hrIds.length === 0) return [];
  const db = getSupabaseAdmin();
  const own = await db.from("v2_vacation_requests").select("id").eq("id", requestId).in("employee_hr_id", hrIds).maybeSingle();
  if (own.error) throw own.error;
  if (!own.data) return [];
  const { data, error } = await db
    .from("v2_vacation_approval_steps")
    .select("step_order,step_key,status,approver_hr_id,decided_at")
    .eq("request_id", requestId)
    .order("step_order", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    approverHrId: row.approver_hr_id ? String(row.approver_hr_id) : null,
    decidedAt: row.decided_at ? String(row.decided_at) : null,
    order: Number(row.step_order ?? 0),
    status: String(row.status ?? ""),
    stepKey: String(row.step_key ?? ""),
  }));
}
