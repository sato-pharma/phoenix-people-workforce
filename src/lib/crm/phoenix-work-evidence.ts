/**
 * PHOENIX CRM WORK EVIDENCE — "did this person work this day", regardless of whether his team has
 * been STARTED.
 *
 * ## Why this file exists, and what it must never become
 *
 * `crm_visits_unified` is the read door, and its Phoenix branches are INNER-JOINED to
 * `phoenix_crm_started_team_seats()`: a team's Phoenix rows reach the door only from the Saturday the
 * Super Admin pressed Start on it. That gate is CORRECT and stays — it is the owner's own ruling
 * ("Only when I start it", 2026-10-02), and it exists precisely so that one stray visit can never
 * drop a whole team's iReports360 history (see `phoenix-team-starts.ts`). COUNTING is his decision.
 *
 * But a deduction is not counting. Measured on production 2026-10-12, 7–12 October: 121 real Phoenix
 * CRM visits, logged by 6 Medical Reps across 17 person-days, reached NO deduction reader at all,
 * because their teams have no start — and on every one of those days those reps have 0 iReports360
 * rows, so they read as having done nothing. Five of the six are not covered by the CRM connector's
 * zero-signal guard (they have iReports360 rows elsewhere in the month), which left 14 days and
 * 7,193.54 EGP of exposure. Nothing had been charged yet: October held 1 fingerprint candidate and no
 * daily publication, and the last published month was September. This file is what closes it before
 * a single pound moves.
 *
 * ## The rule, in one line
 *
 * Work evidence is a SUPPRESSOR and nothing else. It can only ever REMOVE a deduction day; it never
 * creates one, never adds to a count, a call rate, a coverage figure or a KPI, and nothing that reads
 * a counted number may import from here. That is what makes it safe beside the started-team rule: a
 * day the door already covers is simply suppressed twice, which is the same answer.
 *
 * ## What counts as evidence, and what does not
 *
 *   - A real Phoenix VISIT (`phoenix_crm_visits`, `is_test = false`) PROVES the day. Deliberately the
 *     base table, not `phoenix_crm_countable_visits`: countability waits on approval for an off-plan
 *     visit, and a rep who drove to a doctor and logged him has worked whether or not his manager has
 *     approved the detour yet. The visit credits everyone named on it — the rep, and the manager,
 *     senior or product manager who stood beside him — because each of them was there.
 *   - SOMEONE NAMED ON ANOTHER MANAGER'S OWN VISIT (`phoenix_crm_manager_visits` and its companions) PROVES
 *     the day for the person named (24 Dec 2026). A manager's own visits live in a table of their own, and the
 *     people he ticks under "Who went with you" were read by nobody: a regional manager named on seven visits a
 *     district manager logged on 14 December had no record anywhere, and a full day was proposed against him.
 *     Only people really ticked on a visit he logged — never the half-day's planned people, because a plan is
 *     never coverage. The manager who logged it is proved by `loadManagerOwnVisitDays`, not here.
 *   - A real DAY ACTIVITY (`phoenix_crm_day_activities`) PROVES the day. All seven kinds are working
 *     time and LEAVE IS NOT AMONG THEM by the owner's own ruling (`phoenix-crm/day-activities.ts`:
 *     "LEAVE IS NOT HERE"), so there is no kind to screen out — an unapproved vacation cannot be
 *     laundered into a worked day through this door. A half-day activity proves the day exactly as the
 *     read door's own branch treats one; it is the same answer a started team already gets.
 *   - A DAY START (`phoenix_crm_day_starts`, the GPS-stamped "I started working" press) is carried but
 *     PROVES NOTHING on its own. Pressing Start and then doing nothing is the case a manager should
 *     look at, which is neither a silent charge nor a silent pardon: it downgrades the day to a review
 *     rather than cancelling it. {@link phoenixWorkEvidenceProvesWorkedDay} is the one place that
 *     decision lives.
 *   - A visit COPIED from iReports360 history (`imported_from_ireports360_at` set) is NOT evidence here.
 *     Those days are the old system's, and the iReports360 door already answers for them; a copied row
 *     would credit a partner the door never named. See
 *     supabase/migrations/20261029212200_phoenix_crm_imports_ireports360_history.sql.
 *
 * ## Keys
 *
 * The loader hands back the hr id AS STORED and never picks a key for you. This repo has three
 * (`canonicalHrIdKey` keeps hyphens, `compactDeductionsHrId` strips them, `normalizeAttendanceHrId`
 * is attendance's own) and silently mismatching them has cost real defects, so each caller indexes
 * the rows with ITS OWN key function through {@link indexPhoenixWorkEvidence}.
 *
 * ## Failure direction
 *
 * This loader THROWS. A swallowed error here means a worked day gets charged, which is the money
 * error, so every deduction caller must let it fail the run — the same fail-closed stance the CRM
 * connector already takes on job titles, base salaries and the holiday calendar. The private
 * calendar's wrapper is the one exception and catches deliberately: its contract is best-effort, and
 * losing coverage there can only ADD a flag, which the connectors' own suppressor then removes.
 */

