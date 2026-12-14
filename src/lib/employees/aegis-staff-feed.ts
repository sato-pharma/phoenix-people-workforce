import { sharedIdentityGroups } from "@/lib/auth/identity-aliases";
import { employeeExitDay } from "@/lib/employees/employee-directory";
import { canonicalHrIdForDisplay, canonicalHrIdKey } from "@/lib/hr-id";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logCronUnauthorized, logError } from "@/lib/observability/log";
import { assertApiRateLimit, isApiRateLimitError } from "@/lib/security/api-rate-limit";
import { secretMatches } from "@/lib/security/constant-time";
import { hashShareToken } from "@/lib/share-links/token-hash";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { rememberRequestJob } from "@/lib/supabase/request-actor";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { classifyEmployeeNode } from "@/lib/workforce-classification";

const JOB = "integrations/aegis/staff";
const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
type Named = { name: string | null };
type Titled = { title: string | null };
export type AegisStaffSourceRow = {
  hr_id: string; full_name: string | null; work_email: string | null;
  job_title: string | null; employment_status: string | null; manager_hr_id: string | null;
  hire_date: string | null; last_working_date: string | null; resignation_date: string | null;
  departments?: Named | Named[] | null; lines?: Named | Named[] | null;
  positions?: Titled | Titled[] | null;
};
export type AegisStaffRow = {
  hrId: string; name: string; workEmail: string | null; jobTitle: string | null;
  department: string | null; managerHrId: string | null; status: string | null;
  joiningDate: string | null; leavingDate: string | null;
};
const SELECT = "hr_id,full_name,work_email,job_title,employment_status,manager_hr_id,hire_date,last_working_date,resignation_date,departments!employees_department_id_fkey(name),lines!employees_line_id_fkey(name),positions!employees_position_id_fkey(title)";
const aliasKeys = new Set([...sharedIdentityGroups.flatMap(group => group.aliasHrIds), "RLS-ADMIN-HR"].map(canonicalHrIdKey));
function one<T>(value: T | T[] | null | undefined): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}
function clean(value: string | null | undefined): string | null { return value?.trim() || null; }

// Fresh, narrowly selected staff read. Do not use the cached directory (which can serve stale data
// and loads bank/payroll/medical data). Use the existing paginated employee-read pattern, with the
// employee directory's classification and exit-day semantics. Never expose source rows directly.
export async function loadAegisStaffRows(): Promise<AegisStaffSourceRow[]> {
  const admin = getSupabaseAdmin();
  return fetchAllRowsKeyset<AegisStaffSourceRow>(() => admin.from("employees").select(SELECT), {
    cursorColumn: "hr_id", cursorOf: row => row.hr_id,
  });
}

export function projectAegisStaff(rows: readonly AegisStaffSourceRow[]): AegisStaffRow[] {
  const staff: AegisStaffRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const key = canonicalHrIdKey(row.hr_id);
    if (aliasKeys.has(key)) continue;
    if (clean(row.full_name)?.toLowerCase() === "phoenix system administrator" &&
        clean(row.job_title)?.toLowerCase() === "system administrator") continue;
    const classification = classifyEmployeeNode({ ...row, lineName: one(row.lines)?.name, positionTitle: one(row.positions)?.title });
    if (classification.node_type !== "active_employee" && classification.node_type !== "historical_record") continue;
    const name = clean(row.full_name);
    const hrId = canonicalHrIdForDisplay(row.hr_id);
    if (!key || !hrId || !name || name.toLowerCase() === key || seen.has(key)) {
      throw new Error("Invalid or duplicate staff identity.");
    }
    seen.add(key);
    staff.push({
      hrId, name, workEmail: clean(row.work_email), jobTitle: clean(row.job_title),
      department: clean(one(row.departments)?.name), managerHrId: canonicalHrIdForDisplay(row.manager_hr_id),
      status: clean(row.employment_status), joiningDate: row.hire_date ?? null,
      leavingDate: employeeExitDay({ lastWorkingDate: row.last_working_date, resignationDate: row.resignation_date }),
    });
  }
  // Empty results are not an instruction to remove all staff. Refuse and preserve last good snapshot.
  if (!staff.length) throw new Error("Empty staff snapshot.");
  return staff.sort((a,b) => a.hrId.localeCompare(b.hrId));
}
type Deps = {
  token: string | undefined;
  loadRows?: () => Promise<AegisStaffSourceRow[]>;
  meter?: () => Promise<unknown>;
  now?: () => Date;
};
function refuse(status: number, error: string, extra: Record<string,string> = {}) {
  return Response.json({ error: clientSafeErrorMessage(undefined, error) }, { status, headers: { ...HEADERS, ...extra } });
}
export async function handleAegisStaffRequest(request: Request, deps: Deps): Promise<Response> {
  const expected = deps.token?.trim();
  if (!expected || expected.length < 32) return refuse(503, "not_configured");
  const header = request.headers.get("authorization") ?? "";
  const actual = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!actual || !secretMatches(hashShareToken(actual), hashShareToken(expected))) {
    logCronUnauthorized(JOB, request);
    return refuse(401, "unauthorized");
  }
  try {
    rememberRequestJob(JOB);
    // Limit is per dedicated integration, not per secret string, so token rotation cannot reset it.
    await (deps.meter ?? (() => assertApiRateLimit({ identifier: "aegis-staff", scope: JOB, limit: 12, windowMs: 60_000 })))();
    const staff = projectAegisStaff(await (deps.loadRows ?? loadAegisStaffRows)());
    return Response.json({ schemaVersion: 1, generatedAt: (deps.now ?? (() => new Date()))().toISOString(), count: staff.length, staff }, { headers: HEADERS });
  } catch (error) {
    if (isApiRateLimitError(error)) return refuse(429, "rate_limited", { "Retry-After": String(error.retryAfterSeconds) });
    // Do not echo a database or row error: the response carries no employee data on failure.
    logError("AEGIS staff feed failed", { labels: { event: "aegis_staff_feed_failed", job: JOB }, error });
    return refuse(500, "staff_feed_unavailable");
  }
}
