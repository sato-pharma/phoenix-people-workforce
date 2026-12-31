"use client";

// REP DEVELOPMENT — finding a Medical Rep (owner, 9 Dec 2026: "combo boxes for searches, filters …
// functional, usable, and easy"). Two parts, both built on the house combo box (SearchableSelect):
//
//   RepDevelopmentRepList  the list page: a "go to" box that opens a rep by name, six filters, an
//                          order, the figures for what is showing, and the table or cards under them.
//   RepDevelopmentTeamTna  the Team Training Needs Analysis under the list, worked out over the reps
//                          that are SHOWING, so it follows the same filters (owner, 9 Dec 2026).
//   RepDevelopmentListScope holds the filters and the order for both, so they can never disagree.
//   RepSwitcher            the record page: jump to another rep, or step to the previous or next one,
//                          keeping the open form and the year.
//
// The filters live in the address (history.replaceState, no server round trip), so a filtered list
// can be shared as a link and the browser's Back returns to it. Every rule the filters apply is the
// pure one in src/lib/coaching/rep-development/links.ts.
//
// EVERY CELL IS A LINK TO ITS OWN FORM (owner, 9 Dec 2026: "add the link to redirect me to the coaching
// report"): the coaching figure opens the latest Field Coaching Report, "no report yet" opens a new one
// for the District Manager who writes it, the survey and the appraisal open on their own tab, and the
// last column is the next step for that rep and whose it is (next-step.ts). The four figures above the
// list are quick filters: press one to see only those reps, press it again to see everybody.
//
// OVERDUE (owner, 9 Dec 2026): a rep whose last field coaching visit is older than the days set on the
// Settings tab carries "Overdue" in his coaching cell, has his own filter and his own quick filter.
// EXCEL: "Download as Excel" saves exactly the reps that are showing, in the order showing, with the
// filters written on the sheet — the house table export, so nothing is asked of the server but the file.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";

import {
  CardField,
  surveyBodyCell,
  surveyBodyRow,
  surveyHeadCell,
  surveyHeadRow,
} from "@/components/coaching/skills-survey/skills-survey-parts";
import { FormField, phxButtonAccentClassName, phxButtonGhostClassName } from "@/components/ui/form-kit";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { formatScore, teamTnaFor } from "@/lib/coaching/rep-development/calculations";
import { downloadXlsxExport } from "@/lib/export/download-xlsx-client";
import {
  describeRepDevelopmentFilters,
  parseRepDevelopmentSort,
  repDevelopmentExportColumnsFor,
  repDevelopmentExportRow,
  repDevelopmentFilterKeys,
  repDevelopmentFilterQuery,
  repDevelopmentFilterValues,
  repDevelopmentHref,
  repDevelopmentNeighbours,
  repDevelopmentRowMatches,
  repDevelopmentSorts,
  sortRepDevelopmentRows,
  type RepDevelopmentFilterKey,
  type RepDevelopmentListFilters,
  type RepDevelopmentSort,
} from "@/lib/coaching/rep-development/links";
import {
  repDevelopmentStepLine,
  repDevelopmentStepOrder,
  repDevelopmentSteps,
} from "@/lib/coaching/rep-development/next-step";
import type { RepDevelopmentRepOption, RepDevelopmentRepRow, RepDevelopmentStatusKey } from "@/lib/coaching/rep-development/service";
import {
  competencies,
  competencyLabels,
  competencySurveyTitle,
  competencyTrainingOwner,
  fieldCoachingTitle,
  repDevelopmentStatus,
  repDevelopmentTabs,
  teamTnaLabels,
  teamTnaPriorities,
  type RepDevelopmentTab,
  type TeamTnaPriority,
} from "@/lib/coaching/rep-development/vocabulary";
import { readFailureMessage } from "@/lib/http/connection-words";
import { cn } from "@/lib/utils";

import { Score, StatusText, formatFormDate } from "./rep-development-parts";

const statusOrder = Object.keys(repDevelopmentStatus) as RepDevelopmentStatusKey[];

// ─── The filters and the order, held once for the list and the Team TNA under it ──────────────

type ListState = {
  filters: RepDevelopmentListFilters;
  sort: RepDevelopmentSort;
  setFilters: Dispatch<SetStateAction<RepDevelopmentListFilters>>;
  setSort: Dispatch<SetStateAction<RepDevelopmentSort>>;
};