import { canonicalHrIdKey, hrIdAliasSources, hrIdLookupKeys } from "@/lib/hr-id";
import { isDayActivity, dayActivityLabel } from "@/lib/phoenix-crm/day-activities";
import { loadManagerVisitCompanionDays, type ManagerVisitCompanionDay } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { isMissingRpcError } from "@/lib/supabase/errors";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { quotedInList } from "@/lib/supabase/search-filter";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** `phoenix_crm_visits` — every visit Phoenix CRM holds, started team or not. */
export const PHOENIX_CRM_VISITS_TABLE = "phoenix_crm_visits";

/** `phoenix_crm_day_activities` — a working day that was not a call. */
export const PHOENIX_CRM_DAY_ACTIVITIES_TABLE = "phoenix_crm_day_activities";

/** `phoenix_crm_day_starts` — the GPS-stamped "I started working" press. Evidence, never proof. */
export const PHOENIX_CRM_DAY_STARTS_TABLE = "phoenix_crm_day_starts";

/** Every person-day of the company's visits, counted in the database: `[hr_id, visit_date, visits]` each. */
export const PHOENIX_CRM_VISIT_PERSON_DAYS_RPC = "phx_crm_visit_person_days";

/** One person's Phoenix CRM footprint on one day. */
export type PhoenixWorkEvidenceDay = {
  /** The hr id exactly as Phoenix CRM stored it. Index it with your own key — see the header. */
  hrId: string;
  /** YYYY-MM-DD, the Phoenix visit/activity day (already Cairo). */
  date: string;
  /** Real visits naming this person, in any role. */
  visits: number;
  /** Day-activity labels, de-duplicated, in the order the rep sees them. */
  dayActivities: string[];
  /** "I started working" presses. Carried for the reviewer; proves nothing on its own. */
  dayStarts: number;
  /**
   * Visits ANOTHER manager logged as his own and named this person on. Kept apart from `visits` because no
   * reader may count one as this person's: it says he was there, nothing more. Absent when there are none.
   */
  withManager?: PhoenixManagerVisitEvidence;
};

/** The visits of another manager a person was named on, on one day. */
export type PhoenixManagerVisitEvidence = {
  /** The managers who logged them, each once. */
  loggedByHrIds: string[];
  visitIds: string[];
  visits: number;
};

/** Two folds of one person-day into one: visits added up, managers and visit ids kept once each. */
export function mergeManagerVisitEvidence(
  left: PhoenixManagerVisitEvidence | undefined,
  right: PhoenixManagerVisitEvidence | undefined,
): PhoenixManagerVisitEvidence | undefined {
  if (!left || !right) {
    const only = left ?? right;
    return only ? { loggedByHrIds: [...only.loggedByHrIds], visitIds: [...only.visitIds], visits: only.visits } : undefined;
  }
  return {
    loggedByHrIds: [...new Set([...left.loggedByHrIds, ...right.loggedByHrIds])],
    visitIds: [...new Set([...left.visitIds, ...right.visitIds])],
    visits: left.visits + right.visits,
  };
}

