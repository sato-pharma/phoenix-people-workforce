import type { CoachingReportSummaryRow } from "@/lib/coaching/types";
import { formatHrIdForDisplay } from "@/lib/hr-id";
import { formatEmployeeDisplayName } from "@/lib/utils";

/*
 * Whose coaching reports a list shows, and the choices its filters offer. Pure and browser-safe: the
 * pages, the API, the export and the list itself all ask here, so none of them can disagree.
 *
 * Owner, 15 Dec 2026: 63 of the 122 old reports belong to reps who have resigned, and they sat among
 * the current reps with nothing to tell them apart. The list opens on the people who work here now;
 * the history stays one choice away, because the Training Manager reads it for reference (24 Oct 2026).
 */

export const coachingReportPeopleOptions = [
  { label: "Working now", value: "current" },
  { label: "Left the company", value: "left" },
  { label: "Everyone", value: "all" },
] as const;

export type CoachingReportPeople = (typeof coachingReportPeopleOptions)[number]["value"];

export const defaultCoachingReportPeople: CoachingReportPeople = "current";

/** An unknown or missing value is "everyone": a caller that did not ask for a cut never gets one. */
export function parseCoachingReportPeople(value: string | null | undefined): CoachingReportPeople {
  const match = coachingReportPeopleOptions.find((option) => option.value === value);
  return match?.value ?? "all";
}

export function coachingReportPeopleLabel(value: string | null | undefined) {
  const people = parseCoachingReportPeople(value);
  return coachingReportPeopleOptions.find((option) => option.value === people)?.label ?? "Everyone";
}

export function filterCoachingReportsByPeople<Row extends Pick<CoachingReportSummaryRow, "medicalRepLeft">>(
  reports: Row[],
  people: CoachingReportPeople,
): Row[] {
  if (people === "all") return reports;
  return reports.filter((report) => Boolean(report.medicalRepLeft) === (people === "left"));
}

/**
 * The stored zones a chosen zone means. `critical_red` is kept for analytics only and is shown to
 * people as the Red Zone (constants.ts), so choosing the Red Zone has to bring both.
 */
export function storedZonesForFilter(zone: string): string[] {
  return zone === "red_zone" || zone === "critical_red" ? ["red_zone", "critical_red"] : [zone];
}

/** What to say beside the status about the rep's acknowledgement, or null when the status says it. */
export function coachingAcknowledgementNote(
  report: Pick<CoachingReportSummaryRow, "acknowledged" | "medicalRepLeft" | "status">,
): string | null {
  if (report.acknowledged) return report.status === "reviewed_by_employee" ? null : "Acknowledged";
  if (report.status === "draft" || report.status === "cancelled") return null;
  return report.medicalRepLeft ? "Left before acknowledging" : "Not acknowledged yet";
}

type FilterOption = { label: string; value: string };

export type CoachingReportsFilterOptions = {
  areas: FilterOption[];
  coaches: FilterOption[];
  /** How many reports belong to reps who have left, so the opening list can say what it keeps aside. */
  leftReportCount: number;
  lines: FilterOption[];
  medicalReps: (FilterOption & { left: boolean })[];
  teams: FilterOption[];
  years: FilterOption[];
};

function uniqueOptions(rows: { label: string | null | undefined; value: number | string | null | undefined }[]) {
  const options = new Map<string, string>();
  for (const row of rows) {
    if (row.value === null || typeof row.value === "undefined") continue;
    const value = String(row.value);
    if (!options.has(value)) options.set(value, row.label?.trim() || value);
  }
  return [...options.entries()]
    .map(([value, label]) => ({ label, value }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

export function coachingPersonLabel(name: string | null | undefined, hrId: string) {
  return `${formatEmployeeDisplayName(name, hrId)} (${formatHrIdForDisplay(hrId) ?? hrId})`;
}

/**
 * The filters of the reports list, built from the reports alone: a person, area or line with no
 * report here can only return an empty list. Reading the staff directory offered every employee of the
 * company, office staff included, under "Medical Rep".
 */
export function buildCoachingReportsFilterOptions(reports: CoachingReportSummaryRow[]): CoachingReportsFilterOptions {
  const leftHrIds = new Set(reports.filter((report) => report.medicalRepLeft).map((report) => report.medicalRepHrId));
  return {
    areas: uniqueOptions(reports.map((report) => ({ label: report.areaName, value: report.areaId }))),
    coaches: uniqueOptions(reports.map((report) => ({
      label: coachingPersonLabel(report.coachName, report.coachHrId),
      value: report.coachHrId,
    }))),
    leftReportCount: reports.filter((report) => report.medicalRepLeft).length,
    lines: uniqueOptions(reports.map((report) => ({ label: report.lineName, value: report.lineId }))),
    medicalReps: uniqueOptions(reports.map((report) => ({
      label: coachingPersonLabel(report.medicalRepName, report.medicalRepHrId),
      value: report.medicalRepHrId,
    }))).map((option) => ({ ...option, left: leftHrIds.has(option.value) })),
    teams: uniqueOptions(reports.map((report) => ({
      label: report.teamName || (report.teamId ? `Team ${report.teamId}` : null),
      value: report.teamId,
    }))),
    years: uniqueOptions(reports.map((report) => ({ label: String(report.coachingYear), value: report.coachingYear })))
      .sort((left, right) => Number(right.value) - Number(left.value)),
  };
}
