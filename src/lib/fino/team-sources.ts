/**
 * Where a field manager's answers by rep come from: the KPIs board of the manager's own team, and the reps' customers
 * in Phoenix CRM. Server only. Who is in the team is the page's own scope, asked again on every press.
 */
import { canonicalHrIdKey } from "@/lib/hr-id";
import type { KpiRepRow, KpisBoard } from "@/lib/crm/kpis-board";

import { frequencyFrom, mayReadKpis, readBoard, readViewer, unvisitedOn, workedSeats } from "./field-sources.ts";
import { loadPeople, type Ask, type People, type Source } from "./people.ts";
import type { FinoTeamQuestionId } from "./questions.ts";
import { repCoverageAnswer, repPlanAnswer, repUnvisitedAnswer, teamCustomersAnswer, type FinoRepStop, type RepList } from "./team-answers.ts";
import type { FinoAnswer, FinoText } from "./types.ts";

const nameOn = (people: People, row: Pick<KpiRepRow, "agentHrId" | "repName">): FinoText => people.who(row.agentHrId, { name: row.repName }).name;

const team = (list: "cov" | "freq"): Source => ({
  answer: async (ask) => {
    const [board, people] = await Promise.all([readBoard(ask), loadPeople(ask.access)]);
    const measured = board.reps.filter((row) => row.hasMeasurablePlan && (list === "cov" || judged(row) > 0));
    const freq = list === "freq";
    return teamCustomersAnswer({
      figure: measured.some((row) => !row.justStarted) ? (freq ? board.totals.frequencyPct : board.totals.coveragePct) : null,
      floor: freq ? null : board.coverageFloorPct,
      href: ask.page(freq ? "tfreq" : "tcov"),
      list,
      month: board.month,
      noPlan: board.reps.length - measured.length,
      reps: measured.map((row) => ({
        area: row.areaName,
        hrId: canonicalHrIdKey(row.agentHrId),
        name: nameOn(people, row),
        pct: freq ? row.frequencyPct : row.coveragePct,
        short: freq ? row.underDoctors : row.missedDoctors,
        tooNew: Boolean(row.justStarted),
      })),
      today: ask.today,
    });
  },
  may: mayReadKpis,
});

/** Customers whose class asks for a number of visits; without one there is nothing to be short of. */
const judged = (row: KpiRepRow) => row.phoenix?.frequency.judged ?? row.onPlanDoctors + row.underDoctors + row.overDoctors;

export const TEAM_SOURCES: Record<FinoTeamQuestionId, Source> = { tcov: team("cov"), tfreq: team("freq") };

const withRep = (href: string, key: string) => `${href}${href.includes("?") ? "&" : "?"}rep=${encodeURIComponent(key)}`;

/** One rep's customers by name, or null when that rep is not in this viewer's own team. */
export async function answerRep(ask: Ask, { hrId, list }: { hrId: string; list: Exclude<RepList, "sale"> }): Promise<FinoAnswer | null> {
  const key = canonicalHrIdKey(hrId);
  if (!key) return null;
  const people = await loadPeople(ask.access);
  if (list === "plan") return answerRepPlan(ask, key, people);
  if (list === "vis") {
    const viewer = await readViewer(ask.access);
    const { seatOccupants } = await import("@/lib/phoenix-crm/scope");
    const seats = workedSeats(viewer).seats.filter((seat) => seatOccupants(seat).some((holder) => canonicalHrIdKey(holder) === key));
    if (!seats.length) return null;
    const read = await unvisitedOn(ask, viewer, seats);
    return repUnvisitedAnswer({ customers: read.flatMap((seat) => seat.missed), hrId: key, href: ask.page("clsa"), rep: people.who(key).name, today: ask.today, total: read.reduce((sum, seat) => sum + seat.total, 0) });
  }
  const board: KpisBoard = await readBoard(ask, `hr:${key}`);
  const row = board.reps.find((rep) => canonicalHrIdKey(rep.agentHrId) === key);
  if (!row) return null;
  const rep = nameOn(people, row);
  const customers = board.coverageDetail?.repKey === row.coverageRepKey ? board.coverageDetail : null;
  if (!customers) throw new Error("The rep's customers could not be read.");
  if (list === "freq") return frequencyFrom({ ask, board, hrId: key, href: withRep(ask.page("tfreq"), row.coverageRepKey ?? ""), list: customers, rep, tooNew: Boolean(row.justStarted) });
  return repCoverageAnswer({
    customers: customers.notCovered.map((doctor) => ({ brick: doctor.brick ?? null, grade: doctor.grade, name: doctor.name, planDates: doctor.planDates })),
    hrId: key,
    href: withRep(ask.page("tcov"), row.coverageRepKey ?? ""),
    month: board.month,
    pct: row.coveragePct,
    planned: row.plannedDoctors,
    rep,
    today: ask.today,
  });
}

/** One day of one rep's plan, from the Daily Plan report of the viewer's own territories. No phone and no address. */
async function answerRepPlan(ask: Ask, key: string, people: People): Promise<FinoAnswer | null> {
  const [viewer, { seatOccupants }, { loadDailyPlanReport }] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/scope"), import("@/lib/phoenix-crm/server/daily-plan-report")]);
  const [seat] = workedSeats(viewer).seats.filter((entry) => seatOccupants(entry).some((holder) => canonicalHrIdKey(holder) === key));
  if (!seat) return null;
  const date = ask.when ?? ask.today;
  const report = await loadDailyPlanReport(viewer, { from: date, seatId: seat.seatId, to: date });
  const day = report.days.find((entry) => entry.date === date && !entry.isTest);
  const stops = (list: "AM" | "PM"): FinoRepStop[] => (day?.[list === "AM" ? "am" : "pm"] ?? []).map((row) => ({ brick: row.brick, grade: row.grade, list, name: row.name, offPlan: row.offPlan, standing: row.status, visitedAt: row.visitedMinute }));
  return repPlanAnswer({
    activities: (day?.activities ?? []).map((activity) => (activity.halfDay ? `${activity.label} (half a day)` : activity.label)),
    day: date,
    hrId: key,
    href: ask.page("clsa").replace(/\/list$/, "/reports"),
    onLeave: Boolean(day?.onLeave),
    rep: people.who(key).name,
    state: day?.state ?? "none",
    stops: [...stops("AM"), ...stops("PM")],
    today: ask.today,
  });
}