/**
 * Whether this day's evidence PROVES work was done — the one place that line is drawn.
 *
 * A visit, a day activity or a colleague manager's visit he is named on proves it. A day start alone does not:
 * it is a press, not an outcome.
 */
export function phoenixWorkEvidenceProvesWorkedDay(
  day: Pick<PhoenixWorkEvidenceDay, "dayActivities" | "visits" | "withManager">,
): boolean {
  return day.visits > 0 || day.dayActivities.length > 0 || (day.withManager?.visits ?? 0) > 0;
}

/** "Phoenix CRM: 18 visits" / "Phoenix CRM: Training" / "Phoenix CRM: 7 visits with another manager". */
export function describePhoenixWorkEvidence(day: PhoenixWorkEvidenceDay): string {
  const parts: string[] = [];
  if (day.visits > 0) parts.push(day.visits === 1 ? "1 visit" : `${day.visits} visits`);
  const withManager = day.withManager?.visits ?? 0;
  if (withManager > 0) parts.push(withManager === 1 ? "1 visit with another manager" : `${withManager} visits with another manager`);
  for (const label of day.dayActivities) parts.push(label);
  if (parts.length === 0 && day.dayStarts > 0) parts.push("day started, nothing recorded after it");
  return `Phoenix CRM: ${parts.join(" · ")}`;
}

/**
 * Index the loaded rows by `${key}|${date}`, using the CALLER'S own hr-id key function — the reason
 * this is a separate step rather than something the loader decides. A row whose hr id the key
 * function rejects is dropped, exactly as that caller's own gate would drop it.
 */
export function indexPhoenixWorkEvidence(
  days: readonly PhoenixWorkEvidenceDay[],
  keyOf: (hrId: string) => string | null | undefined,
): Map<string, PhoenixWorkEvidenceDay> {
  const indexed = new Map<string, PhoenixWorkEvidenceDay>();
  for (const day of days) {
    const key = keyOf(day.hrId);
    if (!key) continue;
    const mapKey = `${key}|${day.date}`;
    const existing = indexed.get(mapKey);
    // Two stored spellings of one hr id collapse onto one key — add them up rather than letting the
    // second silently replace the first and lose its visits.
    if (!existing) {
      indexed.set(mapKey, { ...day, dayActivities: [...day.dayActivities] });
      continue;
    }
    existing.visits += day.visits;
    existing.dayStarts += day.dayStarts;
    const withManager = mergeManagerVisitEvidence(existing.withManager, day.withManager);
    if (withManager) existing.withManager = withManager;
    for (const label of day.dayActivities) {
      if (!existing.dayActivities.includes(label)) existing.dayActivities.push(label);
    }
  }
  return indexed;
}

/** The set of `${key}|${date}` pairs a deduction must not charge. */
export function phoenixWorkedDayKeySet(
  days: readonly PhoenixWorkEvidenceDay[],
  keyOf: (hrId: string) => string | null | undefined,
): Set<string> {
  const worked = new Set<string>();
  for (const [mapKey, day] of indexPhoenixWorkEvidence(days, keyOf)) {
    if (phoenixWorkEvidenceProvesWorkedDay(day)) worked.add(mapKey);
  }
  return worked;
}

type VisitRow = {
  visit_date: string | null;
  rep_hr_id: string | null;
  manager_hr_id: string | null;
  senior_hr_id: string | null;
  product_manager_hr_id: string | null;
  /** Everyone on the visit (`phoenix_crm_visit_companions`): a chain's second manager above stands in no fixed place. */
  companions?: ReadonlyArray<{ hr_id: string | null }> | null;
  /** The keyset walk's cursor — read only by the loader, never by the fold. */
  id?: unknown;
};

/** The visits that name one person on one day, already counted (`phx_crm_visit_person_days`). */
type VisitPersonDay = { date: string; hrId: string; visits: number };

type ActivityRow = { activity_date: string | null; rep_hr_id: string | null; activity_type: string | null; id?: unknown };

