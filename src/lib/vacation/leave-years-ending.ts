import { hasDepartedEmployment } from "@/lib/auth/session-lifecycle";
import { ownAndEarlierRecordHrIds } from "@/lib/employees/continuous-service";
import { addDaysToDateOnly, daysBetweenDateOnly, parseDateOnly } from "@/lib/date-only";
import { hrIdsMatch } from "@/lib/hr-id";
import {
  getCompletedVacationPeriodEntitlementDays,
  getVacationBalancePeriod,
  LEAVE_DAYS_THAT_MOVE,
  roundDays,
} from "@/lib/vacation/calculations";
import { vacationBalancePool, WAITING_STATUSES } from "@/lib/vacation/earlier-waiting";
import type { VacationEmployeeEligibilityRow, VacationLeaveYearEndingRow, VacationRequestRecord } from "@/lib/vacation/types";

/** How far ahead HR is told: long enough for a leave to be asked for, approved and taken. */
export const LEAVE_YEAR_ENDING_WINDOW_DAYS = 60;

/**
 * WHOSE LEAVE YEAR IS ABOUT TO END WITH MORE DAYS THAN CAN MOVE (owner, 2026-12-31: "Show HR the
 * list"). At most LEAVE_DAYS_THAT_MOVE unused days go into the next leave year, so anyone still holding
 * more is someone HR can ask to take them while the year is open.
 *
 * Every figure is the Entitlements row's own balance; nothing is worked out a second time. Two things
 * are added to it, both said on the row:
 *   • a first leave year is still building up (1.25 days a month), and what counts at its end is the
 *     full 15, the figure the days that move are taken from;
 *   • days in a request still waiting for approval are taken off, because that person has already asked.
 *
 * `requests` is every request in the viewer's sight, never the rows a report filter left: a Status filter
 * would hide a waiting request and name someone who has already asked.
 */
export function buildLeaveYearsEndingRows(input: {
  requests: ReadonlyArray<Pick<VacationRequestRecord, "durationDays" | "employeeHrId" | "startDate" | "status" | "vacationType">>;
  rows: ReadonlyArray<VacationEmployeeEligibilityRow>;
  today: string;
}): VacationLeaveYearEndingRow[] {
  const waitingStatuses: ReadonlySet<string> = new Set(WAITING_STATUSES);
  const waitingRequests = input.requests.filter(
    (request) => waitingStatuses.has(request.status) && vacationBalancePool(request.vacationType) === "annual",
  );

  return input.rows
    .flatMap((row): VacationLeaveYearEndingRow[] => {
      if (!row.hireDate || hasDepartedEmployment(row.employmentStatus)) return [];
      const period = getVacationBalancePeriod({ employeeHrId: row.hrId, hireDate: row.hireDate, referenceDate: input.today });
      const lastDay = addDaysToDateOnly(period?.periodEnd, -1);
      if (!period || !lastDay) return [];
      const daysUntilLastDay = daysBetweenDateOnly(input.today, parseDateOnly(lastDay) ?? undefined);
      if (daysUntilLastDay === null || daysUntilLastDay > LEAVE_YEAR_ENDING_WINDOW_DAYS) return [];

      const stillBuildingDays = roundDays(
        Math.max(
          0,
          getCompletedVacationPeriodEntitlementDays({ employeeHrId: row.hrId, hireDate: row.hireDate, period }) - period.entitlementDays,
        ),
      );
      const ownHrIds = ownAndEarlierRecordHrIds(row.hrId);
      const waitingDays = roundDays(
        waitingRequests
          .filter(
            (request) =>
              request.startDate >= period.periodStart &&
              request.startDate < period.periodEnd &&
              ownHrIds.some((hrId) => hrIdsMatch(request.employeeHrId, hrId)),
          )
          .reduce((sum, request) => sum + request.durationDays, 0),
      );
      const daysAboveMoving = roundDays(row.annualBalanceDays + stillBuildingDays - waitingDays - LEAVE_DAYS_THAT_MOVE);
      if (daysAboveMoving <= 0) return [];

      return [
        {
          daysAboveMoving,
          daysUntilLastDay,
          departmentName: row.departmentName,
          displayName: row.displayName,
          hrId: row.hrId,
          lastDay,
          leftDays: row.annualBalanceDays,
          lineName: row.lineName,
          managerName: row.managerName,
          stillBuildingDays,
          waitingDays,
        },
      ];
    })
    .sort(
      (left, right) =>
        left.lastDay.localeCompare(right.lastDay) ||
        right.daysAboveMoving - left.daysAboveMoving ||
        left.displayName.localeCompare(right.displayName),
    );
}
