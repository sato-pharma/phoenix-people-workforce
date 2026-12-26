// The Early Birds read API. Everything a page renders comes from here.
//
// Scope rule: the caller's AccessContext decides WHICH districts are in view, and this module
// resolves the roster for each of them. A page never passes a roster in, and a rep never sees a
// district that is not his own.

import { getSupabaseAdmin } from "@/lib/supabase/server";
import { cairoTodayIso } from "@/lib/crm/dates";
import { logError } from "@/lib/observability/log";
import { collectEarlyBirdsInputs } from "@/lib/early-birds/collect";
import { countWinsByHrIdKey } from "@/lib/early-birds/win-counts";
import {
  completeWinnerIdentities,
  completeWinnersFromEmployees,
  WINNER_EMPLOYEE_COLUMNS,
  type WinnerEmployeeRow,
} from "@/lib/early-birds/winner-identity";
import { buildEarlyBirdsRanking } from "@/lib/early-birds/scoring";
import {
  currentEarlyBirdsPeriod,
  earlyBirdsPeriodFromKey,
  isEarlyBirdsPeriodKey,
  listRecentEarlyBirdsPeriods,
  type EarlyBirdsPeriod,
} from "@/lib/early-birds/period";
import type { EarlyBirdsRanking, EarlyBirdsRepProfile } from "@/lib/early-birds/types";
import { loadReferenceAreas } from "@/lib/reference/reference-lists";

export type EarlyBirdsWinnerRecord = {
  id: string;
  periodKey: string;
  periodLabel: string;
  employeeHrId: string;
  employeeName: string;
  areaName: string | null;
  lineName: string | null;
  hireDate: string | null;
  managerHrId: string;
  totalScore: number;
  rankAtApproval: number;
  headlineStats: Record<string, unknown>;
  timeline: unknown[];
  confirmationSource: "manager" | "auto";
  confirmedAt: string | null;
  isNational: boolean;
};

/** A winner as the landing card shows one: everything but the fortnight's day-by-day record, which it never prints. */
export type EarlyBirdStar = Omit<EarlyBirdsWinnerRecord, "headlineStats" | "timeline">;

export type EarlyBirdsBoardData = {
  period: EarlyBirdsPeriod;
  /** Last day scored — today for a live period, the end date once closed. */
  throughIso: string;
  daysRemaining: number;
  closed: boolean;
  ranking: EarlyBirdsRanking;
  profiles: Map<string, EarlyBirdsRepProfile>;
  winner: EarlyBirdsWinnerRecord | null;
  hallOfFame: EarlyBirdsWinnerRecord[];
  /** Winner counts across the shown history, for the ×N repeat badge. */
  winCountByHrIdKey: Map<string, number>;
  managerHrId: string;
  managerName: string;
  scopeLabel: string;
  error?: boolean;
};

const EMPTY_RANKING = (period: EarlyBirdsPeriod): EarlyBirdsRanking => ({
  period,
  scores: [],
  candidates: [],
  contestedDays: 0,
});

function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / 86_400_000);
}

function mapStarRow(row: Record<string, unknown>, isNational: boolean): EarlyBirdStar {
  const periodKey = String(row.period_key ?? "");
  return {
    id: String(row.id ?? ""),
    periodKey,
    periodLabel: isEarlyBirdsPeriodKey(periodKey) ? earlyBirdsPeriodFromKey(periodKey).label : periodKey,
    employeeHrId: String(row.employee_hr_id ?? ""),
    employeeName: String(row.employee_name ?? ""),
    areaName: (row.area_name as string | null) ?? null,
    lineName: (row.line_name as string | null) ?? null,
    hireDate: (row.hire_date as string | null) ?? null,
    managerHrId: String(row.manager_hr_id ?? ""),
    totalScore: Number(row.total_score ?? 0),
    rankAtApproval: Number(row.rank_at_approval ?? 0),
    confirmationSource: row.confirmation_source === "auto" ? "auto" : "manager",
    confirmedAt: (row.confirmed_at as string | null) ?? null,
    isNational,
  };
}

function mapWinnerRow(row: Record<string, unknown>, isNational: boolean): EarlyBirdsWinnerRecord {
  return {
    ...mapStarRow(row, isNational),
    headlineStats: (row.headline_stats as Record<string, unknown>) ?? {},
    timeline: Array.isArray(row.timeline) ? (row.timeline as unknown[]) : [],
  };
}

/**
 * Confirmed winners, newest first. `managerHrIds` narrows to a district set; omit it for the
 * company-wide wall the CEO / SFE / Marketing see.
 */