type StartRow = { started_on: string | null; rep_hr_id: string | null; id?: unknown };

function isoDay(value: string | null | undefined): string | null {
  const day = String(value ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function storedHrId(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim();
  return text.length > 0 ? text : null;
}

/**
 * Fold the reads into one row per (hr id as stored, day). Pure, so the whole shape of the
 * evidence — who a visit credits, which kinds prove a day, how a day start is carried — is pinned by
 * a test without a database.
 */
export function foldPhoenixWorkEvidence(input: {
  activities: readonly ActivityRow[];
  /** Everyone named on another manager's own visit, one entry per person-day (`loadManagerVisitCompanionDays`). */
  managerVisitCompanions?: readonly ManagerVisitCompanionDay[];
  starts: readonly StartRow[];
  /** The company's visits as the database counted them; a read hands over these or `visits`, never both. */
  visitDays?: readonly VisitPersonDay[];
  visits: readonly VisitRow[];
}): PhoenixWorkEvidenceDay[] {
  const byKey = new Map<string, PhoenixWorkEvidenceDay>();
  const dayOf = (hrId: string, date: string): PhoenixWorkEvidenceDay => {
    const key = `${hrId}|${date}`;
    const existing = byKey.get(key);
    if (existing) return existing;
    const fresh: PhoenixWorkEvidenceDay = { date, dayActivities: [], dayStarts: 0, hrId, visits: 0 };
    byKey.set(key, fresh);
    return fresh;
  };

  for (const row of input.visits) {
    const date = isoDay(row.visit_date);
    if (!date) continue;
    // Everyone named on the visit was there — the rep, whichever manager, senior or product manager
    // stood beside him, and every companion (since 2026-11-17 a district manager's second manager
    // above is on `phoenix_crm_visit_companions` alone). One visit credits each of them once.
    const participants = new Map<string, string>();
    for (const raw of [row.rep_hr_id, row.manager_hr_id, row.senior_hr_id, row.product_manager_hr_id, ...(row.companions ?? []).map((companion) => companion.hr_id)]) {
      const hrId = storedHrId(raw);
      if (hrId && !participants.has(hrId.toUpperCase())) participants.set(hrId.toUpperCase(), hrId);
    }
    for (const hrId of participants.values()) dayOf(hrId, date).visits += 1;
  }

  for (const row of input.visitDays ?? []) dayOf(row.hrId, row.date).visits += row.visits;

  for (const row of input.activities) {
    const date = isoDay(row.activity_date);
    const hrId = storedHrId(row.rep_hr_id);
    // A kind the vocabulary does not list is dropped rather than read as a worked day: the kind IS
    // the whole record (`parseDayActivityDraft` refuses an unknown one for the same reason), and
    // pardoning a day on a label nobody has classified is the riskier default.
    if (!date || !hrId || !isDayActivity(row.activity_type)) continue;
    const day = dayOf(hrId, date);
    const label = dayActivityLabel(row.activity_type);
    if (!day.dayActivities.includes(label)) day.dayActivities.push(label);
  }

  for (const row of input.starts) {
    const date = isoDay(row.started_on);
    const hrId = storedHrId(row.rep_hr_id);
    if (!date || !hrId) continue;
    dayOf(hrId, date).dayStarts += 1;
  }

  for (const row of input.managerVisitCompanions ?? []) {
    const date = isoDay(row.date);
    const hrId = storedHrId(row.hrId);
    if (!date || !hrId || row.visits <= 0) continue;
    const day = dayOf(hrId, date);
    day.withManager = mergeManagerVisitEvidence(day.withManager, row);
  }

  return [...byKey.values()].sort((left, right) => left.date.localeCompare(right.date) || left.hrId.localeCompare(right.hrId));
}

/** Every column of a visit that names a person. Whoever is in one of them was there. */
const VISIT_PEOPLE_COLUMNS = ["rep_hr_id", "manager_hr_id", "senior_hr_id", "product_manager_hr_id"] as const;

/** Above this many named people the company's own count is the cheaper read, and the filter would crowd the address. */
export const NAMED_PEOPLE_READ_LIMIT = 25;

/**
 * Every Phoenix CRM work-evidence day in the window, for the whole company or, with `hrIds`, for those people alone.
 *
 * THROWS on a failed read — see the header. Every read is PAGED: October 2026 alone held 8,146 visits,
 * eight times one response.
 *
 * NAMED PEOPLE ARE ASKED FOR BY NAME (25 Dec 2026, "Fix the calendar"). One person's calendar walked the whole
 * company's month, 14,027 visits a thousand at a time, twice an open. A visit proves the day of EVERYONE named on it, so
 * the narrow read asks for all four person columns AND the companions; narrowing by the rep alone would drop the
 * rows that prove a manager's day. Only the asked people's days come back: a visit read for one of them also names
 * the others, but their other visits were never read, so their days would be short.
 *
 * THE COMPANY'S VISITS ARE COUNTED IN THE DATABASE (25 Dec 2026, "Fix Field Absence"). A whole line is more people than
 * can be named, so its Field Absence page walked the same 14,027 visits, 15 requests one after another, to learn 1,711
 * person-days. `phx_crm_visit_person_days` is the fold's own rule in SQL and answers in one request. A database without
 * it walks the pages; any other failure, or an answer that does not read as days, throws.
 */
export async function loadPhoenixWorkEvidenceDays(input: {
  end: string;
  hrIds?: readonly string[];
  start: string;
}): Promise<PhoenixWorkEvidenceDay[]> {
  const start = isoDay(input.start);
  const end = isoDay(input.end);
  if (!start || !end || end < start) return [];
  const asked = input.hrIds ? new Set(input.hrIds.flatMap((hrId) => canonicalHrIdKey(hrId) ?? [])) : null;
  if (asked?.size === 0) return [];
  // Every spelling a row could be stored under; null = read the whole company.
  const spellings =
    asked && asked.size <= NAMED_PEOPLE_READ_LIMIT
      ? [...new Set([...asked].flatMap((key) => [key, ...hrIdAliasSources(key)].flatMap(hrIdLookupKeys)))]
      : null;

  // PAGED, every one of them. PostgREST stops a read at 1,000 rows, and production logged 8,146 real
  // Phoenix CRM visits in October 2026 alone — an unpaged read silently kept the first 1,000, so most
  // provably worked days never reached the suppression and could be charged. `fetchAllRowsKeyset` walks
  // the whole window on the `id` order and throws on any page error, never a short list.
  //
  // A KEYSET WALK, NOT AN OFFSET WALK (performance audit, 19 Nov 2026). The visits page was the
  // database's busiest work-evidence statement (22,214 calls, 32.9 ms and 2,787 blocks each): an
  // OFFSET page re-reads every row before it, so each page of a month cost the whole month. A seek on
  // `id > last id` reads only what is left, about half the blocks over a month's walk, and a row
  // written while the walk runs can no longer shift a page and drop a worked day. Every row the offset
  // walk returned, this returns.
  const supabase = getSupabaseAdmin();
  const read = async <T extends { id?: unknown }>(label: string, buildQuery: () => unknown): Promise<T[]> => {
    try {
      return await fetchAllRowsKeyset<T>(buildQuery, {
        cursorColumn: "id",
        // A row with no id would END the walk early and hand back a short list that reads as whole —
        // the very failure that charges a worked day — so it throws instead.
        cursorOf: (row) => {
          if (typeof row.id === "string" && row.id) return row.id;
          throw new Error("a row came back without its id, so the walk cannot continue past it");
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error);
      throw new Error(
        `Failed to read Phoenix CRM ${label} for work evidence: ${message}. ` +
          "Without them a day someone provably worked in Phoenix CRM would be charged a deduction.",
      );
    }
  };
  const companions = async (): Promise<ManagerVisitCompanionDay[]> => {
    try {
      return await loadManagerVisitCompanionDays({ end, start });
    } catch (error) {
      const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error);
      throw new Error(
        `Failed to read who went on managers' own visits for work evidence: ${message}. ` +
          "Without them a day someone worked beside another manager would be charged a deduction.",
      );
    }
  };
  const visitsWith = (alsoSelect = "") =>
    supabase
      .from(PHOENIX_CRM_VISITS_TABLE)
      .select(`id,visit_date,rep_hr_id,manager_hr_id,senior_hr_id,product_manager_hr_id,companions:phoenix_crm_visit_companions(hr_id)${alsoSelect}`)
      .eq("is_test", false)
      .is("imported_from_ireports360_at", null)
      .gte("visit_date", start)
      .lte("visit_date", end);
  const readVisits = async (): Promise<VisitRow[]> => {
    if (!spellings) return read<VisitRow>("visits", () => visitsWith());
    // Two reads side by side: named in a column, and named as a companion. `asked` only picks the visits;
    // `companions` still lists everyone on each. A visit in both answers counts once.
    const people = quotedInList(spellings);
    const [inColumns, asCompanion] = await Promise.all([
      read<VisitRow>("visits", () => visitsWith().or(VISIT_PEOPLE_COLUMNS.map((column) => `${column}.in.(${people})`).join(","))),
      read<VisitRow>("visits", () => visitsWith(",asked:phoenix_crm_visit_companions!inner(hr_id)").in("asked.hr_id", spellings)),
    ]);
    return [...new Map([...inColumns, ...asCompanion].map((row) => [row.id, row])).values()];
  };
  const countVisitDays = async (): Promise<VisitPersonDay[] | null> => {
    const failed = (message: string) =>
      new Error(
        `Failed to read Phoenix CRM visits for work evidence: ${message}. ` +
          "Without them a day someone provably worked in Phoenix CRM would be charged a deduction.",
      );
    const { data, error } = await supabase.rpc(PHOENIX_CRM_VISIT_PERSON_DAYS_RPC, { p_from: start, p_to: end });
    if (error) {
      if (isMissingRpcError(error)) return null;
      throw failed(error.message);
    }
    if (!Array.isArray(data)) throw failed("the answer was not a list of days");
    return (data as unknown[]).map((entry) => {
      const [rawHrId, rawDate, rawVisits] = Array.isArray(entry) ? entry : [];
      const hrId = storedHrId(typeof rawHrId === "string" ? rawHrId : null);
      const date = isoDay(typeof rawDate === "string" ? rawDate : null);
      const visits = Number(rawVisits);
      if (!hrId || !date || !Number.isInteger(visits) || visits <= 0) throw failed("a day came back that cannot be read");
      return { date, hrId, visits };
    });
  };
  const readVisitEvidence = async (): Promise<{ visitDays?: VisitPersonDay[]; visits: VisitRow[] }> => {
    const visitDays = spellings ? null : await countVisitDays();
    return visitDays ? { visitDays, visits: [] } : { visits: await readVisits() };
  };
  const [{ visitDays, visits }, activities, starts, managerVisitCompanions] = await Promise.all([
    readVisitEvidence(),
    read<ActivityRow>("day activities", () => {
      const query = supabase
        .from(PHOENIX_CRM_DAY_ACTIVITIES_TABLE)
        .select("id,activity_date,rep_hr_id,activity_type")
        .eq("is_test", false)
        .gte("activity_date", start)
        .lte("activity_date", end);
      return spellings ? query.in("rep_hr_id", spellings) : query;
    }),
    read<StartRow>("day starts", () => {
      const query = supabase
        .from(PHOENIX_CRM_DAY_STARTS_TABLE)
        .select("id,started_on,rep_hr_id")
        .eq("is_test", false)
        .gte("started_on", start)
        .lte("started_on", end);
      return spellings ? query.in("rep_hr_id", spellings) : query;
    }),
    companions(),
  ]);

  const days = foldPhoenixWorkEvidence({ activities, managerVisitCompanions, starts, visitDays, visits });
  return asked ? days.filter((day) => asked.has(canonicalHrIdKey(day.hrId) ?? "")) : days;
}