const ListStateContext = createContext<ListState | null>(null);

/** Wraps the list and the Team TNA: one set of filters, read by both. */
export function RepDevelopmentListScope({
  initialFilters,
  initialSort,
  children,
}: {
  initialFilters: RepDevelopmentListFilters;
  initialSort: string | null;
  children: ReactNode;
}) {
  const [filters, setFilters] = useState<RepDevelopmentListFilters>(initialFilters);
  const [sort, setSort] = useState<RepDevelopmentSort>(parseRepDevelopmentSort(initialSort));
  const value = useMemo(() => ({ filters, setFilters, setSort, sort }), [filters, sort]);
  return <ListStateContext.Provider value={value}>{children}</ListStateContext.Provider>;
}

function useListState(): ListState {
  const state = useContext(ListStateContext);
  if (!state) throw new Error("RepDevelopmentListScope is missing around the Rep Development list.");
  return state;
}

const tnaTone: Record<TeamTnaPriority, string> = {
  [teamTnaPriorities.high]: "text-rose-700",
  [teamTnaPriorities.medium]: "text-amber-800",
  [teamTnaPriorities.low]: "text-emerald-700",
  [teamTnaPriorities.noData]: "text-slate-400",
};

/** A cell that is a link: the whole cell opens that form, and its first line is underlined to say so. */
const cellLinkClassName =
  "group -my-1 block py-1 transition hover:bg-orange-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500";
const cellLinkLineClassName = "underline decoration-slate-300 underline-offset-2 group-hover:decoration-orange-500";

/** The report a rep's coaching cell opens: the latest one, a new one for whoever writes it, or the empty tab. */
function coachingReportRequest(rep: RepDevelopmentRepRow): string | undefined {
  if (rep.coaching.count > 0) return "latest";
  return rep.canWriteCoaching ? "new" : undefined;
}

function CoachingCell({ rep, href }: { rep: RepDevelopmentRepRow; href: string }) {
  if (rep.coaching.count === 0) {
    return (
      <Link
        aria-label={`${rep.name}: ${rep.canWriteCoaching ? "write the first" : "open the"} ${fieldCoachingTitle}`}
        className={cellLinkClassName}
        href={href}
      >
        <span className={cn("block font-bold", cellLinkLineClassName, rep.canWriteCoaching ? "text-orange-700" : "text-slate-500")}>
          {rep.canWriteCoaching ? "Write the first report" : "No report yet"}
        </span>
        {rep.canWriteCoaching ? <span className="mt-0.5 block text-slate-500">No report yet</span> : null}
        <OverdueLine rep={rep} />
      </Link>
    );
  }
  return (
    <Link aria-label={`${rep.name}: open the latest ${fieldCoachingTitle}`} className={cellLinkClassName} href={href}>
      <span className={cn("block font-bold text-slate-900", cellLinkLineClassName)}>
        {rep.coaching.count} {rep.coaching.count === 1 ? "report" : "reports"} · <Score value={rep.coaching.average} />
      </span>
      <span className="mt-0.5 block text-slate-500">Last visit {formatFormDate(rep.coaching.lastVisitDate)}</span>
      <OverdueLine rep={rep} />
    </Link>
  );
}

/** "Overdue: 45 days since the last visit", in the coaching cell of a rep who is. */
function OverdueLine({ rep }: { rep: RepDevelopmentRepRow }) {
  if (!rep.coaching.overdue) return null;
  const days = rep.coaching.daysSinceVisit;
  return (
    <span className="mt-0.5 block font-bold text-rose-700">
      {days === null ? "Overdue: no visit yet" : `Overdue: ${days} ${days === 1 ? "day" : "days"} since the last visit`}
    </span>
  );
}

function SurveyCell({ rep, href }: { rep: RepDevelopmentRepRow; href: string }) {
  return (
    <Link aria-label={`${rep.name}: open the ${competencySurveyTitle}`} className={cellLinkClassName} href={href}>
      <StatusText className={cn("block", cellLinkLineClassName)} status={rep.competency} />
    </Link>
  );
}

