/**
 * THE DISPUTE ON A DEDUCTION, SHOWN ON THE DEDUCTION'S OWN ROW (owner, 2026-12-09).
 *
 * His words, looking at the CRM tab of the Deductions module: "if a deduction is appeared and it was
 * disputed show this and show the approval on the dispute either approval or refuse … in the same screen
 * I am opening". Until this file a category tab said only what the MODULE decided (Pending, Approved for
 * Payroll, Do Not Take Action). Whether the employee had argued with it, and what was answered, lived on
 * the Disputes tab and in the Dispute Center — so a row reading "Do Not Take Action" could be a deduction
 * he cleared himself or one whose dispute he accepted, and the tab could not tell the two apart.
 *
 * Two kinds of dispute can sit on a month deduction, and a row shows both:
 *   - `deduction` — the dispute on this deduction itself (its comment thread). Where it stands is read
 *     exactly as the Dispute Center reads it (`buildCase` in deduction.ts): decided when the newest
 *     "decided" event is newer than the newest "reopened", plus the old case of a cancelled deduction
 *     decided before any event was recorded. The outcome is the decision event's own `outcome`.
 *   - `daily` — a dispute on a daily deduction RELEASED during the month, for the same person, the same
 *     type and at least one of this row's days. Its truth is its own `status`.
 *
 * Read only. Nothing here decides, charges, refunds or notifies, and no figure on the row moves.
 * The loader THROWS on a failed read: the caller must say the status could not be read, because a row
 * with no badge would otherwise read as "nobody disputed this" (AGENTS.md §7).
 */

import { compactDeductionsHrId } from "@/lib/deductions/candidate-key.ts";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { listCaseEvents, nameFor, resolvePeopleNames } from "./events.ts";
import { deriveDisputeCaseState, isDecidedByEvents, reopenedSince } from "./state.ts";
import { daysLabel, moneyLabel } from "./text.ts";
import type { DisputeCaseEvent } from "./types.ts";

export type DeductionRowDisputeStanding = "open" | "accepted" | "rejected" | "reduced" | "needs_attention";

export type DeductionRowDispute = {
  /** `deduction`: on this month deduction itself. `daily`: on a daily deduction released for the same days. */
  kind: "deduction" | "daily";
  /** The Dispute Center's own reference for the case (the candidate id, or the daily dispute id). */
  ref: string;
  standing: DeductionRowDisputeStanding;
  /** The words on the row: "Dispute accepted", "Dispute rejected", "Dispute reduced to 1 day"… */
  label: string;
  /** A decided dispute the employee has asked to have looked at again, with no answer yet. */
  reopenRequested: boolean;
  openedAt: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  /** The note written with the decision, if any. */
  note: string | null;
  /** A daily dispute only: which of this row's days it is about. A month dispute argues the whole row. */
  dates: string[];
};

export type RowDisputeCandidate = {
  category: string;
  dates: readonly string[];
  /** The module's decision on record, null when nobody decided. */
  decisionDecidedAt: string | null;
  decisionStatus: string | null;
  employeeHrId: string;
  /** True while a line of this deduction is on the employee's payslip page. */
  hasActiveLine: boolean;
  id: string;
  unit: "days" | "amount";
};

export type RowDailyDisputeRow = {
  category: string | null;
  created_at: string | null;
  dates: unknown;
  decided_at: string | null;
  decided_by_hr_id: string | null;
  decision_note: string | null;
  employee_hr_id_compact: string | null;
  id: string;
  status: string | null;
};

