import { createHash, timingSafeEqual } from "node:crypto";

import { hasDepartedEmployment } from "@/lib/auth/session-lifecycle";
import {
  employeeExitDay,
  isActiveDirectoryEmployee,
  isActiveLifecycleStatus,
  type DirectoryMembershipFields,
} from "@/lib/employees/employee-directory";
import { todayInCairo } from "@/lib/date-only";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { toApiError } from "@/lib/http/api-errors";
import { logCronUnauthorized, logError, logWarning } from "@/lib/observability/log";
import { assertShareLinkRate, shareLinkRateRefusal } from "@/lib/share-links/token-hash";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * The AEGIS staff feed — `GET /api/integrations/aegis/staff`.
 *
 * AEGIS is Sato Pharma's quality management system: its own code, database, sign-in and hosting. It
 * pulls this list once a night and turns the differences into joiner, mover and leaver events that
 * assign SOP training (EDA's inspection found HR did not tell pharmacovigilance about staff changes).
 * The link is ONE-WAY: Phoenix publishes, AEGIS reads, and nothing comes back through it. (What Phoenix
 * reads from AEGIS is another link, with its own token: src/lib/aegis/.)
 *
 *  - MINIMAL BY DESIGN (data protection). Each person carries exactly nine fields — `AegisStaffMember`
 *    below — and the database read itself selects no salary, phone, national id or address column.
 *  - WHO IS IN:
 *      1. every ACTIVE employee, by the directory's own rule (`isActiveDirectoryEmployee`, fed the
 *         fields and defaults the CNS Line feed and the name roster feed it): `active` or `on_leave`,
 *         shown on the organogram, and a real person — never a vacancy, placeholder or system account;
 *      2. someone SERVING A NOTICE PERIOD (a departed status whose exit day has not passed) is still
 *         at work, so they are `active` and carry their `leavingDate` ahead of time — the cut is the
 *         resignation date, never the submission date (owner, 2026-10-23);
 *      3. every LEAVER (`resigned`, `terminated`, `not_renewed`) whose exit day falls within the last
 *         12 months, as `left`. The exit day is `employeeExitDay`: the later of the last working date
 *         and the resignation date. A departed row with NEITHER date has no day to compare and is left
 *         out, as is `inactive` and `declined_offer` (never a confirmed departure / never started).
 *  - HR IDS ARE MIXED CASE. Nothing here filters by HR id; `managerHrId` is matched through
 *    `canonicalHrIdKey` and printed as the manager's OWN stored HR id, so a `manager_hr_id` typed in
 *    another case still names the right person.
 *  - ITS OWN TOKEN, `AEGIS_STAFF_FEED_TOKEN`. The SHA-256 of the bearer is compared in constant time
 *    with the SHA-256 of the token. Unset, missing or wrong all answer the same bare 401. Every call
 *    is metered per address and per presented token BEFORE the comparison (the share-link limiter),
 *    so a 429 says nothing about whether a token is real.
 */

export const AEGIS_STAFF_FEED_JOB = "integrations/aegis/staff";

/** How far back a leaver is still published. */
export const AEGIS_LEAVER_WINDOW_MONTHS = 12;

/** Far above one nightly pull, low enough that guessing a token is hopeless. */
export const AEGIS_STAFF_FEED_RATE = { addressLimit: 60, linkLimit: 60, scope: "aegis_staff_feed" } as const;

/** The nine fields AEGIS receives for each person — and nothing else. */
export type AegisStaffMember = {
  hrId: string;
  fullName: string | null;
  workEmail: string | null;
  jobTitle: string | null;
  department: string | null;
  managerHrId: string | null;
  status: "active" | "left";
  joiningDate: string | null;
  leavingDate: string | null;
};

export const AEGIS_STAFF_MEMBER_FIELDS = [
  "hrId",
  "fullName",
  "workEmail",
  "jobTitle",
  "department",
  "managerHrId",
  "status",
  "joiningDate",
  "leavingDate",
] as const satisfies ReadonlyArray<keyof AegisStaffMember>;

export type AegisStaffFeedBody = {
  generatedAt: string;
  employees: AegisStaffMember[];
};

