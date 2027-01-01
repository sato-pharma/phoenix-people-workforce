/**
 * Where the HR seats' answers about payroll, deductions, expenses, awards, coaching and safety reports come from: each
 * page's own gate and its own loader. Server only.
 *
 * READ ONLY. The payroll run is read through its small readers and never through `getRunView`, which lands parked
 * decisions as it opens; Payroll Copilot is read from its own rows for the same reason. No salary, insurance wage,
 * deduction amount or cheque value is handed on from here. A loader that hides a failed read behind an empty list is
 * asked again here in a way that throws.
 */
import {
  canAccess,
  canAccessSystemAdministratorWorkspace,
  canManageCoachingReports,
  canReviewOutstationExpenseApprovals,
  getPayrollScope,
  type AccessContext,
} from "@/lib/auth/permissions";
import type { MonthlySalaryRun } from "@/lib/automated-payroll/types";
import type { CoachingReportSummaryRow } from "@/lib/coaching/types";
import type { DeductionsCandidateWithDecision } from "@/lib/deductions/types";
import type { EarlyBirdsRepScore } from "@/lib/early-birds/types";
import type { EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey, hrIdsMatch } from "@/lib/hr-id";
import type { DeskClaim } from "@/lib/outstation/approvals/types";
import type { PayrollExpenseApproval } from "@/lib/payroll/types";
import type { SpotlightResult } from "@/lib/spotlight/types";

import { deductionText, t } from "../answers.ts";
import { FINO_RANK_MEASURES } from "../field-answers.ts";
import { mayReadKpis } from "../field-sources.ts";
import { rankOfRepAnswer, type RankRow, ranksAnswer } from "../marketing/kpis-answers.ts";
import { KPIS_DRILLS, KPIS_SOURCES } from "../marketing/kpis-sources.ts";
import { myReportsAnswer } from "../marketing/people-answers.ts";
import type { Drill } from "../marketing/press.ts";
import { cairoDay, loadPeople, type Ask, type People, type Source } from "../people.ts";
import type { FinoAnswer, FinoText } from "../types.ts";
import { daysBetween, monthText } from "../words.ts";

import {
  archivedAnswer,
  type BirdTeam,
  birdsAnswer,
  chequesAnswer,
  claimAnswer,
  claimsAnswer,
  coachingYearAnswer,
  type CoachReport,
  copilotAnswer,
  copilotMonthAnswer,
  type DeductionRow,
  deductionsAnswer,
  deductionsOfAnswer,
  type DeductionState,
  type DisputeState,
  evaluationsAnswer,
  evaluationsOfAnswer,
  financeAnswer,
  foundDaysAnswer,
  type HeldRow,
  holdAnswer,
  insuranceAnswer,
  milestonesAnswer,
  type MissingOnRequest,
  monthsAnswer,
  movesAnswer,
  noPayslipAnswer,
  onThisSide,
  policyAnswer,
  releasedAnswer,
  reportAnswer,
  requestsAnswer,
  runAnswer,
  safetyAnswer,
  skillsOfAnswer,
  spotlightAnswer,
  travellersAnswer,
  type Traveller,
  tripMonthAnswer,
  tripMonthsAnswer,
  type TripState,
  tripsOfAnswer,
  uploadsAnswer,
  type WaitingClaim,
} from "./pay-answers.ts";
import type { PayQuestionId } from "./pay-questions.ts";

const keyOf = (hrId: string | null | undefined) => canonicalHrIdKey(hrId) ?? "";
const monthOf = (day: string) => day.slice(0, 7);
const periodOf = (month: string) => ({ month: Number(month.slice(5, 7)), year: Number(month.slice(0, 4)) });
const monthKey = (period: { month: number; year: number }) => `${period.year}-${String(period.month).padStart(2, "0")}`;
/** The month so many months before this one. */
function monthBack(month: string, back: number): string {
  const { month: number, year } = periodOf(month);
  const index = year * 12 + number - 1 - back;
  return monthKey({ month: (index % 12) + 1, year: Math.floor(index / 12) });
}
/** Another file's answer for one of these questions: its page is this question's page. */
const under = (ask: Ask, id: PayQuestionId): Ask => ({ ...ask, page: () => ask.page(id) });

async function readDirectory(includeInactive: boolean): Promise<EmployeeDirectoryRow[]> {
  const rows = await (await import("@/lib/employees/employee-directory")).getEmployeeDirectoryRows({ includeInactive });
  if (!rows.length) throw new Error("The employee directory could not be read.");
  return rows;
}
const byKey = (rows: EmployeeDirectoryRow[]) => new Map(rows.map((row) => [keyOf(row.hrId), row]));
const day = (moment: string | null | undefined) => (moment ? cairoDay(moment) : null);

// ── who may open each page ──────────────────────────────────────────────────────────────────────

/** The two pages where the Super Admin builds the run name their roles in the module itself. */
const mayBuildRun = async (access: AccessContext) => (await import("@/lib/automated-payroll/permissions")).isAutomatedPayrollHrActor(access);
const mayReadPayroll = async (access: AccessContext) => getPayrollScope(access) === "COMPANY" && (await canAccess(access, "payroll"));
const mayReadCopilot = async (access: AccessContext) => access.role === "CEO" || canAccessSystemAdministratorWorkspace(access);
const mayReadOldExpenses = async (access: AccessContext) => canAccessSystemAdministratorWorkspace(access);
/** Deductions and Daily Deductions open to roles named one by one, never to a permission. */
const named = (...roles: string[]) => async (access: AccessContext) => roles.includes(access.role);
const mayReadExpenses = async (access: AccessContext) => (await import("@/lib/outstation/admin-access")).canUseAdminOutstationWorkspace(access, "read") && canAccess(access, "outstation");
const mayReadBirds = (access: AccessContext) => canAccess(access, "early_birds");
const mayReadCoaching = (access: AccessContext) => canAccess(access, "coaching");

// ── the salary run ──────────────────────────────────────────────────────────────────────────────

const OPEN = new Set(["part1", "part2", "ready"]);
const MONTHS_BACK = [0, 1, 2, 3];

/** The runs of this month and the three before it, the newest first. A cancelled run is no run. */
async function readRuns(ask: Ask): Promise<MonthlySalaryRun[]> {
  const { getRunForPeriod } = await import("@/lib/automated-payroll/run-service");
  const runs = await Promise.all(MONTHS_BACK.map((back) => getRunForPeriod(ask.access, periodOf(monthBack(monthOf(ask.today), back)))));
  return runs.flatMap((run) => (run && run.phase !== "cancelled" ? [run] : []));
}
/** The month being worked on: the newest open run, or this month's own when it is out already. */
const currentRun = (runs: MonthlySalaryRun[], today: string) => runs.find((run) => OPEN.has(run.phase)) ?? runs.find((run) => monthKey(run) === monthOf(today)) ?? null;
const lastPublished = (runs: MonthlySalaryRun[]) => runs.find((run) => run.phase === "published") ?? null;

/** Somebody who did something in the run; the system's own mark is nobody. */
const nameIn = (people: People, hrId: string | null | undefined): FinoText | null => {
  const { name } = people.who(hrId);
  return name.en === "—" ? null : name;
};