async function listEarlyBirdsWinners(input: {
  managerHrIds?: readonly string[];
  periodKeys?: readonly string[];
  limit?: number;
}): Promise<EarlyBirdsWinnerRecord[]> {
  try {
    const supabase = getSupabaseAdmin();
    let query = supabase
      .from("early_birds_winners")
      .select(
        "id, period_key, employee_hr_id, employee_name, area_name, line_name, hire_date, " +
          "manager_hr_id, total_score, rank_at_approval, headline_stats, timeline, " +
          "confirmation_source, confirmed_at",
      )
      .is("revoked_at", null)
      .order("period_key", { ascending: false })
      .limit(input.limit ?? 24);

    if (input.managerHrIds) {
      if (input.managerHrIds.length === 0) return [];
      query = query.in("manager_hr_id", [...input.managerHrIds]);
    }
    if (input.periodKeys && input.periodKeys.length > 0) {
      query = query.in("period_key", [...input.periodKeys]);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    // Double cast: PostgREST's builder types a failed select as GenericStringError[], which does
    // not structurally overlap a row shape, so a direct assertion is rejected.
    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
    const nationalIds = await listNationalWinnerIds(rows.map((row) => String(row.period_key ?? "")));

    // Name and area are completed from the employee's live record (winner-identity.ts): the frozen
    // row left 90 of 125 areas empty and carried the same rep under two spellings.
    return await completeWinnerIdentities(rows.map((row) => mapWinnerRow(row, nationalIds.has(String(row.id ?? "")))));
  } catch (error) {
    logError("Early Birds winners read failed", {
      labels: { event: "early_birds_winners_read_failed" },
      error,
    });
    return [];
  }
}

async function listNationalWinnerIds(periodKeys: readonly string[]): Promise<Set<string>> {
  const keys = Array.from(new Set(periodKeys.filter(Boolean)));
  if (keys.length === 0) return new Set();
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("early_birds_national_winners")
      .select("winner_id")
      .is("revoked_at", null)
      .in("period_key", keys);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Array<{ winner_id?: unknown }>;
    return new Set(rows.map((row) => String(row.winner_id ?? "")));
  } catch {
    // A missing national crown must never blank the district wall.
    return new Set();
  }
}

/**
 * The board for ONE district and one fortnight.
 *
 * While the period is open this is a live preview computed from the mirror and persisted nowhere,
 * which is why a preview and a committed snapshot can never disagree — there is only one code path.
 */
export async function getEarlyBirdsBoard(input: {
  managerHrId: string;
  managerName?: string;
  periodKey?: string;
  todayIso?: string;
  scopeLabel?: string;
}): Promise<EarlyBirdsBoardData> {
  const todayIso = input.todayIso ?? cairoTodayIso();
  const period =
    input.periodKey && isEarlyBirdsPeriodKey(input.periodKey)
      ? earlyBirdsPeriodFromKey(input.periodKey)
      : currentEarlyBirdsPeriod(todayIso);

  const base: EarlyBirdsBoardData = {
    period,
    throughIso: todayIso < period.endIso ? todayIso : period.endIso,
    daysRemaining: Math.max(0, daysBetween(todayIso, period.endIso)),
    closed: todayIso > period.endIso,
    ranking: EMPTY_RANKING(period),
    profiles: new Map(),
    winner: null,
    hallOfFame: [],
    winCountByHrIdKey: new Map(),
    managerHrId: input.managerHrId,
    managerName: input.managerName ?? input.managerHrId,
    scopeLabel: input.scopeLabel ?? "your team",
  };

  try {
    const inputs = await collectEarlyBirdsInputs({ period, managerHrId: input.managerHrId, todayIso });

    const ranking = buildEarlyBirdsRanking({
      period,
      reps: inputs.reps,
      facts: inputs.facts,
      dailyWinnerHrIdKeys: inputs.dailyWinnerHrIdKeys,
      gpsStartByRepDay: inputs.gpsStartByRepDay,
      phoenixClockRepDays: inputs.phoenixClockRepDays,
      throughIso: inputs.throughIso,
    });

    const recentKeys = listRecentEarlyBirdsPeriods(todayIso, 8).map((entry) => entry.periodKey);
    const winners = await listEarlyBirdsWinners({
      managerHrIds: [input.managerHrId],
      periodKeys: recentKeys,
      limit: 12,
    });

    const winCountByHrIdKey = countWinsByHrIdKey(winners);

    return {
      ...base,
      throughIso: inputs.throughIso,
      ranking,
      profiles: inputs.profiles,
      winner: winners.find((record) => record.periodKey === period.periodKey) ?? null,
      hallOfFame: winners.filter((record) => record.periodKey !== period.periodKey),
      winCountByHrIdKey,
    };
  } catch (error) {
    logError("Early Birds board build failed", {
      labels: { event: "early_birds_board_failed", manager: input.managerHrId, period: period.periodKey },
      error,
    });
    return { ...base, error: true };
  }
}