/** One `employees` row as the feed reads it. The select below is the whole of what is read. */
export type AegisStaffRow = {
  hr_id: string;
  full_name: string | null;
  work_email?: string | null;
  job_title?: string | null;
  employment_status?: string | null;
  payroll_eligible?: boolean | null;
  organogram_visible?: boolean | null;
  manager_hr_id?: string | null;
  department_id?: number | null;
  position_id?: number | null;
  line_id?: number | null;
  hire_date?: string | null;
  resignation_date?: string | null;
  last_working_date?: string | null;
  departments?: { name?: string | null } | Array<{ name?: string | null }> | null;
  positions?: { title?: string | null } | Array<{ title?: string | null }> | null;
  lines?: { name?: string | null } | Array<{ name?: string | null }> | null;
};

const STAFF_SELECT = [
  "hr_id,full_name,work_email,job_title,employment_status,payroll_eligible,organogram_visible,manager_hr_id,department_id,position_id,line_id,hire_date,resignation_date,last_working_date",
  "departments!employees_department_id_fkey(name)",
  "positions!employees_position_id_fkey(title)",
  "lines!employees_line_id_fkey(name)",
].join(",");

/** PostgREST hands back a to-one embed as an object or a one-element array. */
function embedded<T extends object>(embed: T | T[] | null | undefined): T | null {
  const one = Array.isArray(embed) ? embed[0] : embed;
  return one && typeof one === "object" ? one : null;
}

function text(value: string | null | undefined): string | null {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed : null;
}

function dayOf(value: string | null | undefined): string | null {
  const day = String(value ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** The directory's membership fields for a row, with the roster's own defaults for a NULL flag. */
function membershipFields(row: AegisStaffRow, override?: Partial<DirectoryMembershipFields>): DirectoryMembershipFields {
  const active = isActiveLifecycleStatus(row.employment_status);
  return {
    hrId: row.hr_id,
    fullName: row.full_name ?? "",
    jobTitle: row.job_title ?? null,
    employmentStatus: row.employment_status ?? null,
    organogramVisible: row.organogram_visible ?? active,
    payrollEligible: row.payroll_eligible ?? active,
    positionTitle: row.position_id ? text(embedded(row.positions)?.title) : null,
    lineName: row.line_id ? text(embedded(row.lines)?.name) : null,
    ...override,
  };
}

/** Active by the directory's own rule. */
export function isActiveStaffRow(row: AegisStaffRow): boolean {
  return isActiveDirectoryEmployee(membershipFields(row));
}

/**
 * A departed row that is a real person — judged by the same directory rule with the lifecycle
 * fields set to "still here", so a vacancy, a placeholder or a system account never counts.
 */
function isRealDepartedPerson(row: AegisStaffRow): boolean {
  if (!hasDepartedEmployment(row.employment_status)) return false;
  return isActiveDirectoryEmployee(membershipFields(row, { employmentStatus: "active", organogramVisible: true }));
}

/** The first day still inside the leaver window: the same calendar day 12 months back (29 Feb → 28 Feb). */
export function aegisLeaverCutoff(today: string): string {
  const [year, month, day] = today.split("-").map(Number);
  const back = new Date(Date.UTC(year, month - 1 - AEGIS_LEAVER_WINDOW_MONTHS, 1));
  const lastDay = new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth() + 1, 0)).getUTCDate();
  back.setUTCDate(Math.min(day, lastDay));
  return back.toISOString().slice(0, 10);
}

/** Every person AEGIS receives, sorted by HR id. `today` is a Cairo calendar day, `YYYY-MM-DD`. */
export function aegisStaffMembers(rows: readonly AegisStaffRow[], today: string): AegisStaffMember[] {
  const cutoff = aegisLeaverCutoff(today);
  const storedHrIdByKey = new Map<string, string>();
  for (const row of rows) {
    const key = canonicalHrIdKey(row.hr_id);
    if (key && !storedHrIdByKey.has(key)) storedHrIdByKey.set(key, row.hr_id.trim());
  }

  const members: AegisStaffMember[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const key = canonicalHrIdKey(row.hr_id);
    if (!key || seen.has(key)) continue;

    let status: AegisStaffMember["status"];
    let leavingDate: string | null = null;
    if (isActiveStaffRow(row)) {
      status = "active";
    } else if (isRealDepartedPerson(row)) {
      const exit = employeeExitDay({
        lastWorkingDate: dayOf(row.last_working_date),
        resignationDate: dayOf(row.resignation_date),
      });
      if (!exit || exit < cutoff) continue;
      status = exit >= today ? "active" : "left";
      leavingDate = exit;
    } else {
      continue;
    }

    seen.add(key);
    const managerKey = canonicalHrIdKey(row.manager_hr_id);
    members.push({
      hrId: row.hr_id.trim(),
      fullName: text(row.full_name),
      workEmail: text(row.work_email),
      jobTitle: text(row.job_title),
      department: row.department_id ? text(embedded(row.departments)?.name) : null,
      managerHrId: managerKey ? storedHrIdByKey.get(managerKey) ?? text(row.manager_hr_id) : null,
      status,
      joiningDate: dayOf(row.hire_date),
      leavingDate,
    });
  }
  return members.sort((a, b) => a.hrId.localeCompare(b.hrId, "en"));
}