async function readRun(ask: Ask): Promise<FinoAnswer> {
  const [runs, people, { listStepStates }, { STEP_DEFINITIONS, STEP_ORDER }] = await Promise.all([readRuns(ask), loadPeople(ask.access), import("@/lib/automated-payroll/draft-store"), import("@/lib/automated-payroll/step-definitions")]);
  const run = currentRun(runs, ask.today);
  const last = runs.find((entry) => entry.phase === "published" && entry !== run);
  const states = new Map((run ? await listStepStates(run.id) : []).map((state) => [state.stepKey, state]));
  return runAnswer({
    href: ask.page("zrun"),
    lastOut: last?.publishedAt ? { at: cairoDay(last.publishedAt), month: monthKey(last) } : null,
    month: run ? monthKey(run) : monthOf(ask.today),
    run: run && {
      publishedAt: day(run.publishedAt),
      state: run.phase as "part1" | "part2" | "published" | "ready",
      steps: STEP_ORDER.map((key) => {
        const state = states.get(key);
        const done = state?.status === "confirmed";
        return { done: done ? { at: cairoDay(state.confirmedAt ?? state.updatedAt), by: nameIn(people, state.confirmedBy) } : null, key, part: STEP_DEFINITIONS[key].phase === "part1" ? ("part1" as const) : ("part2" as const) };
      }),
    },
    today: ask.today,
  });
}

/** "Carried forward from November 2026 — Form 111" is said by its own reason; the month has its own column. */
const ownReason = (reason: string | null) => reason?.replace(/^Carried forward from [^—]* — /, "") ?? null;

async function readHolds(ask: Ask): Promise<FinoAnswer> {
  const [runs, people, { getHoldReview }, { loadHeldBalances }] = await Promise.all([readRuns(ask), loadPeople(ask.access), import("@/lib/automated-payroll/run-service"), import("@/lib/automated-payroll/held-settlements")]);
  const run = runs.find((entry) => OPEN.has(entry.phase)) ?? null;
  const [review, balances] = await Promise.all([run ? getHoldReview(ask.access, run.id) : null, loadHeldBalances(run ? { excludeRunId: run.id } : undefined)]);
  return holdAnswer({
    before: balances.filter((row) => row.outstanding > 0).map((row): HeldRow => ({ deferredTo: row.deferredTo, month: monthKey(row), reason: ownReason(row.reason), who: people.who(row.hrId, { name: row.name }) })),
    href: ask.page("zhold"),
    month: run && monthKey(run),
    now: run && review ? review.held.map((row): HeldRow => ({ deferredTo: null, month: monthKey(run), reason: ownReason(row.reason), who: people.who(row.hrId, { job: row.jobTitle, name: row.fullName }) })) : [],
    today: ask.today,
  });
}

async function readMoves(ask: Ask): Promise<FinoAnswer> {
  const [runs, people, rows, { getPopulationDiff }] = await Promise.all([readRuns(ask), loadPeople(ask.access), readDirectory(true), import("@/lib/automated-payroll/run-service")]);
  const run = currentRun(runs, ask.today);
  if (!run) return runAnswer({ href: ask.page("zin"), lastOut: null, month: monthOf(ask.today), run: null, today: ask.today });
  const diff = await getPopulationDiff(ask.access, run.id);
  const directory = byKey(rows);
  const who = (person: { fullName: string; hrId: string }) => people.who(person.hrId, { name: person.fullName });
  const left = (hrId: string) => day(directory.get(keyOf(hrId))?.lastWorkingDate);
  return movesAnswer({
    before: diff.previousHeadcount,
    draft: !run.publishedAt,
    href: ask.page("zin"),
    month: monthKey(run),
    noBaseline: diff.noBaseline,
    now: diff.currentHeadcount,
    people: [
      ...diff.disappeared.map((person) => ({ day: null, kind: "gone" as const, who: who(person) })),
      ...diff.joined.map((person) => (person.lifecycle === "leaver" ? { day: left(person.hrId), kind: "joinedLeft" as const, who: who(person) } : { day: day(directory.get(keyOf(person.hrId))?.hireDate), kind: "joined" as const, who: who(person) })),
      ...diff.left.map((person) => ({ day: left(person.hrId), kind: "left" as const, who: who(person) })),
    ],
    today: ask.today,
  });
}

const FINANCE_ROLES = new Set(["Finance Manager", "Financial Advisor"]);
async function readFinance(ask: Ask): Promise<FinoAnswer> {
  const [runs, people, { getFinanceAvailability }, { listRunDownloads }] = await Promise.all([readRuns(ask), loadPeople(ask.access), import("@/lib/automated-payroll/run-service"), import("@/lib/automated-payroll/download-log")]);
  const run = currentRun(runs, ask.today);
  const month = run ? monthKey(run) : monthOf(ask.today);
  const [open, files] = await Promise.all([getFinanceAvailability(ask.access, periodOf(month)), run ? listRunDownloads(ask.access, run.id) : []]);
  return financeAnswer({
    files: files.map((file) => ({
      at: cairoDay(file.downloadedAt),
      byFinance: FINANCE_ROLES.has(file.role ?? ""),
      file: file.file,
      part: file.scope === "part1" || file.scope === "part2" || file.scope === "full" ? file.scope : null,
      who: people.named(file.actorName) ?? t("—", "—"),
    })),
    full: open.full,
    hasRun: Boolean(run) && open.hasRun,
    href: ask.page("zfin"),
    month,
    part1: open.part1,
    published: open.published,
    today: ask.today,
  });
}

// ── the published salaries ──────────────────────────────────────────────────────────────────────

const OUT = new Set(["approved", "locked"]);

/** Who was held when this month was published. A month whose names were not kept says only what it knows. */
async function heldIn(month: string): Promise<Set<string>> {
  const [{ findPublishedRun }, { heldDraftHrIds, readPublishedHoldRecord }] = await Promise.all([import("@/lib/automated-payroll/draft-store"), import("@/lib/automated-payroll/published-holds")]);
  const { month: number, year } = periodOf(month);
  const run = await findPublishedRun(number, year);
  if (!run) return new Set();
  const { held, heldExcluded } = await readPublishedHoldRecord(run.id);
  return new Set((held ? held.map((person) => person.hrId) : heldExcluded ? await heldDraftHrIds(run.id) : []).map(keyOf));
}

async function readBatch(ask: Ask, batchId: string) {
  const data = await (await import("@/lib/payroll/service")).getPayrollDashboard(batchId, ask.access);
  // The page answers a missing table as an empty month: a published month always has people in it.
  if (data.batch?.id !== batchId || !data.records.length) throw new Error("A published month of salaries could not be read.");
  return { flags: data.flags.length, people: new Map(data.records.map((row) => [keyOf(row.hrId), { hrId: row.hrId, job: row.jobTitle, name: row.fullName }])) };
}
async function readBatches() {
  const batches = await (await import("@/lib/payroll/service")).listSalaryBatches();
  if (!batches.length) throw new Error("The months of salaries could not be read.");
  return batches;
}