function AppraisalCell({ rep, href }: { rep: RepDevelopmentRepRow; href: string }) {
  return (
    <Link aria-label={`${rep.name}: open the ${repDevelopmentTabs.appraisal}`} className={cellLinkClassName} href={href}>
      <StatusText className={cn("block", cellLinkLineClassName)} status={rep.appraisal.status} />
      {rep.appraisal.finalRating !== null ? (
        <span className="mt-0.5 block text-slate-600">
          <span className="font-bold tabular-nums text-slate-900">{formatScore(rep.appraisal.finalRating)}</span> {rep.appraisal.rating}
          {rep.appraisal.provisional ? " · provisional" : ""}
        </span>
      ) : null}
    </Link>
  );
}

/** One of the figures above the list, as a quick filter: press it to see only those reps. */
function QuickFilter({ label, count, pressed, onPress }: { label: string; count: number; pressed: boolean; onPress: () => void }) {
  return (
    <button
      aria-pressed={pressed}
      className={cn("min-w-0 px-4 py-3 text-left transition", pressed ? "bg-orange-50" : "bg-white hover:bg-slate-50")}
      onClick={onPress}
      type="button"
    >
      <span className="block break-words text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">{label}</span>
      <span className="mt-1 block text-xl font-black tabular-nums text-slate-900">{count}</span>
      <span className="mt-0.5 block break-words text-xs leading-relaxed text-slate-500">
        {pressed ? "Showing only these. Press to show everybody." : "Press to show only these."}
      </span>
    </button>
  );
}

function repDetail(rep: Pick<RepDevelopmentRepRow, "lineName" | "districtName" | "managerName">): string {
  return [rep.lineName, rep.districtName, rep.managerName].filter(Boolean).join(" · ");
}

