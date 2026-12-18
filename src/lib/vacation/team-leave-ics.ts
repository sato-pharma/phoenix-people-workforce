// THE TEAM'S APPROVED LEAVE IN THE MANAGER'S OWN CALENDAR — an .ics subscription feed (owner, 15 Dec 2026,
// free integration #3).
//
// A manager subscribes once, from Outlook, Google Calendar or the phone, and the approved leave of every
// active person under them (direct and indirect, the org tree's own walk: `resolveTeamScope`) appears as
// all-day events and refreshes on its own.
//
// NEVER THE LEAVE TYPE. The feed leaves Phoenix for another company's calendar, and a sick day is the
// person's own business — the rule `who-else-is-off.ts` follows on screen. Name, dates and half day:
// nothing else, and the select below does not even read `vacation_type`. Only APPROVED leave: a request
// still waiting is not a fact to plan around in someone's calendar.
//
// The token pattern is the interview feed's (src/lib/recruitment/interview-calendar-ics.ts), with its
// own table so one shared link never exposes the other feed:
//   - an unknown token, or a holder who has left or lost their login, gets a valid EMPTY calendar, so a
//     stale subscription goes quiet instead of breaking, and says nothing about whether the token existed;
//   - a read that FAILS throws TeamLeaveFeedUnavailableError and the route answers 503, so the calendar
//     app keeps its copy instead of wiping every leave on a database blip.

import { randomBytes } from "node:crypto";

import { resolveTeamScope } from "@/lib/crm/manager-scope";
import { getEmployeeDirectoryRows } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey, hrIdForStorage, hrIdLookupKeys } from "@/lib/hr-id";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { isCalendarFeedHolderActive } from "@/lib/recruitment/interview-calendar-ics";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { vacationDayPartLabel } from "@/lib/vacation/calculations";

const TOKENS = "vacation_team_leave_ics_feed_tokens";
const LEAVE = "v2_vacation_requests";
const CHUNK = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const FEED_HOST = "phoenix-hr.satopharma.com";

/** The route path (no origin) a calendar app subscribes to. */
export function teamLeaveFeedPath(token: string): string {
  return `/api/vacation/team-leave-calendar/ics/${encodeURIComponent(token)}`;
}

export class TeamLeaveFeedUnavailableError extends Error {
  constructor(what: string) {
    super(`The team leave calendar feed could not read ${what}.`);
    this.name = "TeamLeaveFeedUnavailableError";
  }
}

/** The signed-in person's own feed token, made once and kept: the link they saved keeps working. */
export async function getOrCreateMyTeamLeaveFeedToken(viewerHrId: string | null | undefined): Promise<string> {
  const hrId = hrIdForStorage(viewerHrId ?? null);
  if (!hrId) throw new Error("Your sign-in is not linked to an employee record, so there is no team to show.");
  const db = getSupabaseAdmin();
  const existing = await db.from(TOKENS).select("token").eq("hr_id", hrId).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data?.token) return existing.data.token as string;
  const token = randomBytes(32).toString("base64url");
  const inserted = await db.from(TOKENS).insert({ hr_id: hrId, token }).select("token").single();
  if (inserted.error) {
    // Two loads racing: the other insert won, so read the token it wrote rather than failing.
    const again = await db.from(TOKENS).select("token").eq("hr_id", hrId).maybeSingle();
    if (again.data?.token) return again.data.token as string;
    throw inserted.error;
  }
  return inserted.data.token as string;
}

export type TeamLeaveEvent = {
  id: string;
  name: string;
  /** Inclusive calendar days, YYYY-MM-DD. */
  startDate: string;
  endDate: string;
  /** "Full day", or the half the person is off. */
  dayPartLabel: string;
};

/** RFC 5545 text escaping: backslash, comma, semicolon, newline. */
function esc(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

/** Fold at 75 octets, never inside a UTF-8 character (Arabic names are two bytes a letter). */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > (parts.length === 0 ? 75 : 74)) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

function icsDate(isoDay: string): string {
  return isoDay.slice(0, 10).replace(/-/g, "");
}

/** The day after an inclusive end date: an all-day DTEND is exclusive (RFC 5545 §3.6.1). */
function dayAfter(isoDay: string): string {
  const next = new Date(Date.parse(`${isoDay.slice(0, 10)}T00:00:00Z`) + DAY_MS);
  return next.toISOString().slice(0, 10);
}

