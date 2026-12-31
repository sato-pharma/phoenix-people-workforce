"use client";

import { employmentStatusLabel } from "@/lib/employees/employment-status-label";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BadgeCheck,
  CalendarDays,
  CalendarX2,
  ChevronDown,
  CircleSlash2,
  ClipboardList,
  Clock,
  Download,
  FileText,
  Filter,
  Hourglass,
  Plus,
  Printer,
  Search,
  Table2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { AdminCallout, AdminPageHero } from "@/components/admin/admin-design-system";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { WorkspaceErrorBoundary } from "@/components/ui/workspace-error-boundary";
import { PageContainer } from "@/components/layout/page-container";
import { VacationAttachmentHistory } from "@/components/vacation/vacation-attachment-history";
import { ReturnedRequestPanel, type ReturnedRequestEdits } from "@/components/vacation/returned-request-panel";
import {
  ReportDrawerSection,
  ReportEmptyState,
  ReportFact,
  ReportFigureStrip,
  ReportKpiSkeleton,
  ReportKpiStrip,
  ReportPanel,
  ReportSegmentBar,
  ReportUsedMeter,
  reportBandAccentActionClassName,
  reportBandActionClassName,
  reportBandClassName,
  reportCardSurfaceClassName,
  reportDecideLinkClassName,
  reportFilledControlDepthClassName,
  reportMeterFillClassName,
  reportMeterInkClassName,
  reportMeterTone,
  reportPanelSurfaceClassName,
  reportQuietActionClassName,
  reportTabSelectedClassName,
  reportTableCellClassName,
  reportTableDenseCellClassName,
  reportTableDenseHeadCellClassName,
  reportTableHeadCellClassName,
  reportTableHeadClassName,
  reportTableRowClassName,
  reportTraySurfaceClassName,
} from "@/components/vacation/vacation-report-kit";
import {
  vacationDayPartLabel,
  vacationRequestStatusLabel,
  vacationTypeLabel,
  vacationUnpaidReasonLabel,
} from "@/lib/vacation/calculations";
import type {
  VacationEmployeeEligibilityRow,
  VacationLeaveYearEndingRow,
  VacationPaymentStatus,
  VacationReportData,
  VacationRequestRecord,
  VacationRequestStatus,
  VacationTimelineEvent,
} from "@/lib/vacation/types";
import { VACATION_DAY_PARTS, VACATION_PAYMENT_STATUSES, VACATION_STATUSES, VACATION_TYPES } from "@/lib/vacation/types";
import { cn } from "@/lib/utils";
import { cairoDateTime12h, utcDate } from "@/lib/format/cairo-datetime";
import { annualBalanceLabel, leaveYearEndingNotes, leaveYearLastDayLabel, movedInLeaveLabel, overlapWarningsLabel, showsDailySlaRunCard, vacationDaysLabel, vacationReportStatusLabel } from "@/lib/vacation/report-display";
import { CSV_BOM, csvLine } from "@/lib/export/spreadsheet-safe";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  phxButtonApproveDenseClassName,
  phxButtonDangerDenseClassName,
  phxLabelTextClassName,
  phxSelectClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { LoadingLine } from "@/components/ui/loading-line";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";


/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Types ────────────────────────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

type VacationReportProps = {
  initialData: VacationReportData | null;
  initialError: string | null;
  showHero?: boolean;
};

type VacationReportTab = "entitlements" | "requests";

type AdminVacationFormState = {
  dayPart: string;
  employeeHrId: string;
  endDate: string;
  notes: string;
  startDate: string;
  status: string;
  vacationType: string;
};

type SortDirection = "asc" | "desc";

type EntitlementSortKey = "annualBalanceDays" | "daysSinceHire" | "fullName" | "hrId";

type RequestSortKey = "createdAt" | "durationDays" | "employeeName" | "startDate" | "status";


const PAGE_SIZE = 25;

const DATE_PRESETS = [
  { label: "This month", value: "this_month" },
  { label: "Last 30 days", value: "last_30" },
  { label: "This quarter", value: "this_quarter" },
  { label: "This year", value: "this_year" },
] as const;

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Helpers ──────────────────────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

function emptyAdminVacationForm(employeeHrId = ""): AdminVacationFormState {
  return {
    dayPart: "full_day",
    employeeHrId,
    endDate: "",
    notes: "",
    startDate: "",
    status: "pending_manager",
    vacationType: "annual",
  };
}

function formatDays(days: number) {
  return `${Number(days.toFixed(2))}`;
}

/**
 * The timeline's event type is a stored code (`manager_approved`, `hr_rejected`). The owner's rule is
 * human-readable text everywhere, never a raw code, so the code is spoken as words — the sentence
 * above it (`event.message`) already carries the detail.
 */
function timelineEventLabel(eventType: string) {
  const words = eventType.replace(/[_-]+/g, " ").trim().toLowerCase();
  if (!words) return "";
  return (words.charAt(0).toUpperCase() + words.slice(1)).replace(/\bhr\b/gi, "HR");
}

// DATE-ONLY (leave start/end days, `date` columns — formatDateTime below takes a real instant), which
// `new Date` parses as UTC midnight. UTC here is CORRECT and must stay: it is what stops the calendar
// day being shifted by a zone offset. Not an instant — do not "fix" this one to Cairo. Built from
// digits by utcDate ("08 Oct 2026"), the platform's one date-only format, never by asking the browser.
function formatDate(value: string | null | undefined) {
  if (!value) return "-";
  const shown = utcDate(value.slice(0, 10));
  return shown === "—" ? value : shown;
}

// An INSTANT, shown in Cairo. Built from digits (cairoDateTime12h), never by asking the browser:
// an iPhone puts a narrow no-break space before "PM" where the server puts a plain one, and the page
// re-renders this text in the browser, so the two disagreed (System Audit APP-C3275308).
function formatDateTime(value: string | null | undefined) {
  return cairoDateTime12h(value);
}

function statusBadgeVariant(status: VacationRequestStatus) {
  if (status === "approved") return "success";
  if (status === "rejected") return "danger";
  if (status === "returned") return "warning";
  if (status === "cancelled") return "neutral";
  return "warning";
}

// The words for a status live in the vacation domain: vacationReportStatusLabel (the badge's stage) and
// vacationRequestStatusLabel (the plain name the export prints). This page keeps no list of its own —
// its hand-written one left "returned" out, so a request sent back to the employee read "Rejected".

function paymentBadgeVariant(status: VacationPaymentStatus) {
  return status === "paid" ? "success" : "warning";
}

function paymentStatusLabel(status: VacationPaymentStatus) {
  if (status === "partial") return "Partially paid";
  return status;
}

function eligibilityBadgeVariant(status: VacationEmployeeEligibilityRow["eligibilityStatus"]) {
  if (status === "eligible") return "success";
  if (status === "first_six_months") return "warning";
  return "danger";
}

function eligibilityStatusLabel(status: VacationEmployeeEligibilityRow["eligibilityStatus"]) {
  if (status === "eligible") return "Eligible now";
  if (status === "first_six_months") return "Inside first 6 months";
  return "Missing hire date";
}

function vacationAttachmentUrl(row: VacationRequestRecord, kind: "compensatory" | "sick") {
  return `/api/vacations/requests/${encodeURIComponent(row.id)}/attachments/${kind}`;
}

function VacationAttachmentLinks({
  canReviewAttachments,
  row,
}: {
  canReviewAttachments: boolean;
  row: VacationRequestRecord;
}) {
  if (!canReviewAttachments) return null;
  const attachments = [
    row.sickAttachmentObjectPath
      ? {
          href: vacationAttachmentUrl(row, "sick"),
          label: row.sickAttachmentOriginalName || "Medical document",
        }
      : null,
    row.compensatoryAttachmentObjectPath
      ? {
          href: vacationAttachmentUrl(row, "compensatory"),
          label: row.compensatoryAttachmentOriginalName || "Event photo",
        }
      : null,
  ].filter((attachment): attachment is { href: string; label: string } => Boolean(attachment));

  if (attachments.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {attachments.map((attachment) => (
        <a
          className={cn(reportQuietActionClassName, "border-sky-200 bg-sky-50 text-sky-700 hover:border-sky-300 hover:bg-sky-100 hover:text-sky-800")}
          href={attachment.href}
          key={attachment.href}
          rel="noreferrer"
          target="_blank"
          title={attachment.label}
        >
          <FileText className="h-3 w-3" />
          {/* The count, so a request carrying several documents says so in the list rather than
              looking identical to one carrying a single file. The dated history is in the drawer. */}
          {row.attachments.length > 1 ? `Evidence (${row.attachments.length})` : "Evidence"}
        </a>
      ))}
    </div>
  );
}

/**
 * The desktop table's evidence cell: EVERY document with the date it arrived, which is what the
 * admin asked to read off this screen ("3 October he uploaded this, by 10 October he uploaded
 * those"). One file renders one line, so a single-document request is no taller than the chip it
 * replaces. Read-only here — adding files is the drawer and the request page.
 *
 * Falls back to the single legacy chip when the history is empty: an older request, or an
 * environment the attachments migration has not reached yet.
 */