const time = (iso: string | null | undefined) => {
  const parsed = Date.parse(String(iso ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
};

const num = (value: unknown): number | null => {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

function newestDecided(events: readonly DisputeCaseEvent[]): DisputeCaseEvent | null {
  let found: DisputeCaseEvent | null = null;
  for (const event of events) {
    if (event.eventType !== "decided") continue;
    if (!found || time(event.createdAt) >= time(found.createdAt)) found = event;
  }
  return found;
}

const tidy = (value: string | null | undefined) => String(value ?? "").trim() || null;

const OPEN_LABEL = "Disputed — not decided yet";
const ATTENTION_LABEL = "Dispute needs attention";

/**
 * Pure: the dispute on a month deduction itself, or null when the employee never opened one.
 * `openedAt` is the time of the thread's first line — null means there is no thread.
 */
export function monthRowDispute(input: {
  candidate: RowDisputeCandidate;
  events: readonly DisputeCaseEvent[];
  openedAt: string | null;
}): DeductionRowDispute | null {
  if (!input.openedAt) return null;
  const events = [...input.events];
  const status = String(input.candidate.decisionStatus ?? "").trim() || "Pending";
  // The Dispute Center's own rule, word for word (deduction.ts, buildCase): a cancelled deduction with no
  // event at all was decided before events existed, and still reads as decided.
  const decidedBeforeEvents = events.length === 0 && status === "Do Not Take Action" && !input.candidate.hasActiveLine;
  const decided = isDecidedByEvents(events) || decidedBeforeEvents;
  const state = deriveDisputeCaseState({ decided, events, messages: [], openedAt: input.openedAt });
  const base = {
    dates: [] as string[],
    kind: "deduction" as const,
    openedAt: input.openedAt,
    ref: input.candidate.id,
  };
  if (state === "needs_attention") {
    return {
      ...base,
      decidedAt: null,
      decidedByName: null,
      label: ATTENTION_LABEL,
      note: null,
      reopenRequested: false,
      standing: "needs_attention",
    };
  }
  if (!decided) {
    return { ...base, decidedAt: null, decidedByName: null, label: OPEN_LABEL, note: null, reopenRequested: false, standing: "open" };
  }
  const event = newestDecided(events);
  const outcome = String((event?.details ?? {}).outcome ?? "");
  const standing: DeductionRowDisputeStanding =
    outcome === "accept"
      ? "accepted"
      : outcome === "reduce"
        ? "reduced"
        : outcome === "reject"
          ? "rejected"
          : // No outcome on record (decided before events): the module's own decision says which way.
            status === "Do Not Take Action"
            ? "accepted"
            : "rejected";
  const reducedTo = num((event?.details ?? {}).reducedTo);
  const label =
    standing === "accepted"
      ? "Dispute accepted"
      : standing === "rejected"
        ? "Dispute rejected"
        : reducedTo == null
          ? "Dispute reduced"
          : `Dispute reduced to ${input.candidate.unit === "days" ? daysLabel(reducedTo) : moneyLabel(reducedTo)}`;
  return {
    ...base,
    decidedAt: event?.createdAt ?? input.candidate.decisionDecidedAt ?? null,
    decidedByName: event?.actorName ?? null,
    label,
    note: tidy(event?.note),
    reopenRequested: state === "reopen_requested",
    standing,
  };
}

function isoDates(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).map((entry) => String(entry).slice(0, 10)).filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry));
}

/**
 * Pure: a daily-deduction dispute as it reads on a month row that holds some of its days, or null when
 * it is about another person, another type or other days.
 */
export function dailyRowDispute(input: {
  candidate: RowDisputeCandidate;
  decidedByName: string | null;
  events: readonly DisputeCaseEvent[];
  row: RowDailyDisputeRow;
}): DeductionRowDispute | null {
  const { candidate, row } = input;
  const owner = compactDeductionsHrId(candidate.employeeHrId);
  if (!owner || owner !== compactDeductionsHrId(row.employee_hr_id_compact)) return null;
  if (String(row.category ?? "") !== candidate.category) return null;
  const held = new Set(candidate.dates.map((date) => String(date).slice(0, 10)));
  const dates = Array.from(new Set(isoDates(row.dates).filter((date) => held.has(date)))).sort();
  if (dates.length === 0) return null;

  const events = [...input.events];
  const status = String(row.status ?? "").trim();
  // daily.ts, buildCase: decided while its status says so and nothing reopened it since.
  const decided = (status === "accepted" || status === "rejected") && !reopenedSince(events, row.decided_at);
  const state = deriveDisputeCaseState({ decided, events, messages: [], openedAt: String(row.created_at ?? "") });
  const base = { dates, kind: "daily" as const, openedAt: row.created_at, ref: row.id };
  if (state === "needs_attention") {
    return {
      ...base,
      decidedAt: null,
      decidedByName: null,
      label: ATTENTION_LABEL,
      note: null,
      reopenRequested: false,
      standing: "needs_attention",
    };
  }
  if (!decided) {
    return { ...base, decidedAt: null, decidedByName: null, label: OPEN_LABEL, note: null, reopenRequested: false, standing: "open" };
  }
  const event = newestDecided(events);
  return {
    ...base,
    decidedAt: row.decided_at ?? event?.createdAt ?? null,
    decidedByName: input.decidedByName ?? event?.actorName ?? null,
    label: status === "accepted" ? "Dispute accepted" : "Dispute rejected",
    note: tidy(row.decision_note) ?? tidy(event?.note),
    reopenRequested: state === "reopen_requested",
    standing: status === "accepted" ? "accepted" : "rejected",
  };
}

/**
 * Pure: every dispute each row carries — its own first, then any daily one, oldest first. A row nobody
 * disputed is absent from the map.
 */
