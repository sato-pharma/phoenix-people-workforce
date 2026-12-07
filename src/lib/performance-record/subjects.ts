/**
 * Performance Record — who a record can be written about.
 *
 * District managers (senior included) and national sales managers who are employed today, and nobody
 * else: the paper's sections are a manager's sections — a district's territories, a line's districts,
 * the double visits a manager makes. The level comes from the same job-title rule the loader uses
 * (`performanceRecordLevelOf`), so the picker can never offer somebody the record then refuses.
 */

import { getEmployeeDirectoryRows, isActiveLifecycleStatus } from "@/lib/employees/employee-directory";

import { performanceRecordLevelOf } from "./load";
import type { PerformanceRecordSubject } from "./model";

export async function listPerformanceRecordSubjects(): Promise<PerformanceRecordSubject[]> {
  const directory = await getEmployeeDirectoryRows();
  const subjects: PerformanceRecordSubject[] = [];
  for (const row of directory) {
    if (!isActiveLifecycleStatus(row.employmentStatus)) continue;
    const jobTitle = row.jobTitle ?? row.positionTitle ?? null;
    const level = performanceRecordLevelOf(jobTitle);
    if (!level) continue;
    subjects.push({
      districtName: level === "district" ? (row.regionName ?? null) : null,
      hireDate: row.hireDate ? row.hireDate.slice(0, 10) : null,
      hrId: row.hrId,
      jobTitle,
      level,
      lineName: row.lineName ?? null,
      name: row.displayName || row.fullName,
    });
  }
  // National managers first, then the districts, each by name: the order a reader looks for them in.
  return subjects.sort(
    (left, right) =>
      (left.level === right.level ? 0 : left.level === "national" ? -1 : 1) || left.name.localeCompare(right.name),
  );
}