function RowEvidence({
  canReviewAttachments,
  row,
}: {
  canReviewAttachments: boolean;
  row: VacationRequestRecord;
}) {
  if (!canReviewAttachments) return null;
  if (row.attachments.length === 0) {
    return <VacationAttachmentLinks canReviewAttachments={canReviewAttachments} row={row} />;
  }
  return (
    <div className="mt-1.5">
      <VacationAttachmentHistory
        attachments={row.attachments}
        canUpload={false}
        kind={row.vacationType === "compensatory" ? "compensatory" : "sick"}
        requestId={row.id}
      />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── CSV Export ──────────────────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

// Every cell goes through the shared spreadsheet guard (`csvLine`): it quotes a comma, quote or line
// break AND neutralises a formula lead (= + - @), because names, departments and review flags are typed
// text and HR opens the file in Excel. Numbers pass through as numbers, so a negative balance stays one.
function downloadCsv(filename: string, csvContent: string) {
  const blob = new Blob([CSV_BOM + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Why a year holds more than its own days. A plain line, not a review flag: nothing is wrong with the row. */
function MovedInLeaveLine({ days }: { days: number }) {
  const label = movedInLeaveLabel(days);
  return label ? <p className="mt-1 text-phx-xs font-medium text-slate-500">{label}</p> : null;
}

function exportEntitlementsCSV(data: VacationEmployeeEligibilityRow[]) {
  const header = ["HR ID", "Full Name", "Department", "Line", "Hire Date", "Days Since Hire", "6-Month Date", "Eligibility", "Entitlement Days", "Used Days", "Balance Days", "Manager", "Review Flags", "Days From The Leave Year Before"];
  const rows = data.map((r) => csvLine([
    r.hrId, r.displayName, r.departmentName, r.lineName,
    r.hireDate, r.daysSinceHire, r.sixMonthAnniversary,
    eligibilityStatusLabel(r.eligibilityStatus),
    r.annualEntitlementDays, r.annualUsedDays, r.annualBalanceDays,
    r.managerName, r.reviewFlags.join("; "), r.annualMovedInDays,
  ]));
  downloadCsv(`entitlements-${new Date().toISOString().slice(0, 10)}.csv`, [csvLine(header), ...rows].join("\n"));
}

function exportLeaveYearsEndingCSV(data: NonNullable<VacationReportData["leaveYearsEnding"]>) {
  const header = ["HR ID", "Full Name", "Department", "Line", "Manager", "Leave Year Ends", "Days To Go", "Days Left Now", "Still Building Up", "Waiting For Approval", `Days Above ${data.daysThatMove}`];
  const rows = data.rows.map((r) => csvLine([
    r.hrId, r.displayName, r.departmentName, r.lineName, r.managerName,
    r.lastDay, r.daysUntilLastDay, r.leftDays, r.stillBuildingDays, r.waitingDays, r.daysAboveMoving,
  ]));
  downloadCsv(`leave-years-ending-${new Date().toISOString().slice(0, 10)}.csv`, [csvLine(header), ...rows].join("\n"));
}

function exportRequestsCSV(data: VacationRequestRecord[]) {
  const header = ["Request ID", "HR ID", "Employee", "Department", "Line", "Type", "Day Part", "Start", "End", "Duration", "Balance Before", "Balance After", "Status", "Payment", "Paid Days", "Unpaid Days", "Submitted", "Manager"];
  const rows = data.map((r) => csvLine([
    r.requestCode, r.employeeHrId, r.employeeName,
    r.departmentName, r.lineName, vacationTypeLabel(r.vacationType),
    vacationDayPartLabel(r.dayPart), r.startDate, r.endDate,
    r.durationDays, r.balanceBeforeDays, r.balanceAfterDays,
    vacationRequestStatusLabel(r.status), paymentStatusLabel(r.paymentStatus),
    r.paidDurationDays, r.unpaidDurationDays,
    r.createdAt, r.managerName,
  ]));
  downloadCsv(`vacation-requests-${new Date().toISOString().slice(0, 10)}.csv`, [csvLine(header), ...rows].join("\n"));
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Date Preset Computation ─────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

function computeDatePreset(preset: (typeof DATE_PRESETS)[number]["value"]): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  switch (preset) {
    case "this_month":
      return { from: `${y}-${pad(m + 1)}-01`, to: fmt(new Date(y, m + 1, 0)) };
    case "last_30": {
      const from = new Date(now);
      from.setDate(from.getDate() - 30);
      return { from: fmt(from), to: fmt(now) };
    }
    case "this_quarter": {
      const qStart = Math.floor(m / 3) * 3;
      return { from: `${y}-${pad(qStart + 1)}-01`, to: fmt(new Date(y, qStart + 3, 0)) };
    }
    case "this_year":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Sort Comparisons ────────────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

function compareEntitlements(a: VacationEmployeeEligibilityRow, b: VacationEmployeeEligibilityRow, key: EntitlementSortKey, dir: SortDirection): number {
  let cmp = 0;
  switch (key) {
    case "hrId":
      cmp = (a.hrId ?? "").localeCompare(b.hrId ?? "");
      break;
    case "fullName":
      cmp = (a.fullName ?? "").localeCompare(b.fullName ?? "");
      break;
    case "annualBalanceDays":
      cmp = (a.annualBalanceDays ?? 0) - (b.annualBalanceDays ?? 0);
      break;
    case "daysSinceHire":
      cmp = (a.daysSinceHire ?? 0) - (b.daysSinceHire ?? 0);
      break;
  }
  return dir === "desc" ? -cmp : cmp;
}

function compareRequests(a: VacationRequestRecord, b: VacationRequestRecord, key: RequestSortKey, dir: SortDirection): number {
  let cmp = 0;
  switch (key) {
    case "employeeName":
      cmp = (a.employeeName ?? "").localeCompare(b.employeeName ?? "");
      break;
    case "startDate":
      cmp = (a.startDate ?? "").localeCompare(b.startDate ?? "");
      break;
    case "durationDays":
      cmp = (a.durationDays ?? 0) - (b.durationDays ?? 0);
      break;
    case "status":
      cmp = (a.status ?? "").localeCompare(b.status ?? "");
      break;
    case "createdAt":
      cmp = (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
      break;
  }
  return dir === "desc" ? -cmp : cmp;
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Sortable Table Header ───────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

function SortableHeader<K extends string>({
  active,
  children,
  className: cls,
  direction,
  sortKey,
  onSort,
}: {
  active: boolean;
  children: React.ReactNode;
  className?: string;
  direction: SortDirection;
  sortKey: K;
  onSort: (key: K) => void;
}) {
  return (
    <th
      className={cn("cursor-pointer select-none border-b border-r border-slate-100 px-4 py-2.5 transition-colors hover:bg-slate-100", cls)}
      onClick={() => onSort(sortKey)}
    >
      <span className="inline-flex items-center gap-1">
        {children}
        {active ? (
          direction === "asc" ? <ArrowUp className="h-3 w-3 text-orange-500" /> : <ArrowDown className="h-3 w-3 text-orange-500" />
        ) : (
          <ArrowUpDown className="h-3 w-3 text-slate-300" />
        )}
      </span>
    </th>
  );
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Pagination Controls ─────────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Select with focus trap ──────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

const selectClass  = phxSelectClassName;

const labelClass = phxLabelTextClassName;

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Collapsible Filter Panel ─────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

function FilterPanel({
  children,
  filterCount,
  onApply,
}: {
  children: React.ReactNode;
  filterCount: number;
  onApply: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Focus trap when open
  useEffect(() => {
    if (!open) return;
    const container = panelRef.current;
    if (!container) return;

    const focusableSelector =
      'button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = container!.querySelectorAll<HTMLElement>(focusableSelector);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  // A recessed tray, the same one the tabs sit in: the filters are a tool of the page, not a card on
  // it. Closed, it prints as nothing; open, the chosen filters print with the report.
  return (
    <div ref={panelRef} className={cn(reportTraySurfaceClassName, open ? null : "print:hidden")}>
      <button
        className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400"
        onClick={() => setOpen((c) => !c)}
        type="button"
        aria-expanded={open}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="h-3.5 w-3.5 text-slate-500" />
          <span className="text-phx-md font-bold text-slate-800">Filters</span>
          {filterCount > 0 ? (
            <Badge className="border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-phx-2xs font-bold text-orange-700">
              {filterCount} active
            </Badge>
          ) : null}
        </div>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-200", open ? "rotate-180" : "")} />
      </button>
      {open ? (
        <div className="border-t border-slate-200 bg-white px-4 py-4">
          <div className="grid gap-3 xs:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {children}
          </div>
          <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <Button
              className={cn("h-9 gap-2 bg-orange-500 px-4 text-phx-sm font-bold text-white hover:bg-orange-600", reportFilledControlDepthClassName)}
              onClick={() => {
                onApply();
                setOpen(false);
              }}
              type="button"
            >
              <Filter className="h-3 w-3" />
              Apply filters
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Entitlements Mobile Card ─────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

function EntitlementCard({ row }: { row: VacationEmployeeEligibilityRow }) {
  return (
    <div className={cn("flex flex-col p-3.5", reportCardSurfaceClassName)}>
      {/*
        The name keeps at least 10rem; a badge that would leave it less drops to its own line instead
        of squeezing the name to one letter a line (seen at 375px, 9 Dec 2026).
      */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-[1_1_10rem]">
          <p className="break-words text-phx-md font-bold text-slate-900">{row.displayName}</p>
          <p className="mt-0.5 break-words text-phx-xs font-medium text-slate-500">
            {[row.departmentName, row.lineName].filter(Boolean).join(" / ") || "-"}
          </p>
        </div>
        <div className="max-w-full">
          <Badge variant={eligibilityBadgeVariant(row.eligibilityStatus)}>
            {eligibilityStatusLabel(row.eligibilityStatus)}
          </Badge>
        </div>
      </div>

      {/* The balance leads: it is the figure the card is opened for. The meter is decoration beside
          the words, never instead of them. */}
      <div className="mt-3 border-t border-slate-100 pt-3">
        <p className={cn("text-phx-lg font-black tabular-nums", row.annualBalanceDays < 0 ? "text-rose-700" : "text-slate-900")}>
          {annualBalanceLabel(row.annualBalanceDays, "remaining")}
        </p>
        <ReportUsedMeter className="mt-1.5" entitlementDays={row.annualEntitlementDays} usedDays={row.annualUsedDays} />
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-phx-2xs font-bold uppercase tracking-[0.08em] text-slate-400">
          <span>Used {formatDays(row.annualUsedDays)}</span>
          <span>of {formatDays(row.annualEntitlementDays)}</span>
        </div>
        <MovedInLeaveLine days={row.annualMovedInDays} />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <ReportFact label="Hire date">{formatDate(row.hireDate)}</ReportFact>
        <ReportFact label="Since hire">{row.daysSinceHire == null ? "-" : vacationDaysLabel(row.daysSinceHire)}</ReportFact>
        <ReportFact label="6-mo date">{formatDate(row.sixMonthAnniversary)}</ReportFact>
      </div>

      {row.eligibilityStatus === "first_six_months" && (row.daysUntilEligibility ?? 0) > 0 ? (
        <p className="mt-2 text-phx-xs font-bold text-amber-700">{vacationDaysLabel(row.daysUntilEligibility ?? 0)} until eligible</p>
      ) : null}

      {row.managerName ? (
        <p className="mt-2 break-words text-phx-xs font-medium text-slate-500">Manager: {row.managerName}</p>
      ) : null}

      {row.reviewFlags.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1 border-t border-slate-100 pt-2.5">
          {row.reviewFlags.map((flag) => (
            <Badge key={flag} variant="warning">{flag}</Badge>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Own-leave panel (a viewer whose scope is only themselves) ────── */
/* ═══════════════════════════════════════════════════════════════════ */

function SelfLeaveFact({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0 bg-white px-3 py-2.5">
      <dt className="text-phx-2xs font-bold uppercase tracking-[0.08em] text-slate-500">{label}</dt>
      <dd className={cn("mt-0.5 break-words text-phx-md font-bold text-slate-900", tone)}>{value}</dd>
    </div>
  );
}

/** How many charges the list opens with. The rest are one press away, and always printed. */
const LEAVE_BALANCE_DEDUCTIONS_SHOWN_FIRST = 10;

/**
 * Deductions the Super Admin took from annual leave instead of salary (Deductions → "Deduct from leave
 * balance", owner 2026-10-09), each with the comment he wrote — shown exactly as written. These days are
 * already inside "Used" above. A failed read says so rather than printing an empty list.
 *
 * On a wide screen each charge is one row of columns (who, the day, the days, the comment) instead of
 * a run-on line, and the list opens with its first ten: before 9 Dec 2026 it printed every charge in
 * full ahead of the register and pushed the register 2,300 pixels down the page.
 */
function LeaveBalanceDeductionsPanel({
  data,
  isSelfView,
}: {
  data: NonNullable<VacationReportData["leaveBalanceDeductions"]>;
  isSelfView: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  if (!data.failed && data.rows.length === 0) return null;

  const firstRows = data.rows.slice(0, LEAVE_BALANCE_DEDUCTIONS_SHOWN_FIRST);
  const laterRows = data.rows.slice(LEAVE_BALANCE_DEDUCTIONS_SHOWN_FIRST);
  const renderRow = (row: (typeof data.rows)[number]) => (
    <li
      className={cn(
        "grid gap-x-5 gap-y-1 px-4 py-3 sm:px-5",
        // Columns from `xl`, not `lg`: the admin sidebar arrives at `lg`, and between 1024 and 1279
        // pixels the three fixed columns would leave the comment a sliver some 70 pixels wide.
        isSelfView ? "xl:grid-cols-[7.5rem_11rem_minmax(0,1fr)]" : "xl:grid-cols-[minmax(0,15rem)_7.5rem_11rem_minmax(0,1fr)]",
      )}
      key={`${row.employeeHrId}-${row.workDate}-${row.chargedAt}`}
    >
      {isSelfView ? null : (
        <div className="min-w-0">
          <p className="break-words text-phx-sm font-bold text-slate-900">{row.employeeName}</p>
          {/*
            Said beside the NAME, because that is what it is about. Not in the self view: a
            leaver cannot sign in anyway, and "you have left the company" is not something to
            print in somebody's own report. Both dates are date-only and read "23 Sept 2026",
            the same formatDate the rest of the report uses.
          */}
          {!isSelfView && row.employeeHasLeft ? (
            <p className="mt-0.5 break-words text-phx-xs font-semibold text-amber-700">
              left the company{row.lastWorkingDate ? ` ${formatDate(row.lastWorkingDate)}` : ""}
            </p>
          ) : null}
        </div>
      )}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 xl:contents">
        <p className="text-phx-sm font-semibold tabular-nums text-slate-600">{formatDate(row.workDate)}</p>
        <p className="text-phx-sm font-bold text-slate-900">
          {vacationDaysLabel(row.days)} from annual leave
        </p>
      </div>
      <p className="min-w-0 whitespace-pre-wrap break-words text-phx-sm leading-5 text-slate-700">{row.comment}</p>
    </li>
  );

  return (
    <ReportPanel
      count={data.failed ? undefined : data.rows.length}
      title={isSelfView ? "Taken from your annual leave" : "Deductions taken from annual leave"}
    >
      {data.failed ? (
        <p className="px-4 py-4 text-phx-sm font-semibold text-amber-700 sm:px-5">
          The deductions taken from annual leave could not be read right now. Reload the page to try again.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-slate-100">{firstRows.map(renderRow)}</ul>
          {laterRows.length > 0 ? (
            <>
              <ul className={cn("divide-y divide-slate-100 border-t border-slate-100", showAll ? null : "hidden print:block")}>
                {laterRows.map(renderRow)}
              </ul>
              <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 sm:px-5 print:hidden">
                <button
                  aria-expanded={showAll}
                  className={cn(reportQuietActionClassName, "min-h-8 px-3 text-phx-xs")}
                  onClick={() => setShowAll((current) => !current)}
                  type="button"
                >
                  {showAll ? `Show the first ${LEAVE_BALANCE_DEDUCTIONS_SHOWN_FIRST}` : `Show all ${data.rows.length}`}
                  <ChevronDown className={cn("h-3 w-3 transition-transform duration-200", showAll ? "rotate-180" : "")} />
                </button>
              </div>
            </>
          ) : null}
        </>
      )}
    </ReportPanel>
  );
}

/** How many people the ending-years list opens with. The rest are one press away, and always printed. */
const LEAVE_YEARS_ENDING_SHOWN_FIRST = 5;

/**
 * Whose leave year ends soon with more days left than can move into the next one (owner, 2026-12-31:
 * "Show HR the list"). It stands ABOVE the register because it is the one part of this tab with a date
 * on it. Only a viewer the server admits is handed the data at all (seesLeaveYearsEnding). It never says
 * the days above three are lost: the law keeps them owed.
 */
function LeaveYearsEndingPanel({ data }: { data: NonNullable<VacationReportData["leaveYearsEnding"]> }) {
  const [showAll, setShowAll] = useState(false);
  const isLater = (index: number) => index >= LEAVE_YEARS_ENDING_SHOWN_FIRST;
  const aboveLabel = `Days above ${data.daysThatMove}`;
  const under = (row: VacationLeaveYearEndingRow) => [row.departmentName, row.lineName].filter(Boolean).join(" / ") || "—";
  const daysLeft = (row: VacationLeaveYearEndingRow) => (
    <>
      <p className="font-bold tabular-nums text-slate-900">{annualBalanceLabel(row.leftDays, "left")}</p>
      {leaveYearEndingNotes(row).map((note) => (
        <p className="mt-0.5 text-phx-xs font-medium text-slate-500" key={note}>{note}</p>
      ))}
    </>
  );
  const lastDay = (row: VacationLeaveYearEndingRow) => (
    <>
      <p className="font-semibold tabular-nums text-slate-700">{formatDate(row.lastDay)}</p>
      <p className={cn("mt-0.5 text-phx-xs font-bold", row.daysUntilLastDay <= 14 ? "text-amber-700" : "text-slate-500")}>
        {leaveYearLastDayLabel(row.daysUntilLastDay)}
      </p>
    </>
  );

  return (
    <ReportPanel
      actions={
        data.rows.length > 0 ? (
          <button
            className={reportBandActionClassName}
            onClick={() => exportLeaveYearsEndingCSV(data)}
            title="Export this list to CSV"
            type="button"
          >
            <Download className="h-3 w-3" /> CSV
          </button>
        ) : null
      }
      bodyClassName="@container"
      count={data.failed ? undefined : data.rows.length}
      description={`Leave year ends within ${data.windowDays} days, with more than ${data.daysThatMove} annual days left. Up to ${data.daysThatMove} days move into the new leave year.`}
      title="Leave years ending soon"
    >
      {data.failed ? (
        <p className="px-4 py-4 text-phx-sm font-semibold text-amber-700 sm:px-5">
          The annual leave balances could not be read in full right now, so nobody is listed. Reload the page to try again.
        </p>
      ) : data.rows.length === 0 ? (
        <p className="px-4 py-4 text-phx-sm font-medium text-slate-500 sm:px-5">
          Nobody in this view has a leave year ending within {data.windowDays} days with more than {data.daysThatMove} days left.
        </p>
      ) : (
        <>
          {/* On the panel's own width, not the window's: the side menu takes a third of it. */}
          <div className="hidden @4xl:block">
            <table className="w-full table-fixed border-collapse text-left text-phx-sm">
              <colgroup>
                <col className="w-[30%]" />
                <col className="w-[20%]" />
                <col className="w-[16%]" />
                <col className="w-[20%]" />
                <col className="w-[14%]" />
              </colgroup>
              <thead className={reportTableHeadClassName}>
                <tr>
                  <th className={reportTableHeadCellClassName}>Employee</th>
                  <th className={reportTableHeadCellClassName}>Manager</th>
                  <th className={reportTableHeadCellClassName}>Leave year ends</th>
                  <th className={reportTableHeadCellClassName}>Days left</th>
                  <th className="border-b border-slate-100 px-4 py-2.5">{aboveLabel}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((row, index) => (
                  <tr className={cn(reportTableRowClassName, isLater(index) && !showAll ? "hidden print:table-row" : null)} key={row.hrId}>
                    <td className={reportTableCellClassName}>
                      <p className="break-words font-bold text-slate-900">{row.displayName}</p>
                      <p className="mt-0.5 break-words text-phx-xs font-medium text-slate-500">{under(row)}</p>
                    </td>
                    <td className={reportTableCellClassName}>
                      <p className="break-words font-semibold text-slate-700">{row.managerName ?? "—"}</p>
                    </td>
                    <td className={reportTableCellClassName}>{lastDay(row)}</td>
                    <td className={reportTableCellClassName}>{daysLeft(row)}</td>
                    <td className="px-4 py-3">
                      <p className="font-bold tabular-nums text-slate-900">{vacationDaysLabel(row.daysAboveMoving)}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-2.5 bg-slate-50/60 p-3 @xl:grid-cols-2 @4xl:hidden">
            {data.rows.map((row, index) => (
              <li className={cn("p-3.5", reportCardSurfaceClassName, isLater(index) && !showAll ? "hidden print:block" : null)} key={row.hrId}>
                <p className="break-words text-phx-md font-bold text-slate-900">{row.displayName}</p>
                <p className="mt-0.5 break-words text-phx-xs font-medium text-slate-500">{under(row)}</p>
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-phx-sm">
                  <ReportFact label="Leave year ends">{lastDay(row)}</ReportFact>
                  <ReportFact label="Days left">{daysLeft(row)}</ReportFact>
                  <ReportFact label="Manager">{row.managerName ?? "—"}</ReportFact>
                  <ReportFact label={aboveLabel}>
                    <span className="font-bold text-slate-900">{vacationDaysLabel(row.daysAboveMoving)}</span>
                  </ReportFact>
                </div>
              </li>
            ))}
          </ul>
          {data.rows.length > LEAVE_YEARS_ENDING_SHOWN_FIRST ? (
            <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 sm:px-5 print:hidden">
              <button
                aria-expanded={showAll}
                className={cn(reportQuietActionClassName, "min-h-9 px-3 text-phx-xs sm:min-h-8")}
                onClick={() => setShowAll((current) => !current)}
                type="button"
              >
                {showAll ? `Show the first ${LEAVE_YEARS_ENDING_SHOWN_FIRST}` : `Show all ${data.rows.length}`}
                <ChevronDown className={cn("h-3 w-3 transition-transform duration-200", showAll ? "rotate-180" : "")} />
              </button>
            </div>
          ) : null}
        </>
      )}
    </ReportPanel>
  );
}

/**
 * The Entitlements tab for a viewer who can see nobody but themselves — every Medical Rep, and any
 * employee without a team. The team report it replaces for them (five population counters, an
 * eligibility distribution drawn over one person, a nine-column register holding one row, and an
 * Employee and a Manager column that always named the same two people) answered no question an
 * employee asks about their own leave. This answers the three they do: how many days are left, can
 * I use them yet, and where are my requests. Every figure is the same row the table printed.
 */
function SelfLeaveBalancePanel({
  requestHref,
  requestsHref,
  row,
}: {
  requestHref: string;
  requestsHref: string;
  row: VacationEmployeeEligibilityRow | null;
}) {
  if (!row) {
    return (
      <div className={reportPanelSurfaceClassName}>
        <ReportEmptyState icon={<CalendarDays className="h-5 w-5" />}>
          <span className="block font-bold text-slate-900">Your leave balance is not available yet</span>
          <span className="mx-auto mt-1 block max-w-md text-phx-sm font-medium leading-5 text-slate-500">
            HR needs your employee record complete before it can be calculated. Ask them through Request Support.
          </span>
        </ReportEmptyState>
      </div>
    );
  }

  const meterTone = reportMeterTone(row.annualEntitlementDays, row.annualUsedDays);
  const daysUntilEligible = row.eligibilityStatus === "first_six_months" ? (row.daysUntilEligibility ?? 0) : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <section className={reportPanelSurfaceClassName}>
        <div aria-hidden="true" className={cn("h-1 w-full", reportMeterFillClassName[meterTone])} />
        <div className="p-4 sm:p-5">
          <p className="text-phx-xs font-bold uppercase tracking-[0.12em] text-slate-500">Annual leave left</p>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className={cn("text-phx-3xl font-extrabold leading-none tracking-[-0.04em] tabular-nums", reportMeterInkClassName[meterTone])}>
              {formatDays(Math.abs(row.annualBalanceDays))}
            </span>
            <span className="text-phx-md font-bold text-slate-500">
              {Math.abs(row.annualBalanceDays) === 1 ? "day" : "days"}
              {row.annualBalanceDays < 0 ? " below zero" : ""}
            </span>
          </p>
          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-phx-2xs font-bold uppercase tracking-[0.08em] text-slate-500">
              <span>Used {formatDays(row.annualUsedDays)}</span>
              <span>of {formatDays(row.annualEntitlementDays)} this leave year</span>
            </div>
            <ReportUsedMeter className="mt-1 h-2" entitlementDays={row.annualEntitlementDays} usedDays={row.annualUsedDays} />
            <MovedInLeaveLine days={row.annualMovedInDays} />
          </div>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <Link
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-2 bg-orange-500 px-4 text-phx-sm font-bold text-white transition hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-1",
                reportFilledControlDepthClassName,
              )}
              href={requestHref}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Request vacation
            </Link>
            <Link
              className={cn(reportQuietActionClassName, "min-h-11 justify-center gap-2 px-4 text-phx-sm text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700")}
              href={requestsHref}
            >
              My requests
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>

      <section className={cn("p-4 sm:p-5", reportPanelSurfaceClassName)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-phx-xs font-bold uppercase tracking-[0.12em] text-slate-500">Eligibility</p>
          <Badge variant={eligibilityBadgeVariant(row.eligibilityStatus)}>
            {eligibilityStatusLabel(row.eligibilityStatus)}
          </Badge>
        </div>
        {daysUntilEligible > 0 ? (
          <p className="mt-2 text-phx-md font-bold leading-5 text-amber-700">
            {daysUntilEligible} {daysUntilEligible === 1 ? "day" : "days"} until you can take paid annual leave
          </p>
        ) : null}
        <dl className="mt-3 grid grid-cols-2 gap-px border border-slate-200 bg-slate-200">
          <SelfLeaveFact label="Hire date" value={formatDate(row.hireDate)} />
          <SelfLeaveFact label="Six months on" value={formatDate(row.sixMonthAnniversary)} />
          <SelfLeaveFact label="Days since hire" value={row.daysSinceHire != null ? String(row.daysSinceHire) : "-"} />
          <SelfLeaveFact label="Manager" value={row.managerName ?? "Not assigned"} />
        </dl>
        {row.reviewFlags.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1">
            {row.reviewFlags.map((flag) => (
              <Badge key={flag} variant="warning">{flag}</Badge>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Request Mobile Card ──────────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

function RequestCard({
  actingId,
  canAdminManage,
  canReviewAttachments,
  selfView = false,
  viewerHrId,
  approvalsBase,
  onResubmit,
  onReview,
  row,
}: {
  actingId: string | null;
  /** Where this surface's Leave Approvals request pages live — decisions are made there, never here. */
  approvalsBase: string;
  canAdminManage: boolean;
  canReviewAttachments: boolean;
  /**
   * The viewer is reading their OWN requests (see isSelfView in VacationReportInner). The card then
   * leads with the dates — the thing that identifies a request to the person who made it — instead
   * of their own name and HR ID repeated on every card.
   */
  selfView?: boolean;
  viewerHrId: string | null;
  onResubmit: (row: VacationRequestRecord, edits: ReturnedRequestEdits | null) => void;
  onReview: (row: VacationRequestRecord) => void;
  row: VacationRequestRecord;
}) {
  const dateRange = row.startDate === row.endDate ? formatDate(row.startDate) : `${formatDate(row.startDate)} to ${formatDate(row.endDate)}`;
  const timelineLabel = row.vacationType === "sick" || row.vacationType === "compensatory" ? "Documents & timeline" : "Timeline";
  return (
    <div className={cn("flex flex-col p-3.5", reportCardSurfaceClassName)}>
      {/*
        The name keeps at least 10rem. A long status ("Waiting for B-119 approval") used to sit
        beside it at full width and squeeze it to one letter a line on a phone (9 Dec 2026); the badges
        now drop to their own line when they would leave the name less.
      */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-[1_1_10rem]">
          {selfView ? (
            <>
              <p className="break-words text-phx-md font-bold text-slate-900">{dateRange}</p>
              <p className="mt-0.5 break-words text-phx-xs font-medium text-slate-500">
                {vacationTypeLabel(row.vacationType)} · {vacationDayPartLabel(row.dayPart)} · {row.requestCode}
              </p>
            </>
          ) : (
            <>
              <p className="break-words text-phx-md font-bold text-slate-900">{row.employeeName}</p>
              <p className="mt-0.5 break-words text-phx-xs font-medium text-slate-500">
                {[row.departmentName, row.lineName].filter(Boolean).join(" / ") || "-"}
              </p>
              <p className="mt-0.5 text-phx-2xs font-medium tabular-nums text-slate-400">{row.requestCode}</p>
            </>
          )}
        </div>
        <div className="flex max-w-full flex-wrap items-start gap-1">
          <Badge variant={statusBadgeVariant(row.status)}>{vacationReportStatusLabel(row)}</Badge>
          <Badge variant={paymentBadgeVariant(row.paymentStatus)}>{paymentStatusLabel(row.paymentStatus)}</Badge>
        </div>
      </div>

      {selfView ? (
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
          <ReportFact label="Duration">
            <span className="font-extrabold text-slate-900">
              {formatDays(row.durationDays)} {row.durationDays === 1 ? "day" : "days"}
            </span>
          </ReportFact>
          <ReportFact label="Balance">
            {formatDays(row.balanceBeforeDays)} <span className="text-slate-400">&rarr;</span>{" "}
            <span className="font-bold text-slate-900">{formatDays(row.balanceAfterDays)}</span>
          </ReportFact>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-2.5 border-t border-slate-100 pt-3">
          <ReportFact label="Type">
            {vacationTypeLabel(row.vacationType)}
            <span className="block text-phx-xs font-medium text-slate-500">{vacationDayPartLabel(row.dayPart)}</span>
          </ReportFact>
          <ReportFact label="Duration">
            <span className="font-extrabold text-slate-900">{vacationDaysLabel(row.durationDays)}</span>
          </ReportFact>
          <ReportFact label="From">{formatDate(row.startDate)}</ReportFact>
          <ReportFact label="To">{formatDate(row.endDate)}</ReportFact>
          <ReportFact className="col-span-2" label="Balance">
            {formatDays(row.balanceBeforeDays)} <span className="text-slate-400">&rarr;</span>{" "}
            <span className="font-bold text-slate-900">{formatDays(row.balanceAfterDays)}</span>
          </ReportFact>
        </div>
      )}

      {row.paymentStatus === "partial" ? (
        <p className="mt-2 text-phx-xs font-bold text-amber-700">
          {formatDays(row.paidDurationDays)} paid / {formatDays(row.unpaidDurationDays)} unpaid
        </p>
      ) : null}
      {row.unpaidReason ? <p className="mt-1 text-phx-xs font-bold text-amber-700">{vacationUnpaidReasonLabel(row.unpaidReason)}</p> : null}

      {row.vacationType === "compensatory" ? (
        <div className="mt-2.5 border border-orange-100 bg-orange-50/70 px-2.5 py-2 text-phx-xs font-semibold leading-4 text-orange-900">
          <p className="break-words">{row.compensatoryEventName ?? "Compensatory event"}</p>
          <p className="break-words text-orange-700">{[row.compensatoryEventDate, row.compensatoryEventLocation].filter(Boolean).join(" / ")}</p>
          <RowEvidence canReviewAttachments={canReviewAttachments} row={row} />
        </div>
      ) : null}
      {row.vacationType === "sick" ? <RowEvidence canReviewAttachments={canReviewAttachments} row={row} /> : null}
      {row.vacationType === "other" && row.notes ? (
        <p className="mt-2.5 break-words border border-amber-100 bg-amber-50/70 px-2.5 py-2 text-phx-xs font-semibold leading-4 text-amber-900">
          {row.notes}
        </p>
      ) : null}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-phx-xs font-medium text-slate-500">
        <span>Submitted {formatDateTime(row.createdAt)}</span>
        {row.managerName ? <span className="break-words">Manager: {row.managerName}</span> : null}
      </div>
      {(row.slaStatus.isOverdue || row.overlapWarnings.length > 0) ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {row.slaStatus.isOverdue ? <Badge variant="danger">SLA overdue</Badge> : null}
          {row.overlapWarnings.length > 0 ? <Badge variant="warning">{overlapWarningsLabel(row.overlapWarnings.length)}</Badge> : null}
        </div>
      ) : null}
      {!canAdminManage ? (
        <button
          className={cn(reportQuietActionClassName, "mt-2.5 min-h-8 w-fit px-2.5 text-phx-xs")}
          onClick={() => onReview(row)}
          type="button"
        >
          {/* For a sick or compensatory request the drawer also holds the dated documents and the
              button that adds more to them, so the label has to say so or the employee never finds it. */}
          <FileText className="h-3 w-3" /> {timelineLabel}
        </button>
      ) : null}

      {/* A request sent back for editing: the employee who filed it can edit and resubmit, or resubmit as it stands */}
      {row.status === "returned" && viewerHrId && row.employeeHrId.toUpperCase() === viewerHrId.toUpperCase() ? (
        <ReturnedRequestPanel busy={actingId === row.id} onResubmit={onResubmit} row={row} />
      ) : null}

      {/* Decision info or action buttons */}
      {row.canDecide ? (
        <Link
          className={cn(reportDecideLinkClassName, "mt-3 min-h-9 justify-center gap-1.5 px-3 text-phx-xs")}
          href={`${approvalsBase}/${encodeURIComponent(row.id)}`}
        >
          <ArrowRight className="h-3 w-3" /> Decide in Leave Approvals
        </Link>
      ) : (
        <div className="mt-2 break-words text-phx-xs text-slate-500">
          {row.hrDecisionAt ? <p>HR: {formatDateTime(row.hrDecisionAt)}</p> : null}
          {row.managerDecisionAt ? <p>Manager: {formatDateTime(row.managerDecisionAt)}</p> : null}
          {row.managerDecisionComment ? <p className="text-slate-600">{row.managerDecisionComment}</p> : null}
          {row.hrDecisionComment ? <p className="text-slate-600">{row.hrDecisionComment}</p> : null}
        </div>
      )}

      {canAdminManage ? (
        <div className="mt-2.5 flex gap-2 border-t border-slate-100 pt-2.5">
          <button
            className={cn(reportQuietActionClassName, "min-h-8 px-2.5 text-phx-xs")}
            onClick={() => onReview(row)}
            type="button"
          >
            <FileText className="h-3 w-3" /> {timelineLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Exported Component (Error Boundary Wrapper) ──────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

export function VacationReport(props: VacationReportProps) {
  return (
    <WorkspaceErrorBoundary fallbackTitle="Vacation report failed to load">
      <VacationReportInner {...props} />
    </WorkspaceErrorBoundary>
  );
}

/* ═══════════════════════════════════════════════════════════════════ */
/* ─── Main Report ──────────────────────────────────────────────────── */
/* ═══════════════════════════════════════════════════════════════════ */

function VacationReportInner({ initialData, initialError, showHero = true }: VacationReportProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Base navigation on the CURRENT route, not a hardcoded admin path. This component is rendered at
  // BOTH /leave-management/vacation-report (admin) AND /employee-portals/vacation-report (portal);
  // pushing a hardcoded admin URL from the portal bounces the user through the (admin) layout, which
  // redirects employee-portal users to /employee-portals (the landing page). Staying on `pathname`
  // keeps tab/filter/pagination navigation inside whichever surface the user is actually on.
  const pathname = usePathname();
  // The request pages in Leave Approvals, on whichever surface this report is on — a decision is made
  // there and never here.
  const approvalsBase = pathname?.startsWith("/employee-portals")
    ? "/employee-portals/approvals/vacation"
    : "/admin/approvals/vacation";
  const activeTab: VacationReportTab = searchParams.get("tab") === "requests" ? "requests" : "entitlements";

  const [filters, setFilters] = useState({
    dateFrom: initialData?.filters.dateFrom ?? "",
    dateTo: initialData?.filters.dateTo ?? "",
    department: initialData?.filters.department ?? "",
    employee: initialData?.filters.employee ?? "",
    line: initialData?.filters.line ?? "",
    manager: initialData?.filters.manager ?? "",
    paymentStatus: initialData?.filters.paymentStatus ?? "all",
    requestId: initialData?.filters.requestId ?? "",
    search: initialData?.filters.search ?? "",
    status: initialData?.filters.status ?? "all",
    vacationType: initialData?.filters.vacationType ?? "all",
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminForm, setAdminForm] = useState<AdminVacationFormState>(() => emptyAdminVacationForm(initialData?.options.employees[0]?.value));
  const [adminMode, setAdminMode] = useState<"add" | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<VacationRequestRecord | null>(null);
  const [timeline, setTimeline] = useState<VacationTimelineEvent[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [evidenceReviewNote, setEvidenceReviewNote] = useState("");

  /* ── Pagination state ────────────────────────────── */
  const [entitlementPage, setEntitlementPage] = useState(0);
  const [requestPage, setRequestPage] = useState(0);

  /* ── Sort state ──────────────────────────────────── */
  const [entitlementSort, setEntitlementSort] = useState<EntitlementSortKey>("fullName");
  const [entitlementSortDir, setEntitlementSortDir] = useState<SortDirection>("asc");
  const [requestSort, setRequestSort] = useState<RequestSortKey>("createdAt");
  const [requestSortDir, setRequestSortDir] = useState<SortDirection>("desc");

  const rows = useMemo(() => initialData?.rows ?? [], [initialData?.rows]);
  const employeeEligibility = useMemo(() => initialData?.employeeEligibility ?? [], [initialData?.employeeEligibility]);
  const employeeEligibilitySummary = initialData?.employeeEligibilitySummary;
  const options = initialData?.options;
  const summary = initialData?.summary;
  const dashboard = initialData?.dashboard;
  const canAdminManage = Boolean(initialData?.canAdminManage);
  const canExport = Boolean(initialData?.canExport);
  const canReviewAttachments = Boolean(initialData?.canReviewAttachments);
  const viewerHrId = initialData?.viewerHrId ?? null;
  // The employee reading HIS OWN request in the drawer: he may see every document he sent and add
  // more to them. The route checks the same thing server-side.
  const isOwnSelectedRequest = Boolean(
    selectedRequest && viewerHrId && selectedRequest.employeeHrId.toUpperCase() === viewerHrId.toUpperCase(),
  );
  // A viewer whose visible scope holds nobody but themselves — every Medical Rep, and any employee
  // without a team — is reading their OWN leave, not reviewing a population. `options.employees` is
  // built from the viewer's access scope, never from the active filters, so a manager who filters
  // down to one person keeps the report. Admins always keep it.
  const isSelfView = Boolean(initialData) && !canAdminManage && (options?.employees.length ?? 0) <= 1;
  const showEntitlementsTab = activeTab === "entitlements";
  const showRequestsTab = activeTab === "requests";
  const addVacationTypeOptions = VACATION_TYPES.filter((option) => option.value !== "sick" && option.value !== "compensatory");

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.search) count++;
    if (filters.requestId) count++;
    if (filters.status && filters.status !== "all") count++;
    if (filters.paymentStatus && filters.paymentStatus !== "all") count++;
    if (filters.vacationType && filters.vacationType !== "all") count++;
    if (filters.employee) count++;
    if (filters.manager) count++;
    if (filters.department) count++;
    if (filters.line) count++;
    if (filters.dateFrom) count++;
    if (filters.dateTo) count++;
    return count;
  }, [filters]);

  function updateFilter(key: keyof typeof filters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function updateAdminForm(key: keyof AdminVacationFormState, value: string) {
    setAdminForm((current) => ({ ...current, [key]: value }));
  }

  /* ── Sorted + paginated entitlements ────────────── */
  const sortedEntitlements = useMemo(() => {
    const sorted = [...employeeEligibility].sort((a, b) => compareEntitlements(a, b, entitlementSort, entitlementSortDir));
    return sorted;
  }, [employeeEligibility, entitlementSort, entitlementSortDir]);

  const paginatedEntitlements = useMemo(() => {
    const start = entitlementPage * PAGE_SIZE;
    return sortedEntitlements.slice(start, start + PAGE_SIZE);
  }, [sortedEntitlements, entitlementPage]);

  /* ── Sorted + paginated requests ─────────────────── */
  const sortedRequests = useMemo(() => {
    const sorted = [...rows].sort((a, b) => compareRequests(a, b, requestSort, requestSortDir));
    return sorted;
  }, [rows, requestSort, requestSortDir]);

  const paginatedRequests = useMemo(() => {
    const start = requestPage * PAGE_SIZE;
    return sortedRequests.slice(start, start + PAGE_SIZE);
  }, [sortedRequests, requestPage]);

  /* ── Sort toggle handlers ────────────────────────── */
  function toggleEntitlementSort(key: EntitlementSortKey) {
    if (entitlementSort === key) {
      setEntitlementSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setEntitlementSort(key);
      setEntitlementSortDir("asc");
    }
    setEntitlementPage(0);
  }

  function toggleRequestSort(key: RequestSortKey) {
    if (requestSort === key) {
      setRequestSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setRequestSort(key);
      setRequestSortDir("asc");
    }
    setRequestPage(0);
  }

  /* ── Date preset handler ─────────────────────────── */
  function applyDatePreset(preset: (typeof DATE_PRESETS)[number]["value"]) {
    const { from, to } = computeDatePreset(preset);
    setFilters((current) => ({ ...current, dateFrom: from, dateTo: to }));
  }

  function buildReportUrl(tab: VacationReportTab, source: URLSearchParams) {
    const params = new URLSearchParams(source.toString());
    if (tab === "requests") {
      params.set("tab", "requests");
    } else {
      params.delete("tab");
    }
    const base = pathname || "/leave-management/vacation-report";
    return `${base}${params.toString() ? `?${params}` : ""}`;
  }

  function switchTab(nextTab: VacationReportTab) {
    // A TAB IS NOT A PAGE LOAD (2026-10-01, "slow to transfer between page and page"). The server
    // never reads `tab` — all three pages that render this report build their filters from the other
    // params only — and `activeTab` is read from useSearchParams above, so router.push paid for a
    // whole server render of the report just to flip a tab. The native pushState is folded into the
    // App Router: useSearchParams picks up the new URL, the tab switches at once, the address and
    // Back button behave as before, and no request is made. Filters still go through router.push
    // (applyFilters below), because those the server does read.
    window.history.pushState(null, "", buildReportUrl(nextTab, searchParams));
  }

  // Editing and deleting a request are NOT done from this report (owner, 2026-10-08): they live on the
  // request's own page in the Leave Approvals hub. This report only records a new admin vacation.
  function startAdminAdd() {
    setAdminError(null);
    setAdminForm(emptyAdminVacationForm(options?.employees[0]?.value ?? ""));
    setAdminMode("add");
  }

  async function submitAdminForm() {
    setAdminError(null);
    setActingId("admin-add");
    try {
      const response = await fetch("/api/vacations/requests/admin", {
        body: JSON.stringify(adminForm),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof payload.message === "string" ? payload.message : "Vacation admin update failed.");
      }
      setAdminMode(null);
      router.refresh();
    } catch (error) {
      setAdminError(saveFailureMessage(error, "Vacation admin update failed."));
    } finally {
      setActingId(null);
    }
  }

  function applyFilters() {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value && value !== "all") params.set(key, value);
    });
    router.push(buildReportUrl(activeTab, params));
  }

  // Approve and Reject are NOT decided from this report (owner, 2026-10-08): a request waiting on the
  // viewer links to its page in Leave Approvals, which is the one place every leave decision is made.
  const resubmit = useCallback(async (row: VacationRequestRecord, edits: ReturnedRequestEdits | null) => {
    setActingId(row.id);
    setActionError(null);
    try {
      const response = await fetch(`/api/vacations/requests/${encodeURIComponent(row.id)}/resubmit`, {
        body: JSON.stringify(edits ? { edits } : {}),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof payload.message === "string" ? payload.message : "Resubmit failed.");
      }
      router.refresh();
    } catch (error) {
      setActionError(saveFailureMessage(error, "Resubmit failed."));
    } finally {
      setActingId(null);
    }
  }, [router]);

  async function openRequestReview(row: VacationRequestRecord) {
    setSelectedRequest(row);
    setTimeline([]);
    setTimelineLoading(true);
    setEvidenceReviewNote("");
    try {
      const response = await fetch(`/api/vacations/requests/${encodeURIComponent(row.id)}/timeline`);
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.message === "string" ? payload.message : "Timeline failed.");
      setTimeline(Array.isArray(payload.timeline) ? payload.timeline : []);
    } catch (error) {
      setActionError(readFailureMessage(error, "Timeline failed."));
    } finally {
      setTimelineLoading(false);
    }
  }

  async function submitEvidenceReview(status: "accepted" | "needs_follow_up" | "rejected") {
    if (!selectedRequest) return;
    const evidenceType = selectedRequest.vacationType === "compensatory" ? "compensatory" : "sick";
    setActingId(selectedRequest.id);
    try {
      const response = await fetch(`/api/vacations/requests/${encodeURIComponent(selectedRequest.id)}/evidence-review`, {
        body: JSON.stringify({ evidenceType, reviewNote: evidenceReviewNote, status }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.message === "string" ? payload.message : "Evidence review failed.");
      router.refresh();
      await openRequestReview(selectedRequest);
    } catch (error) {
      setActionError(saveFailureMessage(error, "Evidence review failed."));
    } finally {
      setActingId(null);
    }
  }

  const auditExportHref = useMemo(() => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value && value !== "all") params.set(key, value);
    });
    return `/api/vacations/report/export${params.toString() ? `?${params}` : ""}`;
  }, [filters]);

  /* ═══════════════════════════════════════════════════════════════ */
  /* ─── Tab Items ─────────────────────────────────────────────────── */
  /* ═══════════════════════════════════════════════════════════════ */

  const tabItems: { count: number | null; label: string; value: VacationReportTab }[] = [
    {
      // A count of one row — the viewer — says nothing, so the own-leave tab carries none.
      count: isSelfView ? null : employeeEligibility.length,
      label: isSelfView ? "My Balance" : "Leave Entitlements",
      value: "entitlements" as const,
    },
    {
      count: rows.length,
      label: isSelfView ? "My Requests" : "All Requests",
      value: "requests" as const,
    },
  ];
  const selfRequestsHref = buildReportUrl("requests", new URLSearchParams());
  const vacationRequestHref = pathname?.startsWith("/employee-portals")
    ? "/employee-portals/vacation-request"
    : "/leave-management/vacation-request";

  /* ═══════════════════════════════════════════════════════════════ */
  /* ─── Render ───────────────────────────────────────────────────── */
  /* ═══════════════════════════════════════════════════════════════ */

  return (
    <PageContainer className="vacation-report-premium">
      {/* Print-friendly stylesheet */}
      <style>{`
        @media print {
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .vacation-report-premium { padding: 0; }
          .vacation-report-premium [role="tablist"],
          .vacation-report-premium button[aria-expanded],
          .vacation-report-premium .print\\:hidden { display: none !important; }
          .vacation-report-premium table { font-size: 10px; }
          .vacation-report-premium td, .vacation-report-premium th { padding: 4px 6px; }
          nav, header, footer, aside { display: none !important; }
        }
      `}</style>
      <div className="space-y-4" dir="auto">
        {showHero ? (
          <AdminPageHero
            description="Employee leave entitlements and request tracking in one admin workspace."
            eyebrow="Leave Management"
            icon={<Table2 className="h-3.5 w-3.5" />}
            title="Vacation Report"
          />
        ) : null}

        {/* ── Error Banners ──────────────────────────────────────── */}
        {initialError ? (
          <AdminCallout tone="danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{initialError}</span>
          </AdminCallout>
        ) : null}
        {actionError ? (
          <AdminCallout tone="danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </AdminCallout>
        ) : null}
        {adminError ? (
          <AdminCallout tone="danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{adminError}</span>
          </AdminCallout>
        ) : null}

        {/* Two equal columns on a phone, never a sideways-scrolling strip: `overflow-x-auto` over
            nowrap tabs is the pattern the fits-the-screen rule names. A label that outgrows its half
            wraps inside the tab. From `sm` the strip is the content-width row it always was. The tray
            is recessed; the chosen tab is the white segment lifted out of it, the accent on its foot. */}
        <div
          className={cn("grid w-full grid-cols-2 gap-1 p-1 sm:flex", reportTraySurfaceClassName)}
          role="tablist"
          aria-label="Vacation report tabs"
        >
          {tabItems.map((tab) => {
            const active = activeTab === tab.value;
            return (
              <button
                aria-selected={active}
                className={cn(
                  "relative flex min-h-11 items-center justify-center gap-2 px-4 py-1.5 text-center text-phx-md font-bold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 sm:min-h-10 sm:shrink-0 sm:whitespace-nowrap",
                  active ? reportTabSelectedClassName : "text-slate-500 hover:bg-white/70 hover:text-slate-800",
                )}
                key={tab.value}
                role="tab"
                type="button"
                onClick={() => switchTab(tab.value)}
              >
                {tab.label}
                {tab.count !== null ? (
                  <span className={cn(
                    "inline-flex h-5 min-w-5 items-center justify-center px-1 text-phx-2xs font-black tabular-nums",
                    active ? "bg-orange-500 text-white" : "bg-slate-200 text-slate-600",
                  )}>
                    {tab.count}
                  </span>
                ) : null}
                {active ? <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-0.5 bg-orange-500" /> : null}
              </button>
            );
          })}
        </div>

        {/* ── Filters ────────────────────────────────────────────── */}
        {/* Own-leave viewers get no filter panel on their balance (one row, nothing to narrow) and
            only Status / Type / dates on their requests: the employee, manager, department and line
            pickers each offer exactly one value to someone whose scope is themselves. */}
        {isSelfView && showEntitlementsTab ? null : (
        <FilterPanel filterCount={activeFilterCount} onApply={applyFilters}>
          {isSelfView ? null : (
            <label className="space-y-1.5 xs:col-span-2">
              <span className={labelClass}>Search</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  className="pl-9"
                  placeholder="Name, HR ID, department"
                  value={filters.search}
                  onChange={(event) => updateFilter("search", event.target.value)}
                />
              </div>
            </label>
          )}

          {showRequestsTab ? (
            <>
              {isSelfView ? null : (
                <label className="space-y-1.5">
                  <span className={labelClass}>Request ID</span>
                  <Input placeholder="VAC-XXXX" value={filters.requestId} onChange={(event) => updateFilter("requestId", event.target.value)} />
                </label>
              )}
              <label className="space-y-1.5">
                <span className={labelClass}>Status</span>
                <SearchableSelect className={selectClass} value={filters.status} onChange={(event) => updateFilter("status", event.target.value)}>
                  <option value="all">All statuses</option>
                  {VACATION_STATUSES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </SearchableSelect>
              </label>
              {isSelfView ? null : (
                <label className="space-y-1.5">
                  <span className={labelClass}>Payment</span>
                  <SearchableSelect className={selectClass} value={filters.paymentStatus} onChange={(event) => updateFilter("paymentStatus", event.target.value)}>
                    <option value="all">All payment</option>
                    {VACATION_PAYMENT_STATUSES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </SearchableSelect>
                </label>
              )}
              <label className="space-y-1.5">
                <span className={labelClass}>Type</span>
                <SearchableSelect className={selectClass} value={filters.vacationType} onChange={(event) => updateFilter("vacationType", event.target.value)}>
                  <option value="all">All types</option>
                  {VACATION_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </SearchableSelect>
              </label>
            </>
          ) : null}

          {isSelfView ? null : (
            <>
              <label className="space-y-1.5">
                <span className={labelClass}>Employee</span>
                <SearchableSelect className={selectClass} value={filters.employee} onChange={(event) => updateFilter("employee", event.target.value)}>
                  <option value="">All employees</option>
                  {(options?.employees ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </SearchableSelect>
              </label>
              <label className="space-y-1.5">
                <span className={labelClass}>Manager</span>
                <SearchableSelect className={selectClass} value={filters.manager} onChange={(event) => updateFilter("manager", event.target.value)}>
                  <option value="">All managers</option>
                  {(options?.managers ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </SearchableSelect>
              </label>
              <label className="space-y-1.5">
                <span className={labelClass}>Department</span>
                <SearchableSelect className={selectClass} value={filters.department} onChange={(event) => updateFilter("department", event.target.value)}>
                  <option value="">All departments</option>
                  {(options?.departments ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </SearchableSelect>
              </label>
              <label className="space-y-1.5">
                <span className={labelClass}>Line</span>
                <SearchableSelect className={selectClass} value={filters.line} onChange={(event) => updateFilter("line", event.target.value)}>
                  <option value="">All lines</option>
                  {(options?.lines ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </SearchableSelect>
              </label>
            </>
          )}

          {showRequestsTab ? (
            <>
              <label className="space-y-1.5">
                <span className={labelClass}>From</span>
                <Input type="date" value={filters.dateFrom} onChange={(event) => updateFilter("dateFrom", event.target.value)} />
              </label>
              <label className="space-y-1.5">
                <span className={labelClass}>To</span>
                <Input type="date" value={filters.dateTo} onChange={(event) => updateFilter("dateTo", event.target.value)} />
              </label>
              {/* Date presets */}
              <div className="space-y-1.5 xs:col-span-2 md:col-span-3 xl:col-span-4">
                <span className={labelClass}>Quick date range</span>
                <div className="flex flex-wrap gap-1.5">
                  {DATE_PRESETS.map((preset) => (
                    <button
                      className={cn(reportQuietActionClassName, "min-h-8 px-3 text-phx-xs text-slate-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700")}
                      key={preset.value}
                      onClick={() => applyDatePreset(preset.value)}
                      type="button"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </FilterPanel>
        )}

        {/* ══════════════════════════════════════════════════════════ */}
        {/* ── ENTITLEMENTS TAB ──────────────────────────────────── */}
        {/* ══════════════════════════════════════════════════════════ */}

        {showEntitlementsTab && isSelfView ? (
          <SelfLeaveBalancePanel
            requestHref={vacationRequestHref}
            requestsHref={selfRequestsHref}
            row={employeeEligibility[0] ?? null}
          />
        ) : null}

        {/* Someone reading their own leave gets the days taken from it straight under the balance. A
            team reads the register first and the charges after it (below). */}
        {showEntitlementsTab && isSelfView && initialData?.leaveBalanceDeductions ? (
          <LeaveBalanceDeductionsPanel data={initialData.leaveBalanceDeductions} isSelfView={isSelfView} />
        ) : null}

        {showEntitlementsTab && !isSelfView ? (
          <div className="space-y-4">
            {/* Counters */}
            {!initialData ? (
              <ReportKpiSkeleton count={5} />
            ) : (
              <ReportKpiStrip
                items={[
                  {
                    description: "Active employees in your visible review scope.",
                    icon: <Users className="h-4 w-4" />,
                    label: "Active employees",
                    tone: "blue",
                    value: employeeEligibilitySummary?.activeEmployees ?? 0,
                  },
                  {
                    description: "Completed 6 months, can use paid annual leave.",
                    icon: <BadgeCheck className="h-4 w-4" />,
                    label: "Eligible now",
                    tone: "emerald",
                    value: employeeEligibilitySummary?.eligibleNow ?? 0,
                  },
                  {
                    description: "Still inside the first 6 months of service.",
                    icon: <Hourglass className="h-4 w-4" />,
                    label: "First 6 months",
                    tone: "orange",
                    value: employeeEligibilitySummary?.inFirstSixMonths ?? 0,
                  },
                  {
                    description: "Need HR data correction before eligibility.",
                    icon: <CalendarX2 className="h-4 w-4" />,
                    label: "Missing hire date",
                    tone: "rose",
                    value: employeeEligibilitySummary?.missingHireDate ?? 0,
                  },
                  {
                    description: "Eligible employees with no paid balance left.",
                    icon: <CircleSlash2 className="h-4 w-4" />,
                    label: "Zero balance",
                    tone: "violet",
                    value: employeeEligibilitySummary?.zeroBalance ?? 0,
                  },
                ]}
              />
            )}

            {/* Eligibility distribution: each share is of the active headcount, the first counter. */}
            {employeeEligibilitySummary ? (
              <ReportSegmentBar
                segments={[
                  {
                    hint: `Eligible: ${employeeEligibilitySummary.eligibleNow}`,
                    key: "eligible",
                    legend: `Eligible ${employeeEligibilitySummary.eligibleNow}`,
                    tone: "emerald",
                    value: employeeEligibilitySummary.eligibleNow,
                  },
                  {
                    hint: `First 6 months: ${employeeEligibilitySummary.inFirstSixMonths}`,
                    key: "first-six-months",
                    legend: `First 6 months ${employeeEligibilitySummary.inFirstSixMonths}`,
                    tone: "amber",
                    value: employeeEligibilitySummary.inFirstSixMonths,
                  },
                  {
                    hint: `Missing hire date: ${employeeEligibilitySummary.missingHireDate}`,
                    key: "missing-hire-date",
                    legend: `Missing data ${employeeEligibilitySummary.missingHireDate}`,
                    tone: "rose",
                    value: employeeEligibilitySummary.missingHireDate,
                  },
                ]}
                title="Eligibility distribution"
                total={employeeEligibilitySummary.activeEmployees}
                totalLabel={`${employeeEligibilitySummary.activeEmployees} employees`}
              />
            ) : null}

            {initialData?.leaveYearsEnding ? <LeaveYearsEndingPanel data={initialData.leaveYearsEnding} /> : null}

            {/* The register */}
            <ReportPanel
              actions={
                <>
                  <button
                    className={reportBandActionClassName}
                    onClick={() => exportEntitlementsCSV(sortedEntitlements)}
                    title="Export to CSV"
                    type="button"
                  >
                    <Download className="h-3 w-3" /> CSV
                  </button>
                  <button
                    className={reportBandActionClassName}
                    onClick={() => window.print()}
                    title="Print report"
                    type="button"
                  >
                    <Printer className="h-3 w-3" /> Print
                  </button>
                </>
              }
              count={`${employeeEligibility.length} records`}
              description="Tracks visible employees against the 6-month rule and current annual leave balance."
              title="Employee leave entitlements"
            >
              {/* Desktop table (xl+). table-fixed + colgroup so every column shares the
                  available width and the table never scrolls sideways — cards carry every
                  narrower viewport below. Columns are MERGED, not shrunk, and raw HR IDs are
                  gone from display (names only); the HR ID stays in the CSV export and search. */}
              <div className="hidden xl:block">
                <table className="w-full table-fixed border-collapse text-left text-phx-sm">
                  <colgroup>
                    <col className="w-[25%]" />
                    <col className="w-[16%]" />
                    <col className="w-[14%]" />
                    <col className="w-[18%]" />
                    <col className="w-[14%]" />
                    <col className="w-[13%]" />
                  </colgroup>
                  <thead className={reportTableHeadClassName}>
                    <tr>
                      <SortableHeader active={entitlementSort === "fullName"} direction={entitlementSortDir} sortKey="fullName" onSort={toggleEntitlementSort}>Employee</SortableHeader>
                      <SortableHeader active={entitlementSort === "daysSinceHire"} direction={entitlementSortDir} sortKey="daysSinceHire" onSort={toggleEntitlementSort}>Hire &amp; tenure</SortableHeader>
                      <th className={reportTableHeadCellClassName}>Eligibility</th>
                      <SortableHeader active={entitlementSort === "annualBalanceDays"} direction={entitlementSortDir} sortKey="annualBalanceDays" onSort={toggleEntitlementSort}>Balance</SortableHeader>
                      <th className={reportTableHeadCellClassName}>Manager</th>
                      <th className="border-b border-slate-100 px-4 py-2.5">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedEntitlements.map((row) => (
                      <tr key={row.hrId} className={reportTableRowClassName}>
                        <td className={reportTableCellClassName}>
                          <p className="break-words font-bold text-slate-900">{row.displayName}</p>
                          <p className="mt-0.5 break-words text-phx-xs font-medium text-slate-500">{[row.departmentName, row.lineName].filter(Boolean).join(" / ") || "—"}</p>
                          <p className="text-phx-xs text-slate-400">{employmentStatusLabel(row.employmentStatus) || "—"}</p>
                        </td>
                        <td className={reportTableCellClassName}>
                          <p className="font-semibold tabular-nums text-slate-700">{formatDate(row.hireDate)}</p>
                          <p className="mt-0.5 text-phx-xs font-medium text-slate-500">{row.daysSinceHire == null ? "—" : vacationDaysLabel(row.daysSinceHire)} since hire</p>
                          <p className="text-phx-xs text-slate-400">6-mo: {formatDate(row.sixMonthAnniversary)}</p>
                        </td>
                        <td className={reportTableCellClassName}>
                          <Badge variant={eligibilityBadgeVariant(row.eligibilityStatus)}>
                            {eligibilityStatusLabel(row.eligibilityStatus)}
                          </Badge>
                          {row.eligibilityStatus === "first_six_months" && (row.daysUntilEligibility ?? 0) > 0 ? (
                            <p className="mt-1 text-phx-xs font-bold text-amber-700">{vacationDaysLabel(row.daysUntilEligibility ?? 0)} left</p>
                          ) : null}
                        </td>
                        <td className={reportTableCellClassName}>
                          {/* The same words the cards and the CSV carry, from the one function: a balance
                              below zero reads "2 days below zero", never a minus figure. */}
                          <p className={cn("font-bold tabular-nums", row.annualBalanceDays < 0 ? "text-rose-700" : "text-slate-900")}>
                            {annualBalanceLabel(row.annualBalanceDays, "left")}
                          </p>
                          <ReportUsedMeter className="mt-1.5" entitlementDays={row.annualEntitlementDays} usedDays={row.annualUsedDays} />
                          <p className="mt-1 text-phx-xs font-medium tabular-nums text-slate-500">
                            {formatDays(row.annualEntitlementDays)} total / {formatDays(row.annualUsedDays)} used
                          </p>
                          <MovedInLeaveLine days={row.annualMovedInDays} />
                        </td>
                        <td className={reportTableCellClassName}>
                          <p className="break-words font-semibold text-slate-700">{row.managerName ?? "—"}</p>
                        </td>
                        <td className="px-4 py-3">
                          {row.reviewFlags.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {row.reviewFlags.map((flag) => (
                                <Badge key={flag} variant="warning">{flag}</Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-phx-xs font-bold text-emerald-700">No issue</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {paginatedEntitlements.length === 0 ? (
                      <tr>
                        <td className="border-b border-slate-100 px-4 py-10 text-center text-phx-md font-medium text-slate-500" colSpan={6}>
                          No active employees matched the current filters.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
                <PaginationControls page={entitlementPage} pageSize={PAGE_SIZE} total={sortedEntitlements.length} onPageChange={setEntitlementPage} />
              </div>

              {/* Card view (< xl): one column on a phone, two from a tablet. */}
              <div className="block xl:hidden bg-slate-50/60 p-3">
                {paginatedEntitlements.length === 0 ? (
                  <ReportEmptyState icon={<Users className="h-5 w-5" />}>No active employees matched the current filters.</ReportEmptyState>
                ) : (
                  <div className="grid gap-2.5 md:grid-cols-2">
                    {paginatedEntitlements.map((row) => (
                      <EntitlementCard key={row.hrId} row={row} />
                    ))}
                  </div>
                )}
                <PaginationControls page={entitlementPage} pageSize={PAGE_SIZE} total={sortedEntitlements.length} onPageChange={setEntitlementPage} />
              </div>
            </ReportPanel>

            {/* The days taken from annual leave for a deduction, AFTER the register they explain. They
                were printed in full above it, which pushed the register far down the page. */}
            {initialData?.leaveBalanceDeductions ? (
              <LeaveBalanceDeductionsPanel data={initialData.leaveBalanceDeductions} isSelfView={isSelfView} />
            ) : null}
          </div>
        ) : null}

        {/* ══════════════════════════════════════════════════════════ */}
        {/* ── REQUESTS TAB ─────────────────────────────────────── */}
        {/* ══════════════════════════════════════════════════════════ */}

        {showRequestsTab ? (
          <div className="space-y-4">
            {/* Counters */}
            {!initialData ? (
              <ReportKpiSkeleton count={5} />
            ) : isSelfView ? (
              <ReportKpiStrip
                items={[
                  {
                    description: "Waiting on your manager or HR.",
                    icon: <Clock className="h-4 w-4" />,
                    label: "Pending",
                    tone: "orange",
                    value: summary?.pending ?? 0,
                  },
                  {
                    description: "Approved by HR.",
                    icon: <BadgeCheck className="h-4 w-4" />,
                    label: "Approved",
                    tone: "emerald",
                    value: summary?.approved ?? 0,
                  },
                  {
                    description: "Rejected by your manager or HR.",
                    icon: <XCircle className="h-4 w-4" />,
                    label: "Rejected",
                    tone: "rose",
                    value: summary?.rejected ?? 0,
                  },
                  {
                    description: `${formatDays(summary?.paidDays ?? 0)} paid · ${formatDays(summary?.unpaidDays ?? 0)} unpaid`,
                    icon: <CalendarDays className="h-4 w-4" />,
                    label: "Days requested",
                    tone: "violet",
                    value: formatDays((summary?.paidDays ?? 0) + (summary?.unpaidDays ?? 0)),
                  },
                ]}
              />
            ) : (
              <ReportKpiStrip
                items={[
                  {
                    description: "Visible requests after applied filters.",
                    icon: <ClipboardList className="h-4 w-4" />,
                    label: "Total",
                    tone: "blue",
                    value: summary?.total ?? 0,
                  },
                  {
                    description: "Awaiting manager or HR decision.",
                    icon: <Clock className="h-4 w-4" />,
                    label: "Pending",
                    tone: "orange",
                    value: summary?.pending ?? 0,
                  },
                  {
                    description: "Approved by HR final review.",
                    icon: <BadgeCheck className="h-4 w-4" />,
                    label: "Approved",
                    tone: "emerald",
                    value: summary?.approved ?? 0,
                  },
                  {
                    description: "Rejected by HR final review.",
                    icon: <XCircle className="h-4 w-4" />,
                    label: "Rejected",
                    tone: "rose",
                    value: summary?.rejected ?? 0,
                  },
                  {
                    description: `${formatDays(summary?.paidDays ?? 0)} paid / ${formatDays(summary?.unpaidDays ?? 0)} unpaid days.`,
                    icon: <CalendarDays className="h-4 w-4" />,
                    label: "Days",
                    tone: "violet",
                    value: `${formatDays((summary?.paidDays ?? 0) + (summary?.unpaidDays ?? 0))}`,
                  },
                ]}
              />
            )}

            {/* HR's operating view (queue by stage, SLA breaches, evidence backlog, the daily SLA
                run). None of it is about the viewer's own requests, so an own-leave viewer skips it. */}
            {dashboard && !isSelfView ? (
              <ReportFigureStrip
                figures={[
                  {
                    key: "pending-by-stage",
                    label: "Pending by stage",
                    note: `Manager ${dashboard.pendingByStage.manager} / HR ${dashboard.pendingByStage.hr}`,
                    value: dashboard.pendingByStage.total,
                  },
                  {
                    key: "overdue-sla",
                    label: "Overdue SLA",
                    note: `Manager ${dashboard.overdueBySla.manager} / HR ${dashboard.overdueBySla.hr}`,
                    value: dashboard.overdueBySla.total,
                    valueClassName: "text-rose-700",
                  },
                  {
                    key: "evidence-review",
                    label: "Evidence review",
                    note: `Pending ${dashboard.evidence.pending} / rejected ${dashboard.evidence.rejected}`,
                    value: dashboard.evidence.pending + dashboard.evidence.needsFollowUp + dashboard.evidence.rejected,
                  },
                  /* The background job's last run is an HR operations fact — Super Admin and HR only. */
                  ...(showsDailySlaRunCard({ canAdminManage, isSelfView }) ? (
                    [
                      {
                        key: "daily-sla-run",
                        label: "Daily SLA run",
                        note: dashboard.dailyEscalationRunStatus.runDate ? formatDate(dashboard.dailyEscalationRunStatus.runDate) : "No run recorded",
                        value: dashboard.dailyEscalationRunStatus.status,
                      },
                    ]
                  ) : []),
                ]}
              />
            ) : null}

            {/* Distribution bars */}
            {summary && !isSelfView ? (
              <div className="grid gap-4 md:grid-cols-2">
                <ReportSegmentBar
                  segments={[
                    { hint: `Approved: ${summary.approved}`, key: "approved", legend: `Approved ${summary.approved}`, tone: "emerald", value: summary.approved },
                    { hint: `Pending: ${summary.pending}`, key: "pending", legend: `Pending ${summary.pending}`, tone: "amber", value: summary.pending },
                    { hint: `Rejected: ${summary.rejected}`, key: "rejected", legend: `Rejected ${summary.rejected}`, tone: "rose", value: summary.rejected },
                  ]}
                  title="Request status distribution"
                  total={summary.total}
                  totalLabel={`${summary.total} total`}
                />
                <ReportSegmentBar
                  segments={[
                    { hint: `Paid: ${formatDays(summary.paidDays)}`, key: "paid", legend: `Paid ${vacationDaysLabel(summary.paidDays)}`, tone: "emerald", value: summary.paidDays },
                    { hint: `Unpaid: ${formatDays(summary.unpaidDays)}`, key: "unpaid", legend: `Unpaid ${vacationDaysLabel(summary.unpaidDays)}`, tone: "amber", value: summary.unpaidDays },
                  ]}
                  title="Paid vs Unpaid days"
                  total={summary.paidDays + summary.unpaidDays}
                  totalLabel={`${formatDays(summary.paidDays + summary.unpaidDays)} total`}
                />
              </div>
            ) : null}

            {/* The requests. Recording a new vacation sits on the panel's own band (HR and the Super
                Admin only), and its form opens in a tray under the band, above the rows it adds to. */}
            <ReportPanel
              actions={
                <>
                  {canAdminManage ? (
                    <Button
                      className={cn("h-9 gap-1.5 bg-orange-500 px-3 text-phx-xs font-bold text-white hover:bg-orange-600 sm:h-8 print:hidden", reportFilledControlDepthClassName)}
                      onClick={startAdminAdd}
                      type="button"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add vacation
                    </Button>
                  ) : null}
                  <button
                    className={reportBandActionClassName}
                    onClick={() => exportRequestsCSV(sortedRequests)}
                    title="Export to CSV"
                    type="button"
                  >
                    <Download className="h-3 w-3" /> CSV
                  </button>
                  {canExport ? (
                    <a
                      className={reportBandAccentActionClassName}
                      href={auditExportHref}
                      title="Audit-grade XLSX export"
                    >
                      <Download className="h-3 w-3" /> Audit XLSX
                    </a>
                  ) : null}
                  <button
                    className={reportBandActionClassName}
                    onClick={() => window.print()}
                    title="Print report"
                    type="button"
                  >
                    <Printer className="h-3 w-3" /> Print
                  </button>
                </>
              }
              count={`${rows.length} requests`}
              title={isSelfView ? "My vacation requests" : "Vacation requests"}
            >
              {canAdminManage && adminMode ? (
                <div className={cn("m-3 grid gap-3 p-3 xs:grid-cols-2 xl:grid-cols-4 print:hidden", reportTraySurfaceClassName)}>
                  <label className="space-y-1.5 xs:col-span-2">
                    <span className={labelClass}>Employee</span>
                    <SearchableSelect className={selectClass} value={adminForm.employeeHrId} onChange={(event) => updateAdminForm("employeeHrId", event.target.value)}>
                      <option value="">Select employee</option>
                      {(options?.employees ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </SearchableSelect>
                  </label>
                  <label className="space-y-1.5">
                    <span className={labelClass}>Type</span>
                    <SearchableSelect className={selectClass} value={adminForm.vacationType} onChange={(event) => updateAdminForm("vacationType", event.target.value)}>
                      {addVacationTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </SearchableSelect>
                  </label>
                  <label className="space-y-1.5">
                    <span className={labelClass}>Status</span>
                    <SearchableSelect className={selectClass} value={adminForm.status} onChange={(event) => updateAdminForm("status", event.target.value)}>
                      {VACATION_STATUSES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </SearchableSelect>
                  </label>
                  <label className="space-y-1.5">
                    <span className={labelClass}>Day part</span>
                    <SearchableSelect className={selectClass} value={adminForm.dayPart} onChange={(event) => updateAdminForm("dayPart", event.target.value)}>
                      {VACATION_DAY_PARTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </SearchableSelect>
                  </label>
                  <label className="space-y-1.5">
                    <span className={labelClass}>From</span>
                    <Input type="date" value={adminForm.startDate} onChange={(event) => updateAdminForm("startDate", event.target.value)} />
                  </label>
                  <label className="space-y-1.5">
                    <span className={labelClass}>To</span>
                    <Input type="date" value={adminForm.endDate} onChange={(event) => updateAdminForm("endDate", event.target.value)} />
                  </label>
                  <label className="space-y-1.5 xs:col-span-2">
                    <span className={labelClass}>Admin note</span>
                    <Input value={adminForm.notes} onChange={(event) => updateAdminForm("notes", event.target.value)} />
                  </label>
                  <div className="flex items-end gap-2 xs:col-span-2">
                    <Button
                      className={cn("h-9 flex-1 bg-orange-500 text-phx-sm font-bold text-white hover:bg-orange-600", reportFilledControlDepthClassName)}
                      disabled={Boolean(actingId)}
                      onClick={submitAdminForm}
                      type="button"
                    >
                      Create vacation
                    </Button>
                    <Button
                      className="h-9 border border-slate-200 bg-white text-phx-sm font-bold text-slate-700 hover:bg-slate-50"
                      disabled={Boolean(actingId)}
                      onClick={() => setAdminMode(null)}
                      type="button"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}

              {/* Desktop table (xl+). An own-leave viewer never gets it: its Employee and Manager
                  columns name the same two people on every row — the cards below serve every width.
                  For everyone else: table-fixed + colgroup so the 12 source fields fit as merged
                  columns with no sideways scroll; cards carry every narrower viewport below. Columns
                  are MERGED, not shrunk, and raw HR IDs are dropped from display (names only) — the
                  employee/manager HR IDs stay in the CSV/XLSX exports and search. */}
              {isSelfView ? null : (
              <div className="hidden xl:block">
                <table className="w-full table-fixed border-collapse text-left text-phx-sm">
                  <colgroup>
                    <col className="w-[14.3%]" />
                    <col className="w-[12.5%]" />
                    <col className="w-[14.5%]" />
                    <col className="w-[11%]" />
                    <col className="w-[11.2%]" />
                    <col className="w-[12%]" />
                    <col className="w-[11.7%]" />
                    <col className="w-[12.8%]" />
                  </colgroup>
                  <thead className={reportTableHeadClassName}>
                    <tr>
                      <SortableHeader active={requestSort === "employeeName"} className="px-3" direction={requestSortDir} sortKey="employeeName" onSort={toggleRequestSort}>Employee</SortableHeader>
                      <SortableHeader active={requestSort === "createdAt"} className="px-3" direction={requestSortDir} sortKey="createdAt" onSort={toggleRequestSort}>Submitted</SortableHeader>
                      <th className={reportTableDenseHeadCellClassName}>Type</th>
                      <SortableHeader active={requestSort === "startDate"} className="px-3" direction={requestSortDir} sortKey="startDate" onSort={toggleRequestSort}>Dates</SortableHeader>
                      <th className={reportTableDenseHeadCellClassName}>Balance &amp; pay</th>
                      <SortableHeader active={requestSort === "status"} className="px-3" direction={requestSortDir} sortKey="status" onSort={toggleRequestSort}>Status</SortableHeader>
                      <th className={reportTableDenseHeadCellClassName}>Manager</th>
                      <th className="border-b border-slate-100 px-3 py-2.5">{canAdminManage ? "Decision / Admin" : "Decision"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedRequests.map((row) => (
                      <tr key={row.id} className={reportTableRowClassName}>
                        <td className={reportTableDenseCellClassName}>
                          <p className="break-words font-bold text-slate-900">{row.employeeName}</p>
                          <p className="mt-0.5 break-words text-phx-xs font-medium text-slate-500">{[row.departmentName, row.lineName].filter(Boolean).join(" / ") || "—"}</p>
                        </td>
                        <td className={reportTableDenseCellClassName}>
                          <p className="break-words text-phx-xs font-semibold tabular-nums text-slate-700">{formatDateTime(row.createdAt)}</p>
                          <p className="mt-0.5 break-words text-phx-2xs font-medium tabular-nums text-slate-400" title={row.id}>{row.requestCode}</p>
                        </td>
                        <td className={reportTableDenseCellClassName}>
                          <p className="break-words font-semibold text-slate-800">{vacationTypeLabel(row.vacationType)}</p>
                          <p className="text-phx-xs text-slate-500">{vacationDayPartLabel(row.dayPart)}</p>
                          {row.vacationType === "compensatory" ? (
                            <div className="mt-1.5 border border-orange-100 bg-orange-50/70 px-2 py-1.5 text-phx-2xs font-semibold leading-4 text-orange-900">
                              <p className="break-words">{row.compensatoryEventName ?? "Event"}</p>
                              <p className="break-words text-orange-700">{[row.compensatoryEventDate, row.compensatoryEventLocation].filter(Boolean).join(" / ")}</p>
                              <RowEvidence canReviewAttachments={canReviewAttachments} row={row} />
                            </div>
                          ) : null}
                          {row.vacationType === "sick" ? <RowEvidence canReviewAttachments={canReviewAttachments} row={row} /> : null}
                          {row.vacationType === "other" && row.notes ? (
                            <p className="mt-1.5 break-words border border-amber-100 bg-amber-50/70 px-2 py-1.5 text-phx-2xs font-semibold leading-4 text-amber-900">{row.notes}</p>
                          ) : null}
                        </td>
                        <td className={reportTableDenseCellClassName}>
                          <p className="font-semibold tabular-nums text-slate-700">{formatDate(row.startDate)}</p>
                          <p className="text-phx-xs tabular-nums text-slate-400">to {formatDate(row.endDate)}</p>
                          <p className="mt-0.5 text-phx-sm font-bold text-slate-900">{vacationDaysLabel(row.durationDays)}</p>
                        </td>
                        <td className={reportTableDenseCellClassName}>
                          <p className="break-words tabular-nums text-slate-700">
                            <span className="font-semibold">{formatDays(row.balanceBeforeDays)}</span>
                            <span className="mx-1 text-slate-400">&rarr;</span>
                            <span className="font-bold text-slate-900">{formatDays(row.balanceAfterDays)}</span>
                          </p>
                          <div className="mt-1">
                            <Badge variant={paymentBadgeVariant(row.paymentStatus)}>
                              {paymentStatusLabel(row.paymentStatus)}
                            </Badge>
                          </div>
                          {row.paymentStatus === "partial" ? (
                            <p className="mt-1 text-phx-2xs font-bold text-amber-700">
                              {formatDays(row.paidDurationDays)} paid / {formatDays(row.unpaidDurationDays)} unpaid
                            </p>
                          ) : null}
                          {row.unpaidReason ? <p className="mt-1 text-phx-2xs font-bold text-amber-700">{vacationUnpaidReasonLabel(row.unpaidReason)}</p> : null}
                        </td>
                        <td className={reportTableDenseCellClassName}>
                          <Badge variant={statusBadgeVariant(row.status)}>{vacationReportStatusLabel(row)}</Badge>
                          {row.slaStatus.isOverdue ? (
                            <p className="mt-1 text-phx-2xs font-bold text-rose-700">SLA overdue</p>
                          ) : null}
                          {row.overlapWarnings.length > 0 ? (
                            <p className="mt-1 text-phx-2xs font-bold text-amber-700">{overlapWarningsLabel(row.overlapWarnings.length)}</p>
                          ) : null}
                        </td>
                        <td className={reportTableDenseCellClassName}>
                          <p className="break-words font-semibold text-slate-700">{row.managerName ?? "—"}</p>
                          {row.managerOfManagerName ? <p className="mt-0.5 break-words text-phx-2xs text-slate-400">MoM: {row.managerOfManagerName}</p> : null}
                        </td>
                        <td className="px-3 py-3">
                          <button
                            className={cn(reportQuietActionClassName, "mb-2")}
                            onClick={() => openRequestReview(row)}
                            type="button"
                          >
                            <FileText className="h-3 w-3" /> Timeline
                            {row.timelineEventCount > 0 ? <span className="text-slate-400">({row.timelineEventCount})</span> : null}
                          </button>
                          {row.canDecide ? (
                            <Link
                              className={cn(reportDecideLinkClassName, "flex")}
                              href={`${approvalsBase}/${encodeURIComponent(row.id)}`}
                            >
                              <ArrowRight className="h-3 w-3 shrink-0" /> Decide in Leave Approvals
                            </Link>
                          ) : (
                            <div className="break-words text-phx-xs">
                              <p className="font-medium tabular-nums text-slate-600">{row.hrDecisionAt ? formatDateTime(row.hrDecisionAt) : row.managerDecisionAt ? formatDateTime(row.managerDecisionAt) : "—"}</p>
                              {row.managerDecisionComment ? <p className="mt-0.5 leading-4 text-slate-500">{row.managerDecisionComment}</p> : null}
                              {row.hrDecisionComment ? <p className="mt-0.5 leading-4 text-slate-500">{row.hrDecisionComment}</p> : null}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {paginatedRequests.length === 0 ? (
                      <tr>
                        <td className="border-b border-slate-100 px-4 py-10 text-center text-phx-md font-medium text-slate-500" colSpan={8}>
                          No vacation requests found.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
                <PaginationControls page={requestPage} pageSize={PAGE_SIZE} total={sortedRequests.length} onPageChange={setRequestPage} />
              </div>
              )}

              {/* Card view (< xl) — and every width for an own-leave viewer, two cards a row from
                  `lg` so a laptop is not one long column. */}
              <div className={cn("bg-slate-50/60 p-3", isSelfView ? null : "block xl:hidden")}>
                {paginatedRequests.length === 0 ? (
                  <ReportEmptyState icon={<CalendarDays className="h-5 w-5" />}>
                    {isSelfView ? "You have no vacation requests yet." : "No vacation requests found."}
                  </ReportEmptyState>
                ) : (
                  <div className={cn("grid gap-2.5", isSelfView ? "lg:grid-cols-2" : "md:grid-cols-2")}>
                    {paginatedRequests.map((row) => (
                      <RequestCard
                        key={row.id}
                        actingId={actingId}
                        canAdminManage={canAdminManage}
                        canReviewAttachments={canReviewAttachments}
                        selfView={isSelfView}
                        viewerHrId={viewerHrId}
                        approvalsBase={approvalsBase}
                        onResubmit={resubmit}
                        onReview={openRequestReview}
                        row={row}
                      />
                    ))}
                  </div>
                )}
                <PaginationControls page={requestPage} pageSize={PAGE_SIZE} total={sortedRequests.length} onPageChange={setRequestPage} />
              </div>
            </ReportPanel>
          </div>
        ) : null}
      </div>

      {selectedRequest ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 sm:p-3 print:hidden" role="dialog" aria-modal="true">
          <div className="flex h-full w-full max-w-xl flex-col overflow-hidden border border-slate-200 bg-slate-50 shadow-2xl">
            <div className={cn("flex items-start justify-between gap-3 px-4 py-3.5", reportBandClassName)}>
              <div className="min-w-0">
                <p className="text-phx-xs font-bold uppercase tracking-[0.12em] text-orange-300">Request review</p>
                <h3 className="mt-1 break-words font-mono text-lg font-black text-white">{selectedRequest.requestCode}</h3>
                <p className="break-words text-phx-sm font-semibold text-slate-300">{selectedRequest.employeeName} / {vacationReportStatusLabel(selectedRequest)}</p>
              </div>
              <button
                aria-label="Close request review"
                className="shrink-0 border border-white/20 bg-white/10 p-2 text-slate-100 transition hover:border-orange-300/60 hover:bg-white/[0.16] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                onClick={() => setSelectedRequest(null)}
                type="button"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {selectedRequest.overlapWarnings.length > 0 ? (
                <ReportDrawerSection title="Leave overlap" tone="warning">
                  <div className="mt-2 space-y-1.5">
                    {selectedRequest.overlapWarnings.map((warning) => (
                      <p className="break-words text-phx-sm font-semibold text-amber-900" key={`${warning.code}-${warning.relatedRequestIds.join("-")}`}>{warning.message}</p>
                    ))}
                  </div>
                </ReportDrawerSection>
              ) : null}

              {/* THE DATED DOCUMENT HISTORY. Every file with the date it arrived — the owner's
                  2026-10-03 ruling that a later upload adds a line instead of replacing the first
                  one, and the screen where he reads "3 October this, 10 October those".
                  The employee sees it for HIS OWN request and can add to it here; HR sees it for
                  everyone. A manager approver is not given it — the report's canReviewAttachments
                  is HR/Super Admin only. */}
              {(selectedRequest.vacationType === "sick" || selectedRequest.vacationType === "compensatory") &&
              (canReviewAttachments || isOwnSelectedRequest) ? (
                <ReportDrawerSection title={`Documents${selectedRequest.attachments.length > 0 ? ` (${selectedRequest.attachments.length})` : ""}`}>
                  <div className="mt-2">
                    <VacationAttachmentHistory
                      attachments={selectedRequest.attachments}
                      canUpload={canReviewAttachments || isOwnSelectedRequest}
                      kind={selectedRequest.vacationType === "compensatory" ? "compensatory" : "sick"}
                      requestId={selectedRequest.id}
                    />
                  </div>
                </ReportDrawerSection>
              ) : null}

              {/* The files themselves are the dated Documents block directly above — repeating the
                  chip here only duplicated the first one. */}
              {(selectedRequest.vacationType === "sick" || selectedRequest.vacationType === "compensatory") && canReviewAttachments ? (
                <ReportDrawerSection title="Evidence review">
                  <p className="mt-1 text-phx-sm font-semibold text-slate-600">
                    Current: {selectedRequest.evidenceReviews[0]?.status ?? "pending"}
                  </p>
                  <textarea
                    className={cn(phxTextareaClassName, "mt-3 min-h-20")}
                    onChange={(event) => setEvidenceReviewNote(event.target.value)}
                    placeholder="HR review note"
                    value={evidenceReviewNote}
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button className={cn(phxButtonApproveDenseClassName, "h-8 text-phx-xs font-bold")} disabled={actingId === selectedRequest.id} onClick={() => submitEvidenceReview("accepted")} type="button">Accept</Button>
                    <Button className="h-8 bg-amber-500 text-phx-xs font-bold text-white hover:bg-amber-600" disabled={actingId === selectedRequest.id} onClick={() => submitEvidenceReview("needs_follow_up")} type="button">Needs follow-up</Button>
                    <Button className={cn(phxButtonDangerDenseClassName, "h-8 text-phx-xs font-bold")} disabled={actingId === selectedRequest.id} onClick={() => submitEvidenceReview("rejected")} type="button">Reject</Button>
                  </div>
                </ReportDrawerSection>
              ) : null}

              <ReportDrawerSection title="Approval timeline">
                {timelineLoading ? (
                  <LoadingLine className="mt-3 text-sm font-semibold text-slate-500">Loading timeline…</LoadingLine>
                ) : (
                  <div className="mt-3 space-y-3">
                    {timeline.map((event) => (
                      <div className="border-l-2 border-orange-300 pl-3" key={event.id}>
                        <p className="break-words text-phx-sm font-black text-slate-900">{event.message}</p>
                        <p className="mt-0.5 text-phx-xs font-semibold text-slate-500">{formatDateTime(event.createdAt)} · {timelineEventLabel(event.eventType)}</p>
                      </div>
                    ))}
                    {timeline.length === 0 ? <p className="text-sm font-semibold text-slate-500">No timeline events recorded yet.</p> : null}
                  </div>
                )}
              </ReportDrawerSection>
            </div>
          </div>
        </div>
      ) : null}
    </PageContainer>
  );
}