/**
 * One star per line, highest score first. A single company-wide "best of the best" can go whole
 * fortnights without ever being someone's own line — this keeps every line represented instead of
 * gating one shared slot. Pure so the pick is regression-tested without a database, same reason as
 * {@link resolveEarlyBirdsScopeFrom}: ties keep the first-seen row, and a line simply does not
 * appear if it has no confirmed winner in `winners` — never a placeholder.
 */
export function pickTopEarlyBirdPerLine<Winner extends EarlyBirdStar>(winners: readonly Winner[]): Winner[] {
  const byLine = new Map<string, Winner>();
  for (const winner of [...winners].sort((a, b) => b.totalScore - a.totalScore)) {
    if (!winner.lineName || byLine.has(winner.lineName)) continue;
    byLine.set(winner.lineName, winner);
  }
  return Array.from(byLine.values()).sort((a, b) => b.totalScore - a.totalScore);
}

/** A star's own columns, and the employee it names, through the row's own foreign key. */
const LINE_STAR_COLUMNS =
  "id, period_key, employee_hr_id, employee_name, area_name, line_name, hire_date, manager_hr_id, total_score, " +
  `rank_at_approval, confirmation_source, confirmed_at, employee:employees!early_birds_winners_employee_hr_id_fkey(${WINNER_EMPLOYEE_COLUMNS})`;

type LineStarRow = Record<string, unknown> & { employee?: WinnerEmployeeRow | null };

async function readLineStarRows(periodKeys: readonly string[]): Promise<LineStarRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("early_birds_winners")
    .select(LINE_STAR_COLUMNS)
    .in("period_key", [...periodKeys])
    .is("revoked_at", null);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as LineStarRow[];
}

/**
 * This fortnight's stars, one per line (Pedia / Anti Infective / CNS), for the landing cards.
 * Scoped to the most recently crowned period — the same "every district has settled" signal
 * `early_birds_national_winners` already provides — then picks each line's own top scorer among
 * that period's confirmed district winners. `isNational` marks whichever of them is ALSO the
 * single overall company-wide winner for that period.
 *
 * EVERYTHING IS ASKED FOR AT ONCE (26 Dec 2026, "speed up manager cards"). The crowned period, then its winners,
 * then their names, then the areas went one after another, four waits for three names on every landing. A crown is
 * only ever given to a fortnight that has closed, and it is given days after the close, so the two newest closed
 * fortnights are read beside the question of which one it is, each winner bringing his own employee row. A crown
 * older than those two, which has not happened yet, costs a second read and is still shown.
 */
export async function getLatestLineEarlyBirds(): Promise<EarlyBirdStar[]> {
  try {
    const closedPeriodKeys = listRecentEarlyBirdsPeriods(cairoTodayIso(), 3).slice(1).map((period) => period.periodKey);
    const recentRead = readLineStarRows(closedPeriodKeys);
    const areasRead = loadReferenceAreas();
    // Each is awaited only once the crown says it is wanted; until then a failure must not surface unhandled.
    recentRead.catch(() => undefined);
    areasRead.catch(() => undefined);

    const { data, error } = await getSupabaseAdmin()
      .from("early_birds_national_winners")
      .select("winner_id, period_key")
      .is("revoked_at", null)
      .order("period_key", { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);

    const periodKey = String((data ?? [])[0]?.period_key ?? "");
    if (!periodKey) return [];
    const nationalWinnerId = String((data ?? [])[0]?.winner_id ?? "");

    const rows = closedPeriodKeys.includes(periodKey)
      ? (await recentRead).filter((row) => row.period_key === periodKey)
      : await readLineStarRows([periodKey]);
    if (rows.length === 0) return [];

    const candidates = rows.map((row) => mapStarRow(row, String(row.id ?? "") === nationalWinnerId));
    const employees = rows.flatMap((row) => row.employee ?? []);
    return await completeWinnersFromEmployees(pickTopEarlyBirdPerLine(candidates), employees, () => areasRead);
  } catch (error) {
    logError("Early Birds line stars read failed", {
      labels: { event: "early_birds_line_stars_read_failed" },
      error,
    });
    return [];
  }
}