async function readReport(ask: Ask): Promise<FinoAnswer> {
  const [batches, people, rows] = await Promise.all([readBatches(), loadPeople(ask.access), readDirectory(true)]);
  const [batch, prior] = batches.filter((row) => OUT.has(row.status));
  if (!batch) return reportAnswer({ before: null, href: ask.page("zpay"), month: null, people: 0, rows: [], today: ask.today, warnings: 0 });
  const [now, before, held, heldBefore] = await Promise.all([readBatch(ask, batch.id), prior ? readBatch(ask, prior.id) : null, heldIn(monthKey(batch)), prior ? heldIn(monthKey(prior)) : new Set<string>()]);
  const directory = byKey(rows);
  const changed = (from: typeof now, against: typeof now, isNew: boolean) =>
    [...from.people].filter(([key]) => !against.people.has(key)).map(([key, person]) => {
      const row = directory.get(key);
      const joined = day(row?.hireDate);
      // Somebody who joined long before was only missing from the month before; the day they joined explains nothing.
      return { day: isNew ? (joined && prior && joined >= monthKey(prior) ? joined : null) : day(row?.lastWorkingDate), held: (isNew ? heldBefore : held).has(key), isNew, who: people.who(person.hrId, { job: person.job, name: person.name }) };
    });
  return reportAnswer({
    before: prior && before ? { month: monthKey(prior), people: before.people.size } : null,
    href: ask.page("zpay"),
    month: monthKey(batch),
    people: now.people.size,
    rows: before ? [...changed(now, before, true), ...changed(before, now, false)] : [],
    today: ask.today,
    warnings: now.flags,
  });
}

async function readMonths(ask: Ask): Promise<FinoAnswer> {
  const [batches, runs, people] = await Promise.all([readBatches(), readRuns(ask), loadPeople(ask.access)]);
  const held = new Set(batches.map(monthKey));
  return monthsAnswer({
    href: ask.page("zmon"),
    months: [
      ...runs.filter((run) => OPEN.has(run.phase) && !held.has(monthKey(run))).map((run) => ({ at: null, by: null, month: monthKey(run), state: "draft" as const })),
      ...batches.map((batch) => ({
        at: day(batch.approvedAt),
        by: nameIn(people, batch.approvedBy),
        month: monthKey(batch),
        state: batch.status === "locked" ? ("closed" as const) : batch.status === "approved" ? ("published" as const) : ("waiting" as const),
      })),
    ],
    today: ask.today,
  });
}

async function readPayslips(ask: Ask): Promise<FinoAnswer> {
  const [runs, people, active, { loadHeldBalances }] = await Promise.all([readRuns(ask), loadPeople(ask.access), readDirectory(false), import("@/lib/automated-payroll/held-settlements")]);
  const run = lastPublished(runs);
  if (!run?.publishedBatchId) return noPayslipAnswer({ href: ask.page("zslip"), month: null, out: 0, people: [], thisMonth: null, today: ask.today });
  const month = monthKey(run);
  const [batch, held, balances] = await Promise.all([readBatch(ask, run.publishedBatchId), heldIn(month), loadHeldBalances()]);
  const reasons = new Map(balances.filter((row) => monthKey(row) === month).map((row) => [keyOf(row.hrId), row]));
  const missing = new Set([...active.filter((row) => row.hireDate && row.hireDate.slice(0, 7) <= month).map((row) => keyOf(row.hrId)), ...held].filter((key) => key && !batch.people.has(key)));
  return noPayslipAnswer({
    href: ask.page("zslip"),
    month,
    out: batch.people.size,
    people: [...missing].map((key) => ({ held: held.has(key), reason: ownReason(reasons.get(key)?.reason ?? null), who: people.who(key, { name: reasons.get(key)?.name }) })),
    thisMonth: month < monthOf(ask.today) ? monthOf(ask.today) : null,
    today: ask.today,
  });
}

// ── Payroll Copilot and the insurance wages ─────────────────────────────────────────────────────

/** The session's own rows. The page's `getRunView` files the flags again as it opens, so it is not called. */
async function readCopilotRuns(): Promise<Array<{ employee_count: number; id: string; month: number; status: string; year: number }>> {
  const { data, error } = await (await import("@/lib/supabase/server")).getSupabaseAdmin().from("payroll_copilot_runs").select("id,month,year,status,employee_count").order("year", { ascending: false }).order("month", { ascending: false }).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}
async function readCopilotFlags(runIds: string[]): Promise<Array<{ employee_hr_id: string; run_id: string; rule: string; status: string }>> {
  const [{ getSupabaseAdmin }, { fetchAllRows }] = await Promise.all([import("@/lib/supabase/server"), import("@/lib/supabase/paginated")]);
  return runIds.length ? fetchAllRows(() => getSupabaseAdmin().from("payroll_copilot_flags").select("id,run_id,employee_hr_id,rule,status").in("run_id", runIds), "id") : [];
}

async function readInsurance(ask: Ask): Promise<FinoAnswer> {
  const [{ loadInsuranceWages, loadNotCompanyInsured, usableInsuranceWage }, { compactHrKey }, active, people] = await Promise.all([
    import("@/lib/payroll/statutory/insurance-wages"),
    import("@/lib/payroll/copilot/feeders"),
    readDirectory(false),
    loadPeople(ask.access),
  ]);
  const [wages, notOurs] = await Promise.all([loadInsuranceWages(), loadNotCompanyInsured()]);
  // The loader answers a failed read as an empty list, and an empty list would say that nobody has one.
  if (!wages.size) throw new Error("The insurance wages could not be read.");
  return insuranceAnswer({
    active: active.length,
    href: ask.page("zins"),
    people: active.filter((row) => usableInsuranceWage(wages.get(compactHrKey(row.hrId))) === null).map((row) => ({ joined: day(row.hireDate), notOurs: notOurs.has(compactHrKey(row.hrId)), who: people.who(row.hrId) })),
    today: ask.today,
  });
}

// ── deductions ──────────────────────────────────────────────────────────────────────────────────

const STATES: Record<string, DeductionState> = { cleared: "cleared", disputed: "disputed", needs_follow_up: "follow", on_payslip: "approved", under_review: "open" };
type MonthRow = DeductionRow & { flaggedDay: boolean; month: string };

const readCandidates = async (month: string) => (await import("@/lib/deductions/service")).listCandidatesForMonth({ monthKey: month, showDisplayNames: true });

/** One month of the Deductions page. The days shown are those the decision charges, or all the row found. */
async function readDeductions(people: People, month: string): Promise<MonthRow[]> {
  const [rows, { derivePortalDeductionOutcome }, { deductionCategoryName }] = await Promise.all([readCandidates(month), import("@/lib/deductions/portal"), import("@/lib/deductions/types")]);
  return rows.map((row: DeductionsCandidateWithDecision) => {
    const state = STATES[derivePortalDeductionOutcome(row.decision?.decisionStatus)];
    const flaggedDay = row.sourceSystem === "field_day_review";
    const days = state === "approved" && row.decision?.appliedDates?.length ? row.decision.appliedDates : row.dates;
    return { code: keyOf(row.employeeHrId), days: [...days].sort(), flaggedDay, month, reason: flaggedDay ? t("Flagged field day", "يوم فيلد متعلّم عليه") : deductionText(deductionCategoryName(row.category)), state, who: people.who(row.employeeHrId, { name: row.employeeName }) };
  });
}
const waits = (row: DeductionRow) => row.state !== "approved" && row.state !== "cleared";

