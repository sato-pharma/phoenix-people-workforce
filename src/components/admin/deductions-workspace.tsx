"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight, Clock3, Download, PlayCircle, RotateCcw, Search, UserMinus, UserPlus, XCircle } from "lucide-react";

import {
  DEDUCTIONS_CATEGORY_CONFIG,
  daysForTickedDates,
  isEligibleForPush,
  resolveAppliedDeductionDates,
  scaleDeductionAmountToDays,
  scaleDeductionAmountToKeptDates,
} from "@/lib/deductions/calculations.ts";
import {
  FIELD_DAY_REVIEW_DAY_STEP,
  awaitsReviewerDays,
  isFieldDayReviewRow,
  isLeaveBalanceCategory,
  visibleDeductionsCategories,
  type DeductionsCategory,
} from "@/lib/deductions/types.ts";
import {
  cycleWindow,
  isCycleWindowCollectable,
  isSplitCycleMonth,
  type DeductionCycle,
} from "@/lib/deductions/cycle.ts";
import { deductedDayLabel } from "@/lib/deductions/day-label.ts";
import { findSameDayOverlaps, type SameDayOverlap } from "@/lib/deductions/day-overlap.ts";
import {
  canBulkTakeFromLeaveBalance,
  planBulkLeaveBalanceCharge,
  type BulkLeaveBalancePlan,
  type BulkLeaveBalancePreview,
} from "@/lib/deductions/leave-balance-bulk.ts";
// Type only: the loader beside it reads the database and must never reach the browser bundle.
import type { DeductionRowDispute } from "@/lib/dispute-center/row-disputes.ts";
// Type only, for the same reason: the loader in that file reads Phoenix CRM.
import type { FieldDayEntry } from "@/lib/deductions/field-day-entries.ts";
import {
  applyDeductionDecisionViewFilters,
  isAnyDeductionDecisionViewFilterOn,
  isDecidedDeductionStatus,
  setDeductionDecisionViewFilter,
  writeDeductionDecisionViewFilters,
  type DeductionDecisionViewFilters,
} from "@/lib/deductions/decision-view-filters.ts";
import { formatStableEnGb, stableEnGbFormatter } from "@/lib/format/cairo-datetime";
import {
  adminChipDepthClassName,
  adminPanelDepthClassName,
  adminPanelHeaderClassName,
} from "@/components/admin/admin-design-tokens";
import { DeductionsConfirmDialog } from "@/components/admin/deductions-confirm-dialog";
import { ApprovalRoutes } from "@/components/approval-charts/approval-routes";
import { CheckTile } from "@/components/ui/form-kit";
import {
  phxButtonApproveDenseClassName,
  phxButtonDangerDenseClassName,
  phxFieldClassName,
  phxHintClassName,
  phxLabelClassName,
  phxRequiredMarkClassName,
  phxSelectClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { APPROVAL_CHART_TAB } from "@/lib/approval-charts/tabs";
import { cn } from "@/lib/utils";
import { rowDetailToggleProps, TableRowDetail } from "@/components/ui/table-row-detail";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";

import { DisputesTab } from "./deductions-disputes-tab";
import { LoadingLine } from "@/components/ui/loading-line";
import { plural } from "@/lib/format/plural";

type CandidateApiRow = {
  id: string;
  category: DeductionsCategory;
  employeeHrId: string;
  employeeName: string | null;
  /**
   * Where the row came from. `field_day_review` marks a FLAGGED DAY (owner, 2026-12-08): it proposes
   * nothing until the Super Admin types how much of the day to deduct — see `awaitsReviewerDays`.
   */
  sourceSystem?: string | null;
  /** Resolved from the employees table at read time — see service.ts. */
  hireDate?: string | null;
  /** Days of this candidate that sit directly beside a governmental holiday. */
  holidayBridges?: Array<{ date: string; adjacentTo: "before" | "after"; holidayName: string }>;
  monthKey: string;
  unit: "days" | "amount";
  rawValue: number;
  estimatedAmount: number | null;
  calculationStatus: "calculated" | "requires_review";
  severity: "Low" | "Medium" | "High" | "Review" | null;
  reason: string | null;
  dates: string[];
  decision: {
    id: string;
    decisionStatus: string;
    decisionReason: string;
    hrNote: string;
    appliedValue: number | null;
    appliedAmount: number | null;
    /** null = never narrowed (every detected day charges); [] = all days cleared. */
    appliedDates: string[] | null;
    decidedBy: string | null;
    decidedAt: string | null;
    /** The row's revision as this screen read it — sent back so a save over someone else's change is refused. */
    updatedAt?: string;
  } | null;
  /**
   * The id of this candidate's ACTIVE pushed line, or null when it has not been
   * pushed. A pushed candidate is released to the employee's portal. It is still
   * decided from this screen (owner, 2026-12-09): the server takes the line back,
   * saves the decision and puts the line back when it is an approval, and answers
   * the line it is on now. Loaded by the candidates route from the active lines.
   */
  pushedLineId?: string | null;
  /**
   * Set when this deduction is taken from the employee's annual leave instead of salary (owner,
   * 2026-10-09): the net days charged and the comment the employee reads. Null when paid from salary.
   */
  leaveBalanceCharge?: { days: number; comment: string; chargedAt: string } | null;
  /**
   * The employee's dispute on this deduction and what was answered (owner, 2026-12-09): the dispute on
   * the deduction itself, and any on a daily deduction released for the same days. Empty when nobody
   * disputed it. Read by the candidates route through `loadDeductionRowDisputes`.
   */
  disputes?: DeductionRowDispute[];
  /**
   * What was entered in Phoenix CRM on a FLAGGED day (owner, 2026-12-09): the kind of day activity,
   * whole or half day, and the comment written on it. Empty for every other deduction, and for a
   * flagged day nothing was recorded on. Read live by the candidates route (`loadFieldDayEntries`).
   */
  dayEntries?: FieldDayEntry[];
};

/**
 * The day-of-month number for an ISO date — what the day editor's calendar cells show. The "Days and
 * dates deducted" list, the Holiday bridge cell and the same-day pill do NOT use it: there each day
 * is written in full by `deductedDayLabel` (owner, 2026-12-09).
 */
function dayOfMonth(date: string): number {
  return Number(String(date).slice(8, 10));
}

const MONTH_ABBREVIATIONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "22 Oct" — a day WITH its month. Used once a row's days run across two months: a Head Office cycle
 * row (lib/deductions/cycle.ts) holds the 22nd of the previous month → the 21st, and day numbers alone
 * would make 22 October read as 22 November.
 */
function dayWithMonth(date: string): string {
  const month = Number(String(date).slice(5, 7));
  return `${dayOfMonth(date)} ${MONTH_ABBREVIATIONS[month - 1] ?? ""}`.trim();
}

/** True when any of the row's days fall outside its own payroll month (a Head Office cycle row). */
function rowSpansMonths(row: Pick<CandidateApiRow, "monthKey" | "dates">): boolean {
  const monthKey = String(row.monthKey).slice(0, 7);
  return (row.dates ?? []).some((date) => !String(date).startsWith(monthKey));
}

/** A row's day as the reviewer reads it — the day number, or "22 Oct" on a row spanning two months. */
function rowDayLabel(row: Pick<CandidateApiRow, "monthKey" | "dates">, date: string): string {
  return rowSpansMonths(row) ? dayWithMonth(date) : String(dayOfMonth(date));
}

/**
 * A person is shown by NAME, never by an HR code — the owner's standing rule,
 * and the reason this helper exists rather than a `?? row.employeeHrId`
 * fallback. The name is resolved server-side (service.ts fills a missing one
 * from the employees directory), so this only guards the case where the person
 * genuinely has no name anywhere.
 */
function employeeLabel(row: CandidateApiRow): string {
  return row.employeeName?.trim() || "Name unavailable";
}

/**
 * The hiring date, as a plain calendar date.
 *
 * Formatted in UTC from its own Y/M/D parts and never shifted into Cairo: this
 * is a DATE column, not an instant, and running it through a timezone is how a
 * hire date lands a day early.
 */
function hireDateLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return "—";
  return stableEnGbFormatter({ day: "2-digit", month: "short", timeZone: "UTC", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/** Sunday-first, matching buildHrCalendarDays in hr-calendar/calendar-logic.ts. */
const WEEKDAY_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

/** Friday is the one day off for EVERY population — see isFieldWorkforceWeeklyOff. */
const FRIDAY_COLUMN = 5;

/**
 * The month laid out as a real calendar: leading blanks to the first weekday,
 * then every day, padded to whole weeks. Sunday-first to match the HR calendar
 * this company already reads.
 *
 * Built in UTC from the month key's own parts. A local-time Date would put the
 * first-of-month on the wrong weekday for anyone east of GMT, which silently
 * rotates the entire grid by a day.
 */
function buildMonthGrid(monthKey: string, dates: readonly string[] = []): Array<string | null> {
  const [year, month] = monthKey.split("-").map(Number);
  if (!year || !month) return [];
  // A Head Office cycle row starts on the 22nd of the PREVIOUS month — the grid starts there too, so
  // every one of its days can be seen and unticked, not only the ones inside the payroll month.
  const monthStart = Date.UTC(year, month - 1, 1);
  const earliest = dates
    .filter((date) => /^\d{4}-\d{2}-\d{2}/.test(date))
    .map((date) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))))
    .reduce((min, value) => Math.min(min, value), monthStart);
  const end = Date.UTC(year, month, 0);
  const cells: Array<string | null> = Array.from({ length: new Date(earliest).getUTCDay() }, () => null);
  for (let at = earliest; at <= end; at += 86_400_000) {
    cells.push(new Date(at).toISOString().slice(0, 10));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/**
 * "Thursday 5 Nov 2026" over "before Revolution Day" — which governmental holiday this row's day
 * touches, and on which side. Named because "flagged" alone leaves the reviewer to work out WHY, and
 * the reason is the entire justification for the deduction.
 *
 * The day is written in full, like the dates list beside it (owner, 2026-12-09: "write the Holiday
 * bridge days in full too"): a bare "5" could not be checked against the calendar the holiday sits
 * in. The day has its own line and the holiday the next, each wrapping between its own words — the
 * column is narrower than a full date at the table's floor, so the date takes two lines there.
 */
function HolidayBridgeCell({ row }: { row: CandidateApiRow }) {
  const bridges = row.holidayBridges ?? [];
  if (bridges.length === 0) return <span className="text-slate-400">—</span>;
  return (
    <span className="flex flex-col gap-1">
      {bridges.map((bridge) => (
        <span className="block break-words text-phx-xs font-bold text-orange-700" key={`${bridge.date}:${bridge.adjacentTo}`}>
          <span className="block tabular-nums">{deductedDayLabel(bridge.date)}</span>
          <span className="block">
            {bridge.adjacentTo === "before" ? "before" : "after"} {bridge.holidayName}
          </span>
        </span>
      ))}
    </span>
  );
}

function sortedDates(dates: readonly string[] | null | undefined): string[] {
  return [...(dates ?? [])].filter((date) => Number.isInteger(dayOfMonth(date)) && dayOfMonth(date) > 0).sort();
}

/** The days this candidate currently charges, per the saved decision. */
function appliedDatesOf(row: CandidateApiRow): string[] {
  return sortedDates(resolveAppliedDeductionDates(row));
}

/**
 * The detected days, each written in full on its own line — "Saturday 14 Nov 2026" (owner,
 * 2026-12-09: "do not just show 14"). A bare day number could not be checked against a calendar
 * without working out the weekday by hand. One day a line, so a date is never split from its
 * neighbour by a comma mid-wrap; a line wider than its cell wraps between its own words.
 *
 * The ones the reviewer removed are struck through rather than deleted. "14 detected, 12 charged,
 * and these are the 2 I dropped" is the sentence a reviewer needs; silently rendering only the
 * survivors makes a narrowed row indistinguishable from one that never had those days at all.
 */
function DayList({ row }: { row: CandidateApiRow }) {
  const detected = sortedDates(row.dates);
  if (detected.length === 0) return <span className="text-slate-400">—</span>;
  const applied = new Set(appliedDatesOf(row));
  return (
    <span className="block tabular-nums">
      {detected.map((date) => (
        <span className={cn("block break-words", applied.has(date) ? "text-slate-700" : "text-slate-400 line-through")} key={date}>
          {deductedDayLabel(date)}
        </span>
      ))}
    </span>
  );
}

/** The days a set of ticked dates charges on this candidate — a half-day date is 0.5, not 1. */
function tickedDays(row: CandidateApiRow, tickedDates: number): number {
  return daysForTickedDates({ rawValue: row.rawValue, detectedDates: sortedDates(row.dates).length, tickedDates });
}

/** The one-tap day values offered on a flagged day; any quarter step up to its ceiling may be typed. */
const FLAGGED_DAY_QUICK_VALUES = [0.25, 0.5, 0.75, 1] as const;

/** The day count a candidate currently charges. */
function appliedDaysOf(row: CandidateApiRow): number {
  if (row.unit !== "days") return 0;
  // A flagged day with no day value typed charges nothing — never its one-day ceiling.
  if (awaitsReviewerDays(row)) return 0;
  if (row.decision?.appliedValue != null) return row.decision.appliedValue;
  return row.decision?.appliedDates != null ? tickedDays(row, row.decision.appliedDates.length) : row.rawValue;
}

/** What this candidate currently costs — the same scaling rule the server re-derives on save. */
function appliedAmountOf(row: CandidateApiRow): number | null {
  // Null, not 0.00: nothing is proposed yet, so there is no amount to total, sort by or push.
  if (awaitsReviewerDays(row)) return null;
  if (row.decision?.appliedAmount != null) return row.decision.appliedAmount;
  if (row.unit !== "days") return row.estimatedAmount;
  return amountForDays(row, appliedDaysOf(row), row.decision?.appliedDates ?? null);
}

/**
 * What a quantity costs on this row — the same rule the server applies on save. A quantity that
 * follows the ticks is priced on what the ticked days WEIGH (a CRM Thursday is half a day); a
 * quantity the reviewer typed over the ticks scales by the count.
 */
function amountForDays(row: CandidateApiRow, days: number, tickedDates: readonly string[] | null): number | null {
  if (tickedDates != null && days === tickedDays(row, tickedDates.length)) {
    return scaleDeductionAmountToKeptDates({
      appliedDays: days,
      category: row.category,
      detectedDates: row.dates ?? [],
      estimatedAmount: row.estimatedAmount,
      keptDates: tickedDates,
      rawValue: row.rawValue,
    });
  }
  return scaleDeductionAmountToDays({ estimatedAmount: row.estimatedAmount, rawValue: row.rawValue, appliedDays: days });
}

/**
 * Tick the days that should be deducted; the quantity follows, and the amount
 * follows the quantity.
 *
 * Every detected day starts TICKED, because every detected day is what this
 * module charges today — starting empty would read as "nothing is deducted until
 * you confirm each day", quietly zeroing a month that nobody had reviewed yet.
 * So the reviewer's action here is removal, and the quantity is the count of
 * what is left unless they type over it.
 */
function DeductionDaysEditor({
  row,
  onSaved,
  onClose,
  onPushState,
}: {
  row: CandidateApiRow;
  onSaved: (candidateId: string, decision: CandidateApiRow["decision"]) => void;
  onClose: () => void;
  onPushState?: PushStateHandler;
}) {
  const detected = useMemo(() => sortedDates(row.dates), [row.dates]);
  // A FLAGGED DAY (field day review) is valued by a typed day value alone — 0.25, 0.5, 0.75 or 1 of its
  // one day (owner, 2026-12-08: "entered and decided by admin and then value is auto calculated"). It
  // has no days to tick, the box starts EMPTY, and nothing is proposed for him to accept.
  const flaggedDay = isFieldDayReviewRow(row);
  const [selected, setSelected] = useState<string[]>(() =>
    isFieldDayReviewRow(row) ? sortedDates(row.dates) : appliedDatesOf(row),
  );
  // Held as a string, not a number: a controlled number input that coerces on
  // every keystroke cannot be cleared to retype it.
  const [quantity, setQuantity] = useState<string>(() =>
    // A loan/other candidate has no days — its applied VALUE is the money, so it
    // seeds from the amount. Seeding it from the (always zero) day count would
    // offer to write the deduction down to nothing the moment it was opened.
    awaitsReviewerDays(row)
      ? ""
      : String(row.unit === "days" ? appliedDaysOf(row) : (row.decision?.appliedValue ?? row.rawValue)),
  );
  const [manualQuantity, setManualQuantity] = useState(
    () =>
      isFieldDayReviewRow(row) ||
      (row.unit === "days" && row.decision?.appliedValue != null && row.decision.appliedValue !== tickedDays(row, appliedDatesOf(row).length)),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the days were saved but payroll could not follow them (Part 2
  // already confirmed, or the resync failed) — the editor stays open to say so.
  const [payrollNotice, setPayrollNotice] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const detectedSet = useMemo(() => new Set(detected), [detected]);
  const monthGrid = useMemo(() => buildMonthGrid(row.monthKey, row.dates ?? []), [row.monthKey, row.dates]);
  const spansMonths = rowSpansMonths(row);
  const parsedQuantity = Number(quantity);
  const quantityValid = quantity.trim() !== "" && Number.isFinite(parsedQuantity) && parsedQuantity >= 0;
  // A day count is capped at what was detected; an amount at what was entered (the server refuses both).
  const enteredAmount = Math.max(row.rawValue || 0, row.estimatedAmount ?? 0);
  const overDetected =
    quantityValid &&
    (row.unit === "days" ? parsedQuantity > row.rawValue : enteredAmount > 0 && parsedQuantity > enteredAmount);
  const previewAmount =
    quantityValid && !overDetected
      ? amountForDays(row, parsedQuantity, selected)
      : null;

  function toggleDay(date: string) {
    // Computed outside the updater, not inside it: a state updater must stay
    // pure, and React may invoke it more than once.
    const next = selected.includes(date) ? selected.filter((entry) => entry !== date) : [...selected, date].sort();
    setSelected(next);
    // The point of the checkboxes: the quantity auto-populates from them. It
    // stops following only once the reviewer has typed a number of their own.
    if (!manualQuantity) setQuantity(String(tickedDays(row, next.length)));
  }

  function setAll(checked: boolean) {
    const next = checked ? [...detected] : [];
    setSelected(next);
    if (!manualQuantity) setQuantity(String(tickedDays(row, next.length)));
  }

  function resetQuantityToTicks() {
    setManualQuantity(false);
    setQuantity(String(tickedDays(row, selected.length)));
  }

  async function save() {
    if (!quantityValid) {
      setError(
        flaggedDay ? "Enter how much of this day to deduct — 0.25, 0.5, 0.75 or 1." : "Enter the number of days to deduct.",
      );
      return;
    }
    if (overDetected) {
      setError(
        row.unit === "days"
          ? `Only ${row.rawValue} ${plural(row.rawValue, "day was", "days were")} detected — you cannot deduct more than that.`
          : `The entry is for ${money(enteredAmount)} EGP — you cannot deduct more than that here. Change the entry itself.`,
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // Carry the existing decision forward untouched. This control edits the
      // days, not the verdict — re-sending the status and reason keeps a row
      // that was already "Approved for Payroll" approved, and keeps its comment.
      const status = row.decision?.decisionStatus ?? "Pending";
      const payload = await fetchJson<{ decision: DecisionSaved }>("/api/admin/deductions/decisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          candidateId: row.id,
          decisionStatus: status,
          decisionReason: row.decision?.decisionReason ?? "",
          hrNote: row.decision?.hrNote ?? "",
          appliedValue: parsedQuantity,
          appliedDates: selected,
          ...expectedRevision(row),
        }),
      });
      const notices = decisionNotices(payload.decision);
      onSaved(row.id, payload.decision);
      if (notices.length > 0) {
        setPayrollNotice(notices.join(" "));
        return;
      }
      onClose();
    } catch (saveError) {
      reportPushedLineAfterRefusal(saveError, row.id, onPushState);
      setError(saveFailureMessage(saveError, "Unable to save these days."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 border border-orange-200 bg-orange-50/50 p-3">
      {flaggedDay ? (
        <div className="space-y-2">
          <p className="text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
            Flagged for your review{detected.length > 0 ? ` · ${detected.map((date) => dayWithMonth(date)).join(", ")}` : ""}
          </p>
          <p className="text-xs font-semibold text-slate-600">
            Nothing is deducted for this day until you enter how much of it to take. The amount follows the value
            you enter. To drop it, decide it as “Do Not Take Action”.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {FLAGGED_DAY_QUICK_VALUES.filter((value) => value <= row.rawValue).map((value) => (
              <button
                className={cn(
                  "whitespace-nowrap border px-2.5 py-1 text-phx-sm font-black tabular-nums tracking-[0.04em] transition",
                  quantity.trim() !== "" && parsedQuantity === value
                    ? "border-orange-500 bg-white text-orange-600"
                    : "border-slate-300 bg-white text-slate-700 hover:border-orange-400 hover:text-orange-600",
                )}
                key={value}
                onClick={() => {
                  setQuantity(String(value));
                  setManualQuantity(true);
                }}
                type="button"
              >
                {value} day
              </button>
            ))}
          </div>
        </div>
      ) : detected.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">Days to deduct</p>
            <button
              className="whitespace-nowrap text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500 underline transition hover:text-orange-600"
              onClick={() => setAll(true)}
              type="button"
            >
              Select all
            </button>
            <button
              className="whitespace-nowrap text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500 underline transition hover:text-orange-600"
              onClick={() => setAll(false)}
              type="button"
            >
              Clear all
            </button>
          </div>
          {/* A real month calendar, not a row of chips. "Days 5, 8, 12, 14, 18…"
              tells a reviewer nothing about the SHAPE of the absence; the same
              days on a calendar immediately show whether someone missed every
              Sunday, a solid week, or scattered singles. Days the engine did not
              flag are still drawn, greyed and inert, because the gaps are half
              the picture. */}
          {/* FITS THE SCREEN. Seven `1fr` tracks inside a phone card are about 34px
              each at 375px and 27px at 320px, but every cell used to hold a 2.4rem
              (38px) floor, so the last column ran out of its own box and a 320px
              phone pushed past the card's edge. Below `sm` the calendar takes the
              full card width, the cell floor is dropped, and the tick box sits ABOVE
              the day number instead of beside it — the number is the same size, and
              the cell now needs about 17px rather than 33px. From `sm` up it is the
              compact inline calendar it always was. */}
          {spansMonths && detected.length > 0 ? (
            <p className="text-xs font-semibold text-slate-600">
              Head Office cycle — this row runs {dayWithMonth(detected[0])} to{" "}
              {dayWithMonth(detected[detected.length - 1])}. The calendar starts on the first of those days.
            </p>
          ) : null}
          <div className="block w-full border border-slate-200 bg-white p-2 sm:inline-block sm:w-auto">
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAY_LABELS.map((label, index) => (
                <div
                  className={[
                    "px-1 pb-1 text-center text-phx-sm font-black uppercase tracking-[0.06em]",
                    index === FRIDAY_COLUMN ? "text-orange-500" : "text-slate-500",
                  ].join(" ")}
                  key={label}
                >
                  {label}
                </div>
              ))}
              {monthGrid.map((date, index) => {
                if (!date) return <div className="h-9" key={`pad-${index}`} />;
                const isFriday = index % 7 === FRIDAY_COLUMN;
                if (!detectedSet.has(date)) {
                  return (
                    <div
                      className={[
                        "flex h-9 min-w-0 items-center justify-center text-xs tabular-nums sm:min-w-[2.4rem]",
                        isFriday ? "bg-orange-50/60 text-slate-300" : "text-slate-300",
                      ].join(" ")}
                      key={date}
                    >
                      {dayOfMonth(date)}
                    </div>
                  );
                }
                const checked = selectedSet.has(date);
                return (
                  <label
                    className={[
                      "flex h-9 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 whitespace-nowrap border text-xs font-bold tabular-nums transition sm:min-w-[2.4rem] sm:flex-row sm:gap-1",
                      checked
                        ? "border-orange-400 bg-white text-slate-900"
                        : "border-slate-200 bg-slate-100 text-slate-500 line-through",
                    ].join(" ")}
                    key={date}
                    title={date}
                  >
                    <input
                      checked={checked}
                      className="h-3 w-3 accent-orange-500"
                      onChange={() => toggleDay(date)}
                      type="checkbox"
                    />
                    {dayOfMonth(date)}
                  </label>
                );
              })}
            </div>
          </div>
          {/* Friday is the only day off for EVERY population — Saturday depends
              on the job title (isFieldWorkforceWeeklyOff), so it is deliberately
              not tinted here rather than asserting a rule that is wrong for half
              the company. */}
          <p className="text-phx-sm font-semibold uppercase tracking-[0.08em] text-slate-500">
            Tickable days are the ones detected · greyed days were not flagged · Friday column tinted
          </p>
        </div>
      ) : (
        <p className="text-xs font-semibold text-slate-500">
          This deduction carries no dated days — set the quantity directly.
        </p>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1">
          <span className="whitespace-nowrap text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
            {row.unit === "days" ? "Deduction quantity (days)" : "Deduction amount (EGP)"}
          </span>
          <input
            className={cn(phxFieldClassName, "w-32 tabular-nums")}
            inputMode="decimal"
            min={0}
            onChange={(event) => {
              setQuantity(event.target.value);
              setManualQuantity(true);
            }}
            max={flaggedDay ? row.rawValue : undefined}
            placeholder={flaggedDay ? "0.5" : undefined}
            step={flaggedDay ? String(FIELD_DAY_REVIEW_DAY_STEP) : "0.5"}
            type="number"
            value={quantity}
          />
        </label>

        <div className="flex flex-col gap-1">
          <span className="whitespace-nowrap text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
            {row.unit === "days" ? "Amount" : "Detected"}
          </span>
          <p className="whitespace-nowrap py-1 text-sm font-black tabular-nums text-slate-900">
            {row.unit === "days"
              ? previewAmount != null
                ? `${money(previewAmount)} EGP`
                : flaggedDay && quantity.trim() === ""
                  ? "enter the days"
                  : "requires review"
              : `${money(row.rawValue)}`}
          </p>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            className="whitespace-nowrap bg-slate-900 px-3 py-1.5 text-phx-sm font-black uppercase tracking-[0.08em] text-white transition hover:bg-slate-700 disabled:opacity-50"
            disabled={saving}
            onClick={save}
            type="button"
          >
            {saving ? "Saving…" : "Save days"}
          </button>
          <button
            className="whitespace-nowrap px-2 py-1.5 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500 transition hover:text-slate-800"
            disabled={saving}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
        </div>
      </div>

      {!flaggedDay && manualQuantity && row.unit === "days" && parsedQuantity !== tickedDays(row, selected.length) ? (
        <p className="flex flex-wrap items-center gap-2 text-phx-xs font-bold text-amber-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          You typed {quantity} but the ticked dates come to {tickedDays(row, selected.length)} {plural(tickedDays(row, selected.length), "day")} — the typed number is what gets deducted.
          <button
            className="inline-flex items-center gap-1 whitespace-nowrap uppercase tracking-[0.08em] underline transition hover:text-orange-600"
            onClick={resetQuantityToTicks}
            type="button"
          >
            <RotateCcw className="h-3 w-3" />
            Match the ticks
          </button>
        </p>
      ) : null}

      {!flaggedDay && selected.length === 0 && detected.length > 0 && parsedQuantity === 0 ? (
        <p className="text-phx-xs font-bold text-amber-800">
          No days ticked — this publishes as 0.00 EGP. To drop the deduction entirely, decide it as “Do Not Take Action”.
        </p>
      ) : null}

      {overDetected ? (
        <p className="text-phx-xs font-bold text-red-700">
          {row.unit === "days"
            ? `Only ${row.rawValue} ${plural(row.rawValue, "day was", "days were")} detected for this employee — you cannot deduct more than that.`
            : `The entry is for ${money(enteredAmount)} EGP — you cannot deduct more than that here.`}
        </p>
      ) : null}

      {error ? <p className="text-phx-xs font-semibold text-red-700">{error}</p> : null}
      {payrollNotice ? <p className="text-phx-xs font-semibold text-amber-800">{payrollNotice}</p> : null}
    </div>
  );
}

type CategoryBucket = { candidateCount: number; employeeCount: number; totalAmount: number };
type CompanySummary = {
  willPublish: Record<DeductionsCategory, CategoryBucket>;
  pending: Record<DeductionsCategory, CategoryBucket>;
  willPublishTotal: number;
  pendingTotal: number;
};

type EmployeeCategoryBucket = { days: number; amount: number; candidateCount: number };
type EmployeeSummary = {
  employeeHrId: string;
  employeeName: string | null;
  monthKey: string;
  willPublish: Partial<Record<DeductionsCategory, EmployeeCategoryBucket>>;
  pending: Partial<Record<DeductionsCategory, EmployeeCategoryBucket>>;
  willPublishTotal: number;
  pendingTotal: number;
} | null;

const DECISION_STATUSES = ["Approved for Payroll", "Do Not Take Action", "Needs Follow-up", "Disputed"] as const;

function money(value: number) {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value);
}

// DATE-ONLY (a "YYYY-MM" period key, rendered off a synthetic `Date.UTC`), which `new Date` parses as
// UTC midnight. UTC here is CORRECT and must stay: it is what stops the calendar day being shifted by a
// zone offset. Not an instant — do not "fix" this one to Cairo.
function monthLabel(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  if (!year || !month) return monthKey;
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

/**
 * The decision's revision as this screen read it, for a compare-and-set save (F-PAY-004): a decision
 * somebody else changed since — the Dispute Center, another tab — is refused instead of overwritten.
 * Sent only when the row carries one; a row with no revision saves as before.
 */
function expectedRevision(row: CandidateApiRow): { expectedUpdatedAt?: string } {
  return typeof row.decision?.updatedAt === "string" && row.decision.updatedAt ? { expectedUpdatedAt: row.decision.updatedAt } : {};
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.success === false) {
    // The refusal's own body rides on the error: a decision refused after a pushed line came off
    // says where that line stands now (pushedLineAfterRefusal).
    throw Object.assign(new Error(replyMessage(payload, `Request failed (${response.status})`)), { payload });
  }
  return payload;
}

/**
 * What the decisions route answers: the decision, the payroll notices, and — only for a deduction
 * that was PUSHED when it was decided — the line it is on now (null: no longer pushed) with one
 * sentence when the line did not go back.
 */
type DecisionSaved = CandidateApiRow["decision"] & {
  payrollNotices?: string[];
  pushedLineId?: string | null;
  pushNotice?: string | null;
};

/** Every sentence a saved decision came back with, for the row's amber notice. */
function decisionNotices(decision: DecisionSaved | null | undefined): string[] {
  return [...(decision?.payrollNotices ?? []), ...(decision?.pushNotice ? [decision.pushNotice] : [])];
}

/**
 * A REFUSED decision on a pushed deduction: where its line stands now, or `undefined` when the refusal
 * said nothing about it (the line was never touched). The server takes the line back before it saves,
 * so a save that then fails can leave the row no longer pushed — the row must show that, not the old badge.
 */
function pushedLineAfterRefusal(error: unknown): string | null | undefined {
  const payload = (error as { payload?: { pushedLineId?: unknown } } | null)?.payload;
  if (!payload || !("pushedLineId" in payload)) return undefined;
  return typeof payload.pushedLineId === "string" && payload.pushedLineId ? payload.pushedLineId : null;
}

type PushStateHandler = (candidateId: string, pushedLineId: string | null) => void;

/** Tell the tab where a pushed row's line stands after a refused decision. Nothing to tell: nothing called. */
function reportPushedLineAfterRefusal(error: unknown, candidateId: string, onPushState: PushStateHandler | undefined) {
  const after = pushedLineAfterRefusal(error);
  if (after !== undefined) onPushState?.(candidateId, after);
}

// Each collection request runs one company-wide scan. Give it the platform's own
// 300s ceiling plus a little slack, then fail with a message — the original cut of
// this screen left the button spinning with nothing shown when the request was
// killed at the gateway (#1377).
const COLLECT_REQUEST_TIMEOUT_MS = 310_000;

async function fetchJsonWithTimeout<T>(url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchJson<T>(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s — the scan is too slow to finish in one request.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

type CollectorRun = {
  key: string;
  label: string;
  state: "pending" | "running" | "done" | "failed";
  created?: number;
  skippedExisting?: number;
  warnings?: string[];
  error?: string;
};

/**
 * The row's decision. "Approved for Payroll" IS what Automated Payroll charges, pushed or not — the
 * push gate was retired on 2026-10-07 (owner), so the amber "Approved — not pushed" state this badge
 * carried for a fortnight no longer describes anything and is gone.
 */
function StatusBadge({ status }: { status: string | null }) {
  const label = status ?? "Pending";
  const tone =
    label === "Approved for Payroll"
      ? "bg-emerald-100 text-emerald-700"
      : label === "Do Not Take Action"
        ? "bg-slate-200 text-slate-700"
        : label === "Disputed"
          ? "bg-red-100 text-red-700"
          : label === "Needs Follow-up"
            ? "bg-amber-100 text-amber-700"
            : "bg-sky-50 text-sky-700";
  return (
    <span className={["inline-block rounded-full px-2 py-0.5 text-phx-sm font-black uppercase tracking-[0.1em]", tone].join(" ")}>
      {label}
    </span>
  );
}

/** Accepted favours the employee (green), rejected keeps the deduction (red), the rest still need a look. */
function rowDisputeTone(standing: DeductionRowDispute["standing"]): string {
  if (standing === "accepted") return "bg-emerald-100 text-emerald-800";
  if (standing === "rejected" || standing === "needs_attention") return "bg-red-100 text-red-700";
  if (standing === "reduced") return "bg-amber-100 text-amber-800";
  return "bg-orange-100 text-orange-700";
}

/**
 * THE EMPLOYEE'S DISPUTE, ON THE DEDUCTION'S OWN ROW (owner, 2026-12-09: "if a deduction is appeared and
 * it was disputed show this and show the approval on the dispute either approval or refuse … in the same
 * screen"). The status badge above it says what the MODULE decided; this says whether the employee argued
 * with it and what was answered — accepted, rejected, reduced, or not decided yet — with when and by whom,
 * and a link to the case. It only reports: the decision is made on the Disputes tab or in the Dispute
 * Center, never here. Words and standing come from `src/lib/dispute-center/row-disputes.ts`.
 */
function RowDisputeNote({ row }: { row: CandidateApiRow }) {
  const disputes = row.disputes ?? [];
  if (disputes.length === 0) return null;
  return (
    <div className="mt-1.5 space-y-1.5" data-row-disputes="">
      {disputes.map((dispute) => {
        const decided = dispute.standing === "accepted" || dispute.standing === "rejected" || dispute.standing === "reduced";
        const when = decided ? dispute.decidedAt : dispute.openedAt;
        return (
          <div className="min-w-0" key={`${dispute.kind}:${dispute.ref}`}>
            <span
              className={[
                "inline-block px-2 py-0.5 text-phx-sm font-black uppercase tracking-[0.1em]",
                rowDisputeTone(dispute.standing),
              ].join(" ")}
            >
              {dispute.label}
            </span>
            {dispute.kind === "daily" ? (
              <p className="mt-0.5 break-words text-phx-xs text-slate-600">
                On the daily deduction released for {dispute.dates.length === 1 ? "day" : "days"}{" "}
                {dispute.dates.map((date) => rowDayLabel(row, date)).join(", ")}
              </p>
            ) : null}
            {when ? (
              <p className="mt-0.5 break-words text-phx-xs text-slate-600">
                {decided ? "Decided" : "Opened"} {cairoInstant(when)}
                {decided && dispute.decidedByName ? ` by ${dispute.decidedByName}` : ""}
              </p>
            ) : null}
            {dispute.reopenRequested ? (
              <p className="mt-0.5 break-words text-phx-xs font-semibold text-orange-700">The employee asked to reopen it.</p>
            ) : null}
            {dispute.note ? <p className="mt-0.5 break-words text-phx-xs text-slate-600">Note: {dispute.note}</p> : null}
            <Link
              className="mt-0.5 inline-block text-phx-xs font-black uppercase tracking-[0.08em] text-slate-700 underline underline-offset-2 transition hover:text-orange-600"
              href={`/admin/disputes?kind=${dispute.kind}&case=${encodeURIComponent(dispute.ref)}`}
            >
              Open the dispute
            </Link>
          </div>
        );
      })}
    </div>
  );
}

/**
 * WHAT WAS ENTERED ON A FLAGGED DAY (owner, 2026-12-09: "in deduction module in others show me the type
 * of the admin work they entered and if their a comment also show me"). The reason above it says a day
 * activity was recorded; this says WHICH one, for how much of the day, and the words written under it —
 * the thing the day value is decided on. It rides in the row's own Reason cell, never a second row
 * (owner, 2026-10-28, "Fold in").
 *
 * The comment is the person's own typing, often Arabic and often several lines, so each line takes its
 * own direction (`dir="auto"` per line — a block-level one breaks the English half of a mixed note) and
 * wraps; nothing is cut. "No comment written" is said out loud, because an admin day with no
 * explanation is itself what he is looking for — and it must not read like a comment that failed to
 * load, which has its own line.
 */
function RowDayEntries({ row, unavailable }: { row: CandidateApiRow; unavailable: boolean }) {
  if (!isFieldDayReviewRow(row)) return null;
  const entries = row.dayEntries ?? [];
  if (entries.length === 0) {
    return unavailable ? (
      <p className="mt-1.5 break-words text-phx-xs font-semibold text-amber-800" data-row-day-entries="unavailable">
        What was entered in Phoenix CRM could not be read just now. Reload the page.
      </p>
    ) : null;
  }
  return (
    <div className="mt-1.5 space-y-1.5" data-row-day-entries="">
      {entries.map((entry, index) => (
        <div className="min-w-0 border-l-2 border-slate-300 pl-2" key={`${entry.date}:${entry.activity}:${index}`}>
          <p className="break-words text-phx-xs font-black uppercase tracking-[0.08em] text-slate-500">Entered in Phoenix CRM</p>
          <p className="break-words font-semibold text-slate-900">
            {entry.activity} · {entry.recordedFor}
          </p>
          {entry.comment ? (
            <>
              <p className="mt-1 break-words text-phx-xs font-black uppercase tracking-[0.08em] text-slate-500">Comment</p>
              <p className="break-words text-slate-800">
                {entry.comment.split(/\r?\n/).map((line, lineIndex) => (
                  <span className="block min-h-[0.5em]" dir="auto" key={lineIndex}>
                    {line}
                  </span>
                ))}
              </p>
            </>
          ) : (
            <p className="mt-1 break-words text-slate-500">No comment written.</p>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Each decision reads as what it does: Approve is the approve green (it charges the employee),
 * Disputed the danger red, the other two neutral. Four identical black buttons made "Approve for
 * Payroll" and "Do Not Take Action" — the two opposite answers — look the same at a glance.
 */
function decisionButtonTone(status: (typeof DECISION_STATUSES)[number]): string {
  if (status === "Approved for Payroll") return phxButtonApproveDenseClassName;
  if (status === "Disputed") return phxButtonDangerDenseClassName;
  if (status === "Needs Follow-up") return "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100";
  return "border-slate-300 bg-white text-slate-700 hover:border-slate-500";
}

function CandidateDecideRow({
  row,
  canDecide,
  onDecided,
  onPushState,
}: {
  row: CandidateApiRow;
  canDecide: boolean;
  onDecided: (candidateId: string, decision: CandidateApiRow["decision"]) => void;
  onPushState?: PushStateHandler;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(row.decision?.decisionReason ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the decision is saved but could NOT reach Automated Payroll (Part 2 already confirmed, or
  // the step could not be updated). The decision is what payroll charges, so saying nothing here would
  // leave this page reading "Approved" while payroll pays the old figure.
  const [payrollNotice, setPayrollNotice] = useState<string | null>(null);

  async function decide(status: (typeof DECISION_STATUSES)[number]) {
    // The comment is optional (owner, 2026-11-09) — a blank box saves a decision with no comment,
    // and the employee portal then shows no HR answer on that deduction.
    const effectiveReason = reason.trim();
    setSubmitting(true);
    setError(null);
    setPayrollNotice(null);
    try {
      const payload = await fetchJson<{ decision: DecisionSaved }>("/api/admin/deductions/decisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateId: row.id, decisionStatus: status, decisionReason: effectiveReason, ...expectedRevision(row) }),
      });
      onDecided(row.id, payload.decision);
      const notices = decisionNotices(payload.decision);
      setPayrollNotice(notices.length > 0 ? notices.join(" ") : null);
      setOpen(false);
    } catch (decideError) {
      reportPushedLineAfterRefusal(decideError, row.id, onPushState);
      setError(saveFailureMessage(decideError, "Unable to record this decision."));
    } finally {
      setSubmitting(false);
    }
  }

  if (!canDecide) return null;

  return (
    <div className="mt-1.5">
      {payrollNotice && !open ? (
        <p className="mb-1 text-phx-xs font-semibold text-amber-800">{payrollNotice}</p>
      ) : null}
      {open ? (
        <div className="space-y-1.5 rounded-sm border border-slate-200 bg-slate-50 p-2">
          <input
            className={phxFieldClassName}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Comment (optional)"
            value={reason}
          />
          {error ? <p className="text-phx-xs font-semibold text-red-700">{error}</p> : null}
          <div className="flex flex-wrap gap-1.5">
            {DECISION_STATUSES.map((status) => (
              <button
                className={cn(
                  "border px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] transition disabled:opacity-50",
                  decisionButtonTone(status),
                )}
                disabled={submitting}
                key={status}
                onClick={() => decide(status)}
                type="button"
              >
                {status}
              </button>
            ))}
            <button
              className="rounded-sm px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500"
              disabled={submitting}
              onClick={() => setOpen(false)}
              type="button"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          className="rounded-sm border border-slate-300 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-700 transition hover:border-orange-400 hover:text-orange-600"
          onClick={() => setOpen(true)}
          type="button"
        >
          Decide
        </button>
      )}
    </div>
  );
}

/** What the server says taking one deduction from annual leave would do (GET /api/admin/deductions/leave-balance). */
type LeaveBalancePreviewApi = {
  employeeHrId: string;
  dueDays: number;
  /** Annual leave left before the charge — below zero for someone already overdrawn. */
  availableDays: number | null;
  chargeDays: number;
  salaryDays: number;
  /** Annual leave left after the charge, below zero when the balance does not hold it. */
  balanceAfterDays: number | null;
  /** How many of the charged days the balance does not hold. */
  overdrawnDays: number;
  periodStart: string | null;
  refusal: string | null;
  alreadyCleared: boolean;
  uncollectedDays: number;
  withinFirstSixMonths: boolean;
  employeeHasLeft: boolean;
  lastWorkingDate: string | null;
};

/**
 * Which rows offer the button: one of `LEAVE_BALANCE_CATEGORIES`, counted in days. The list is
 * imported rather than written again here — the server, the decide guard and the database function
 * read the same one, and a tab that shows a button the server then refuses is the drift that matters.
 */
function canTakeFromLeaveBalance(row: CandidateApiRow): boolean {
  return isLeaveBalanceCategory(row.category) && row.unit === "days";
}

function daysText(days: number): string {
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** A balance figure, which can be below zero: a real minus sign, never a hyphen that reads as a dash. */
function balanceText(days: number): string {
  const shown = Math.round(Math.abs(days) * 1000) / 1000;
  return `${days < 0 ? "−" : ""}${shown} day${shown === 1 ? "" : "s"}`;
}

/**
 * Said whenever a charge takes the balance below zero (owner, 2026-12-09: "even if employee have no
 * balance make his balance negative if i chose this option"). It never blocks — that is the point of
 * the ruling — but a balance going negative is the one thing about the charge the row cannot show.
 */
function BalanceBelowZeroNotice({ overdrawnDays }: { overdrawnDays: number }) {
  return (
    <p className="text-phx-xs font-semibold text-amber-800">
      The balance does not hold {daysText(overdrawnDays)} of this, so it goes below zero. Nothing stays on salary, and the
      leave earned next pays those days back first.
    </p>
  );
}

/**
 * Says the person has LEFT — in the charge dialog AND in the already-charged view (owner,
 * 2026-10-09: allow it, but say he has left). It never blocks the charge; what was missing was the
 * words. Measured on production the same day: 3 of the 16 September Unpaid Vacation rows belong to
 * people who have left, and two of them were being offered 5 and 1.25 days of balance with nothing
 * on screen to say so.
 */
function EmployeeHasLeftNotice({ lastWorkingDate }: { lastWorkingDate: string | null }) {
  // hireDateLabel is this file's date-only renderer — UTC parts through stableEnGbFormatter, which
  // is what keeps an en-GB "Sep"/"Sept" month out of React hydration error #418. A last working day
  // is the same kind of column, so it is rendered by the same function, never by a second one.
  const label = hireDateLabel(lastWorkingDate);
  const when = label === "—" ? "" : label;
  return (
    <p className="text-phx-xs font-semibold text-amber-800">
      This employee has left the company{when ? ` on ${when}` : ""}. The charge still goes through, but it spends a
      balance the final settlement may already have paid out, and the Vacation Report cannot show it — the Entitlements
      tab lists active employees, so someone who has left has no row there.
    </p>
  );
}

/**
 * "Deduct from leave balance" and "Return to salary" (owner, 2026-10-09). The comment is required: it
 * is what the employee reads, as written, in their Vacation Report. The confirmation shows what the
 * server worked out — how much annual leave there is, how many days come off it and what is left,
 * below zero when the balance does not hold them (owner, 2026-12-09) — before anything is saved.
 */
function LeaveBalanceControl({
  row,
  onChanged,
}: {
  row: CandidateApiRow;
  /** `noticed`: the save came back with something to read, so the row must stay on screen. */
  onChanged: (noticed: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  // 🔴 A charge clears the row for payroll. When that month's sheet was already confirmed the salary
  // figure stays on it, and the server answers with a sentence saying so. Dropped, the day comes off
  // leave AND off salary with nothing said — and since 2026-12-09 EVERY charge clears the row, not
  // only one the balance fully covered.
  const [payrollNotice, setPayrollNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<LeaveBalancePreviewApi | null>(null);
  const [comment, setComment] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 🔴 An ALREADY-CHARGED row never opens the dialog, so without this read `preview` stays null
  // there for ever and any notice hung off it is a silently dead branch. It is read once, only for
  // the rows that carry a charge — 6 of them on production on 2026-10-09 — because "this person has
  // left" is exactly what the Return to salary button beside it needs to say.
  useEffect(() => {
    if (!row.leaveBalanceCharge) return;
    let live = true;
    void fetchJson<{ preview: LeaveBalancePreviewApi }>(
      `/api/admin/deductions/leave-balance?candidateId=${encodeURIComponent(row.id)}`,
    )
      .then((payload) => {
        if (live) setPreview(payload.preview);
      })
      // Silent on purpose: the badge, the comment and the Return button below do not depend on it.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [row.id, row.leaveBalanceCharge]);

  const charged = row.leaveBalanceCharge ?? null;
  if (!charged && !canTakeFromLeaveBalance(row)) return null;

  async function openDialog() {
    setOpen(true);
    setError(null);
    setPreview(null);
    setLoading(true);
    try {
      const payload = await fetchJson<{ preview: LeaveBalancePreviewApi }>(
        `/api/admin/deductions/leave-balance?candidateId=${encodeURIComponent(row.id)}`,
      );
      setPreview(payload.preview);
    } catch (previewError) {
      setError(readFailureMessage(previewError, "Unable to read the leave balance."));
    } finally {
      setLoading(false);
    }
  }

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const payload = await fetchJson<{ decision?: DecisionSaved | null }>("/api/admin/deductions/leave-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateId: row.id, ...body }),
      });
      const notices = decisionNotices(payload.decision);
      setPayrollNotice(notices.length > 0 ? notices.join(" ") : null);
      setOpen(false);
      setComment("");
      onChanged(notices.length > 0);
    } catch (sendError) {
      setError(saveFailureMessage(sendError, "Unable to change the leave balance."));
    } finally {
      setBusy(false);
    }
  }

  if (charged) {
    return (
      <div className="mt-1.5 space-y-1">
        <span className="inline-block rounded-full bg-sky-100 px-2 py-0.5 text-phx-sm font-black uppercase tracking-[0.1em] text-sky-800">
          From leave balance · {daysText(charged.days)}
        </span>
        <p className="text-phx-xs text-slate-600">{charged.comment}</p>
        <button
          className="border border-slate-300 px-2 py-1 text-left text-phx-sm font-black uppercase tracking-[0.08em] text-slate-700 transition hover:border-orange-400 hover:text-orange-600 disabled:opacity-50"
          disabled={busy}
          onClick={() => send({ action: "return" })}
          type="button"
        >
          {busy ? "Returning…" : "Return to salary"}
        </button>
        {preview?.employeeHasLeft ? <EmployeeHasLeftNotice lastWorkingDate={preview.lastWorkingDate} /> : null}
        {payrollNotice ? <p className="break-words text-phx-xs font-semibold text-amber-800">{payrollNotice}</p> : null}
        {error ? <p className="text-phx-xs font-semibold text-red-700">{error}</p> : null}
      </div>
    );
  }

  if (!open) {
    return (
      <div className="mt-1.5 space-y-1">
        <button
          className="border border-sky-300 px-2 py-1 text-left text-phx-sm font-black uppercase tracking-[0.08em] text-sky-800 transition hover:border-sky-500 hover:bg-sky-50"
          onClick={openDialog}
          type="button"
        >
          Deduct from leave balance
        </button>
        {payrollNotice ? <p className="break-words text-phx-xs font-semibold text-amber-800">{payrollNotice}</p> : null}
      </div>
    );
  }

  return (
    <div className="mt-1.5 space-y-1.5 rounded-sm border border-slate-200 bg-slate-50 p-2">
      {loading ? <p className="text-phx-xs text-slate-500">Reading the annual leave balance…</p> : null}
      {preview ? (
        preview.refusal ? (
          <p className="text-phx-xs font-semibold text-amber-800">{preview.refusal}</p>
        ) : (
          <>
            <p className="text-phx-xs text-slate-700">
              Annual leave left: {preview.availableDays == null ? "unknown" : balanceText(preview.availableDays)}. This takes{" "}
              <span className="font-black">{daysText(preview.chargeDays)}</span> from leave
              {preview.balanceAfterDays != null ? (
                <>
                  , leaving <span className="font-black">{balanceText(preview.balanceAfterDays)}</span>
                </>
              ) : null}
              {preview.salaryDays > 0 ? (
                <>
                  {" "}
                  and <span className="font-black">{daysText(preview.salaryDays)}</span> stay on salary
                </>
              ) : null}
              {preview.uncollectedDays > 0 ? (
                <>
                  {" "}
                  and <span className="font-black">{daysText(preview.uncollectedDays)}</span> stay cleared, reaching no salary
                </>
              ) : null}
              .
            </p>
            {preview.overdrawnDays > 0 ? <BalanceBelowZeroNotice overdrawnDays={preview.overdrawnDays} /> : null}
            {preview.alreadyCleared ? (
              <p className="text-phx-xs font-semibold text-amber-800">
                This row is already cleared, so nothing is on salary — the charge only takes the day off the leave balance,
                and the row stays cleared. Return to salary puts it back to Pending.
              </p>
            ) : null}
            {preview.withinFirstSixMonths ? (
              <p className="text-phx-xs font-semibold text-amber-800">
                Still inside the first six months, so this spends days already accrued but not yet available to request.
              </p>
            ) : null}
            {preview.employeeHasLeft ? <EmployeeHasLeftNotice lastWorkingDate={preview.lastWorkingDate} /> : null}
          </>
        )
      ) : null}
      <label className="block">
        <span className={phxLabelClassName}>
          Comment for the employee<span className={phxRequiredMarkClassName}>*</span>
        </span>
        <textarea
          className={phxTextareaClassName}
          onChange={(event) => setComment(event.target.value)}
          placeholder="The employee reads this exactly as written, in their Vacation Report"
          rows={2}
          value={comment}
        />
      </label>
      {error ? <p className="text-phx-xs font-semibold text-red-700">{error}</p> : null}
      <div className="flex flex-wrap gap-1.5">
        <button
          className="rounded-sm bg-slate-900 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-white transition hover:bg-slate-700 disabled:opacity-50"
          disabled={busy || loading || !preview || Boolean(preview.refusal) || !comment.trim()}
          onClick={() => send({ action: "charge", comment })}
          type="button"
        >
          {busy ? "Saving…" : "Deduct from leave"}
        </button>
        <button
          className="rounded-sm px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500"
          disabled={busy}
          onClick={() => setOpen(false)}
          type="button"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

const BULK_DECIDE_CONCURRENCY = 3;

/**
 * Decide every ticked candidate with ONE decision and ONE reason.
 *
 * It posts to the same `/api/admin/deductions/decisions` route the single Decide button uses, one
 * candidate per request, so every rule that route carries — the permission, the reason requirement,
 * a pushed line taken back and put back around the decision, the payroll resync on a decision made
 * after a step was confirmed — applies to each row exactly as it does one at a time. No days are sent: a reviewer's saved day selection
 * on a row is left as it is, and the amount is still derived server-side. A failure on one row never
 * stops the others, and only the rows that succeeded are un-ticked, so the failures stay selected
 * for a retry.
 */
/**
 * Two rows charging one employee on one day — see lib/deductions/day-overlap.ts.
 *
 * Each shared day is written in full on its own line under the label — "Saturday 14 Nov 2026" —
 * like the dates list and the Holiday bridge cell (owner, 2026-12-09: "write the Same day pill days
 * in full too"). A bare "14" did not say which row's day to clear on a Head Office cycle row, whose
 * days run across two months. The dates are NOT capitals: in the label's own spaced capitals
 * "WEDNESDAY" would be wider than the Reason column at the table's floor, and a single word cannot
 * wrap. In the Holiday bridge cell's type the widest word is narrower than the label's "ANOTHER".
 */
function SameDayBadge({ overlap }: { overlap: SameDayOverlap | undefined }) {
  if (!overlap) return null;
  return (
    <span className="mb-1 mr-1.5 inline-block break-words rounded-sm border border-red-300 bg-red-50 px-2 py-0.5 text-phx-sm font-black uppercase tracking-[0.08em] text-red-700">
      <span className="block">Same day on another row</span>
      {overlap.dates.map((date) => (
        <span className="block text-phx-xs font-bold normal-case tracking-normal tabular-nums" key={date}>
          {deductedDayLabel(date)}
        </span>
      ))}
    </span>
  );
}

function BulkDecideBar({
  selectedRows,
  overlaps,
  onDecided,
  onFinished,
  onPushState,
  onReload,
}: {
  selectedRows: CandidateApiRow[];
  overlaps: ReadonlyMap<string, SameDayOverlap>;
  onDecided: (candidateId: string, decision: CandidateApiRow["decision"]) => void;
  onFinished: (succeededIds: string[]) => void;
  onPushState?: PushStateHandler;
  /** Re-read the tab: a leave-balance charge changes the row's badge, which only the server can say. */
  onReload: () => void;
}) {
  const [reason, setReason] = useState("");
  const [pendingStatus, setPendingStatus] = useState<(typeof DECISION_STATUSES)[number] | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [summary, setSummary] = useState<{
    ok: number;
    failed: Array<{ name: string; message: string }>;
    notices: number;
    /** What was done, in the words the result line prints. */
    done?: string;
    /** Leave-balance charges whose save came back with a payroll notice — said in full, by name. */
    noticeLines?: Array<{ name: string; message: string }>;
  } | null>(null);
  // "Deduct from leave balance" on the ticked rows (owner, 2026-12-09). `loading` while each row's
  // preview is read; the plan is what the confirmation shows and what the save sends.
  const [leaveState, setLeaveState] = useState<{ key: string; plan: BulkLeaveBalancePlan | "loading" } | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const count = selectedRows.length;
  const leaveRows = selectedRows.filter(canBulkTakeFromLeaveBalance);
  // The plan belongs to the ticks it was read for. Ticking or unticking a row drops it, so a
  // confirmation can never be pressed on a list the screen is no longer showing.
  const leaveKey = leaveRows.map((row) => row.id).join(",");
  const leavePlan = leaveState && leaveState.key === leaveKey ? leaveState.plan : null;

  async function readLeavePlan() {
    const rows = leaveRows;
    const key = leaveKey;
    setPendingStatus(null);
    setSummary(null);
    setLeaveError(null);
    setLeaveState({ key, plan: "loading" });
    setProgress(0);
    const previews: BulkLeaveBalancePreview[] = [];
    let cursor = 0;
    async function worker() {
      while (cursor < rows.length) {
        const row = rows[cursor++];
        try {
          const payload = await fetchJson<{ preview: LeaveBalancePreviewApi }>(
            `/api/admin/deductions/leave-balance?candidateId=${encodeURIComponent(row.id)}`,
          );
          previews.push({
            candidateId: row.id,
            employeeHrId: payload.preview.employeeHrId,
            employeeName: employeeLabel(row),
            chargeDays: payload.preview.chargeDays,
            availableDays: payload.preview.availableDays,
            periodStart: payload.preview.periodStart,
            refusal: payload.preview.refusal,
            alreadyCleared: payload.preview.alreadyCleared,
            withinFirstSixMonths: payload.preview.withinFirstSixMonths,
            employeeHasLeft: payload.preview.employeeHasLeft,
          });
        } catch (previewError) {
          // A row whose balance could not be read is listed with the reason and is not sent.
          previews.push({
            candidateId: row.id,
            employeeHrId: "",
            employeeName: employeeLabel(row),
            chargeDays: 0,
            availableDays: null,
            periodStart: null,
            refusal: readFailureMessage(previewError, "Unable to read the leave balance."),
            alreadyCleared: false,
            withinFirstSixMonths: false,
            employeeHasLeft: false,
          });
        }
        setProgress((current) => current + 1);
      }
    }
    await Promise.all(Array.from({ length: Math.min(BULK_DECIDE_CONCURRENCY, rows.length) }, () => worker()));
    // Rows come back in the order the reads finished; the plan is built in the order they are shown.
    const order = new Map(rows.map((row, index) => [row.id, index]));
    previews.sort((left, right) => (order.get(left.candidateId) ?? 0) - (order.get(right.candidateId) ?? 0));
    setLeaveState({ key, plan: planBulkLeaveBalanceCharge(previews) });
  }

  async function applyLeave(plan: BulkLeaveBalancePlan) {
    const comment = reason.trim();
    if (!comment) {
      setLeaveError("Write the comment the employees will read.");
      return;
    }
    const nameById = new Map(selectedRows.map((row) => [row.id, employeeLabel(row)]));
    setRunning(true);
    setLeaveError(null);
    setSummary(null);
    setProgress(0);
    const succeeded: string[] = [];
    const failed: Array<{ name: string; message: string }> = [];
    // 🔴 Read, never dropped: a charge on a row whose month's payroll sheet is already confirmed
    // leaves the salary figure on the sheet, and this is the only place the batch can say so.
    const noticed: Array<{ name: string; message: string }> = [];
    let cursor = 0;

    // One employee's rows are saved one after another — each charge re-reads the balance, and the
    // database refuses a save whose figures moved underneath it. Different employees run side by side.
    async function worker() {
      while (cursor < plan.queues.length) {
        const queue = plan.queues[cursor++];
        for (const candidateId of queue) {
          try {
            const payload = await fetchJson<{ decision?: DecisionSaved | null }>("/api/admin/deductions/leave-balance", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ candidateId, action: "charge", comment }),
            });
            succeeded.push(candidateId);
            const notices = decisionNotices(payload.decision);
            if (notices.length > 0) {
              noticed.push({ name: nameById.get(candidateId) ?? "Name unavailable", message: notices.join(" ") });
            }
          } catch (chargeError) {
            failed.push({
              name: nameById.get(candidateId) ?? "Name unavailable",
              message: saveFailureMessage(chargeError, "Unable to change the leave balance."),
            });
          }
          setProgress((current) => current + 1);
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(BULK_DECIDE_CONCURRENCY, plan.queues.length) }, () => worker()));
    setRunning(false);
    setLeaveState(null);
    setSummary({ ok: succeeded.length, failed, notices: 0, noticeLines: noticed, done: "Taken from the annual leave balance on" });
    if (failed.length === 0) setReason("");
    onFinished(succeeded);
    if (succeeded.length > 0) onReload();
  }

  const leavePlanReady = leavePlan && leavePlan !== "loading" ? leavePlan : null;
  const leaveOpen = leavePlan !== null;
  const totalAmount = selectedRows.reduce((sum, row) => sum + (appliedAmountOf(row) ?? 0), 0);
  // Employees for whom BOTH rows of a same-day pair are ticked: approving them together double-charges.
  const selectedIdSet = new Set(selectedRows.map((row) => row.id));
  const clashingNames = [
    ...new Set(
      selectedRows
        .filter((row) => overlaps.get(row.id)?.otherIds.some((otherId) => selectedIdSet.has(otherId)))
        .map((row) => employeeLabel(row)),
    ),
  ];

  async function apply(status: (typeof DECISION_STATUSES)[number]) {
    const rows = selectedRows;
    // The comment is optional (owner, 2026-11-09), exactly as on the single Decide button.
    const effectiveReason = reason.trim();
    setRunning(true);
    setSummary(null);
    setProgress(0);
    const succeeded: string[] = [];
    const failed: Array<{ name: string; message: string }> = [];
    let notices = 0;
    let cursor = 0;

    async function worker() {
      while (cursor < rows.length) {
        const row = rows[cursor++];
        try {
          const payload = await fetchJson<{ decision: DecisionSaved }>("/api/admin/deductions/decisions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ candidateId: row.id, decisionStatus: status, decisionReason: effectiveReason, ...expectedRevision(row) }),
          });
          onDecided(row.id, payload.decision);
          succeeded.push(row.id);
          notices += (payload.decision?.payrollNotices ?? []).length > 0 ? 1 : 0;
        } catch (decideError) {
          reportPushedLineAfterRefusal(decideError, row.id, onPushState);
          failed.push({
            name: employeeLabel(row),
            message: saveFailureMessage(decideError, "Unable to record this decision."),
          });
        }
        setProgress((current) => current + 1);
      }
    }

    await Promise.all(Array.from({ length: Math.min(BULK_DECIDE_CONCURRENCY, rows.length) }, () => worker()));
    setRunning(false);
    setPendingStatus(null);
    setSummary({ ok: succeeded.length, failed, notices });
    if (failed.length === 0) setReason("");
    onFinished(succeeded);
  }

  if (count === 0 && !summary) return null;

  return (
    <div className="space-y-2 border-b border-slate-200 bg-orange-50/60 px-4 py-3">
      {count > 0 ? (
        <>
          <p className="text-xs font-black uppercase tracking-[0.1em] text-slate-800">
            {count} selected · {money(totalAmount)} EGP
          </p>
          <input
            className={phxFieldClassName}
            disabled={running}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Comment (optional, applied to all selected)"
            value={reason}
          />
          {leaveOpen ? (
            <div className="space-y-1.5 border border-slate-300 bg-white p-2">
              {leavePlan === "loading" ? (
                <p className="text-xs font-semibold text-slate-600">
                  Reading the annual leave balance — {progress} of {leaveRows.length}
                </p>
              ) : null}
              {leavePlanReady ? (
                <>
                  <p className="text-xs font-semibold text-slate-800">
                    {leavePlanReady.totalRows > 0
                      ? `Take ${leavePlanReady.totalRows} deduction${leavePlanReady.totalRows === 1 ? "" : "s"} (${daysText(leavePlanReady.totalDays)}) from the annual leave balance? Nothing stays on salary.`
                      : "None of the selected deductions can be taken from the annual leave balance."}
                  </p>
                  {count > leaveRows.length ? (
                    <p className="text-xs font-semibold text-slate-600">
                      {count - leaveRows.length} of the selected row{count - leaveRows.length === 1 ? " is" : "s are"} left as{" "}
                      {count - leaveRows.length === 1 ? "it is" : "they are"} — another kind of deduction, or already released to the
                      employee.
                    </p>
                  ) : null}
                  {leavePlanReady.belowZeroLines > 0 ? (
                    <p className="text-xs font-semibold text-amber-800">
                      {leavePlanReady.belowZeroLines} balance{leavePlanReady.belowZeroLines === 1 ? "" : "s"} will go below zero, marked
                      below. The leave earned next pays those days back first.
                    </p>
                  ) : null}
                  {leavePlanReady.alreadyClearedRows > 0 ? (
                    <p className="text-xs font-semibold text-amber-800">
                      {leavePlanReady.alreadyClearedRows} of them {leavePlanReady.alreadyClearedRows === 1 ? "is" : "are"} already cleared, so
                      nothing is on salary — the charge only takes the leave day, and the row stays cleared.
                    </p>
                  ) : null}
                  {leavePlanReady.lines.length > 0 ? (
                    <ul className="space-y-0.5">
                      {leavePlanReady.lines.map((line) => (
                        <li className="break-words text-xs text-slate-700" key={line.key}>
                          <span className="font-semibold text-slate-900">{line.employeeName}</span> · {daysText(line.chargeDays)}
                          {line.balanceBeforeDays != null && line.balanceAfterDays != null ? (
                            <>
                              {" "}
                              · balance {balanceText(line.balanceBeforeDays)} →{" "}
                              <span className={cn("font-black", line.balanceAfterDays < 0 ? "text-amber-800" : "text-slate-900")}>
                                {balanceText(line.balanceAfterDays)}
                              </span>
                            </>
                          ) : null}
                          {line.withinFirstSixMonths ? " · first six months" : ""}
                          {line.employeeHasLeft ? " · has left the company" : ""}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {leavePlanReady.refused.map((entry) => (
                    <p className="break-words text-xs font-semibold text-red-700" key={entry.candidateId}>
                      {entry.employeeName}: {entry.reason} Left as it is.
                    </p>
                  ))}
                </>
              ) : null}
              {leavePlanReady && leavePlanReady.totalRows > 0 && !reason.trim() ? (
                <p className="text-xs font-semibold text-slate-700">
                  Write the comment in the box above first — it is required here, and each employee reads it exactly as written.
                </p>
              ) : null}
              {leaveError ? <p className="text-xs font-semibold text-red-700">{leaveError}</p> : null}
              <div className="flex flex-wrap gap-1.5">
                {leavePlanReady && leavePlanReady.totalRows > 0 ? (
                  <button
                    className="rounded-sm bg-slate-900 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-white transition hover:bg-slate-700 disabled:opacity-50"
                    disabled={running || !reason.trim()}
                    onClick={() => applyLeave(leavePlanReady)}
                    type="button"
                  >
                    {running ? `Saving ${progress} of ${leavePlanReady.totalRows}` : "Confirm — deduct from leave"}
                  </button>
                ) : null}
                <button
                  className="rounded-sm px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500"
                  disabled={running}
                  onClick={() => setLeaveState(null)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : pendingStatus ? (
            <div className="space-y-1.5 border border-slate-300 bg-white p-2">
              <p className="text-xs font-semibold text-slate-800">
                Record “{pendingStatus}” on {count} deduction{count === 1 ? "" : "s"} ({money(totalAmount)} EGP)?
              </p>
              {clashingNames.length > 0 && pendingStatus === "Approved for Payroll" ? (
                <p className="text-xs font-semibold text-red-700">
                  Two of the selected rows charge the same day for {clashingNames.join(", ")}. Approving both charges that day twice — untick one first.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                <button
                  className="rounded-sm bg-slate-900 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-white transition hover:bg-slate-700 disabled:opacity-50"
                  disabled={running}
                  onClick={() => apply(pendingStatus)}
                  type="button"
                >
                  {running ? `Saving ${progress} of ${count}` : `Confirm — ${pendingStatus}`}
                </button>
                <button
                  className="rounded-sm px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500"
                  disabled={running}
                  onClick={() => setPendingStatus(null)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {DECISION_STATUSES.map((status) => (
                <button
                  className="rounded-sm bg-slate-900 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-white transition hover:bg-slate-700 disabled:opacity-50"
                  disabled={running}
                  key={status}
                  onClick={() => setPendingStatus(status)}
                  type="button"
                >
                  {status}
                </button>
              ))}
              {/* Shown only when a ticked row can take it: one of the four leave-balance kinds, counted
                  in days, not released and not charged already (canBulkTakeFromLeaveBalance). */}
              {leaveRows.length > 0 ? (
                <button
                  className="border border-sky-300 bg-white px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-sky-800 transition hover:border-sky-500 hover:bg-sky-50 disabled:opacity-50"
                  disabled={running}
                  onClick={readLeavePlan}
                  type="button"
                >
                  Deduct from leave balance
                </button>
              ) : null}
            </div>
          )}
        </>
      ) : null}
      {summary ? (
        <div className="space-y-1">
          {summary.ok > 0 ? (
            <p className="text-xs font-semibold text-emerald-800">
              {summary.done ?? "Decision recorded on"} {summary.ok} deduction{summary.ok === 1 ? "" : "s"}.
            </p>
          ) : null}
          {summary.notices > 0 ? (
            <p className="text-xs font-semibold text-amber-800">
              {summary.notices} of them could not reach Automated Payroll — open the row to read why.
            </p>
          ) : null}
          {(summary.noticeLines ?? []).map((entry, index) => (
            <p className="break-words text-xs font-semibold text-amber-800" key={`notice-${entry.name}-${index}`}>
              {entry.name}: {entry.message}
            </p>
          ))}
          {summary.failed.map((entry, index) => (
            <p className="text-xs font-semibold text-red-700" key={`${entry.name}-${index}`}>
              {entry.name}: {entry.message}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Would the server accept a PUSH for this row right now? The server's own rule, isEligibleForPush
 * (calculations.ts): ONLY a deduction "Approved for Payroll", whatever its category (owner,
 * 2026-12-09 — "No, approve first"). Until then a no-field-work day offered Push while still
 * Pending, so the rep was told of a deduction payroll was not charging. This decides when to OFFER
 * the button; the server refuses the write on the same rule.
 */
function eligibleForPush(row: CandidateApiRow): boolean {
  return isEligibleForPush(row);
}

/**
 * The per-line PUSH / WITHDRAW control — the owner's "push per one person, per
 * one deduction, push two and leave one" (2026-09-22).
 *
 * A pushed line is the SINGLE gate for pay and for the employee's portal, and it
 * fires the employee + manager-chain notification. So this is money: it shows a
 * plain "Push" only where the row is approved AND has a computable amount, and
 * once pushed it shows a "Pushed" badge with a "Withdraw" that pulls the line
 * back. A pushed row is still decided beside it — see handleDecided. No amount or category
 * is ever spoken by the notification — that lives behind the self-only portal.
 *
 * It talks to the API directly (not fetchJson) so a no-op withdraw — the line was
 * already gone — still lands on the desired end-state (not pushed) instead of
 * reading as an error.
 */
function PushControl({
  row,
  onPushChange,
}: {
  row: CandidateApiRow;
  onPushChange: (candidateId: string, pushedLineId: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function push() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/deductions/push", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthKey: row.monthKey, candidateId: row.id }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        message?: string;
        line?: { lineId?: string };
      };
      const lineId = payload.line?.lineId;
      if (!response.ok || payload.success === false || !lineId) {
        throw new Error(replyMessage(payload, `Push failed (${response.status})`));
      }
      onPushChange(row.id, String(lineId));
    } catch (pushError) {
      setError(saveFailureMessage(pushError, "Unable to push this deduction."));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (!row.pushedLineId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/deductions/push", {
        method: "DELETE",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineId: row.pushedLineId }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
      // A no-op withdraw (the line was already withdrawn elsewhere) returns 200
      // with success:false, and the end-state is still "not pushed" — only a real
      // HTTP error is a failure worth showing.
      if (!response.ok) {
        throw new Error(replyMessage(payload, `Withdraw failed (${response.status})`));
      }
      onPushChange(row.id, null);
    } catch (withdrawError) {
      setError(saveFailureMessage(withdrawError, "Unable to withdraw this deduction."));
    } finally {
      setBusy(false);
    }
  }

  if (row.pushedLineId) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-100 px-2 py-0.5 text-phx-sm font-black uppercase tracking-[0.1em] text-emerald-700">
          <CheckCircle2 className="h-3 w-3" />
          Pushed
        </span>
        <button
          className="whitespace-nowrap border border-red-300 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-red-700 transition hover:border-red-500 hover:bg-red-50 disabled:opacity-50"
          disabled={busy}
          onClick={withdraw}
          type="button"
        >
          {busy ? "Withdrawing…" : "Withdraw"}
        </button>
        {error ? <span className="text-phx-sm font-semibold text-red-700">{error}</span> : null}
      </div>
    );
  }

  // Not pushed. Offer Push only where it would actually go through — otherwise the
  // Decide / Edit-days controls beside this one are the way forward.
  if (!eligibleForPush(row) || appliedAmountOf(row) == null) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        className={cn(
          phxButtonApproveDenseClassName,
          "inline-flex items-center gap-1 whitespace-nowrap border px-2.5 py-1 text-phx-sm font-black uppercase tracking-[0.08em] transition disabled:opacity-50",
        )}
        disabled={busy}
        onClick={push}
        type="button"
      >
        <UserPlus className="h-3 w-3" />
        {busy ? "Pushing…" : "Push"}
      </button>
      {error ? <span className="text-phx-sm font-semibold text-red-700">{error}</span> : null}
    </div>
  );
}

type EmployeeMatch = {
  hrId: string;
  name: string;
  jobTitle: string | null;
  employmentStatus: string | null;
  lastWorkingDate?: string | null;
  isFinalSettlement?: boolean;
};

/**
 * "9 Aug 2026" from a YYYY-MM-DD string, without going through Date().
 *
 * `new Date("2026-08-09")` is parsed as UTC midnight and then rendered in
 * the BROWSER's timezone, which shows the 8th to anyone west of UTC. The
 * date is already the calendar day we want, so read it as written.
 */
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function readableDate(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? "").trim());
  if (!match) return null;
  const monthName = SHORT_MONTHS[Number(match[2]) - 1];
  if (!monthName) return null;
  return `${Number(match[3])} ${monthName} ${match[1]}`;
}

/**
 * Add an employee to a manual category (Loan / Other) and deduct from them.
 *
 * Only these two categories: the other five are DETECTED from source data, and
 * hand-adding a row there would be inventing evidence. The manual API already
 * existed but nothing on this screen called it, so the only way to add somebody
 * was a hand-crafted request.
 *
 * The employee is chosen by NAME. The amount for a days entry is priced by the
 * server from the employee's base salary — the preview here is exactly that
 * same figure, fetched for the one selected person, so what you see before
 * saving is what gets written.
 */
function AddManualDeduction({
  category,
  monthKey,
  onAdded,
}: {
  category: Extract<DeductionsCategory, "loan" | "other">;
  monthKey: string;
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<EmployeeMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<{ hrId: string; name: string; dayRate: number | null } | null>(null);
  const [unit, setUnit] = useState<"days" | "amount">("days");
  const [value, setValue] = useState("1");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedValue = Number(value);
  const valueValid = value.trim() !== "" && Number.isFinite(parsedValue) && parsedValue > 0;
  const preview =
    unit === "amount"
      ? valueValid
        ? parsedValue
        : null
      : valueValid && picked?.dayRate != null
        ? Math.round(picked.dayRate * parsedValue * 100) / 100
        : null;

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMatches([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      fetchJson<{ employees: EmployeeMatch[] }>(
        `/api/admin/deductions/employees?q=${encodeURIComponent(term)}&monthKey=${encodeURIComponent(monthKey)}`,
      )
        .then((payload) => {
          if (!cancelled) setMatches(payload.employees);
        })
        .catch(() => {
          if (!cancelled) setMatches([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, monthKey]);

  async function pick(match: EmployeeMatch) {
    setError(null);
    setPicked({ hrId: match.hrId, name: match.name, dayRate: null });
    setQuery(match.name);
    setMatches([]);
    try {
      const payload = await fetchJson<{ employee: { hrId: string; name: string | null; dayRate: number | null } }>(
        `/api/admin/deductions/employees?hrId=${encodeURIComponent(match.hrId)}&monthKey=${monthKey}`,
      );
      setPicked({ hrId: match.hrId, name: payload.employee.name || match.name, dayRate: payload.employee.dayRate });
    } catch (pickError) {
      setError(readFailureMessage(pickError, "Could not load that employee's day rate."));
    }
  }

  async function submit() {
    if (!picked) {
      setError("Choose an employee first.");
      return;
    }
    if (!valueValid) {
      setError(unit === "days" ? "Enter how many days." : "Enter an amount.");
      return;
    }
    if (!reason.trim()) {
      setError("A reason is required — this writes an approved deduction.");
      return;
    }
    const [year, month] = monthKey.split("-").map(Number);
    setSaving(true);
    setError(null);
    try {
      const saved = await fetchJson<{ payrollNotices?: string[] }>("/api/admin/deductions/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          employeeHrId: picked.hrId,
          month,
          year,
          unit,
          value: parsedValue,
          reason: reason.trim(),
        }),
      });
      setPicked(null);
      setQuery("");
      setValue("1");
      setReason("");
      onAdded();
      // Added, but payroll could not follow it (Part 2 confirmed, or the resync failed) — keep the
      // form open to say so rather than closing as if payroll has it.
      const notices = saved?.payrollNotices ?? [];
      if (notices.length > 0) {
        setError(notices.join(" "));
        return;
      }
      setOpen(false);
    } catch (saveError) {
      setError(saveFailureMessage(saveError, "Could not add this deduction."));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button
        className="inline-flex items-center gap-1.5 whitespace-nowrap border border-slate-300 bg-white px-2.5 py-1 text-phx-xs font-black uppercase tracking-[0.08em] text-slate-700 transition hover:border-orange-400 hover:text-orange-600"
        onClick={() => setOpen(true)}
        type="button"
      >
        <UserPlus className="h-3.5 w-3.5" />
        Add Employee
      </button>
    );
  }

  return (
    <div className="w-full space-y-3 border border-orange-200 bg-orange-50/50 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="relative flex flex-col gap-1">
          <span className="whitespace-nowrap text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
            Employee
          </span>
          <input
            className={cn(phxFieldClassName, "w-72")}
            onChange={(event) => {
              setQuery(event.target.value);
              setPicked(null);
            }}
            placeholder="Type a name"
            value={query}
          />
          {matches.length > 0 ? (
            <ul className="absolute top-full z-10 max-h-56 w-72 overflow-y-auto border border-slate-300 bg-white shadow-lg">
              {matches.map((match) => (
                <li key={match.hrId}>
                  <button
                    className="flex w-full flex-col items-start gap-0.5 px-2 py-1.5 text-left transition hover:bg-orange-50"
                    onClick={() => pick(match)}
                    type="button"
                  >
                    <span className="text-xs font-bold text-slate-900">{match.name}</span>
                    {match.jobTitle ? (
                      <span className="text-phx-sm text-slate-500">{match.jobTitle}</span>
                    ) : null}
                    {match.isFinalSettlement ? (
                      <span className="text-phx-sm font-bold text-amber-700">
                        {`Left ${readableDate(match.lastWorkingDate) ?? "this month"} — final settlement`}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {searching ? <span className="text-phx-sm font-semibold text-slate-500">Searching…</span> : null}
        </label>

        <label className="flex flex-col gap-1">
          <span className="whitespace-nowrap text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
            Deduct by
          </span>
          <select
            className={phxSelectClassName}
            onChange={(event) => setUnit(event.target.value === "amount" ? "amount" : "days")}
            value={unit}
          >
            <option value="days">Days</option>
            <option value="amount">Amount (EGP)</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="whitespace-nowrap text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
            {unit === "days" ? "Days" : "Amount"}
          </span>
          <input
            className={cn(phxFieldClassName, "w-28 tabular-nums")}
            inputMode="decimal"
            min={0}
            onChange={(event) => setValue(event.target.value)}
            step={unit === "days" ? "0.5" : "1"}
            type="number"
            value={value}
          />
        </label>

        <div className="flex flex-col gap-1">
          <span className="whitespace-nowrap text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
            Amount
          </span>
          <p className="whitespace-nowrap py-1 text-sm font-black tabular-nums text-slate-900">
            {preview != null ? `${money(preview)} EGP` : picked && unit === "days" ? "no base salary on record" : "—"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-1 flex-col gap-1">
          <span className="whitespace-nowrap text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
            Reason
          </span>
          <input
            className={phxFieldClassName}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Why is this being deducted?"
            value={reason}
          />
        </label>
        <div className="flex items-center gap-1.5">
          <button
            className="whitespace-nowrap bg-slate-900 px-3 py-1.5 text-phx-sm font-black uppercase tracking-[0.08em] text-white transition hover:bg-slate-700 disabled:opacity-50"
            disabled={saving}
            onClick={submit}
            type="button"
          >
            {saving ? "Adding…" : "Add deduction"}
          </button>
          <button
            className="whitespace-nowrap px-2 py-1.5 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500 transition hover:text-slate-800"
            disabled={saving}
            onClick={() => setOpen(false)}
            type="button"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* A manual entry auto-approves on insert — there is nothing to decide
          about a number a human just typed — so the warning belongs here, before
          the click, not in a confirmation nobody reads. */}
      <p className="text-phx-xs font-bold text-amber-800">
        This is added as “Approved for Payroll” immediately and will publish with the month.
      </p>

      {error ? <p className="text-phx-xs font-semibold text-red-700">{error}</p> : null}
    </div>
  );
}

type TabTotals = Record<"approved" | "pending" | "notTaken" | "open", { count: number; amount: number }>;

/** One tab's rows added up by decision. An amount the engine could not compute adds nothing. */
function summarizeTabRows(rows: readonly CandidateApiRow[]): TabTotals {
  const totals: TabTotals = {
    approved: { count: 0, amount: 0 },
    pending: { count: 0, amount: 0 },
    notTaken: { count: 0, amount: 0 },
    open: { count: 0, amount: 0 },
  };
  for (const row of rows) {
    const status = row.decision?.decisionStatus ?? "Pending";
    const bucket =
      status === "Approved for Payroll"
        ? totals.approved
        : status === "Do Not Take Action"
          ? totals.notTaken
          : status === "Pending"
            ? totals.pending
            : totals.open;
    bucket.count += 1;
    bucket.amount += appliedAmountOf(row) ?? 0;
  }
  for (const bucket of Object.values(totals)) bucket.amount = Math.round(bucket.amount * 100) / 100;
  return totals;
}

function TabTotalCell({
  label,
  tone,
  value,
}: {
  label: string;
  tone: "approve" | "warn" | "plain" | "danger";
  value: { count: number; amount: number };
}) {
  const ink =
    tone === "approve" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : tone === "danger" ? "text-rose-700" : "text-slate-600";
  return (
    <div className="bg-white px-4 py-2.5">
      <p className={cn("text-phx-sm font-black uppercase tracking-[0.1em]", ink)}>{label}</p>
      <p className="mt-0.5 text-base font-black tabular-nums text-slate-900">{money(value.amount)} EGP</p>
      <p className="text-xs font-semibold text-slate-500">
        {value.count} candidate{value.count === 1 ? "" : "s"}
      </p>
    </div>
  );
}

function CategoryTab({
  category,
  monthKey,
  canDecide,
  decisionView,
  onDecisionViewChange,
}: {
  category: DeductionsCategory;
  monthKey: string;
  canDecide: boolean;
  /** The two decision view toggles — held by the workspace so they survive a change of tab. */
  decisionView: DeductionDecisionViewFilters;
  onDecisionViewChange: (key: keyof DeductionDecisionViewFilters, on: boolean) => void;
}) {
  const [allRows, setAllRows] = useState<CandidateApiRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // True when the rows were read but their disputes could not be: said on the tab, because a row with
  // no dispute badge would otherwise read as "nobody disputed this".
  const [disputesUnavailable, setDisputesUnavailable] = useState(false);
  const [dayEntriesUnavailable, setDayEntriesUnavailable] = useState(false);
  // One open editor at a time. A month can carry hundreds of candidates, each
  // with up to ~19 days — rendering every checkbox at once would put thousands
  // of live inputs on the page for no benefit.
  const [editingId, setEditingId] = useState<string | null>(null);
  // Bumped to force a refetch after a manual entry is added, so the new row
  // appears without a full page reload.
  const [reloadToken, setReloadToken] = useState(0);
  // Ticked candidate ids for the bulk decision. Ids that are no longer decidable (a refetch, a
  // push) simply drop out of `selectedRows` below, so a stale tick can never be decided.
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  // Rows that charge the same employee on the same day as another row on this tab — measured over
  // EVERY row, never only the filtered ones, or a filter would hide the clash it should explain.
  const overlaps = useMemo(() => findSameDayOverlaps(allRows), [allRows]);
  // Narrowing what is SHOWN. A filter never changes what publish commits; a ticked row the filter
  // hides drops out of the selection below, so it can never be decided unseen.
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "Pending" | (typeof DECISION_STATUSES)[number]>("all");
  const [sortBy, setSortBy] = useState<"name" | "amount" | "days">("name");
  // "Hide decided" / "Hide not decided" (owner, 2026-12-08). A row whose decision was just saved WITH a
  // payroll notice stays on screen until a toggle is pressed again: hiding it would hide the only place
  // that says the decision could not reach Automated Payroll.
  const [noticeIds, setNoticeIds] = useState<ReadonlySet<string>>(() => new Set());
  const decisionScope = useMemo(
    () =>
      applyDeductionDecisionViewFilters(
        allRows,
        decisionView,
        (row) => row.decision?.decisionStatus,
        (row) => noticeIds.has(row.id),
      ),
    [allRows, decisionView, noticeIds],
  );
  const decidedCount = useMemo(
    () => allRows.filter((row) => isDecidedDeductionStatus(row.decision?.decisionStatus)).length,
    [allRows],
  );
  const decisionViewOn = isAnyDeductionDecisionViewFilterOn(decisionView);
  const hiddenByDecisionAmount = useMemo(
    () => Math.round(decisionScope.hidden.reduce((sum, row) => sum + (appliedAmountOf(row) ?? 0), 0) * 100) / 100,
    [decisionScope],
  );
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = decisionScope.rows.filter((row) => {
      if (statusFilter !== "all" && (row.decision?.decisionStatus ?? "Pending") !== statusFilter) return false;
      if (needle && !employeeLabel(row).toLowerCase().includes(needle)) return false;
      return true;
    });
    const sorted = [...filtered];
    if (sortBy === "amount") sorted.sort((a, b) => (appliedAmountOf(b) ?? 0) - (appliedAmountOf(a) ?? 0));
    else if (sortBy === "days") sorted.sort((a, b) => appliedDaysOf(b) - appliedDaysOf(a));
    else sorted.sort((a, b) => employeeLabel(a).localeCompare(employeeLabel(b)));
    return sorted;
  }, [decisionScope, search, sortBy, statusFilter]);
  const tabTotals = useMemo(() => summarizeTabRows(allRows), [allRows]);
  const statusCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of allRows) {
      const status = row.decision?.decisionStatus ?? "Pending";
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }
    return counts;
  }, [allRows]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchJson<{ candidates: CandidateApiRow[]; disputesUnavailable?: boolean; dayEntriesUnavailable?: boolean }>(
      `/api/admin/deductions/candidates?monthKey=${monthKey}&category=${category}`,
    )
      .then((payload) => {
        if (cancelled) return;
        setAllRows(payload.candidates);
        setDisputesUnavailable(Boolean(payload.disputesUnavailable));
        setDayEntriesUnavailable(Boolean(payload.dayEntriesUnavailable));
      })
      .catch((loadError) => {
        if (!cancelled) setError(readFailureMessage(loadError, "Unable to load candidates."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category, monthKey, reloadToken]);

  function handleDecided(candidateId: string, decision: CandidateApiRow["decision"]) {
    // A decision on a PUSHED row comes back with the line it is on now — put back for an approval,
    // null for anything else (owner, 2026-12-09). Absent for a row that was not pushed: its push
    // state did not move, so it is left exactly as it is.
    const saved = decision as DecisionSaved | null;
    const pushState = saved && "pushedLineId" in saved ? { pushedLineId: saved.pushedLineId ?? null } : {};
    setAllRows((current) => current.map((row) => (row.id === candidateId ? { ...row, decision, ...pushState } : row)));
    // A deduction decided before any dispute event was recorded reads its dispute from the decision
    // itself, so a decision on a disputed row re-reads the list rather than leave the old words up.
    if (allRows.some((row) => row.id === candidateId && (row.disputes ?? []).some((dispute) => dispute.kind === "deduction"))) {
      setReloadToken((token) => token + 1);
    }
    // A row whose save came back with something to read — a payroll notice, or a line that did not
    // go back on — stays on screen under "Hide decided" until a toggle is pressed again.
    const notices = decisionNotices(saved);
    if (notices.length > 0) setNoticeIds((current) => new Set(current).add(candidateId));
  }

  // A leave-balance charge or return changes the row's badge, which only the server can say, so the
  // tab is re-read. A row whose save came back with a payroll notice is kept on screen the same way
  // a decided one is: the charge clears it, and "Hide decided" would take the notice away with it.
  function handleLeaveBalanceChanged(candidateId: string, noticed: boolean) {
    if (noticed) setNoticeIds((current) => new Set(current).add(candidateId));
    setReloadToken((token) => token + 1);
  }

  // Pressing a toggle is a fresh look at the list, so the rows kept for their notice are let go.
  function changeDecisionView(key: keyof DeductionDecisionViewFilters, on: boolean) {
    setNoticeIds(new Set());
    onDecisionViewChange(key, on);
  }

  // Push and withdraw flip one candidate's active-line id in place, so the row
  // moves between "Push" and "Pushed ✓ · Withdraw" without a full refetch.
  function handlePushChange(candidateId: string, pushedLineId: string | null) {
    setAllRows((current) => current.map((row) => (row.id === candidateId ? { ...row, pushedLineId } : row)));
  }

  const config = DEDUCTIONS_CATEGORY_CONFIG[category];

  // A pushed row is ticked and decided like any other (owner, 2026-12-09) — the decisions route takes
  // its line back and puts it back around the decision. A leave-balance charge still cannot be.
  const selectableRows = canDecide ? rows.filter((row) => !row.leaveBalanceCharge) : [];
  const selectedRows = selectableRows.filter((row) => selectedIds.has(row.id));
  const allSelected = selectableRows.length > 0 && selectedRows.length === selectableRows.length;
  const pendingRows = selectableRows.filter((row) => (row.decision?.decisionStatus ?? "Pending") === "Pending");

  function toggleSelected(candidateId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(candidateId)) next.delete(candidateId);
      else next.add(candidateId);
      return next;
    });
  }

  function setSelection(ids: readonly string[]) {
    setSelectedIds(new Set(ids));
  }

  function toggleAll() {
    setSelection(allSelected ? [] : selectableRows.map((row) => row.id));
  }

  function handleBulkFinished(succeededIds: string[]) {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const id of succeededIds) next.delete(id);
      return next;
    });
  }

  return (
    <div className={cn("border border-slate-200 bg-white", adminPanelDepthClassName)}>
      <div className={cn("flex flex-wrap items-center justify-between gap-2 px-5 py-3", adminPanelHeaderClassName)}>
        <h2 className="text-xs font-black uppercase tracking-[0.14em] text-white">
          {loading
            ? "Loading…"
            : rows.length === allRows.length
              ? `${allRows.length} ${config.label} candidate${allRows.length === 1 ? "" : "s"}`
              : `${rows.length} of ${allRows.length} ${config.label} candidates shown`}
        </h2>
        <div className="flex items-center gap-2">
          {!config.requiresApproval ? (
            <span className="whitespace-nowrap rounded-full bg-phx-warn/20 px-2 py-0.5 text-phx-sm font-black uppercase tracking-[0.1em] text-phx-warn-bg">
              Mandatory unless cleared
            </span>
          ) : null}
          <a
            className="inline-flex items-center gap-1.5 whitespace-nowrap border border-orange-500 bg-orange-500 px-2.5 py-1 text-phx-xs font-black uppercase tracking-[0.08em] text-white transition hover:bg-orange-600"
            download
            href={`/api/admin/deductions/export?category=${encodeURIComponent(category)}&monthKey=${encodeURIComponent(monthKey)}`}
          >
            <Download className="h-3.5 w-3.5" />
            Download XLSX
          </a>
        </div>
      </div>

      {/* Manual categories only. Loan and Other have no source system to scan,
          so an employee is added by hand; the other five are DETECTED, and
          hand-adding a row there would be inventing evidence for a deduction. */}
      {canDecide && (category === "loan" || category === "other") ? (
        <div className="flex flex-wrap items-start gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
          <AddManualDeduction category={category} monthKey={monthKey} onAdded={() => setReloadToken((n) => n + 1)} />
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </div>
      ) : null}

      {/* What this tab adds up to, by decision — the same split the Overview draws, so a reviewer
          never has to add a column by eye to know what Approve has committed. */}
      {!loading && !error && allRows.length > 0 ? (
        <div className="grid grid-cols-2 gap-px border-b border-slate-200 bg-slate-200 sm:grid-cols-4">
          <TabTotalCell label="Approved for payroll" tone="approve" value={tabTotals.approved} />
          <TabTotalCell label="Awaiting a decision" tone="warn" value={tabTotals.pending} />
          <TabTotalCell label="Not taken" tone="plain" value={tabTotals.notTaken} />
          <TabTotalCell label="Follow-up or disputed" tone="danger" value={tabTotals.open} />
        </div>
      ) : null}

      {!loading && allRows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
          {/* On a phone the search box takes its own full row: as a shrinking flex-1 beside the
              Decision select it was left 116px wide at 375px, its placeholder cut off (9 Dec 2026). */}
          <label className="relative block w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-xs">
            <span className="sr-only">Find an employee</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              className={cn(phxFieldClassName, "pl-8")}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Find an employee"
              type="search"
              value={search}
            />
          </label>
          <select
            aria-label="Decision"
            className={cn(phxSelectClassName, "w-auto")}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
            value={statusFilter}
          >
            <option value="all">Every decision ({allRows.length})</option>
            {(["Pending", ...DECISION_STATUSES] as const).map((status) => (
              <option key={status} value={status}>
                {status} ({statusCounts.get(status) ?? 0})
              </option>
            ))}
          </select>
          <select
            aria-label="Sort"
            className={cn(phxSelectClassName, "w-auto")}
            onChange={(event) => setSortBy(event.target.value as typeof sortBy)}
            value={sortBy}
          >
            <option value="name">Sort by name</option>
            <option value="amount">Largest amount first</option>
            <option value="days">Most days first</option>
          </select>
          {search || statusFilter !== "all" ? (
            <button
              className="whitespace-nowrap px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500 hover:text-slate-800"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
              }}
              type="button"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : null}

      {!loading && disputesUnavailable && allRows.length > 0 ? (
        <p className="border-b border-slate-100 border-l-2 border-l-amber-500 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900" role="status">
          The disputes on these deductions could not be read just now, so no row shows one. Reload the page before
          deciding a row on the strength of it.
        </p>
      ) : null}

      {/* Show or hide by decision (owner, 2026-12-08). A VIEW toggle: the totals above keep counting
          every deduction, and a hidden row can be neither ticked nor decided in bulk. */}
      {!loading && allRows.length > 0 ? (
        <div className="space-y-2 border-b border-slate-100 px-4 py-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:max-w-2xl">
            <CheckTile checked={decisionView.hideDecided} onChange={(next) => changeDecisionView("hideDecided", next)}>
              <span className="min-w-0 break-words">Hide decided ({decidedCount})</span>
            </CheckTile>
            <CheckTile checked={decisionView.hideNotDecided} onChange={(next) => changeDecisionView("hideNotDecided", next)}>
              <span className="min-w-0 break-words">Hide not decided ({allRows.length - decidedCount})</span>
            </CheckTile>
          </div>
          <p className={cn(phxHintClassName, "mt-0")}>
            {decisionViewOn
              ? decisionScope.hidden.length > 0
                ? `Hidden: ${decisionScope.hidden.length} ${decisionView.hideDecided ? "decided" : "not decided"} deduction${decisionScope.hidden.length === 1 ? "" : "s"} (${money(hiddenByDecisionAmount)} EGP). The totals above still count every deduction. Nothing hidden is changed.`
                : "Nothing here matches the toggle, so nothing is hidden."
              : "Decided is Approved for Payroll or Do Not Take Action. Not decided is Pending, Needs Follow-up or Disputed. These only change what is shown."}
          </p>
        </div>
      ) : null}

      {canDecide && selectableRows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-slate-100 bg-slate-50/60 px-4 py-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-black uppercase tracking-[0.08em] text-slate-700">
            <input
              checked={allSelected}
              className="h-3.5 w-3.5 accent-orange-500"
              onChange={toggleAll}
              ref={(element) => {
                if (element) element.indeterminate = selectedRows.length > 0 && !allSelected;
              }}
              type="checkbox"
            />
            Select all ({selectableRows.length})
          </label>
          {pendingRows.length > 0 && pendingRows.length < selectableRows.length ? (
            <button
              className="whitespace-nowrap border border-slate-300 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-700 transition hover:border-orange-400 hover:text-orange-600"
              onClick={() => setSelection(pendingRows.map((row) => row.id))}
              type="button"
            >
              Select pending only ({pendingRows.length})
            </button>
          ) : null}
          {selectedRows.length > 0 ? (
            <button
              className="whitespace-nowrap px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-500 hover:text-slate-800"
              onClick={() => setSelection([])}
              type="button"
            >
              Clear selection
            </button>
          ) : null}
        </div>
      ) : null}
      {overlaps.size > 0 ? (
        <div className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {overlaps.size} row{overlaps.size === 1 ? "" : "s"} charge an employee on a day another row already charges — marked in red below. Approve one, set the other to Do Not Take Action.
        </div>
      ) : null}
      {canDecide ? (
        <BulkDecideBar onDecided={handleDecided} onFinished={handleBulkFinished} onPushState={handlePushChange} onReload={() => setReloadToken((token) => token + 1)} overlaps={overlaps} selectedRows={selectedRows} />
      ) : null}

      {!loading && rows.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-sm font-bold text-slate-500">
            {allRows.length > 0
              ? decisionScope.rows.length === 0
                ? decisionView.hideDecided
                  ? "Every candidate here is decided. Untick Hide decided to see them."
                  : "Every candidate here is not decided yet. Untick Hide not decided to see them."
                : "No candidate matches these filters."
              : error
                ? "The candidates could not be read — this is not an empty month."
                : `No ${config.label.toLowerCase()} candidates for ${monthLabel(monthKey)}.`}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop: table. Mobile: stacked cards — never horizontal-scroll a table.
              The split is at `md` (768px), not `sm` (640px). Both halves existed from the start;
              the boundary moved on 2026-09-03 when this screen entered the HR shell, because the
              640-767px band was still handing a phone-sized viewport all NINE columns. That is the
              width tests/hr-shell-mobile-tables.test.ts measures, and `md` is the breakpoint every
              sibling uses — PortalResponsiveDataList emits `md:hidden` cards beside a `md:block`
              table, so a screen splitting at `sm` disagrees with the rest of the shell.

              FITS THE SCREEN (owner golden rule; measured 2026-10-19 on production, a 1024px
              window, Fingerprint tab: the table was 1,455px inside an 893px card, so Amount,
              Reason, Status and Action fell off the right edge). It was TEN columns of
              `whitespace-nowrap` cells, and the Dates cell alone listed up to a month of day
              numbers on one line. Now `table-fixed` with a percentage colgroup that sums to 100,
              and the width is bought by MERGING, never by shrinking type: Hire date sits under the
              Employee, the day count sits over its dates, and Status carries the Action buttons.
              Every cell wraps — the dates break at their commas, and nothing is cut with an
              ellipsis. No `overflow-x-auto` and no `min-w-[…]` floor: either one is the bug. This
              tab is one `CategoryTab` for CRM, Fingerprint, Half Day (CRM), Unpaid Vacation,
              Insufficient Balance Vacation, Loan and Other, so all seven fit by this one table. */}
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-sm">
              <colgroup>
                {canDecide ? (
                  <>
                    <col className="w-[5%]" />
                    <col className="w-[15%]" />
                    <col className="w-[22%]" />
                    <col className="w-[13%]" />
                    <col className="w-[12%]" />
                    <col className="w-[14%]" />
                    <col className="w-[19%]" />
                  </>
                ) : (
                  <>
                    <col className="w-[16%]" />
                    <col className="w-[26%]" />
                    <col className="w-[14%]" />
                    <col className="w-[12%]" />
                    <col className="w-[17%]" />
                    <col className="w-[15%]" />
                  </>
                )}
              </colgroup>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-phx-xs font-black uppercase tracking-[0.08em] text-slate-500">
                  {canDecide ? (
                    <th className="px-2 py-2">
                      <input
                        aria-label="Select all candidates"
                        checked={allSelected}
                        className="h-3.5 w-3.5 accent-orange-500"
                        disabled={selectableRows.length === 0}
                        onChange={toggleAll}
                        type="checkbox"
                      />
                    </th>
                  ) : null}
                  <th className="px-3 py-2">Employee</th>
                  <th className="px-3 py-2">Days and dates deducted</th>
                  <th className="px-3 py-2">Holiday bridge</th>
                  <th className="px-2 py-2">Amount</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">{canDecide ? "Status and action" : "Status"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const appliedDays = appliedDaysOf(row);
                  const narrowed = row.unit === "days" && appliedDays !== row.rawValue;
                  const amount = appliedAmountOf(row);
                  return (
                    <Fragment key={row.id}>
                      <tr className="border-b border-slate-100 odd:bg-slate-50/60 hover:bg-orange-50/40">
                        {canDecide ? (
                          <td className="px-2 py-2.5 align-top">
                            <input
                              aria-label={`Select ${employeeLabel(row)}`}
                              checked={selectedIds.has(row.id)}
                              className="h-3.5 w-3.5 accent-orange-500"
                              disabled={Boolean(row.leaveBalanceCharge)}
                              onChange={() => toggleSelected(row.id)}
                              type="checkbox"
                            />
                          </td>
                        ) : null}
                        {/* Employee NAME only. Not "name, falling back to the HR
                            code" either — a raw code must never reach a screen, so
                            the name is resolved server-side from the employees
                            directory when the candidate did not carry one. The hire
                            date rides under it: it was its own column until the table
                            had to fit a 1024px window. */}
                        <td className="px-3 py-2.5 align-top">
                          <span className="block break-words font-semibold text-slate-900">{employeeLabel(row)}</span>
                          <span className="mt-0.5 block text-xs tabular-nums text-slate-500">
                            Hired {hireDateLabel(row.hireDate)}
                          </span>
                        </td>
                        {/* What is CHARGED, with what was detected beside it when the
                            two differ. Showing rawValue alone made a reviewer's own
                            reduction invisible in the column it changed.

                            WHICH days, not just how many. The candidate has always carried
                            the exact dates; the table simply never showed them, so a
                            reviewer could see "14 days" with no way to tell which 14 or to
                            check one against a calendar. Each day is written in full —
                            "Saturday 14 Nov 2026" (owner, 2026-12-09) — one to a line, and a
                            line wraps inside its cell: held on one line, a long month of
                            dates pushed every column after it off the card. */}
                        <td className="px-3 py-2.5 align-top tabular-nums text-slate-700">
                          {awaitsReviewerDays(row) ? (
                            <p className="font-black text-orange-600">Enter days</p>
                          ) : row.unit === "days" ? (
                            <p>
                              <span className={narrowed ? "font-black text-orange-600" : ""}>{appliedDays}</span>
                              {narrowed ? <span className="text-xs text-slate-500"> of {row.rawValue}</span> : null}
                              <span className="text-xs text-slate-500"> {plural(narrowed ? row.rawValue : appliedDays, "day")}</span>
                            </p>
                          ) : null}
                          <p className={row.unit === "days" ? "mt-0.5 text-xs text-slate-700" : "text-xs text-slate-700"}>
                            <DayList row={row} />
                          </p>
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <HolidayBridgeCell row={row} />
                        </td>
                        <td className="px-2 py-2.5 align-top tabular-nums text-slate-700">
                          {amount != null ? money(amount) : awaitsReviewerDays(row) ? "—" : "requires review"}
                        </td>
                        <td className="break-words px-3 py-2.5 align-top text-xs text-slate-600">
                          {/* A candidate the engine could not settle on its own —
                              a vacation day that also carried real work, for
                              instance — must not read like every other row.

                              🔴 BUT IT CLEARS ONCE HE HAS DECIDED IT (owner-reported 2026-10-07:
                              "i presss approv to payroll nothing happns and kept needs review").
                              calculation_status is the ENGINE's verdict and no decision ever rewrites
                              it, so this pill kept demanding a review he had already done. Measured
                              that night: all five September unpaid-vacation rows marked
                              requires_review already carried a decision, one saved two minutes before
                              he wrote in, and every one still showed this pill. The decision landed
                              and the screen denied it, which reads exactly like a broken button.

                              The engine's inability to compute still matters — it is why the amount
                              comes from the estimate — but "needs YOUR review" is a claim about him,
                              and it stops being true the moment he decides. StatusBadge in the next
                              column already states the decision, so the row is never left silent.
                              Pinned by tests/deductions-approved-not-pushed-feedback.test.ts. */}
                          {row.calculationStatus === "requires_review" &&
                          (row.decision?.decisionStatus ?? "Pending") === "Pending" ? (
                            <span className="mb-1 mr-1.5 inline-block rounded-full bg-phx-warn-bg px-2 py-0.5 text-phx-sm font-black uppercase tracking-[0.08em] text-phx-warn">
                              Needs your review
                            </span>
                          ) : null}
                          <SameDayBadge overlap={overlaps.get(row.id)} />
                          {row.reason ?? "—"}
                          <RowDayEntries row={row} unavailable={dayEntriesUnavailable} />
                        </td>
                        {/* Status and the decision controls share one cell — Action was its own
                            column until the table had to fit a 1024px window. The controls
                            wrap under the badge, one per line when the cell is narrow. */}
                        <td className="px-3 py-2.5 align-top">
                          <StatusBadge status={row.decision?.decisionStatus ?? null} />
                          <RowDisputeNote row={row} />
                          {canDecide ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {/* A PUSHED row keeps Edit days and Decide (owner, 2026-12-09: "Yes,
                                  directly") — the decisions route takes the line back, saves, and
                                  puts it back when the answer is an approval, with no second notice.
                                  Only the leave-balance button stays off a pushed row: that charge
                                  moves the days off salary, and its own route still asks for an
                                  unpushed deduction. */}
                              {row.leaveBalanceCharge ? (
                                row.pushedLineId ? null : (
                                  <LeaveBalanceControl onChanged={(noticed) => handleLeaveBalanceChanged(row.id, noticed)} row={row} />
                                )
                              ) : (
                                <>
                                  <button
                                    className="mt-1.5 whitespace-nowrap border border-slate-300 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-700 transition hover:border-orange-400 hover:text-orange-600"
                                    onClick={() => setEditingId(editingId === row.id ? null : row.id)}
                                    type="button"
                                    {...rowDetailToggleProps(`deduction-days-${row.id}`, editingId === row.id)}
                                  >
                                    {editingId === row.id ? "Close days" : awaitsReviewerDays(row) ? "Enter days" : "Edit days"}
                                  </button>
                                  <CandidateDecideRow canDecide={canDecide} onDecided={handleDecided} onPushState={handlePushChange} row={row} />
                                  {row.pushedLineId ? null : (
                                    <LeaveBalanceControl onChanged={(noticed) => handleLeaveBalanceChanged(row.id, noticed)} row={row} />
                                  )}
                                </>
                              )}
                              <PushControl onPushChange={handlePushChange} row={row} />
                            </div>
                          ) : null}
                        </td>
                      </tr>
                      {canDecide && editingId === row.id ? (
                        <TableRowDetail colSpan={canDecide ? 7 : 6} id={`deduction-days-${row.id}`}>
                          <DeductionDaysEditor onClose={() => setEditingId(null)} onPushState={handlePushChange} onSaved={handleDecided} row={row} />
                        </TableRowDetail>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-slate-100 md:hidden">
            {rows.map((row, index) => {
              const appliedDays = appliedDaysOf(row);
              const narrowed = row.unit === "days" && appliedDays !== row.rawValue;
              const amount = appliedAmountOf(row);
              return (
                <div className={["px-4 py-3", index % 2 === 1 ? "bg-slate-50/60" : ""].join(" ")} key={row.id}>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex min-w-0 items-center gap-2">
                      {canDecide ? (
                        <input
                          aria-label={`Select ${employeeLabel(row)}`}
                          checked={selectedIds.has(row.id)}
                          className="h-4 w-4 shrink-0 accent-orange-500"
                          disabled={Boolean(row.leaveBalanceCharge)}
                          onChange={() => toggleSelected(row.id)}
                          type="checkbox"
                        />
                      ) : null}
                      <span className="break-words font-semibold text-slate-900">{employeeLabel(row)}</span>
                    </label>
                    <div className="max-w-[55%] shrink-0 text-right">
                      <StatusBadge status={row.decision?.decisionStatus ?? null} />
                    </div>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">Hired {hireDateLabel(row.hireDate)}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {awaitsReviewerDays(row) ? (
                      <span className="font-black text-orange-600">Enter days — nothing is deducted yet</span>
                    ) : (
                      <>
                        {row.unit === "days" ? `${appliedDays}${narrowed ? ` of ${row.rawValue}` : ""} ${plural(narrowed ? ` of ${row.rawValue}` : "", "day")}` : ""} ·{" "}
                        {amount != null ? `${money(amount)} EGP` : "requires review"}
                      </>
                    )}
                  </p>
                  <p className="mt-1 text-xs tabular-nums text-slate-700">
                    Dates: <DayList row={row} />
                  </p>
                  {(row.holidayBridges ?? []).length > 0 ? (
                    <p className="mt-1">
                      <HolidayBridgeCell row={row} />
                    </p>
                  ) : null}
                  {overlaps.has(row.id) ? (
                    <p className="mt-1">
                      <SameDayBadge overlap={overlaps.get(row.id)} />
                    </p>
                  ) : null}
                  {row.reason ? <p className="mt-1 text-xs text-slate-600">{row.reason}</p> : null}
                  <div className="text-xs">
                    <RowDayEntries row={row} unavailable={dayEntriesUnavailable} />
                  </div>
                  <RowDisputeNote row={row} />
                  {/* A pushed row keeps Edit days and Decide, as on the desktop table; only the
                      leave-balance button stays off it. */}
                  {canDecide && !row.leaveBalanceCharge ? (
                    <button
                      className="mt-1.5 whitespace-nowrap border border-slate-300 px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-700 transition hover:border-orange-400 hover:text-orange-600"
                      onClick={() => setEditingId(editingId === row.id ? null : row.id)}
                      type="button"
                    >
                      {editingId === row.id ? "Close days" : awaitsReviewerDays(row) ? "Enter days" : "Edit days"}
                    </button>
                  ) : null}
                  {canDecide && !row.leaveBalanceCharge && editingId === row.id ? (
                    <div className="mt-2">
                      <DeductionDaysEditor onClose={() => setEditingId(null)} onPushState={handlePushChange} onSaved={handleDecided} row={row} />
                    </div>
                  ) : null}
                  {canDecide && !row.leaveBalanceCharge ? (
                    <CandidateDecideRow canDecide={canDecide} onDecided={handleDecided} onPushState={handlePushChange} row={row} />
                  ) : null}
                  {canDecide && !row.pushedLineId ? (
                    <LeaveBalanceControl onChanged={(noticed) => handleLeaveBalanceChanged(row.id, noticed)} row={row} />
                  ) : null}
                  {canDecide ? (
                    <div className="mt-1.5">
                      <PushControl onPushChange={handlePushChange} row={row} />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

type PublicationApiRow = {
  id: string;
  status: "published" | "superseded";
  publishedBy: string;
  /** Resolved by the publish route. A raw HR id never reaches the screen. */
  publishedByName?: string | null;
  publishedAt: string;
  candidateCount: number;
  employeeCount: number;
};

/** An instant in Cairo, from digits that ship with the code — never the browser's own locale. */
function cairoInstant(iso: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return iso;
  return formatStableEnGb(value, {
    timeZone: "Africa/Cairo",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function PublicationPanel({
  monthKey,
  canDecide,
  summary,
}: {
  monthKey: string;
  canDecide: boolean;
  summary: CompanySummary;
}) {
  const [publications, setPublications] = useState<PublicationApiRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  // A failed read is NOT "not yet published": saying so invited a republish of a month that was
  // already out, which supersedes the snapshot the employees are reading.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  function reload() {
    setLoading(true);
    setLoadError(null);
    fetchJson<{ publications: PublicationApiRow[] }>(`/api/admin/deductions/publish?monthKey=${monthKey}`)
      .then((payload) => setPublications(payload.publications))
      .catch((error) => {
        setPublications(null);
        setLoadError(readFailureMessage(error, "The publish status could not be read."));
      })
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthKey]);

  async function publish() {
    setPublishing(true);
    setMessage(null);
    try {
      const payload = await fetchJson<{ candidateCount: number; employeeCount: number }>("/api/admin/deductions/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthKey }),
      });
      setMessage({
        tone: "success",
        text: `Published ${payload.candidateCount} ${plural(payload.candidateCount, "candidate")} across ${payload.employeeCount} ${plural(payload.employeeCount, "employee")} for ${monthLabel(monthKey)}.`,
      });
      reload();
    } catch (error) {
      setMessage({ tone: "error", text: saveFailureMessage(error, "Publish failed.") });
    } finally {
      setPublishing(false);
      setConfirming(false);
    }
  }

  const active = publications?.find((publication) => publication.status === "published") ?? null;

  return (
    <div className={cn("border border-slate-200 bg-white p-4 sm:col-span-2 lg:col-span-4", adminPanelDepthClassName)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">Publish status — {monthLabel(monthKey)}</p>
          {loading ? (
            <LoadingLine className="mt-1 text-sm font-semibold text-slate-500">Loading…</LoadingLine>
          ) : loadError ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-rose-700">
              <XCircle className="h-4 w-4 shrink-0" />
              <span className="break-words">The publish status could not be read, so this screen cannot say whether {monthLabel(monthKey)} is out. {loadError}</span>
              <button
                className="inline-flex items-center gap-1 border border-slate-300 bg-white px-2 py-1 text-phx-sm font-black uppercase tracking-[0.08em] text-slate-700 hover:border-slate-500"
                onClick={reload}
                type="button"
              >
                <RotateCcw className="h-3 w-3" />
                Try again
              </button>
            </p>
          ) : active ? (
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Published {cairoInstant(active.publishedAt)} (Cairo)
              {active.publishedByName ? ` by ${active.publishedByName}` : ""} · {active.candidateCount} {plural(active.candidateCount, "candidate")} ·{" "}
              {active.employeeCount} {plural(active.employeeCount, "employee")}
            </p>
          ) : (
            <p className="mt-1 text-sm font-semibold text-slate-500">Not yet published for this month.</p>
          )}
        </div>
        {canDecide ? (
          <button
            className="whitespace-nowrap border border-slate-900 bg-slate-900 px-3 py-1.5 text-phx-xs font-black uppercase tracking-[0.08em] text-white transition hover:bg-slate-700 disabled:opacity-50"
            disabled={publishing || loading || Boolean(loadError)}
            onClick={() => setConfirming(true)}
            type="button"
          >
            {publishing ? "Publishing…" : active ? "Republish (supersedes current)" : "Publish this month"}
          </button>
        ) : null}
      </div>
      <DeductionsConfirmDialog
        busy={publishing}
        confirmLabel={active ? "Republish" : "Publish"}
        facts={[
          { label: "Month", value: monthLabel(monthKey) },
          { label: "Will publish", value: `${money(summary.willPublishTotal)} EGP` },
          { label: "Still pending — not published", value: `${money(summary.pendingTotal)} EGP` },
          { label: "Replaces", value: active ? `The snapshot of ${cairoInstant(active.publishedAt)}` : "Nothing — first publish" },
        ]}
        onCancel={() => setConfirming(false)}
        onConfirm={publish}
        open={confirming}
        title={active ? `Republish ${monthLabel(monthKey)}?` : `Publish ${monthLabel(monthKey)}?`}
      >
        <p>
          Only deductions approved for payroll are published. Anything still pending stays out until it is decided.
          {active ? " The current snapshot is kept in the history and marked superseded." : ""}
        </p>
      </DeductionsConfirmDialog>
      {message ? (
        <p className={["mt-2 text-xs font-semibold", message.tone === "success" ? "text-emerald-700" : "text-red-700"].join(" ")}>
          {message.text}
        </p>
      ) : null}
      {publications && publications.length > 1 ? (
        <p className="mt-2 text-phx-xs text-slate-500">{publications.length - 1} prior {plural(publications.length - 1, "publication")} superseded — full history preserved for audit.</p>
      ) : null}
    </div>
  );
}

function OverviewTab({
  monthKey,
  canDecide,
  onOpenCategory,
}: {
  monthKey: string;
  canDecide: boolean;
  onOpenCategory: (category: DeductionsCategory) => void;
}) {
  const [summary, setSummary] = useState<CompanySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchJson<{ summary: CompanySummary }>(`/api/admin/deductions/summary/company?monthKey=${monthKey}`)
      .then((payload) => {
        if (!cancelled) setSummary(payload.summary);
      })
      .catch((loadError) => {
        if (!cancelled) setError(readFailureMessage(loadError, "Unable to load the overview."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [monthKey]);

  if (loading) return <LoadingLine className="p-6 text-sm font-semibold text-slate-500">Loading…</LoadingLine>;
  if (error) return <p className="p-6 text-sm font-semibold text-red-700">{error}</p>;
  if (!summary) return null;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <PublicationPanel canDecide={canDecide} monthKey={monthKey} summary={summary} />

      {/* Two totals, never one. "Will publish" uses the exact predicate
          publishMonth uses; "Pending" is everything detected but not yet
          approved, which will NOT be deducted. Showing a single combined figure
          is how HR ended up reading ~3x what publish would actually commit. */}
      <div className={cn("border border-slate-900 p-4 sm:col-span-2", adminPanelHeaderClassName, adminPanelDepthClassName)}>
        <p className="text-phx-xs font-black uppercase tracking-[0.1em] text-orange-400">Will publish</p>
        <p className="mt-1 text-3xl font-black text-white">{money(summary.willPublishTotal)} EGP</p>
        <p className="mt-0.5 text-xs font-semibold text-slate-400">This is what pressing Publish commits.</p>
      </div>
      <div className={cn("border border-amber-300 bg-amber-50 p-4 sm:col-span-2", adminPanelDepthClassName)}>
        <p className="text-phx-xs font-black uppercase tracking-[0.1em] text-amber-700">Pending — will NOT publish</p>
        <p className="mt-1 text-3xl font-black text-amber-900">{money(summary.pendingTotal)} EGP</p>
        <p className="mt-0.5 text-xs font-semibold text-amber-700">
          Detected but awaiting your decision. Not deducted until approved.
        </p>
      </div>

      {visibleDeductionsCategories.map((category) => {
        const config = DEDUCTIONS_CATEGORY_CONFIG[category];
        const willPublish = summary.willPublish[category];
        const pending = summary.pending[category];
        return (
          <button
            className={cn(
              "group border border-slate-200 bg-white p-4 text-left transition hover:border-orange-400",
              adminPanelDepthClassName,
            )}
            key={category}
            onClick={() => onOpenCategory(category)}
            type="button"
          >
            <p className="flex items-center justify-between gap-2 text-phx-xs font-black uppercase tracking-[0.1em] text-slate-500">
              <span className="break-words">{config.label}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:text-orange-500" />
            </p>
            <p className="mt-1 text-2xl font-black text-slate-900">{money(willPublish?.totalAmount ?? 0)}</p>
            <p className="mt-0.5 text-xs font-semibold text-slate-500">
              {willPublish?.candidateCount ?? 0} {plural(willPublish?.candidateCount ?? 0, "candidate")} · {willPublish?.employeeCount ?? 0} {plural(willPublish?.employeeCount ?? 0, "employee")}
            </p>
            {(pending?.candidateCount ?? 0) > 0 ? (
              <p className="mt-1 text-xs font-bold text-amber-700">
                + {pending.candidateCount} pending ({money(pending.totalAmount)} EGP) — not publishing
              </p>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function ByEmployeeTab({ monthKey }: { monthKey: string }) {
  const [employeeHrId, setEmployeeHrId] = useState("");
  const [query, setQuery] = useState("");
  const [summary, setSummary] = useState<EmployeeSummary>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!query.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSummary(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchJson<{ summary: EmployeeSummary }>(
      `/api/admin/deductions/summary/employee?monthKey=${monthKey}&employeeHrId=${encodeURIComponent(query.trim())}`,
    )
      .then((payload) => {
        if (!cancelled) setSummary(payload.summary);
      })
      .catch((loadError) => {
        if (!cancelled) setError(readFailureMessage(loadError, "Unable to load this employee's summary."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [monthKey, query]);

  return (
    <div className={cn("border border-slate-200 bg-white p-5", adminPanelDepthClassName)}>
      <label className="flex max-w-sm items-center gap-2 text-xs font-black uppercase tracking-[0.1em] text-slate-500">
        Employee HR ID
        <input
          className={phxFieldClassName}
          onChange={(event) => setEmployeeHrId(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") setQuery(employeeHrId);
          }}
          placeholder="e.g. B-1"
          value={employeeHrId}
        />
        <button
          className="whitespace-nowrap rounded-sm bg-slate-900 px-3 py-1.5 text-phx-xs font-black uppercase tracking-[0.08em] text-white transition hover:bg-slate-700"
          onClick={() => setQuery(employeeHrId)}
          type="button"
        >
          Look up
        </button>
      </label>

      {loading ? <LoadingLine className="mt-4 text-sm font-semibold text-slate-500">Loading…</LoadingLine> : null}
      {error ? <p className="mt-4 text-sm font-semibold text-red-700">{error}</p> : null}
      {!loading && query.trim() && !summary && !error ? (
        <p className="mt-4 text-sm font-semibold text-slate-500">No deductions found for {query} in {monthLabel(monthKey)}.</p>
      ) : null}

      {summary ? (
        <div className="mt-5">
          <h3 className="text-sm font-black text-slate-900">
            {/* Name only — the HR code used to sit beside it as a monospace
                badge. A person is identified by their name on screen; the code
                belongs in the lookup box above, not in the heading. */}
            {summary.employeeName?.trim() || "Name unavailable"}
          </h3>
          {/* Same two-figure presentation as the Overview tab, and for the same
              reason: a per-person card that folds Pending into one "Total" tells
              an employee they are losing money publishing will never take. The
              category rows carry the will-publish amount; anything still
              awaiting a decision is stated beside it, never added to it. */}
          <div className="mt-3 divide-y divide-slate-100 border border-slate-200">
            {visibleDeductionsCategories
              .filter((category) => summary.willPublish[category] || summary.pending[category])
              .map((category, index) => {
                const config = DEDUCTIONS_CATEGORY_CONFIG[category];
                const willPublish = summary.willPublish[category];
                const pending = summary.pending[category];
                return (
                  <div className={["px-4 py-2.5", index % 2 === 1 ? "bg-slate-50/60" : ""].join(" ")} key={category}>
                    <div className="flex items-center justify-between">
                      <span className="whitespace-nowrap text-sm font-semibold text-slate-800">{config.label}</span>
                      <span className="whitespace-nowrap text-sm font-black text-slate-900">
                        {(willPublish?.days ?? 0) > 0 ? `${willPublish!.days} ${plural(willPublish!.days, "day")} · ` : ""}
                        {money(willPublish?.amount ?? 0)} EGP
                      </span>
                    </div>
                    {pending ? (
                      <p className="mt-1 text-xs font-bold text-amber-700">
                        + {pending.candidateCount} pending ({money(pending.amount)} EGP) — not publishing
                      </p>
                    ) : null}
                  </div>
                );
              })}
          </div>
          <div className="mt-3 flex items-center justify-between border border-slate-900 bg-slate-900 px-4 py-2.5">
            <span className="whitespace-nowrap text-xs font-black uppercase tracking-[0.1em] text-orange-400">Will publish</span>
            <span className="whitespace-nowrap text-lg font-black text-white">{money(summary.willPublishTotal)} EGP</span>
          </div>
          {summary.pendingTotal > 0 ? (
            <div className="mt-2 flex items-center justify-between border border-amber-300 bg-amber-50 px-4 py-2.5">
              <span className="whitespace-nowrap text-xs font-black uppercase tracking-[0.1em] text-amber-700">
                Pending — will NOT publish
              </span>
              <span className="whitespace-nowrap text-lg font-black text-amber-900">{money(summary.pendingTotal)} EGP</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Final settlement for ONE leaver, inside a month that has not finished.
 *
 * The month guard is right that an unfinished month cannot be collected
 * company-wide. It is not right about somebody who already left: their days
 * ARE over, and the only moment their deductions are worth anything is BEFORE
 * their final settlement is paid. August 2026 is the case that proved it -
 * 13 leavers, every one already resigned, every route to record them shut,
 * and their settlements went out while the workspace insisted on waiting for
 * September.
 *
 * Deliberately one person at a time and one connector per request: the scans
 * are company-wide underneath, and bundling them is what blew the 300s limit
 * and got this module reverted (#1377).
 */
function LeaverSettlementPanel({ monthKey }: { monthKey: string }) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<EmployeeMatch[]>([]);
  const [picked, setPicked] = useState<EmployeeMatch | null>(null);
  const [running, setRunning] = useState(false);
  const [runs, setRuns] = useState<CollectorRun[]>([]);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [year, month] = useMemo(() => monthKey.split("-").map(Number), [monthKey]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2 || picked) {
      setMatches([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchJson<{ employees: EmployeeMatch[] }>(
        `/api/admin/deductions/employees?q=${encodeURIComponent(term)}&monthKey=${encodeURIComponent(monthKey)}`,
      )
        .then((payload) => {
          // Only leavers here. An active employee's month is not over, so this
          // panel must never offer them - that is the company-wide run's job.
          if (!cancelled) setMatches(payload.employees.filter((entry) => entry.isFinalSettlement));
        })
        .catch(() => {
          if (!cancelled) setMatches([]);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, monthKey, picked]);

  async function runSettlement() {
    if (!picked || running) return;
    setRunning(true);
    setMessage(null);
    setRuns([]);
    try {
      const { plan, eligibility } = await fetchJson<{
        plan: Array<{ key: string; label: string }>;
        eligibility: { eligible: boolean; reason?: string };
      }>("/api/admin/deductions/settlement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, year, employeeHrId: picked.hrId }),
      });
      if (!eligibility.eligible) {
        setMessage({ tone: "error", text: eligibility.reason ?? "This employee cannot be settled for this month." });
        return;
      }

      let stepped: CollectorRun[] = plan.map((entry) => ({ ...entry, state: "pending" }));
      setRuns(stepped);

      for (const entry of plan) {
        stepped = stepped.map((run) => (run.key === entry.key ? { ...run, state: "running" } : run));
        setRuns(stepped);
        try {
          const payload = await fetchJsonWithTimeout<{
            result: { created: number; skippedExisting: number; warnings: string[] };
          }>(
            "/api/admin/deductions/settlement",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ month, year, employeeHrId: picked.hrId, connector: entry.key }),
            },
            COLLECT_REQUEST_TIMEOUT_MS,
          );
          stepped = stepped.map((run) =>
            run.key === entry.key ? { ...run, state: "done" as const, ...payload.result } : run,
          );
        } catch (error) {
          stepped = stepped.map((run) =>
            run.key === entry.key
              ? { ...run, state: "failed" as const, error: saveFailureMessage(error, "Connector failed.") }
              : run,
          );
        }
        setRuns(stepped);
      }

      const created = stepped.reduce((sum, run) => sum + (run.created ?? 0), 0);
      const failed = stepped.filter((run) => run.state === "failed");
      setMessage({
        tone: failed.length > 0 ? "error" : "success",
        text:
          `Settlement for ${picked.name}: ${created} ${plural(created, "candidate")} found.` +
          (failed.length > 0 ? ` ${failed.length} ${plural(failed.length, "connector")} failed.` : " They go to Pending for your decision."),
      });
    } catch (error) {
      setMessage({ tone: "error", text: saveFailureMessage(error, "Settlement run failed.") });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 border border-amber-200 bg-amber-50 px-4 py-3">
      <div className="flex items-start gap-2">
        <UserMinus className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span className="text-sm font-semibold text-slate-700">
          Someone who already left can still be settled. Their last working day has passed, so their days are
          final — and this is the only moment their deductions can come off before the final payment goes out.
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <input
            className={cn(phxFieldClassName, "w-72")}
            onChange={(event) => {
              setPicked(null);
              setQuery(event.target.value);
            }}
            placeholder="Search a leaver by name"
            value={query}
          />
          {matches.length > 0 ? (
            <ul className="absolute top-full z-10 max-h-56 w-72 overflow-y-auto border border-amber-300 bg-white shadow-lg">
              {matches.map((match) => (
                <li key={match.hrId}>
                  <button
                    className="flex w-full flex-col items-start gap-0.5 px-2 py-1.5 text-left transition hover:bg-amber-50"
                    onClick={() => {
                      setPicked(match);
                      setQuery(match.name);
                      setMatches([]);
                    }}
                    type="button"
                  >
                    <span className="break-words text-xs font-bold text-slate-900">{match.name}</span>
                    <span className="whitespace-nowrap text-phx-sm font-bold text-amber-700">
                      {`Left ${readableDate(match.lastWorkingDate) ?? "this month"}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <button
          className="inline-flex items-center gap-1.5 border border-amber-600 bg-amber-600 px-3 py-1.5 text-xs font-black uppercase tracking-[0.08em] text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
          disabled={!picked || running}
          onClick={runSettlement}
          type="button"
        >
          <PlayCircle className="h-3.5 w-3.5" />
          {running ? "Running…" : "Run final settlement"}
        </button>
      </div>
      {message ? (
        <span
          className={`whitespace-nowrap text-xs font-bold ${message.tone === "error" ? "text-red-700" : "text-emerald-700"}`}
        >
          {message.text}
        </span>
      ) : null}
      {runs.length > 0 ? (
        <ul className="flex flex-col gap-0.5">
          {runs.map((run) => (
            <li className="whitespace-nowrap text-phx-xs font-semibold text-slate-600" key={run.key}>
              {`${run.label}: ${run.state === "done" ? `${run.created ?? 0} found` : run.state === "failed" ? (run.error ?? "failed") : run.state}`}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** One (line, region) bucket present in this month's deductions, from
 *  /api/admin/deductions/filters. The pairs — not two independent lists — are
 *  what let this screen answer "how many will this download" exactly. */
type DeductionsOrgGroup = { line: string; region: string; candidates: number; employees: number };

type OrgFilterOption = { value: string; candidates: number };

/** Distinct values on one axis, cross-filtered by the OTHER axis's selection, so
 *  choosing Line: CNS never offers a region that has no CNS deduction. A value
 *  that is currently selected is always listed even when the other axis has
 *  narrowed it away — dropping it would silently change what the button does. */
function orgFilterOptions(
  groups: DeductionsOrgGroup[],
  axis: "line" | "region",
  otherValue: string,
  selectedValue: string,
): OrgFilterOption[] {
  const otherAxis = axis === "line" ? "region" : "line";
  const totals = new Map<string, number>();
  for (const group of groups) {
    if (otherValue && group[otherAxis] !== otherValue) continue;
    totals.set(group[axis], (totals.get(group[axis]) ?? 0) + group.candidates);
  }
  if (selectedValue && !totals.has(selectedValue)) totals.set(selectedValue, 0);
  return Array.from(totals.entries())
    .map(([value, candidates]) => ({ value, candidates }))
    .sort((left, right) => left.value.localeCompare(right.value));
}

/**
 * The whole-month Master workbook, with its Line and Region filters.
 *
 * The filters live HERE, in the same strip as the button, rather than in the
 * page toolbar — they narrow the downloaded file and nothing else on screen, and
 * a control that silently governs only a download has to sit where the download
 * is. The live "N of M deductions" is rendered for the same reason: pressing
 * Download can then hold no surprise, and it is computed from the same (line,
 * region) grouping the server filters on rather than from a second rule.
 */
function MasterExportBar({ monthKey }: { monthKey: string }) {
  const [groups, setGroups] = useState<DeductionsOrgGroup[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [line, setLine] = useState("");
  const [region, setRegion] = useState("");

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchJson<{ groups: DeductionsOrgGroup[]; totals: { candidates: number } }>(
      `/api/admin/deductions/filters?monthKey=${monthKey}`,
    )
      .then((payload) => {
        if (cancelled) return;
        setGroups(payload.groups ?? []);
        setTotal(payload.totals?.candidates ?? 0);
      })
      .catch((loadError) => {
        if (!cancelled) setError(readFailureMessage(loadError, "Unable to load the filters."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [monthKey]);

  // The selection is deliberately NOT reset when the month changes — comparing
  // one line across two months is the normal use. A selection with nothing in
  // the new month reads 0 and disables the button, which says so plainly.
  const lineOptions = useMemo(() => orgFilterOptions(groups, "line", region, line), [groups, region, line]);
  const regionOptions = useMemo(() => orgFilterOptions(groups, "region", line, region), [groups, line, region]);
  const matching = useMemo(
    () =>
      groups.reduce(
        (sum, group) => ((line && group.line !== line) || (region && group.region !== region) ? sum : sum + group.candidates),
        0,
      ),
    [groups, line, region],
  );

  const href =
    `/api/admin/deductions/export/master?monthKey=${encodeURIComponent(monthKey)}` +
    (line ? `&line=${encodeURIComponent(line)}` : "") +
    (region ? `&region=${encodeURIComponent(region)}` : "");
  const filtered = Boolean(line || region);

  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 border border-slate-200 bg-white px-4 py-3", adminPanelDepthClassName)}>
      <span className="text-xs font-black uppercase tracking-[0.1em] text-slate-500">Master export</span>

      <label className="flex items-center gap-1.5 text-phx-xs font-black uppercase tracking-[0.08em] text-slate-500">
        Line
        <select
          className={phxSelectClassName}
          disabled={loading || Boolean(error)}
          onChange={(event) => setLine(event.target.value)}
          value={line}
        >
          <option value="">All lines</option>
          {lineOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.value} ({option.candidates})
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-phx-xs font-black uppercase tracking-[0.08em] text-slate-500">
        Region
        <select
          className={phxSelectClassName}
          disabled={loading || Boolean(error)}
          onChange={(event) => setRegion(event.target.value)}
          value={region}
        >
          <option value="">All regions</option>
          {regionOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.value} ({option.candidates})
            </option>
          ))}
        </select>
      </label>

      {filtered ? (
        <button
          className="text-phx-xs font-black uppercase tracking-[0.08em] text-slate-400 underline transition hover:text-slate-700"
          onClick={() => {
            setLine("");
            setRegion("");
          }}
          type="button"
        >
          Clear
        </button>
      ) : null}

      <div className="ml-auto flex flex-wrap items-center gap-3">
        <span className="text-phx-xs font-bold text-slate-500">
          {loading
            ? "Counting…"
            : error
              ? "Filter options unavailable — the download still works and covers the whole month."
              : filtered
                ? `${matching} of ${total} deduction${total === 1 ? "" : "s"} in this selection`
                : `${total} deduction${total === 1 ? "" : "s"} — the whole company`}
        </span>
        {/* An anchor cannot be disabled, so an empty selection renders as a dead
            button instead. A workbook with no rows in it is not an answer to
            "which of these did I ask for". */}
        {!loading && !error && filtered && matching === 0 ? (
          <span className="inline-flex cursor-not-allowed items-center gap-1.5 whitespace-nowrap border border-slate-200 bg-slate-50 px-3 py-1.5 text-phx-xs font-black uppercase tracking-[0.08em] text-slate-500">
            <Download className="h-3.5 w-3.5" />
            Nothing to export
          </span>
        ) : (
          <a
            className="inline-flex items-center gap-1.5 whitespace-nowrap border border-orange-500 bg-white px-3 py-1.5 text-phx-xs font-black uppercase tracking-[0.08em] text-orange-600 transition hover:bg-orange-50"
            download
            href={href}
          >
            <Download className="h-3.5 w-3.5" />
            {filtered ? "Master XLSX (filtered)" : "Master XLSX"}
          </a>
        )}
      </div>
    </div>
  );
}

export function DeductionsWorkspace({
  canDecide,
  currentCairoDateIso,
  currentCairoMonthKey,
  highlightCandidateId,
  initialDecisionView,
  initialMonthKey,
  initialTab,
}: {
  canDecide: boolean;
  /** Today in Cairo, YYYY-MM-DD — the Head Office cycle's own end (the 21st) is compared against it. */
  currentCairoDateIso: string;
  currentCairoMonthKey: string;
  /** Candidate id from a deduction-comment notification link — opens the Disputes tab on it. */
  highlightCandidateId?: string;
  /** "Hide decided" / "Hide not decided" as the address carried them. */
  initialDecisionView: DeductionDecisionViewFilters;
  initialMonthKey: string;
  /** "disputes" when a notification deep-links here; otherwise the workspace opens on Overview. */
  initialTab?: "disputes";
}) {
  const [monthKey, setMonthKey] = useState(initialMonthKey);
  const [activeTab, setActiveTab] = useState<"overview" | "by_employee" | "disputes" | "chart" | DeductionsCategory>(
    initialTab ?? "overview",
  );
  // The decision view toggles live here, above the tabs, so they hold from one category to the next. The
  // address follows (replaceState — no reload), so a refresh keeps them.
  const [decisionView, setDecisionView] = useState<DeductionDecisionViewFilters>(initialDecisionView);
  function changeDecisionView(key: keyof DeductionDecisionViewFilters, on: boolean) {
    const next = setDeductionDecisionViewFilter(decisionView, key, on);
    setDecisionView(next);
    try {
      const query = writeDeductionDecisionViewFilters(window.location.search, next);
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${query}${window.location.hash}`);
    } catch {
      // The address could not be rewritten; the toggle still applies on this screen.
    }
  }
  const [collecting, setCollecting] = useState(false);
  const [collectMessage, setCollectMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [collectorRuns, setCollectorRuns] = useState<CollectorRun[]>([]);
  // Every panel below fetches on mount and on a month change only, so a run that wrote rows left the
  // page reading 0 until a manual reload (owner, 2026-10-26: "it's not pulling any deduction" — the
  // October Head Office run had written 28). Bumping this after every run re-keys the panels, and each
  // one remounts and re-reads what the run just wrote.
  const [dataVersion, setDataVersion] = useState(0);
  // Each panel prefixes its own name: these are SIBLINGS, and two siblings sharing one key leave a stale
  // copy behind on every re-read (the leaver banner was showing two or three times).
  const panelKey = `${monthKey}:${dataVersion}`;

  // `isCollectableMonth` on the server is the real enforcement and stays that way — this is only the
  // matching UI. Without it the page was a trap. The month selector is seeded to the CURRENT Cairo
  // month on purpose (that is the month publish files under), so for the whole of an unfinished month
  // pressing Run fired one request per connector, every one was refused, and the summary rendered
  // "6 connector(s) failed" in red with a red cross. Nothing had failed — the guard had worked.
  // Presenting a working safety guard as six errors is precisely how somebody ends up "fixing" the
  // guard, and that guard exists because collecting an in-progress month charged real people
  // 39,225.73 EGP on 2026-08-03. Lexicographic compare is exact for `YYYY-MM`, and comparing strings
  // keeps the server-only collector module out of this client bundle.
  const monthHasFinished = monthKey < currentCairoMonthKey;

  const [year, month] = useMemo(() => monthKey.split("-").map(Number), [monthKey]);

  // THE TWO CYCLES (owner, 2026-10-26). From the October 2026 payroll month the one-part employees are
  // collected on the Head Office cycle — the 22nd of the previous month → the 21st — so Part 1 can carry
  // their deductions before the month ends; everyone paid in two parts stays on the calendar month.
  // Each choice is gated on ITS OWN window's end; the server re-checks both (collect.ts).
  const [cycleChoice, setCycleChoice] = useState<DeductionCycle>("office");
  const splitCycleMonth = Boolean(year && month) && isSplitCycleMonth({ year, month });
  const cycle: DeductionCycle = splitCycleMonth ? cycleChoice : "calendar";
  const officeWindow = cycle === "office" ? cycleWindow("office", { year, month }) : null;
  const windowHasFinished = officeWindow ? isCycleWindowCollectable(officeWindow, currentCairoDateIso) : monthHasFinished;
  const cycleRunLabel = officeWindow
    ? `Head Office cycle (${dayWithMonth(officeWindow.start)} → ${dayWithMonth(officeWindow.end)})`
    : monthLabel(monthKey);

  // Connectors are run ONE PER REQUEST. Bundling all five into a single call is
  // what blew the 300s Cloud Run limit and got this module reverted (#1377);
  // stepping through them keeps every request bounded and lets a slow connector
  // fail on its own instead of taking the whole run down with it.
  async function runCollection() {
    // The button is disabled, but never let a stray call fan out into six refusals.
    if (!windowHasFinished) return;
    setCollecting(true);
    setCollectMessage(null);
    setCollectorRuns([]);
    try {
      const { plan } = await fetchJson<{ plan: Array<{ key: string; label: string }> }>("/api/admin/deductions/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, year }),
      });

      let runs: CollectorRun[] = plan.map((entry) => ({ ...entry, state: "pending" }));
      setCollectorRuns(runs);

      for (const entry of plan) {
        runs = runs.map((run) => (run.key === entry.key ? { ...run, state: "running" } : run));
        setCollectorRuns(runs);
        try {
          const payload = await fetchJsonWithTimeout<{
            result: { created: number; skippedExisting: number; warnings: string[] };
          }>(
            "/api/admin/deductions/collect",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ month, year, connector: entry.key, cycle }),
            },
            COLLECT_REQUEST_TIMEOUT_MS,
          );
          runs = runs.map((run) =>
            run.key === entry.key ? { ...run, state: "done" as const, ...payload.result } : run,
          );
        } catch (error) {
          runs = runs.map((run) =>
            run.key === entry.key
              ? { ...run, state: "failed" as const, error: saveFailureMessage(error, "Connector failed.") }
              : run,
          );
        }
        setCollectorRuns(runs);
      }

      const created = runs.reduce((sum, run) => sum + (run.created ?? 0), 0);
      const warnings = runs.flatMap((run) => run.warnings ?? []);
      const failed = runs.filter((run) => run.state === "failed");
      setCollectMessage({
        tone: failed.length > 0 || warnings.length > 0 ? "error" : "success",
        text:
          `Collection complete: ${created} new ${plural(created, "candidate")}.` +
          (failed.length > 0 ? ` ${failed.length} ${plural(failed.length, "connector")} failed — see the breakdown below.` : "") +
          (warnings.length > 0 ? ` ${warnings.length} ${plural(warnings.length, "warning")} — listed per connector below.` : ""),
      });
    } catch (error) {
      setCollectMessage({ tone: "error", text: saveFailureMessage(error, "Collection run failed.") });
    } finally {
      setCollecting(false);
      setDataVersion((version) => version + 1);
    }
  }

  // The pending count on each category tab, so the month's open work is visible without opening
  // seven tabs. Read from the same company summary the Overview shows; a failed read shows no badge
  // rather than a zero.
  const [tabPending, setTabPending] = useState<Partial<Record<DeductionsCategory, number>> | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchJson<{ summary: CompanySummary }>(`/api/admin/deductions/summary/company?monthKey=${monthKey}`)
      .then((payload) => {
        if (cancelled) return;
        const counts: Partial<Record<DeductionsCategory, number>> = {};
        for (const category of visibleDeductionsCategories) {
          counts[category] = payload.summary.pending[category]?.candidateCount ?? 0;
        }
        setTabPending(counts);
      })
      .catch(() => {
        if (!cancelled) setTabPending(null);
      });
    return () => {
      cancelled = true;
    };
  }, [monthKey, dataVersion]);

  const tabs: Array<{ key: "overview" | "by_employee" | "disputes" | "chart" | DeductionsCategory; label: string }> = [
    { key: "overview", label: "Overview" },
    { key: "by_employee", label: "By Employee" },
    ...visibleDeductionsCategories.map((category) => ({ key: category, label: DEDUCTIONS_CATEGORY_CONFIG[category].label })),
    { key: "disputes", label: "Disputes" },
    { key: "chart", label: APPROVAL_CHART_TAB.deductions },
  ];

  return (
    <section className="space-y-4">
      <div className={cn("flex flex-wrap items-center gap-3 border border-slate-200 bg-white px-4 py-3", adminPanelDepthClassName)}>
        <label className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.1em] text-slate-500">
          Month
          <input
            className={phxFieldClassName}
            onChange={(event) => setMonthKey(event.target.value)}
            type="month"
            value={monthKey}
          />
        </label>
        {canDecide && splitCycleMonth ? (
          <label className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.1em] text-slate-500">
            Cycle
            <select
              className={phxSelectClassName}
              disabled={collecting}
              onChange={(event) => setCycleChoice(event.target.value === "calendar" ? "calendar" : "office")}
              value={cycleChoice}
            >
              <option value="office">Head Office cycle (22nd → 21st) — paid in one part</option>
              <option value="calendar">Calendar month — paid in two parts</option>
            </select>
          </label>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {canDecide ? (
            <button
              className="inline-flex items-center gap-1.5 rounded-sm bg-orange-500 px-3 py-1.5 text-phx-xs font-black uppercase tracking-[0.08em] text-white transition hover:bg-orange-600 disabled:opacity-50"
              disabled={collecting || !windowHasFinished}
              onClick={runCollection}
              type="button"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              {collecting ? "Running…" : `Run collection for ${cycleRunLabel}`}
            </button>
          ) : null}
        </div>
      </div>

      {/* Master workbook for the whole month, every category together — a
          per-employee summary of what will actually be deducted plus a full
          detail sheet (Line, Region and Direct Manager), narrowable to one line
          and/or one region. Sits BESIDE the per-category "Download XLSX" on each
          tab, never replacing it. */}
      <MasterExportBar key={`master:${panelKey}`} monthKey={monthKey} />

      {canDecide && !windowHasFinished && officeWindow ? (
        <div className="flex items-start gap-2 border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <span>
            The Head Office cycle for {monthLabel(monthKey)} runs to {dayWithMonth(officeWindow.end)} and has not
            finished — it can be collected from the day after. A day with no activity only means something after
            that day has ended, so collecting now would charge people for days they are still working.
          </span>
        </div>
      ) : null}

      {canDecide && !windowHasFinished && !officeWindow ? (
        <div className="flex items-start gap-2 border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <span>
            {monthLabel(monthKey)} has not finished — collection runs once the month is over. A day with no
            activity only means something after that day has ended, so collecting now would charge people
            for days they are still working. Select a completed month to run collection.
          </span>
        </div>
      ) : null}

      {canDecide && !monthHasFinished ? <LeaverSettlementPanel key={`leaver:${panelKey}`} monthKey={monthKey} /> : null}

      {collectMessage ? (
        <div
          className={[
            "flex items-center gap-2 border px-4 py-2.5 text-sm font-semibold",
            collectMessage.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800",
          ].join(" ")}
        >
          {collectMessage.tone === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
          {collectMessage.text}
        </div>
      ) : null}

      {collectorRuns.length > 0 ? (
        <div className="divide-y divide-slate-200 border border-slate-200 bg-white">
          {collectorRuns.map((run) => (
            <div className="flex flex-wrap items-center gap-2 px-4 py-2.5" key={run.key}>
              <span className="text-sm font-semibold text-slate-800">{run.label}</span>
              <span className="ml-auto text-sm font-semibold">
                {run.state === "pending" ? <span className="text-slate-500">Waiting…</span> : null}
                {run.state === "running" ? <span className="text-orange-600">Running…</span> : null}
                {run.state === "done" ? (
                  <span className={run.warnings && run.warnings.length > 0 ? "text-amber-700" : "text-emerald-700"}>
                    {run.created ?? 0} new · {run.skippedExisting ?? 0} already live
                    {run.warnings && run.warnings.length > 0 ? ` · ${run.warnings.length} ${plural(run.warnings.length, "warning")}` : ""}
                  </span>
                ) : null}
                {run.state === "failed" ? <span className="text-red-700">{run.error}</span> : null}
              </span>
              {/* Show the warnings themselves. The first production run reported
                  "120 warning(s) — see server logs", but warnings are returned in
                  the response and never logged, so the logs were empty and the
                  only copy of the diagnosis was thrown away by this component. */}
              {run.warnings && run.warnings.length > 0 ? (
                <ul className="w-full list-disc space-y-1 border-t border-slate-100 pl-5 pt-2 text-xs font-medium text-amber-800">
                  {run.warnings.slice(0, 10).map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                  {run.warnings.length > 10 ? (
                    <li className="list-none pl-0 text-slate-500">
                      …and {run.warnings.length - 10} more of the same kind.
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-px">
        {tabs.map((tab) => (
          <button
            className={[
              "whitespace-nowrap rounded-t-sm px-3 py-2 text-phx-xs font-black uppercase tracking-[0.08em] transition",
              activeTab === tab.key
                ? "border border-b-0 border-slate-200 bg-white text-orange-600"
                : "text-slate-500 hover:text-slate-800",
            ].join(" ")}
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            type="button"
          >
            {tab.label}
            {tab.key !== "overview" && tab.key !== "by_employee" && tab.key !== "disputes" && tab.key !== "chart" && (tabPending?.[tab.key] ?? 0) > 0 ? (
              <span
                aria-label={`${tabPending?.[tab.key]} awaiting a decision`}
                className={cn("ml-1.5 inline-block bg-amber-100 px-1.5 py-px text-phx-sm tabular-nums text-amber-800", adminChipDepthClassName)}
              >
                {tabPending?.[tab.key]}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {activeTab === "overview" ? (
        <OverviewTab key={`overview:${panelKey}`} canDecide={canDecide} monthKey={monthKey} onOpenCategory={setActiveTab} />
      ) : null}
      {activeTab === "by_employee" ? <ByEmployeeTab key={`by-employee:${panelKey}`} monthKey={monthKey} /> : null}
      {activeTab === "disputes" ? <DisputesTab canReply={canDecide} highlightCandidateId={highlightCandidateId} /> : null}
      {activeTab === "chart" ? <ApprovalRoutes chart="deductions" /> : null}
      {activeTab !== "overview" && activeTab !== "by_employee" && activeTab !== "disputes" && activeTab !== "chart" ? (
        <CategoryTab key={`category:${panelKey}`}
          canDecide={canDecide}
          category={activeTab}
          decisionView={decisionView}
          monthKey={monthKey}
          onDecisionViewChange={changeDecisionView}
        />
      ) : null}
    </section>
  );
}
