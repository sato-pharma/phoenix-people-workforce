import { AlarmClock, MapPinOff, Megaphone, Plane, ReceiptText, UserRoundX } from "lucide-react";

import css from "@/components/admin/command-center/command-center.module.css";
import { egpShort, GoLink, n, plural, Portrait, SheetHead, Statement, type StatementRow } from "@/components/admin/command-center/command-center-words";
import { DISTRICTS_KEY, visitedByManager } from "@/lib/admin/command-center-board";
import { featherPath } from "@/lib/admin/seat-wings";
import type { AccessContext } from "@/lib/auth/permissions";
import { getCeoLandingDeferred, type CeoCommandCenterData } from "@/lib/ceo/command-center";
import { getLatestLineEarlyBirds } from "@/lib/early-birds/service";
import { getEmployeePhotoMap, resolveEmployeePhotoSrc } from "@/lib/employees/employee-photo";
import { getRetentionRiskView } from "@/lib/retention-risk/service";

const names = (list: readonly string[]) => list.join(", ");

/** One small feather for each rep: in colour once visited this month, an outline until then. */
function VisitFeathers({ notYet, visited }: { notYet: number; visited: number }) {
  return (
    <div aria-label={`${visited} visited, ${notYet} not yet`} className={css.flock} role="img">
      {[...Array(visited + notYet).keys()].map((index) => (
        <svg aria-hidden="true" data-state={index < visited ? "filled" : "open"} key={index} viewBox="0 0 9.5 30">
          <g transform="translate(4.7 29) rotate(-90)">
            <path d={featherPath(27, 8.4)} />
            <path d="M0 0H25" />
          </g>
        </svg>
      ))}
    </div>
  );
}

/** The part that reads the slow sources. It streams in after the page, so it never holds the page up. */
export async function CommandCenterLater({ access, data }: { access: AccessContext; data: CeoCommandCenterData }) {
  const [landing, stars, risk, photos] = await Promise.all([
    getCeoLandingDeferred(access, data.adminSignals, { includeAttendance: true, includeExpense: true }),
    getLatestLineEarlyBirds().catch(() => []),
    getRetentionRiskView().catch(() => null),
    getEmployeePhotoMap(),
  ]);
  const visited = landing.doubleVisit ? visitedByManager(landing.doubleVisit.managerRows) : [];

  // A source that did not answer leaves no row at all, and is named under the list. Never a zero.
  const today: StatementRow[] = [];
  const unread: string[] = [];
  const { attendance, expense, managersOnLeave, roiSignal } = landing;
  if (attendance) {
    const absent = attendance.todayAbsentees.map((person) => person.name);
    const week = attendance.weeklyTrend[attendance.weeklyTrend.length - 1];
    today.push({
      href: "/attendance",
      icon: UserRoundX,
      label: "Absent from the office",
      note: attendance.todayIsWorkingDay ? (absent.length > 0 ? names(absent) : "a working day") : "not a working day",
      value: n(absent.length),
    });
    if (week) {
      const often = attendance.chronicLate.length;
      today.push({
        href: "/attendance",
        icon: AlarmClock,
        label: "Late arrivals, latest week",
        note: often > 0 ? `${n(often)} ${plural(often, "person is", "people are")} often late` : "nobody is often late",
        value: `${week.lateRate.toFixed(1)}%`,
      });
    }
  } else unread.push("attendance");
  if (risk && !risk.crmUnavailable) {
    const away = risk.signals.map((signal) => signal.displayName);
    today.push({
      href: "/retention",
      hot: away.length > 0,
      icon: MapPinOff,
      label: "Reps away three days or more",
      note: away.length > 0 ? names(away) : "every rep has logged work",
      value: n(away.length),
    });
  } else unread.push("reps away");
  if (managersOnLeave) {
    today.push({
      href: "/leave-management",
      icon: Plane,
      label: "Managers on leave",
      note: managersOnLeave.length > 0 ? names(managersOnLeave.map((person) => person.name)) : "today",
      value: n(managersOnLeave.length),
    });
  } else unread.push("managers on leave");
  if (expense) {
    today.push({
      href: "/admin/outstation/expense-command",
      icon: ReceiptText,
      label: "Outstation spend, 30 days",
      note: `${Math.round(expense.approvedPct)}% approved`,
      value: `EGP ${egpShort(expense.totalAmount)}`,
    });
  } else unread.push("outstation spend");
  if (roiSignal) {
    const judged = roiSignal.startedStrong + roiSignal.startedWeak + roiSignal.stillZero;
    today.push({
      href: "/admin/marketing-roi",
      icon: Megaphone,
      label: "Marketing requests this month",
      note: judged > 0
        ? `${n(roiSignal.startedStrong)} started strong, ${n(roiSignal.startedWeak)} weak, ${n(roiSignal.stillZero)} still at zero`
        : "too early to judge their return",
      value: n(roiSignal.requestCount),
    });
  } else unread.push("marketing requests");

  return (
    <>
      <section className={css.sheet}>
        <SheetHead
          action={<GoLink href="/admin/double-visit-analytics">Double visits</GoLink>}
          sub="This month so far. One feather is one rep, in colour once their manager has visited them."
          title="Reps visited by their managers"
        />
        {visited.length > 0 ? (
          <ul className={css.visited}>
            {visited.map((row) => (
              <li key={row.key}>
                {row.key === DISTRICTS_KEY ? null : <Portrait name={row.name} src={resolveEmployeePhotoSrc(row.key, photos)} />}
                <div>
                  <b>{row.name}</b>
                  <span>{row.note}</span>
                </div>
                <VisitFeathers notYet={row.notYet} visited={row.visited} />
                <p>
                  <b>{n(row.visited)}</b> of {n(row.visited + row.notYet)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className={css.unread}>
            {landing.doubleVisit ? "No double visit is recorded this month yet." : "Double visits could not be read just now."}
          </p>
        )}
      </section>
      <section className={css.sheet}>
        <SheetHead action={<GoLink href="/attendance">Attendance</GoLink>} sub="The office and the field, as they stand now." title="Today" />
        <Statement rows={today} />
        {unread.length > 0 ? <p className={css.unread}>Could not be read just now: {names(unread)}.</p> : null}
      </section>
      {stars.length > 0 ? (
        <section className={`${css.sheet} ${css.stars}`}>
          <SheetHead action={<GoLink href="/admin/early-birds">View the board</GoLink>} sub="The best rep of each line." title="Stars of the fortnight" />
          <ul>
            {stars.map((star) => (
              <li key={star.id}>
                <Portrait name={star.employeeName} src={resolveEmployeePhotoSrc(star.employeeHrId, photos)} />
                <div>
                  <b>{star.employeeName}</b>
                  <span>{[star.lineName, star.areaName].filter(Boolean).join(", ")}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export function CommandCenterLaterSkeleton() {
  return <div className={`${css.sheet} ${css.skeleton}`}>Reading the field and today…</div>;
}