/** For each person, the last day a salary already covers, exactly as the person's own Deductions answer works it out. */
async function readPaidThrough(ask: Ask, onePart: Set<string>): Promise<(compact: string) => string | null> {
  const [{ findActiveRun, findPublishedRun, listDraftRows }, { cycleWindow, shiftMonth }, { compactDeductionsHrId }] = await Promise.all([import("@/lib/automated-payroll/draft-store"), import("@/lib/deductions/cycle"), import("@/lib/deductions/candidate-key")]);
  const paid = new Map<string, string>();
  const mark = (compact: string | null, end: string) => {
    if (compact && !paid.has(compact)) paid.set(compact, end);
  };
  for (const back of [0, 1, 2]) {
    const period = periodOf(monthBack(monthOf(ask.today), back));
    const end = (compact: string | null) => cycleWindow(compact && onePart.has(compact) ? "office" : "calendar", period).end;
    const out = await findPublishedRun(period.month, period.year);
    if (out?.publishedBatchId) {
      for (const person of (await readBatch(ask, out.publishedBatchId)).people.values()) {
        const compact = compactDeductionsHrId(person.hrId);
        mark(compact, end(compact));
      }
      continue;
    }
    const run = await findActiveRun(period.month, period.year);
    if (!run?.part1ConfirmedAt) continue;
    for (const row of await listDraftRows(run.id)) {
      if (row.excluded) continue;
      mark(row.employeeHrIdCompact, onePart.has(row.employeeHrIdCompact) ? end(row.employeeHrIdCompact) : cycleWindow("calendar", shiftMonth(period, -1)).end);
    }
  }
  return (compact) => paid.get(compact) ?? null;
}

type FoundRow = { category: string; dates: string[]; half: string[]; who: string };
/** Every check's own result of this morning, and the last day all of them covered. A check that never ran throws. */
async function readFound(): Promise<{ days: FoundRow[]; through: string }> {
  const [{ getSupabaseAdmin }, { dailyDeductionConnectors }] = await Promise.all([import("@/lib/supabase/server"), import("@/lib/daily-deductions/types")]);
  const { data, error } = await getSupabaseAdmin().from("daily_deductions_found").select("connector,range_to,days");
  if (error) throw new Error(error.message);
  const kept = (data ?? []) as Array<{ connector: string; days: FoundRow[]; range_to: string }>;
  const checks = dailyDeductionConnectors.map((connector) => {
    const row = kept.find((entry) => entry.connector === connector);
    if (!row) throw new Error(`The check "${connector}" has not run yet.`);
    return row;
  });
  return { days: checks.flatMap((row) => row.days), through: checks.map((row) => row.range_to.slice(0, 10)).sort()[0] };
}

async function readReleased() {
  const { getActiveDailyPublication, getDailyPublicationLines } = await import("@/lib/daily-deductions/service");
  const active = await getActiveDailyPublication();
  const lines = active ? await getDailyPublicationLines(active.id) : [];
  const disputes = await (await import("@/lib/dispute-center/row-disputes")).loadReleasedLineDisputes(lines);
  const stateOf = (id: string): DisputeState => {
    const standings = (disputes.get(id) ?? []).map((dispute) => (dispute.reopenRequested ? "open" : dispute.standing));
    if (standings.some((standing) => standing === "open" || standing === "needs_attention")) return "open";
    if (standings.some((standing) => standing === "accepted" || standing === "reduced")) return "accepted";
    return standings.length ? "rejected" : "none";
  };
  return lines.map((line) => ({ ...line, dispute: stateOf(line.id) }));
}

async function readFoundDays(ask: Ask): Promise<FinoAnswer> {
  const [people, found, released, spared, onePart, rows, { openDays }, { derivePortalDeductionOutcome }, { spareKey }, { compactDeductionsHrId }, { deductionCategoryName }] = await Promise.all([
    loadPeople(ask.access),
    readFound(),
    readReleased(),
    import("@/lib/daily-deductions/accepted-dispute-days").then((module) => module.loadSparedDailyDays()),
    import("@/lib/deductions/cycle-population").then((module) => module.loadOnePartEmployeeCompacts()),
    readDirectory(true),
    import("@/lib/deductions/published"),
    import("@/lib/deductions/portal"),
    import("@/lib/daily-deductions/accepted-dispute-days"),
    import("@/lib/deductions/candidate-key"),
    import("@/lib/deductions/types"),
  ]);
  const paidThrough = await readPaidThrough(ask, onePart);
  // A Head Office cycle row of the month after holds the days from the 22nd on.
  const candidates = (await Promise.all([-1, 0, 1, 2].map((back) => readCandidates(monthBack(monthOf(ask.today), back))))).flat();
  const hrIds = new Map(rows.map((row) => [compactDeductionsHrId(row.hrId) ?? "", row.hrId]));
  const everybody = [...new Set(found.days.map((row) => row.who))];
  return foundDaysAnswer({
    href: ask.page("zday"),
    rows: everybody.flatMap((compact) => {
      const theirs = found.days.filter((row) => row.who === compact);
      const { undecided } = openDays({
        firstPart: [],
        found: theirs.map(({ category, dates, half }) => ({ category: category as DeductionsCandidateWithDecision["category"], dates, half })),
        ledger: candidates.filter((row) => row.employeeHrIdCompact === compact).map((row) => ({ category: row.category, dates: row.dates, monthKey: row.monthKey, outcome: derivePortalDeductionOutcome(row.decision?.decisionStatus) })),
        paidThrough: paidThrough(compact),
        released: released.filter((line) => line.employeeHrIdCompact === compact && line.dispute !== "accepted").map((line) => ({ category: line.category, dates: line.dates })),
        won: (category) => spared.get(spareKey(compact, category)),
      });
      const seen = new Set(theirs.flatMap((row) => row.dates.map((date) => `${row.category} ${date}`)));
      return undecided.flatMap((row) => {
        // Only what the daily checks list: a row of the month's own list is the Deductions question's.
        const dates = row.dates.filter((date) => seen.has(`${row.category} ${date}`));
        return dates.length ? [{ days: dates, half: row.half ?? [], reason: deductionText(deductionCategoryName(row.category)), who: people.who(hrIds.get(compact) ?? compact) }] : [];
      });
    }),
    through: found.through,
    today: ask.today,
  });
}

async function readReleasedLines(ask: Ask): Promise<FinoAnswer> {
  const [people, lines, { deductionCategoryName }] = await Promise.all([loadPeople(ask.access), readReleased(), import("@/lib/deductions/types")]);
  const groups = new Map<string, { category: string; days: string[]; dispute: DisputeState; hrId: string; name: string | null; releasedOn: string }>();
  for (const line of lines) {
    const key = `${line.employeeHrIdCompact}|${line.category}|${line.dispute}`;
    const group = groups.get(key) ?? { category: line.category, days: [], dispute: line.dispute, hrId: line.employeeHrId, name: line.employeeName, releasedOn: "" };
    group.days = [...new Set([...group.days, ...line.dates])].sort();
    group.releasedOn = [group.releasedOn, cairoDay(line.releasedAt)].sort()[1];
    groups.set(key, group);
  }
  return releasedAnswer({
    href: ask.page("zrel"),
    lines: lines.length,
    rows: [...groups.values()].map((group) => ({ days: group.days, dispute: group.dispute, reason: deductionText(deductionCategoryName(group.category)), releasedOn: group.releasedOn, who: people.who(group.hrId, { name: group.name }) })),
    today: ask.today,
  });
}

// ── expenses ────────────────────────────────────────────────────────────────────────────────────

const waitingClaim = (people: People, claim: DeskClaim): WaitingClaim => ({
  amount: claim.payable,
  checks: claim.verdict.checks.map(({ answer, key, sentence }) => ({ answer, key, sentence })),
  code: String(claim.requestId),
  days: claim.daysWaiting,
  end: claim.tripEnd,
  place: claim.to?.trim() || null,
  ready: claim.verdict.lane === "ready",
  start: claim.tripStart,
  who: people.who(claim.hrId, { job: claim.employeeRole, name: claim.employeeName }),
});

