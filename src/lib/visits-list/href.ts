/** The Visits Report's address with some filters changed. Its own file, so the browser takes this and none of the rules. */
export type VisitsReportFilters = { person: string; from: string; to: string; brick: string; list: string };

/** An empty value leaves the address. */
export function visitsReportHref(basePath: string, filters: VisitsReportFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return `${basePath}?${params.toString()}`;
}
