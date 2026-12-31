// The address of the company Fingerprint Report, and of ONE person's ONE day on it.
//
// No imports, on purpose: the Head Office attendance grid is a client component and builds every
// punched or missing day cell's link from here, and the route that feeds that grid reads the path
// to decide whether the viewer may be offered the link at all.
//
// The page (app/(admin)/attendance/fingerprint-report/page.tsx) reads `dateFrom`, `dateTo` and
// `employeeHrId` from the address. It loads rows only when BOTH dates are present, so one day is
// the same date twice. Its Employee ID box is a contains filter: a short id also lists the ids
// that contain it, and the box shows what was asked.

export const FINGERPRINT_REPORT_PATH = "/attendance/fingerprint-report";

export function fingerprintReportDayHref(input: { dateIso: string; hrId: string }): string {
  const params = new URLSearchParams({
    dateFrom: input.dateIso,
    dateTo: input.dateIso,
    employeeHrId: input.hrId,
  });
  return `${FINGERPRINT_REPORT_PATH}?${params.toString()}`;
}