const readTrips = async (ask: Ask) => (await import("@/lib/outstation/expense-command")).getOutstationExpenseCommandData(ask.access, { preset: "month" }, { mapPlaces: false });
const stateOfTrip = async () => {
  const { expenseApprovalState } = await import("@/lib/outstation/approval-state");
  return (row: { hrApproved: boolean; status: string }): TripState => {
    const state = expenseApprovalState(row);
    return state === "pending" ? "waiting" : state;
  };
};
/** Whose trip it is: the HR ID, or the printed name on a row that came from an old sheet without one. */
const tripKey = (row: Pick<PayrollExpenseApproval, "hrId" | "specialist">) => keyOf(row.hrId) || row.specialist.trim().toLowerCase();

function byPerson<Row extends PayrollExpenseApproval>(people: People, rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(tripKey(row), [...(groups.get(tripKey(row)) ?? []), row]);
  return [...groups].map(([code, trips]) => {
    const [first] = trips;
    const found = first.hrId ? people.who(first.hrId, { name: first.specialist }) : { href: null, job: t("—", "—"), name: people.named(first.specialist) ?? t("—", "—") };
    return { code, trips, who: found };
  });
}

/** The months of the Expenses Dashboard: a trip counts in the month it is paid with, a refused one in none. */
async function readPaidTrips(ask: Ask) {
  const [{ getPayrollExpenseDashboardData }, { payableExpenseAmount }, stateOf] = await Promise.all([import("@/lib/outstation/expenses"), import("@/lib/outstation/payable"), stateOfTrip()]);
  const { expenses } = await getPayrollExpenseDashboardData(ask.access);
  return expenses.flatMap((row) => {
    const state = stateOf(row);
    return state === "rejected" || !row.payoutMonth || !row.payoutYear ? [] : [{ amount: payableExpenseAmount(row.approvedAmount, row.total), month: monthKey({ month: row.payoutMonth, year: row.payoutYear }), row, state }];
  });
}

async function readRequests(ask: Ask): Promise<FinoAnswer> {
  const [{ listOutstationRequests }, { OUTSTATION_UNDECIDED_STATUSES }, { isLocationOnlyTrip }, people] = await Promise.all([import("@/lib/outstation/service"), import("@/lib/outstation/undecided-claim"), import("@/lib/outstation/location-only-evidence"), loadPeople(ask.access)]);
  const open = (await listOutstationRequests()).filter((row) => (OUTSTATION_UNDECIDED_STATUSES as readonly string[]).includes(row.status));
  const rows = open.map((row) => {
    const missing: MissingOnRequest[] = [];
    if (row.evidenceGateStatus === "pending_arrival_photo") missing.push("arrival", "leaving");
    if (row.evidenceGateStatus === "pending_departure_photo") missing.push(isLocationOnlyTrip(row) ? "location" : "leaving");
    if (row.workloadGateStatus === "pending_workload") missing.push("visits");
    return { day: cairoDay(row.tripStartDate), days: daysBetween(cairoDay(row.submittedAt ?? row.createdAt), ask.today), missing, who: people.who(row.employeeHrId, { job: row.employeeRole, name: row.employeeName }) };
  });
  const partial = rows.filter((row) => row.missing.length > 0);
  return requestsAnswer({ href: ask.page("zreq"), rows: partial, today: ask.today, whole: rows.length - partial.length });
}

// ── recognition ─────────────────────────────────────────────────────────────────────────────────

async function birdScope(ask: Ask) {
  const scope = await (await import("@/lib/early-birds/permissions")).resolveEarlyBirdsScope(ask.access);
  if (scope.directoryUnavailable) throw new Error("The districts of Early Birds could not be read.");
  return scope;
}

type Winner = { employee_hr_id: string; employee_name: string | null; line_name: string | null; manager_hr_id: string | null; period_key: string; total_score: number };
/** The confirmed winners of these fortnights. The page's own list is empty when it could not be read, so this one throws. */
async function readWinners(periodKeys: string[]): Promise<Winner[]> {
  const { data, error } = await (await import("@/lib/supabase/server")).getSupabaseAdmin().from("early_birds_winners").select("employee_hr_id,employee_name,line_name,manager_hr_id,period_key,total_score").in("period_key", periodKeys).is("revoked_at", null);
  if (error) throw new Error(error.message);
  return (data ?? []) as Winner[];
}

async function readBirds(ask: Ask): Promise<FinoAnswer> {
  const [scope, people, { getEarlyBirdsBoard }, { currentEarlyBirdsPeriod, previousEarlyBirdsPeriod }, { mapWithConcurrency }] = await Promise.all([
    birdScope(ask),
    loadPeople(ask.access),
    import("@/lib/early-birds/service"),
    import("@/lib/early-birds/period"),
    import("@/lib/reconciliation/concurrency"),
  ]);
  const now = currentEarlyBirdsPeriod(ask.today);
  const last = previousEarlyBirdsPeriod(now);
  const [winners, teams] = await Promise.all([
    readWinners([last.periodKey]),
    mapWithConcurrency(scope.districts, 6, async (district): Promise<Omit<BirdTeam, "last"> | null> => {
      const board = await getEarlyBirdsBoard({ managerHrId: district.hrId, managerName: district.name });
      if (board.error) throw new Error("A district of Early Birds could not be read.");
      // A manager with no rep today has no race.
      if (!board.ranking.scores.length) return null;
      const first: EarlyBirdsRepScore | undefined = board.ranking.scores.find((score) => score.eligible);
      return { code: district.hrId, first: first ? { name: people.who(first.hrId, { name: first.name }).name, points: Math.round(first.totalScore * 1000) } : null, manager: people.who(district.hrId, { name: district.name }).name };
    }),
  ]);
  const wonIn = new Map(winners.map((row) => [keyOf(row.manager_hr_id), people.who(row.employee_hr_id, { name: row.employee_name }).name]));
  return birdsAnswer({
    from: now.startIso,
    href: ask.page("zbird"),
    lastFrom: last.startIso,
    lastTo: last.endIso,
    teams: teams.flatMap((team) => (team ? [{ ...team, last: wonIn.get(keyOf(team.code)) ?? null }] : [])),
    to: now.endIso,
    today: ask.today,
  });
}

/** The portal's own copy of the board: the office's carries figures nobody is told in a box. */
const readRanks = async () => (await import("@/lib/rep-ranks/server/read")).loadRankBoard({ audience: "portal", kind: "month", windowKey: null });
type RankBoard = Awaited<ReturnType<typeof readRanks>>;
const rankRow = (people: People, row: RankBoard["rows"][number]): RankRow => ({
  area: row.areaName,
  code: row.hrIdKey,
  company: row.ranked ? row.companyPosition : null,
  line: row.lineName,
  name: people.named(row.repName) ?? t("—", "—"),
  place: row.ranked ? row.linePosition : null,
  score: row.ranked ? row.total : null,
  title: t(row.rank.english, row.rank.arabic),
});
const mayReadRanks = async (access: AccessContext) => (access.scope === "system" || (await import("@/lib/rep-ranks/admin-audience")).RANK_ADMIN_ROLES.has(access.role)) && canAccess(access, "early_birds");