export function selectRowDisputes(input: {
  candidates: readonly RowDisputeCandidate[];
  dailyDecidedByNames?: ReadonlyMap<string, string>;
  dailyDisputes: readonly RowDailyDisputeRow[];
  dailyEvents: ReadonlyMap<string, DisputeCaseEvent[]>;
  monthEvents: ReadonlyMap<string, DisputeCaseEvent[]>;
  /** The time of each disputed candidate's first thread line. */
  openedAtByCandidate: ReadonlyMap<string, string>;
}): Map<string, DeductionRowDispute[]> {
  const out = new Map<string, DeductionRowDispute[]>();
  const daily = [...input.dailyDisputes].sort((left, right) => time(left.created_at) - time(right.created_at));
  for (const candidate of input.candidates) {
    const list: DeductionRowDispute[] = [];
    const own = monthRowDispute({
      candidate,
      events: input.monthEvents.get(candidate.id) ?? [],
      openedAt: input.openedAtByCandidate.get(candidate.id) ?? null,
    });
    if (own) list.push(own);
    for (const row of daily) {
      const found = dailyRowDispute({
        candidate,
        decidedByName: input.dailyDecidedByNames?.get(row.id) ?? null,
        events: input.dailyEvents.get(row.id) ?? [],
        row,
      });
      if (found) list.push(found);
    }
    if (list.length > 0) out.set(candidate.id, list);
  }
  return out;
}

const DAILY_COLUMNS = "id,employee_hr_id_compact,category,dates,status,decided_at,decided_by_hr_id,decision_note,created_at";

/**
 * Every dispute on the given month deductions, keyed by candidate id. Four small reads for a whole tab.
 * Throws on a failed read — see the file header.
 */
export async function loadDeductionRowDisputes(
  candidates: readonly RowDisputeCandidate[],
): Promise<Map<string, DeductionRowDispute[]>> {
  if (candidates.length === 0) return new Map();
  const supabase = getSupabaseAdmin();
  const ids = candidates.map((candidate) => candidate.id);

  // 1. Which of them carry a thread, and when each was opened.
  const openedAtByCandidate = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await fetchAllRows<{ candidate_id: string; created_at: string; id: string }>(
      () => supabase.from("deductions_comments").select("id,candidate_id,created_at").in("candidate_id", ids.slice(i, i + 100)),
      "id",
    );
    for (const row of rows) {
      const known = openedAtByCandidate.get(row.candidate_id);
      if (!known || time(row.created_at) < time(known)) openedAtByCandidate.set(row.candidate_id, row.created_at);
    }
  }

  // 2. The daily disputes of the same people (matched to a row by type and day in selectRowDisputes), and
  // each case's own history — the decision, a reopen, a reopen request.
  const [monthEvents, daily] = await Promise.all([
    listCaseEvents("deduction", Array.from(openedAtByCandidate.keys())),
    loadDailyDisputesOf(candidates.map((candidate) => candidate.employeeHrId)),
  ]);

  return selectRowDisputes({ ...daily, candidates, monthEvents, openedAtByCandidate });
}

/**
 * The disputes on RELEASED daily deductions, keyed by line id: what the Daily Deductions screen marks on
 * each line it lists (owner, 2026-12-26). Matched by person, type and day, exactly as a month row is, so a
 * line withdrawn and released again still shows that its day was argued. Throws on a failed read.
 */
export async function loadReleasedLineDisputes(
  lines: ReadonlyArray<{ category: string; dates: readonly string[]; employeeHrId: string; id: string; unit: "days" | "amount" }>,
): Promise<Map<string, DeductionRowDispute[]>> {
  if (lines.length === 0) return new Map();
  const daily = await loadDailyDisputesOf(lines.map((line) => line.employeeHrId));
  return selectRowDisputes({
    ...daily,
    candidates: lines.map((line) => ({
      category: line.category,
      dates: line.dates,
      decisionDecidedAt: null,
      decisionStatus: null,
      employeeHrId: line.employeeHrId,
      hasActiveLine: false,
      id: line.id,
      unit: line.unit,
    })),
    monthEvents: new Map(),
    openedAtByCandidate: new Map(),
  });
}

/** Every dispute these people opened on a released daily deduction, with its history and who decided it. */
async function loadDailyDisputesOf(employeeHrIds: readonly string[]) {
  const supabase = getSupabaseAdmin();
  const owners = Array.from(
    new Set(employeeHrIds.map((hrId) => compactDeductionsHrId(hrId)).filter((value): value is string => Boolean(value))),
  );
  const dailyDisputes: RowDailyDisputeRow[] = [];
  for (let i = 0; i < owners.length; i += 100) {
    dailyDisputes.push(
      ...(await fetchAllRows<RowDailyDisputeRow>(
        () => supabase.from("daily_deductions_disputes").select(DAILY_COLUMNS).in("employee_hr_id_compact", owners.slice(i, i + 100)),
        "id",
      )),
    );
  }
  const [dailyEvents, names] = await Promise.all([
    listCaseEvents(
      "daily",
      dailyDisputes.map((row) => row.id),
    ),
    resolvePeopleNames(dailyDisputes.map((row) => row.decided_by_hr_id)),
  ]);
  const dailyDecidedByNames = new Map<string, string>();
  for (const row of dailyDisputes) {
    const name = nameFor(names, row.decided_by_hr_id);
    if (name) dailyDecidedByNames.set(row.id, name);
  }
  return { dailyDecidedByNames, dailyDisputes, dailyEvents };
}