/** Pure: the .ics text for a list of approved leave. */
export function renderTeamLeaveFeed(events: readonly TeamLeaveEvent[], now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Phoenix Workforce//Team Leave//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Phoenix team leave",
    "X-WR-TIMEZONE:Africa/Cairo",
    "X-PUBLISHED-TTL:PT1H",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
  ];
  for (const event of events) {
    const half = event.dayPartLabel && event.dayPartLabel !== "Full day" ? ` (${event.dayPartLabel})` : "";
    lines.push(
      "BEGIN:VEVENT",
      `UID:team-leave-${event.id}@${FEED_HOST}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(event.startDate)}`,
      `DTEND;VALUE=DATE:${icsDate(dayAfter(event.endDate))}`,
      `SUMMARY:${esc(`${event.name}: on leave${half}`)}`,
      // Free, not busy: a teammate's leave must not block the manager's own diary.
      "TRANSP:TRANSPARENT",
      "STATUS:CONFIRMED",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

async function hrIdForToken(token: string): Promise<string | null> {
  if (!token || token.length < 32 || token.length > 128) return null;
  let lookup;
  try {
    lookup = await getSupabaseAdmin().from(TOKENS).select("hr_id").eq("token", token).maybeSingle();
  } catch {
    throw new TeamLeaveFeedUnavailableError("the token");
  }
  if (lookup.error) throw new TeamLeaveFeedUnavailableError("the token");
  const hrId = lookup.data?.hr_id;
  return typeof hrId === "string" && hrId.trim() ? hrId : null;
}

async function holderIsActive(hrId: string, now: Date): Promise<boolean> {
  const pattern = hrId.trim().replace(/[\\%_]/g, (char) => `\\${char}`);
  if (!pattern) return false;
  let facts;
  try {
    const db = getSupabaseAdmin();
    facts = await Promise.all([
      db.from("app_auth_users").select("login_id").ilike("hr_id", pattern).eq("is_active", true).limit(1),
      db.from("employees").select("employment_status, last_working_date").ilike("hr_id", pattern).limit(1).maybeSingle(),
    ]);
  } catch {
    throw new TeamLeaveFeedUnavailableError("its holder");
  }
  const [login, employee] = facts;
  if (login.error || employee.error) throw new TeamLeaveFeedUnavailableError("its holder");
  const row = employee.data as { employment_status?: string | null; last_working_date?: string | null } | null;
  return isCalendarFeedHolderActive({
    employmentStatus: row?.employment_status ?? null,
    hasActiveLogin: (login.data ?? []).length > 0,
    lastWorkingDate: row?.last_working_date ?? null,
    todayCairo: currentCairoDateOnlyIso(now),
  });
}

async function readTeamLeave(managerHrId: string, now: Date): Promise<TeamLeaveEvent[]> {
  let employees;
  try {
    employees = await getEmployeeDirectoryRows({ includeInactive: true });
  } catch {
    throw new TeamLeaveFeedUnavailableError("the team");
  }
  const scope = resolveTeamScope({ employees, label: "team leave", viewerHrId: managerHrId });
  if (scope.kind !== "agents") return [];

  const nameByKey = new Map<string, string>();
  for (const row of employees) {
    const key = canonicalHrIdKey(row.hrId);
    if (key) nameByKey.set(key, (row.displayName || row.fullName || row.hrId).trim());
  }
  const wanted = [...new Set(scope.agentHrIds.flatMap((hrId) => hrIdLookupKeys(hrId)))];
  const from = new Date(now.getTime() - 30 * DAY_MS).toISOString().slice(0, 10);
  const to = new Date(now.getTime() + 180 * DAY_MS).toISOString().slice(0, 10);

  const events: TeamLeaveEvent[] = [];
  for (let at = 0; at < wanted.length; at += CHUNK) {
    const { data, error } = await getSupabaseAdmin()
      .from(LEAVE)
      // Named columns, and no `vacation_type`: see the header.
      .select("id, employee_hr_id, start_date, end_date, day_part")
      .eq("status", "approved")
      .lte("start_date", to)
      .gte("end_date", from)
      .in("employee_hr_id", wanted.slice(at, at + CHUNK));
    if (error) throw new TeamLeaveFeedUnavailableError("the leave");
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const start = String(row.start_date ?? "").slice(0, 10);
      const end = String(row.end_date ?? "").slice(0, 10) || start;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) continue;
      const hrId = String(row.employee_hr_id ?? "");
      events.push({
        dayPartLabel: vacationDayPartLabel(row.day_part as string | null),
        endDate: end < start ? start : end,
        id: String(row.id),
        name: nameByKey.get(canonicalHrIdKey(hrId) ?? "") ?? hrId,
        startDate: start,
      });
    }
  }
  return events.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
}

/** The .ics text for a feed token: the holder's team's approved leave, 30 days back to 180 days on. */
export async function buildTeamLeaveFeedForToken(token: string, now: Date = new Date()): Promise<string> {
  const hrId = await hrIdForToken(token);
  const servable = hrId ? await holderIsActive(hrId, now) : false;
  const events = hrId && servable ? await readTeamLeave(hrId, now) : [];
  return renderTeamLeaveFeed(events, now);
}