/** The newest month the page itself offers, as the page's own ranking of reps by achievement. No sales value is asked for. */
async function readSpotlight(ask: Ask, lines: string[], limit: number): Promise<{ month: string; result: SpotlightResult } | null> {
  const { loadSpotlight, SpotlightWindowError } = await import("@/lib/spotlight/service");
  for (const back of [1, 2, 3, 4]) {
    const month = monthBack(monthOf(ask.today), back);
    try {
      const result = await loadSpotlight({ direction: "top", filters: { excludeVacant: true, lines }, layout: "leaderboard", limit, rankBy: "achievement", showValue: false, subject: "rep", window: { key: month, kind: "month" } });
      return { month, result };
    } catch (error) {
      // A month that is not published yet is refused by the page in words; anything else is a failed read.
      if (!(error instanceof SpotlightWindowError)) throw error;
    }
  }
  return null;
}

async function readCheques(ask: Ask): Promise<FinoAnswer> {
  const [people, { TRACKED_LINES }, { loadChequePayees }, { currentEarlyBirdsPeriod, earlyBirdsPeriodFromKey, previousEarlyBirdsPeriod }] = await Promise.all([loadPeople(ask.access), import("@/lib/spotlight/rank"), import("@/lib/spotlight/cheque-people"), import("@/lib/early-birds/period")]);
  const last = previousEarlyBirdsPeriod(currentEarlyBirdsPeriod(ask.today));
  const [payees, winners] = await Promise.all([loadChequePayees(), readWinners([last.periodKey, previousEarlyBirdsPeriod(last).periodKey])]);
  const rows: Parameters<typeof chequesAnswer>[0]["rows"] = [];
  // One line after the other: each reads a whole month of the closing.
  for (const line of TRACKED_LINES) {
    const found = await readSpotlight(ask, [line], 1);
    const first = found?.result.rows[0];
    if (found && first) rows.push({ line: first.lineName, what: "sales", when: monthText(found.month, ask.today), who: people.who(first.hrId, { name: first.title }) });
  }
  const newest = winners.map((row) => row.period_key).sort().at(-1);
  if (newest) {
    const { spanText } = await import("../words.ts");
    const period = earlyBirdsPeriodFromKey(newest);
    const first = new Map<string, Winner>();
    for (const row of winners.filter((entry) => entry.period_key === newest && entry.line_name).sort((a, b) => Number(b.total_score) - Number(a.total_score))) if (!first.has(row.line_name!)) first.set(row.line_name!, row);
    for (const row of first.values()) rows.push({ line: row.line_name, what: "birds", when: spanText(period.startIso, period.endIso, ask.today), who: people.who(row.employee_hr_id, { name: row.employee_name }) });
  }
  return chequesAnswer({ href: ask.page("zchq"), payees: payees.length, rows, today: ask.today });
}

const MILESTONE_DAYS = 30;
async function readMilestones(ask: Ask): Promise<FinoAnswer> {
  const [{ listMilestonesDue }, { getSupabaseAdmin }, people] = await Promise.all([import("@/lib/milestones/service"), import("@/lib/supabase/server"), loadPeople(ask.access)]);
  // The page hides its "printed" mark when the print log cannot be read; "not printed" would then be untrue.
  const { error } = await getSupabaseAdmin().from("milestone_card_prints").select("id").limit(1);
  if (error) throw new Error(error.message);
  const rows = await listMilestonesDue();
  return milestonesAnswer({ days: MILESTONE_DAYS, href: ask.page("zmile"), rows: rows.map((row) => ({ label: row.specLabel, on: row.on, printed: row.printed, spec: row.spec, who: people.who(row.hrId, { name: row.displayName }) })), today: ask.today });
}

// ── coaching ────────────────────────────────────────────────────────────────────────────────────

const SENT = new Set(["locked", "reviewed_by_employee", "submitted"]);
type SentReport = CoachReport & { raw: CoachingReportSummaryRow };
/** The page's own reports, those sent only, with the reps who work here now apart from those who left. */
async function readEvaluations(ask: Ask): Promise<{ here: SentReport[]; left: number }> {
  const [{ getCoachingReports }, people] = await Promise.all([import("@/lib/coaching/service"), loadPeople(ask.access)]);
  const sent = (await getCoachingReports({}, ask.access)).filter((row) => SENT.has(row.status));
  const here = sent.filter((row) => !row.medicalRepLeft).map((row) => ({
    coach: people.who(row.coachHrId, { name: row.coachName }).name,
    code: keyOf(row.medicalRepHrId),
    day: row.coachingDate.slice(0, 10),
    raw: row,
    read: row.acknowledged,
    score: row.finalScorePercent,
    who: people.who(row.medicalRepHrId, { name: row.medicalRepName }),
    zone: row.performanceZone,
  }));
  return { here: here.sort((a, b) => b.day.localeCompare(a.day)), left: sent.length - here.length };
}

/** The skills of these reports by the page's own average, the weakest first. */
async function readSkills(reports: SentReport[]): Promise<Array<{ label: string; percent: number }>> {
  const { getCoachingScoreAnalyticsForReports } = await import("@/lib/coaching/service");
  const { scoreItemAverageScores } = await getCoachingScoreAnalyticsForReports(reports.map((report) => report.raw));
  return scoreItemAverageScores.map((item) => ({ label: item.scoreItemLabel, percent: Math.round(item.averagePercent) })).sort((a, b) => a.percent - b.percent);
}

async function readCoachingYear(ask: Ask): Promise<FinoAnswer> {
  const { here } = await readEvaluations(ask);
  const year = here[0]?.day.slice(0, 4) ?? ask.today.slice(0, 4);
  const ofYear = here.filter((report) => report.day.startsWith(year));
  const reps = [...new Set(ofYear.map((report) => report.code))].map((code) => {
    const [last, before] = here.filter((report) => report.code === code);
    return { before: before?.score ?? null, code, day: last.day, score: last.score, who: last.who, zone: last.zone };
  });
  return coachingYearAnswer({ average: ofYear.length ? ofYear.reduce((sum, report) => sum + report.score, 0) / ofYear.length : 0, href: ask.page("zcoan"), reps, today: ask.today, weakest: (await readSkills(ofYear)).slice(0, 2), year });
}