/** Reads every employee with the service-role client, narrowly. Throws rather than answer short. */
export async function loadAegisStaffRows(): Promise<AegisStaffRow[]> {
  const admin = getSupabaseAdmin();
  return fetchAllRows<AegisStaffRow>(() => admin.from("employees").select(STAFF_SELECT), "hr_id");
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** The SHA-256 of the presented bearer against the SHA-256 of the configured token, in constant time. */
export function aegisTokenMatches(presented: string, configured: string | undefined): boolean {
  const expected = configured?.trim();
  if (!expected || !presented) return false;
  return timingSafeEqual(sha256(presented), sha256(expected));
}

function bearerOf(request: Request): string {
  const authorization = request.headers.get("authorization") ?? "";
  return authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length).trim() : "";
}

export type AegisStaffFeedDeps = {
  token: string | undefined;
  loadRows?: () => Promise<AegisStaffRow[]>;
  meter?: (request: Request, presented: string) => Promise<void>;
  now?: () => Date;
};

const NO_STORE = { "Cache-Control": "no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow, noarchive" } as const;

export const AEGIS_STAFF_FEED_FAILED = "The staff feed could not be read. Please try again later.";

function meterFeed(request: Request, presented: string): Promise<void> {
  return assertShareLinkRate(request, presented, AEGIS_STAFF_FEED_RATE);
}

/** What differs between the feeds AEGIS pulls: its name in the logs, the sentence a failure answers, and what it reads. */
export type AegisFeed = { event: string; failed: string; job: string; name: string; read: (now: Date) => Promise<unknown> };

/**
 * One feed's whole answer: metered, then the token, then the read. Every feed AEGIS pulls goes through here, so none of them
 * can be opened with a rule of its own.
 */
export async function answerAegisFeed(request: Request, deps: Pick<AegisStaffFeedDeps, "meter" | "now" | "token">, feed: AegisFeed): Promise<Response> {
  const presented = bearerOf(request);
  try {
    await (deps.meter ?? meterFeed)(request, presented);
  } catch (error) {
    return shareLinkRateRefusal(error, "json");
  }

  if (!deps.token?.trim()) {
    logWarning(`${feed.name} called while AEGIS_STAFF_FEED_TOKEN is unset`, {
      labels: { event: `${feed.event}_not_configured`, job: feed.job },
    });
    return new Response(null, { status: 401, headers: { ...NO_STORE, "WWW-Authenticate": "Bearer" } });
  }
  if (!aegisTokenMatches(presented, deps.token)) {
    logCronUnauthorized(feed.job, request);
    return new Response(null, { status: 401, headers: { ...NO_STORE, "WWW-Authenticate": "Bearer" } });
  }

  try {
    return Response.json(await feed.read((deps.now ?? (() => new Date()))()), { headers: NO_STORE });
  } catch (error) {
    logError(`${feed.name} failed — AEGIS keeps its last list`, {
      labels: { event: `${feed.event}_failed`, job: feed.job },
      error,
    });
    // toApiError redacts and classifies; the caller only ever gets the fixed sentence, never the cause.
    const apiError = toApiError(error, feed.failed);
    const status = apiError.status === 503 ? 503 : 500;
    return Response.json({ error: `${feed.event}_failed`, message: feed.failed }, { status, headers: NO_STORE });
  }
}

/** The whole route, with its token, limiter and read passed in so the test can drive every answer. */
export async function handleAegisStaffFeedRequest(request: Request, deps: AegisStaffFeedDeps): Promise<Response> {
  return answerAegisFeed(request, deps, {
    event: "aegis_staff_feed",
    failed: AEGIS_STAFF_FEED_FAILED,
    job: AEGIS_STAFF_FEED_JOB,
    name: "AEGIS staff feed",
    read: async (now): Promise<AegisStaffFeedBody> => ({
      generatedAt: now.toISOString(),
      employees: aegisStaffMembers(await (deps.loadRows ?? loadAegisStaffRows)(), todayInCairo(now)),
    }),
  });
}
