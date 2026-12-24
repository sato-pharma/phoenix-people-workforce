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