export const PAY_SOURCES: Record<PayQuestionId, Source> = {
  zadr: {
    answer: async (ask) => {
      // The page's own read: it leaves the audit line every read of a report must leave (.claude/rules/report-it.md).
      const [{ rows, total }, people] = await Promise.all([import("@/lib/report-it/service").then((module) => module.listReports(ask.access, { limit: 100, offset: 0 })), loadPeople(ask.access)]);
      return safetyAnswer({ href: ask.page("zadr"), rows: rows.map((row) => ({ due: day(row.due_at), sent: cairoDay(row.created_at), serious: row.is_serious, state: row.status, who: people.who(row.submitted_by_hr_id, { name: row.submitted_by_name }).name })), today: ask.today, total });
    },
    may: async (access) => (await import("@/lib/report-it/service")).canViewAllReports(access),
  },
  zbird: { answer: readBirds, may: mayReadBirds },
  zcen: {
    answer: async (ask) => {
      const [data, stateOf, people] = await Promise.all([readTrips(ask), stateOfTrip(), loadPeople(ask.access)]);
      return travellersAnswer({
        href: ask.page("zcen"),
        month: monthOf(ask.today),
        people: byPerson(people, data.rows).map(({ code, trips, who }): Traveller => {
          const of = (state: TripState) => trips.filter((trip) => stateOf(trip) === state).length;
          return { approved: of("approved"), code, rejected: of("rejected"), waiting: of("waiting"), who };
        }),
        today: ask.today,
        value: data.kpis.totalAmount,
      });
    },
    may: mayReadExpenses,
  },
  zchq: { answer: readCheques, may: async (access) => (await canAccess(access, "spotlight")) && canAccess(access, "spotlight", "export") },
  zcoa: {
    answer: async (ask) => {
      const { here, left } = await readEvaluations(ask);
      return evaluationsAnswer({ href: ask.page("zcoa"), left, reports: here, today: ask.today });
    },
    may: mayReadCoaching,
  },
  zcoan: { answer: readCoachingYear, may: mayReadCoaching },
  zcoar: {
    answer: async (ask) => {
      const rows = await (await import("@/lib/coaching/archived")).listArchivedCoachingEvaluations();
      // The name as the old sheet wrote it: the code beside it was typed by hand and never matched.
      const written = (name: string) => ({ href: null, job: t("—", "—"), name: t(name, name) });
      return archivedAnswer({ href: ask.page("zcoar"), rows: rows.map((row) => ({ area: row.territory, day: row.coaching_date, score: row.overall_score === null ? null : Number(row.overall_score), who: written(row.rep_name?.trim() || row.source_name) })), today: ask.today });
    },
    may: async (access) => (await mayReadCoaching(access)) && canManageCoachingReports(access) && canAccess(access, "coaching", "create"),
  },
  zcop: {
    answer: async (ask) => {
      const runs = await readCopilotRuns();
      const flags = await readCopilotFlags(runs.map((run) => run.id));
      return copilotAnswer({ href: ask.page("zcop"), runs: runs.map((run) => ({ asked: flags.filter((flag) => flag.run_id === run.id).length, code: run.id, month: monthKey(run), people: run.employee_count, state: run.status })), today: ask.today });
    },
    may: mayReadCopilot,
  },
  zdas: {
    answer: async (ask) => {
      const months = new Map<string, { amount: number; month: string; trips: number; waiting: number }>();
      for (const { amount, month, state } of await readPaidTrips(ask)) {
        const row = months.get(month) ?? { amount: 0, month, trips: 0, waiting: 0 };
        months.set(month, { amount: row.amount + amount, month, trips: row.trips + 1, waiting: row.waiting + Number(state === "waiting") });
      }
      return tripMonthsAnswer({ href: ask.page("zdas"), months: [...months.values()], today: ask.today });
    },
    may: mayReadOldExpenses,
  },
  zday: { answer: readFoundDays, may: named("Super Admin", "CEO", "HR Operations", "Finance Manager") },
  zded: {
    answer: async (ask) => {
      const people = await loadPeople(ask.access);
      const month = monthOf(ask.today);
      const [rows, last] = await Promise.all([readDeductions(people, month), readDeductions(people, monthBack(month, 1))]);
      const open = last.filter(waits);
      return deductionsAnswer({ before: { flagged: open.filter((row) => row.flaggedDay).length, month: monthBack(month, 1), rows: open }, href: ask.page("zded"), month, rows, today: ask.today });
    },
    may: named("Super Admin", "CEO", "HR Operations"),
  },
  zexp: {
    answer: async (ask) => {
      const [queue, people] = await Promise.all([import("@/lib/outstation/approvals/queue").then((module) => module.loadDeskQueue(ask.access, { canDecide: false })), loadPeople(ask.access)]);
      const claims = queue.claims.map((claim) => waitingClaim(people, claim));
      return claimsAnswer({ claims, href: ask.page("zexp"), notRead: queue.unavailable.length > 0, overWeek: queue.overSevenDays, today: ask.today, value: claims.reduce((sum, claim) => sum + claim.amount, 0) });
    },
    may: async (access) => canReviewOutstationExpenseApprovals(access),
  },
  zfin: { answer: readFinance, may: async (access) => (await import("@/lib/automated-payroll/permissions")).isAutomatedPayrollFinanceActor(access) && mayBuildRun(access) },
  zhold: { answer: readHolds, may: mayBuildRun },
  zin: { answer: readMoves, may: mayBuildRun },
  zins: { answer: readInsurance, may: mayReadCopilot },
  zkpi: {
    answer: async (ask) =>
      onThisSide(await KPIS_SOURCES.ksum.answer(under(ask, "zkpi")), { cols: [0, [2, 3, 4], 5, 6], heads: { 1: t("AM · PM · pharmacies a day", "AM · PM · صيدليات في اليوم") }, keys: [["ksum", "zkpi:t:"]], next: ["zrank", "zbird", "zspot"], num: [1, 2, 3] }),
    may: mayReadKpis,
  },
  zmile: { answer: readMilestones, may: (access) => canAccess(access, "milestones") },
  zmon: { answer: readMonths, may: async (access) => (await mayReadPayroll(access)) && mayBuildRun(access) },
  zmyr: {
    answer: async (ask) => {
      const { rows } = await (await import("@/lib/report-it/service")).listReports(ask.access, { limit: 100, offset: 0, submittedBy: ask.hrId || undefined });
      const mine = ask.hrId ? rows.filter((row) => hrIdsMatch(row.submitted_by_hr_id, ask.hrId)) : [];
      const answer = myReportsAnswer({ href: ask.page("zmyr"), rows: mine.map((row) => ({ due: row.due_at ?? null, medicines: row.suspected_medicines.join(", "), sent: cairoDay(row.created_at), state: row.status })), today: ask.today, total: mine.length });
      return { ...answer, next: ["zadr", "zmile", "zbird"] };
    },
    may: (access) => canAccess(access, "report_it", "create"),
  },
  zpay: { answer: readReport, may: mayReadPayroll },
  zpol: {
    answer: async (ask) => {
      const [{ getOutstationPolicies }, { loadFuelPriceView }] = await Promise.all([import("@/lib/outstation/service"), import("@/lib/outstation/fuel-price-watch")]);
      const policies = await getOutstationPolicies();
      const petrol = await loadFuelPriceView(policies);
      const rate = petrol?.lines.length === 1 ? petrol.lines[0] : null;
      return policyAnswer({
        href: ask.page("zpol"),
        petrol: petrol && { matching: rate?.matchingRate ?? null, now: petrol.current.prices["92"], since: petrol.current.effectiveOn, whenSet: rate?.petrolWhenSet ?? null },
        rules: policies.filter((policy) => policy.active).map((policy) => ({ day: policy.sameDayAllowance, job: policy.roleName, km: policy.fuelRatePerKm, minimumKm: policy.minimumDistanceKm, night: policy.overnightAllowance })),
        today: ask.today,
      });
    },
    may: (access) => canAccess(access, "outstation", "update"),
  },
  zrank: {
    answer: async (ask) => {
      const [board, people] = await Promise.all([readRanks(), loadPeople(ask.access)]);
      const answer = ranksAnswer({ href: ask.page("zrank"), month: board.window?.from.slice(0, 7) ?? null, rows: board.rows.map((row) => rankRow(people, row)), today: ask.today });
      return onThisSide(answer, { cols: [0, 2, 4, 5], keys: [["krank", "zrank:"]], next: ["zbird", "zspot", "zkpi"], num: [2, 3] });
    },
    may: mayReadRanks,
  },
  zrel: { answer: readReleasedLines, may: named("Super Admin", "CEO", "HR Operations", "Finance Manager") },
  zreq: { answer: readRequests, may: async (access) => (await mayReadExpenses(access)) && canAccess(access, "outstation", "approve") },
  zrun: { answer: readRun, may: mayBuildRun },
  zslip: { answer: readPayslips, may: async (access) => (await import("@/lib/payroll/payslip-center")).resolvePayslipCenterAudience(access)?.kind === "company" && (await canAccess(access, "payslips")) && mayBuildRun(access) },
  zspot: {
    answer: async (ask) => {
      const [{ TRACKED_LINES }, people] = await Promise.all([import("@/lib/spotlight/rank"), loadPeople(ask.access)]);
      const found = await readSpotlight(ask, [...TRACKED_LINES], 10);
      return spotlightAnswer({
        href: ask.page("zspot"),
        month: found?.month ?? null,
        of: found?.result.totalSubjects ?? 0,
        rows: (found?.result.rows ?? []).flatMap((row) => (row.achievement === null ? [] : [{ achievement: row.achievement, area: row.territory, line: row.lineName, who: people.who(row.hrId, { name: row.title }) }])),
        today: ask.today,
      });
    },
    may: (access) => canAccess(access, "spotlight"),
  },
  zup: {
    answer: async (ask) => {
      const { listPayrollExpenseReports, withLiveExpenseReportCounts } = await import("@/lib/outstation/expenses");
      // The other reports are the ones the app keeps for its own trips: nobody uploaded them.
      const uploaded = (await listPayrollExpenseReports(ask.access)).filter((report) => !report.fileName.endsWith(".workflow"));
      const files = await withLiveExpenseReportCounts(uploaded);
      return uploadsAnswer({ files: files.map((file) => ({ approved: file.approvedRows, from: file.tripDateFrom, name: file.fileName.replace(/\.(xlsx?|xlsm|csv)$/i, ""), on: cairoDay(file.createdAt), to: file.tripDateTo, trips: file.rowCount })), href: ask.page("zup"), today: ask.today });
    },
    may: mayReadOldExpenses,
  },
};