export function RepDevelopmentRepList({
  reps,
  hrefBase,
  year,
  latestYear,
  overdueDays,
  appraisalOpen,
}: {
  reps: RepDevelopmentRepRow[];
  hrefBase: string;
  year: number;
  latestYear: number;
  /** The days without a visit that make a rep overdue; null when the mark is off or the year is not this one. */
  overdueDays: number | null;
  /** False where the appraisal is closed to this viewer: no column, filter, figure or Excel column for it. */
  appraisalOpen: boolean;
}) {
  const router = useRouter();
  const { filters, setFilters, setSort, sort } = useListState();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const carriedYear = year === latestYear ? undefined : year;
  const repHref = (hrId: string, query: { tab?: RepDevelopmentTab; report?: string } = {}) =>
    repDevelopmentHref(`${hrefBase}/${encodeURIComponent(hrId)}`, { ...query, year: carriedYear });

  /** Keep the address in step with what is showing, without asking the server for the page again. */
  const writeAddress = (nextFilters: RepDevelopmentListFilters, nextSort: RepDevelopmentSort) => {
    const params = new URLSearchParams(repDevelopmentFilterQuery(nextFilters, carriedYear));
    if (nextSort !== "name") params.set("sort", nextSort);
    const query = params.toString();
    window.history.replaceState(null, "", query ? `${hrefBase}?${query}` : hrefBase);
  };

  const change = (key: RepDevelopmentFilterKey, value: string) => {
    const next: RepDevelopmentListFilters = { ...filters };
    if (value) Object.assign(next, { [key]: value });
    else delete next[key];
    setFilters(next);
    writeAddress(next, sort);
  };

  /** A quick filter: the same press that sets it takes it off again. */
  const toggle = (key: RepDevelopmentFilterKey, value: string) => change(key, filters[key] === value ? "" : value);

  const clear = () => {
    setFilters({});
    setSort("name");
    writeAddress({}, "name");
  };

  const options = useMemo(
    () => ({
      action: repDevelopmentStepOrder.filter((key) => reps.some((rep) => rep.next?.key === key)),
      mine: reps.some((rep) => rep.next?.mine),
      nothingWaiting: reps.some((rep) => rep.next === null),
      appraisal: statusOrder.filter((status) => reps.some((rep) => rep.appraisal.status === status)),
      competency: statusOrder.filter((status) => reps.some((rep) => rep.competency === status)),
      district: repDevelopmentFilterValues(reps.map((rep) => rep.districtName)),
      line: repDevelopmentFilterValues(reps.map((rep) => rep.lineName)),
      manager: repDevelopmentFilterValues(reps.map((rep) => rep.managerName)),
    }),
    [reps],
  );

  const visible = useMemo(
    () => sortRepDevelopmentRows(reps.filter((rep) => repDevelopmentRowMatches(rep, filters)), sort),
    [reps, filters, sort],
  );
  const filtered = repDevelopmentFilterKeys.some((key) => Boolean(filters[key]));
  const waitingForViewer = visible.filter((rep) => rep.next?.mine).length;
  const withoutReport = visible.filter((rep) => rep.coaching.count === 0).length;
  const overdue = visible.filter((rep) => rep.coaching.overdue).length;

  /** The reps showing, in the order showing, as one Excel sheet that says which filters made it. */
  const exportList = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await downloadXlsxExport({
        columns: repDevelopmentExportColumnsFor(appraisalOpen),
        rows: visible.map((rep) => repDevelopmentExportRow(rep)),
        sheetName: "Rep Development",
        subtitle: [
          `${visible.length} of ${reps.length} Medical Representatives`,
          describeRepDevelopmentFilters(filters, year),
          `Order: ${repDevelopmentSorts[sort]}`,
        ].join(" · "),
        title: `Rep Development · ${year}`,
      });
    } catch (cause) {
      setExportError(readFailureMessage(cause, "The Excel file could not be made. Please try again."));
    } finally {
      setExporting(false);
    }
  };
  const surveyNotStarted = visible.filter((rep) => rep.competency === "notStarted").length;
  const appraisalNotStarted = visible.filter((rep) => rep.appraisal.status === "notStarted").length;

  /** The last column: the next step for this rep, opening exactly that form; his own step is the orange one. */
  const nextStepButton = (rep: RepDevelopmentRepRow) => {
    if (!rep.next) {
      return (
        <Link className={cn(phxButtonGhostClassName, "w-full justify-between text-left")} href={repHref(rep.hrId)}>
          <span className="min-w-0 break-words">Nothing waiting. Open</span>
          <ChevronRight className="h-4 w-4 shrink-0" />
        </Link>
      );
    }
    return (
      <Link
        className={cn(rep.next.mine ? phxButtonAccentClassName : phxButtonGhostClassName, "w-full justify-between text-left")}
        href={repHref(rep.hrId, { report: rep.next.report, tab: rep.next.tab })}
      >
        <span className="min-w-0 break-words">{repDevelopmentStepLine(rep.next)}</span>
        <ChevronRight className="h-4 w-4 shrink-0" />
      </Link>
    );
  };
  const coachingHref = (rep: RepDevelopmentRepRow) => repHref(rep.hrId, { report: coachingReportRequest(rep) });
  const nameLinkClassName = "font-bold text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-orange-500";

  return (
    <div className="@container min-w-0 space-y-4">
      <div className="grid grid-cols-1 gap-3 @min-[620px]:grid-cols-2 @min-[980px]:grid-cols-4">
        <FormField className="@min-[620px]:col-span-2" hint="Type a name and choose it to open that rep's forms." label="Go to a Medical Representative">
          <SearchableSelect
            aria-label="Go to a Medical Representative"
            className="w-full"
            onValueChange={(hrId) => {
              if (hrId) router.push(repHref(hrId));
            }}
            placeholder="Search by name"
            value=""
          >
            <option value="">Search by name</option>
            {reps.map((rep) => (
              <option key={rep.hrId} value={rep.hrId}>
                {[rep.name, repDetail(rep)].filter(Boolean).join(" · ")}
              </option>
            ))}
          </SearchableSelect>
        </FormField>
        <FormField className="@min-[620px]:col-span-2" label="Order">
          <SearchableSelect
            aria-label="Order"
            className="w-full"
            onValueChange={(value) => {
              const next = parseRepDevelopmentSort(value);
              setSort(next);
              writeAddress(filters, next);
            }}
            value={sort}
          >
            {(Object.keys(repDevelopmentSorts) as RepDevelopmentSort[]).map((key) => (
              <option key={key} value={key}>
                {repDevelopmentSorts[key]}
              </option>
            ))}
          </SearchableSelect>
        </FormField>

        {options.line.length > 1 ? (
          <FormField label="Line">
            <SearchableSelect aria-label="Line" className="w-full" onValueChange={(value) => change("line", value)} value={filters.line ?? ""}>
              <option value="">All lines</option>
              {options.line.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </SearchableSelect>
          </FormField>
        ) : null}
        {options.manager.length > 1 ? (
          <FormField label="District Manager">
            <SearchableSelect
              aria-label="District Manager"
              className="w-full"
              onValueChange={(value) => change("manager", value)}
              value={filters.manager ?? ""}
            >
              <option value="">All District Managers</option>
              {options.manager.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </SearchableSelect>
          </FormField>
        ) : null}
        {options.district.length > 1 ? (
          <FormField label="District">
            <SearchableSelect
              aria-label="District"
              className="w-full"
              onValueChange={(value) => change("district", value)}
              value={filters.district ?? ""}
            >
              <option value="">All districts</option>
              {options.district.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </SearchableSelect>
          </FormField>
        ) : null}
        <FormField label={fieldCoachingTitle}>
          <SearchableSelect
            aria-label={fieldCoachingTitle}
            className="w-full"
            onValueChange={(value) => change("coaching", value)}
            value={filters.coaching ?? ""}
          >
            <option value="">With or without a report</option>
            <option value="with">With a report in {year}</option>
            <option value="without">No report yet in {year}</option>
            {overdueDays !== null ? <option value="overdue">Overdue: no visit for over {overdueDays} days</option> : null}
          </SearchableSelect>
        </FormField>
        <FormField label={competencySurveyTitle}>
          <SearchableSelect
            aria-label={competencySurveyTitle}
            className="w-full"
            onValueChange={(value) => change("competency", value)}
            value={filters.competency ?? ""}
          >
            <option value="">Any stage</option>
            {options.competency.map((status) => (
              <option key={status} value={status}>
                {repDevelopmentStatus[status]}
              </option>
            ))}
          </SearchableSelect>
        </FormField>
        {appraisalOpen ? (
          <FormField label={repDevelopmentTabs.appraisal}>
            <SearchableSelect
              aria-label={repDevelopmentTabs.appraisal}
              className="w-full"
              onValueChange={(value) => change("appraisal", value)}
              value={filters.appraisal ?? ""}
            >
              <option value="">Any stage</option>
              {options.appraisal.map((status) => (
                <option key={status} value={status}>
                  {repDevelopmentStatus[status]}
                </option>
              ))}
            </SearchableSelect>
          </FormField>
        ) : null}
        {options.action.length > 0 ? (
          <FormField label="Next step">
            <SearchableSelect
              aria-label="Next step"
              className="w-full"
              onValueChange={(value) => change("action", value)}
              value={filters.action ?? ""}
            >
              <option value="">Any next step</option>
              {options.mine ? <option value="mine">Waiting for you</option> : null}
              {options.action.map((key) => (
                <option key={key} value={key}>
                  {repDevelopmentSteps[key].label}
                </option>
              ))}
              {options.nothingWaiting ? <option value="none">Nothing waiting</option> : null}
            </SearchableSelect>
          </FormField>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 @min-[620px]:flex-row @min-[620px]:items-center @min-[620px]:justify-between">
        <p aria-live="polite" className="text-sm text-slate-600">
          Showing <span className="font-black tabular-nums text-slate-900">{visible.length}</span> of{" "}
          <span className="font-black tabular-nums text-slate-900">{reps.length}</span>{" "}
          {reps.length === 1 ? "Medical Representative" : "Medical Representatives"}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {filtered || sort !== "name" ? (
            <button className={phxButtonGhostClassName} onClick={clear} type="button">
              <X className="h-4 w-4" />
              Clear filters
            </button>
          ) : null}
          <button className={phxButtonGhostClassName} disabled={exporting || visible.length === 0} onClick={() => void exportList()} type="button">
            <Download className="h-4 w-4" />
            {exporting ? "Making the file" : "Download as Excel"}
          </button>
        </div>
      </div>
      {exportError ? (
        <p className="border border-l-4 border-slate-200 border-l-rose-600 bg-white px-4 py-3 text-sm text-slate-700" role="alert">
          {exportError}
        </p>
      ) : null}

      <div
        className={cn(
          "grid grid-cols-1 gap-px border border-slate-200 bg-slate-200 @min-[460px]:grid-cols-2",
          overdueDays !== null && appraisalOpen
            ? "@min-[1100px]:grid-cols-5"
            : overdueDays !== null || appraisalOpen
              ? "@min-[980px]:grid-cols-4"
              : "@min-[620px]:grid-cols-3",
        )}
      >
        {options.mine ? (
          <QuickFilter
            count={waitingForViewer}
            label="Waiting for you"
            onPress={() => toggle("action", "mine")}
            pressed={filters.action === "mine"}
          />
        ) : (
          <div className="min-w-0 bg-white px-4 py-3">
            <span className="block break-words text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">Medical Representatives</span>
            <span className="mt-1 block text-xl font-black tabular-nums text-slate-900">{visible.length}</span>
          </div>
        )}
        <QuickFilter
          count={withoutReport}
          label={`No coaching report in ${year}`}
          onPress={() => toggle("coaching", "without")}
          pressed={filters.coaching === "without"}
        />
        {overdueDays !== null ? (
          <QuickFilter
            count={overdue}
            label={`Coaching overdue: over ${overdueDays} days`}
            onPress={() => toggle("coaching", "overdue")}
            pressed={filters.coaching === "overdue"}
          />
        ) : null}
        <QuickFilter
          count={surveyNotStarted}
          label="Survey not started"
          onPress={() => toggle("competency", "notStarted")}
          pressed={filters.competency === "notStarted"}
        />
        {appraisalOpen ? (
          <QuickFilter
            count={appraisalNotStarted}
            label="Appraisal not started"
            onPress={() => toggle("appraisal", "notStarted")}
            pressed={filters.appraisal === "notStarted"}
          />
        ) : null}
      </div>

      {visible.length === 0 ? (
        <p className="border border-l-4 border-slate-200 border-l-slate-400 bg-white px-4 py-3 text-sm text-slate-700">
          No Medical Representative matches these filters.
        </p>
      ) : (
        <>
          <table className="hidden w-full table-fixed border-collapse text-xs @min-[860px]:table">
            <colgroup>
              <col className={appraisalOpen ? "w-[22%]" : "w-[27%]"} />
              <col className={appraisalOpen ? "w-[19%]" : "w-[24%]"} />
              <col className={appraisalOpen ? "w-[16%]" : "w-[20%]"} />
              {appraisalOpen ? <col className="w-[18%]" /> : null}
              <col className={appraisalOpen ? "w-[25%]" : "w-[29%]"} />
            </colgroup>
            <thead>
              <tr className={surveyHeadRow}>
                <th className={surveyHeadCell} scope="col">Medical Representative</th>
                <th className={surveyHeadCell} scope="col">{fieldCoachingTitle}</th>
                <th className={surveyHeadCell} scope="col">{competencySurveyTitle}</th>
                {appraisalOpen ? <th className={surveyHeadCell} scope="col">{repDevelopmentTabs.appraisal}</th> : null}
                <th className={surveyHeadCell} scope="col">Next step</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((rep) => (
                <tr className={surveyBodyRow} key={rep.hrId}>
                  <td className={surveyBodyCell}>
                    <p>
                      <Link className={nameLinkClassName} href={repHref(rep.hrId)}>
                        {rep.name}
                      </Link>
                    </p>
                    <p className="mt-0.5 text-slate-500">{repDetail(rep)}</p>
                  </td>
                  <td className={surveyBodyCell}>
                    <CoachingCell href={coachingHref(rep)} rep={rep} />
                  </td>
                  <td className={surveyBodyCell}>
                    <SurveyCell href={repHref(rep.hrId, { tab: "competency" })} rep={rep} />
                  </td>
                  {appraisalOpen ? (
                    <td className={surveyBodyCell}>
                      <AppraisalCell href={repHref(rep.hrId, { tab: "appraisal" })} rep={rep} />
                    </td>
                  ) : null}
                  <td className={surveyBodyCell}>{nextStepButton(rep)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="space-y-2 @min-[860px]:hidden">
            {visible.map((rep) => (
              <li className="border border-slate-200 bg-white p-3 text-xs" key={rep.hrId}>
                <p className="break-words text-sm">
                  <Link className={nameLinkClassName} href={repHref(rep.hrId)}>
                    {rep.name}
                  </Link>
                </p>
                <p className="mt-0.5 break-words text-slate-500">{repDetail(rep)}</p>
                <dl className={cn("mt-3 grid grid-cols-1 gap-2", appraisalOpen ? "@min-[460px]:grid-cols-3" : "@min-[460px]:grid-cols-2")}>
                  <CardField label={fieldCoachingTitle}>
                    <CoachingCell href={coachingHref(rep)} rep={rep} />
                  </CardField>
                  <CardField label={competencySurveyTitle}>
                    <SurveyCell href={repHref(rep.hrId, { tab: "competency" })} rep={rep} />
                  </CardField>
                  {appraisalOpen ? (
                    <CardField label={repDevelopmentTabs.appraisal}>
                      <AppraisalCell href={repHref(rep.hrId, { tab: "appraisal" })} rep={rep} />
                    </CardField>
                  ) : null}
                </dl>
                <div className="mt-3">
                  <p className="mb-1 text-phx-2xs font-bold uppercase text-slate-500">Next step</p>
                  {nextStepButton(rep)}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/**
 * The Competency Survey's last page, over the reps that are showing. Filter the list to one line or
 * one District Manager and this is that line's or that team's training needs; with no filter it is
 * everybody the viewer may read. A rep whose survey is not handed in is in no count.
 */
export function RepDevelopmentTeamTna({ reps, year }: { reps: RepDevelopmentRepRow[]; year: number }) {
  const { filters } = useListState();
  const showing = useMemo(() => reps.filter((rep) => repDevelopmentRowMatches(rep, filters)), [reps, filters]);
  const tna = useMemo(() => teamTnaFor(showing.map((rep) => rep.tnaRatings)), [showing]);
  const competencyName = useMemo(() => new Map(competencies.map((entry) => [entry.id, entry.name])), []);
  const filtered = showing.length !== reps.length;

  const scope = (
    <p aria-live="polite" className="mb-3 text-sm text-slate-600">
      {filtered ? "Following the filters above: " : "Everybody you can open: "}
      <span className="font-black tabular-nums text-slate-900">{showing.length}</span>{" "}
      {showing.length === 1 ? "Medical Representative" : "Medical Representatives"} · {teamTnaLabels.repsRated}:{" "}
      <span className="font-black tabular-nums text-slate-900">{tna.repsRated}</span>
    </p>
  );

  if (tna.repsRated === 0) {
    return (
      <div className="min-w-0">
        {scope}
        <p className="text-sm text-slate-600">
          {filtered
            ? `No District Manager has handed in a Competency Survey for ${year} for the Medical Representatives showing. Clear the filters to see the whole team.`
            : `No District Manager has handed in a Competency Survey for ${year} yet. The team's training needs appear here as they do.`}
        </p>
      </div>
    );
  }

  return (
    <div className="@container min-w-0">
      {scope}
      <table className="hidden w-full table-fixed border-collapse text-xs @min-[820px]:table">
        <colgroup>
          <col className="w-[34%]" />
          <col className="w-[9%]" />
          <col className="w-[11%]" />
          <col className="w-[12%]" />
          <col className="w-[10%]" />
          <col className="w-[10%]" />
          <col className="w-[14%]" />
        </colgroup>
        <thead>
          <tr className={surveyHeadRow}>
            <th className={surveyHeadCell} scope="col">{competencyLabels.competency}</th>
            <th className={surveyHeadCell} scope="col">{competencyLabels.target}</th>
            <th className={surveyHeadCell} scope="col">{teamTnaLabels.teamAverage}</th>
            <th className={surveyHeadCell} scope="col">{teamTnaLabels.belowTarget}</th>
            <th className={surveyHeadCell} scope="col">{teamTnaLabels.percentBelow}</th>
            <th className={surveyHeadCell} scope="col">{teamTnaLabels.priority}</th>
            <th className={surveyHeadCell} scope="col">{teamTnaLabels.trainingOwner}</th>
          </tr>
        </thead>
        <tbody>
          {tna.rows.map((row) => (
            <tr className={surveyBodyRow} key={row.id}>
              <td className={surveyBodyCell}>
                <span className="tabular-nums text-slate-400">{row.id}</span>{" "}
                <span className="font-bold text-slate-900">{competencyName.get(row.id)}</span>
              </td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>{row.target}</td>
              <td className={cn(surveyBodyCell, "font-bold text-slate-900")}>
                <Score value={row.teamAverage} />
              </td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>
                {row.belowTarget} of {row.repsRated}
              </td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>
                {row.percentBelow === null ? <span className="text-slate-400">-</span> : `${formatScore(row.percentBelow, 1)}%`}
              </td>
              <td className={cn(surveyBodyCell, "font-bold", tnaTone[row.priority])}>{row.priority}</td>
              <td className={surveyBodyCell}>{competencyTrainingOwner(row.id)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="space-y-2 @min-[820px]:hidden">
        {tna.rows.map((row) => (
          <li className="border border-slate-200 bg-white p-3 text-xs" key={row.id}>
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 break-words text-sm font-black text-slate-900">
                <span className="tabular-nums text-slate-500">{row.id}</span> {competencyName.get(row.id)}
              </p>
              <p className={cn("shrink-0 font-bold", tnaTone[row.priority])}>{row.priority}</p>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 @min-[460px]:grid-cols-4">
              <CardField label={competencyLabels.target}>
                <span className="tabular-nums">{row.target}</span>
              </CardField>
              <CardField label={teamTnaLabels.teamAverage}>
                <Score value={row.teamAverage} />
              </CardField>
              <CardField label={teamTnaLabels.percentBelow}>
                <span className="tabular-nums">
                  {row.percentBelow === null ? "-" : `${formatScore(row.percentBelow, 1)}%`} ({row.belowTarget} of {row.repsRated})
                </span>
              </CardField>
              <CardField label={teamTnaLabels.trainingOwner}>{competencyTrainingOwner(row.id)}</CardField>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The record page's way to another rep: back to the list, a combo box, and Previous and Next. */
export function RepSwitcher({
  reps,
  currentHrId,
  listHref,
  tab,
  year,
}: {
  reps: RepDevelopmentRepOption[];
  currentHrId: string;
  /** The list's address, e.g. /employee-portals/rep-development. */
  listHref: string;
  tab: string;
  /** The year to carry, or undefined when the latest year is open. */
  year?: number;
}) {
  const router = useRouter();
  const hrefFor = (hrId: string) => repDevelopmentHref(`${listHref}/${encodeURIComponent(hrId)}`, { tab, year });
  const { previous, next, position } = repDevelopmentNeighbours(reps, currentHrId);
  const stepClassName = cn(phxButtonGhostClassName, "justify-center");

  return (
    <div className="@container min-w-0 border border-slate-200 bg-white p-3">
      <div className="grid grid-cols-1 items-end gap-3 @min-[760px]:grid-cols-[auto_minmax(0,1fr)_auto]">
        <Link className={stepClassName} href={year ? `${listHref}?year=${year}` : listHref}>
          <ChevronLeft className="h-4 w-4" />
          All Medical Representatives
        </Link>
        {reps.length > 1 ? (
          <FormField label="Medical Representative">
            <SearchableSelect
              aria-label="Medical Representative"
              className="w-full"
              onValueChange={(hrId) => {
                if (hrId && hrId !== currentHrId) router.push(hrefFor(hrId));
              }}
              placeholder="Search by name"
              value={position === null ? "" : currentHrId}
            >
              {position === null ? <option value="">Search by name</option> : null}
              {reps.map((rep) => (
                <option key={rep.hrId} value={rep.hrId}>
                  {[rep.name, rep.detail].filter(Boolean).join(" · ")}
                </option>
              ))}
            </SearchableSelect>
          </FormField>
        ) : (
          <span aria-hidden />
        )}
        {reps.length > 1 ? (
          <div className="grid grid-cols-2 gap-2">
            {previous ? (
              <Link aria-label={`Previous: ${previous.name}`} className={stepClassName} href={hrefFor(previous.hrId)}>
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Link>
            ) : (
              <span aria-hidden />
            )}
            {next ? (
              <Link aria-label={`Next: ${next.name}`} className={stepClassName} href={hrefFor(next.hrId)}>
                Next
                <ChevronRight className="h-4 w-4" />
              </Link>
            ) : (
              <span aria-hidden />
            )}
          </div>
        ) : null}
      </div>
      {position !== null && reps.length > 1 ? (
        <p className="mt-2 text-xs text-slate-500">
          <span className="font-bold tabular-nums text-slate-700">{position}</span> of{" "}
          <span className="font-bold tabular-nums text-slate-700">{reps.length}</span> Medical Representatives you can open
        </p>
      ) : null}
    </div>
  );
}