/** What a pressed name opens, by the question it stands in. */
export const PAY_DRILLS: Partial<Record<PayQuestionId, Drill>> = {
  zbird: async (ask, code) => {
    // A manager is a district; "r:<manager>|<rep>" is one rep's days in it.
    if (code.startsWith("r:")) {
      const days = await KPIS_DRILLS.kstart!(under(ask, "zbird"), code.slice(2));
      return days && { ...days, next: ["zbird", "zrank"] };
    }
    const district = await KPIS_DRILLS.kbird!(under(ask, "zbird"), code);
    return district && onThisSide(district, { cols: [0, 1, 3, 4], keys: [["kstart", "zbird:r:"]], next: ["zbird", "zrank", "zspot"], num: [2, 3] });
  },
  zcen: async (ask, code) => {
    const [data, stateOf, people] = await Promise.all([readTrips(ask), stateOfTrip(), loadPeople(ask.access)]);
    const found = byPerson(people, data.rows).find((entry) => entry.code === code);
    if (!found) return null;
    return tripsOfAnswer({ href: ask.page("zcen"), month: monthOf(ask.today), today: ask.today, trips: found.trips.map((trip) => ({ amount: trip.total, day: trip.date.slice(0, 10), place: trip.city ?? trip.to, state: stateOf(trip) })), who: found.who });
  },
  zcoa: async (ask, code) => {
    const reports = (await readEvaluations(ask)).here.filter((report) => report.code === code);
    return reports.length ? evaluationsOfAnswer({ href: ask.page("zcoa"), reports, today: ask.today, who: reports[0].who }) : null;
  },
  zcoan: async (ask, code) => {
    const last = (await readEvaluations(ask)).here.find((report) => report.code === code);
    return last ? skillsOfAnswer({ day: last.day, href: ask.page("zcoan"), score: last.score, skills: await readSkills([last]), today: ask.today, who: last.who }) : null;
  },
  zcop: async (ask, code) => {
    const run = (await readCopilotRuns()).find((entry) => entry.id === code);
    if (!run) return null;
    const [flags, people] = await Promise.all([readCopilotFlags([run.id]), loadPeople(ask.access)]);
    return copilotMonthAnswer({ href: ask.page("zcop"), month: monthKey(run), rows: flags.map((flag) => ({ answered: flag.status !== "open", rule: flag.rule, who: people.who(flag.employee_hr_id) })), today: ask.today });
  },
  zdas: async (ask, code) => {
    const [trips, people] = await Promise.all([readPaidTrips(ask), loadPeople(ask.access)]);
    const ofMonth = trips.filter((trip) => trip.month === code);
    if (!ofMonth.length) return null;
    const waiting = new Set(ofMonth.filter((trip) => trip.state === "waiting").map((trip) => trip.row));
    return tripMonthAnswer({
      href: ask.page("zdas"),
      month: code,
      people: byPerson(people, ofMonth.map((trip) => trip.row)).map((entry) => ({ last: entry.trips.map((trip) => trip.date.slice(0, 10)).sort().at(-1) ?? null, trips: entry.trips.length, waiting: entry.trips.filter((trip) => waiting.has(trip)).length, who: entry.who })),
      today: ask.today,
    });
  },
  zded: async (ask, code) => {
    const people = await loadPeople(ask.access);
    const months = [monthOf(ask.today), monthBack(monthOf(ask.today), 1), monthBack(monthOf(ask.today), 2)];
    const rows = (await Promise.all(months.map((month) => readDeductions(people, month)))).flat().filter((row) => row.code === code);
    return rows.length ? deductionsOfAnswer({ href: ask.page("zded"), months, rows, today: ask.today, who: rows[0].who }) : null;
  },
  zexp: async (ask, code) => {
    const id = Number(code);
    const [claims, people] = await Promise.all([import("@/lib/outstation/approvals/queue").then((module) => module.loadDeskClaims(ask.access, [id])), loadPeople(ask.access)]);
    const claim = claims.get(id);
    return claim?.standing === "waiting" ? claimAnswer({ claim: waitingClaim(people, claim), href: ask.page("zexp"), today: ask.today }) : null;
  },
  zkpi: async (ask, code) => {
    // "t:<team>" is a team; "r:<rep>" is one rep's visited customers.
    const [kind, rest] = [code.slice(0, 2), code.slice(2)];
    if (kind === "t:") {
      const team = await KPIS_DRILLS.ksum!(under(ask, "zkpi"), rest);
      return team && onThisSide(team, { cols: [0, [2, 3, 4], 5, 6], heads: { 1: t("AM · PM · pharmacies a day", "AM · PM · صيدليات في اليوم") }, keys: [["kcall", "zkpi:r:"]], next: ["zkpi", "zrank", "zspot"], num: [1, 2, 3] });
    }
    const rep = kind === "r:" ? await KPIS_DRILLS.kcall!(under(ask, "zkpi"), rest) : null;
    return rep && onThisSide(rep, { cols: [0, 1, 3, 4], next: ["zkpi", "zrank"], num: [2], page: ["KPIs", ask.page("zkpi")] });
  },
  zrank: async (ask, code) => {
    const [board, people, { RANK_PILLARS }] = await Promise.all([readRanks(), loadPeople(ask.access), import("@/lib/rep-ranks/scoring")]);
    const row = board.rows.find((entry) => entry.hrIdKey === code);
    if (!row || !board.window) return null;
    const answer = rankOfRepAnswer({
      all: row.companyCount,
      href: ask.page("zrank"),
      lineAll: row.lineCount,
      measures: RANK_PILLARS.flatMap(({ key, label }) => {
        const score = row.pillars[key];
        return score !== null && score !== undefined && FINO_RANK_MEASURES.includes(key) ? [{ key, label, score }] : [];
      }),
      month: board.window.from.slice(0, 7),
      row: rankRow(people, row),
      today: ask.today,
    });
    return { ...answer, next: ["zrank", "zbird", "zspot"] };
  },
};
