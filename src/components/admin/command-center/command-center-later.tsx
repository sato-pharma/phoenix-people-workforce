import css from "@/components/admin/command-center/command-center.module.css";
import { GoLink, Ledger, PaneHead, VisitFeathers, egpShort, type LedgerRow } from "@/components/admin/command-center/command-center-page";
import { visitedByManager } from "@/lib/admin/command-center-board";
import type { AccessContext } from "@/lib/auth/permissions";
import { getCeoLandingDeferred, type CeoCommandCenterData } from "@/lib/ceo/command-center";
import { getLatestLineEarlyBirds } from "@/lib/early-birds/service";
import { getRetentionRiskView } from "@/lib/retention-risk/service";

const n = (value: number) => Math.round(value).toLocaleString("en-US");
const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);
const names = (list: readonly string[]) => list.join(", ");

/** The part that reads the slow sources. It streams in after the page, so it never holds the page up. */
export async function CommandCenterLater({ access, data }: { access: AccessContext; data: CeoCommandCenterData }) {
  const [landing, stars, risk] = await Promise.all([
    getCeoLandingDeferred(access, data.adminSignals, { includeAttendance: true, includeExpense: true }),
    getLatestLineEarlyBirds().catch(() => []),
    getRetentionRiskView().catch(() => null),
  ]);
  const visited = landing.doubleVisit ? visitedByManager(landing.doubleVisit.managerRows) : [];

  // A source that did not answer leaves no row at all, and is named under the list. Never a zero.
  const today: LedgerRow[] = [];
  const unread: string[] = [];
  const { attendance, expense, managersOnLeave, roiSignal } = landing;
  if (attendance) {
    const absent = attendance.todayAbsentees.map((person) => person.name);
    const week = attendance.weeklyTrend[attendance.weeklyTrend.length - 1];
    today.push({
      href: "/attendance",
      label: "Absent from the office",
      note: attendance.todayIsWorkingDay ? (absent.length > 0 ? names(absent) : "a working day") : "not a working day",
      value: n(absent.length),
    });
    if (week) {
      const often = attendance.chronicLate.length;
      today.push({
        href: "/attendance",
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
      label: "Reps away three days or more",
      note: away.length > 0 ? names(away) : "every rep has logged work",
      value: n(away.length),
    });
  } else unread.push("reps away");
  if (managersOnLeave) {
    today.push({
      href: "/leave-management",
      label: "Managers on leave",
      note: managersOnLeave.length > 0 ? names(managersOnLeave.map((person) => person.name)) : "today",
      value: n(managersOnLeave.length),
    });
  } else unread.push("managers on leave");
  if (expense) {
    today.push({
      href: "/admin/outstation/expense-command",
      label: "Outstation spend, 30 days",
      note: `${Math.round(expense.approvedPct)}% approved`,
      value: `EGP ${egpShort(expense.totalAmount)}`,
    });
  } else unread.push("outstation spend");
  if (roiSignal) {
    const judged = roiSignal.startedStrong + roiSignal.startedWeak + roiSignal.stillZero;
    today.push({
      href: "/admin/marketing-roi",
      label: "Marketing requests this month",
      note: judged > 0
        ? `${n(roiSignal.startedStrong)} started strong, ${n(roiSignal.startedWeak)} weak, ${n(roiSignal.stillZero)} still at zero`
        : "too early to judge their return",
      value: n(roiSignal.requestCount),
    });
  } else unread.push("marketing requests");

  return (
    <>
      <div className={css.pair}>
        <section className={css.pane}>
          <PaneHead
            action={<GoLink href="/admin/double-visit-analytics">Double visits</GoLink>}
            sub="One feather is one rep, this month so far. An outline has not been visited yet."
            title="Reps visited by their managers"
          />
          {visited.length > 0 ? (
            <ul className={css.visited}>
              {visited.map((row) => (
                <li key={row.key}>
                  <div>
                    <b>{row.name}</b>
                    <span>{row.note}</span>
                  </div>
                  <VisitFeathers notYet={row.notYet} visited={row.visited} />
                  <p>
                    {n(row.visited)} of {n(row.visited + row.notYet)}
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
        <section className={css.pane}>
          <PaneHead action={<GoLink href="/attendance">Attendance</GoLink>} title="Today" />
          <Ledger rows={today} />
          {unread.length > 0 ? <p className={css.unread}>Could not be read just now: {names(unread)}.</p> : null}
        </section>
      </div>
      {stars.length > 0 ? (
        <section className={css.stars}>
          <h2>Stars of the fortnight</h2>
          <ul>
            {stars.map((star) => (
              <li key={star.id}>
                <b>{star.employeeName}</b>
                <span>{[star.lineName, star.areaName].filter(Boolean).join(", ")}</span>
              </li>
            ))}
          </ul>
          <GoLink href="/admin/early-birds">View the board</GoLink>
        </section>
      ) : null}
    </>
  );
}

export function CommandCenterLaterSkeleton() {
  return <div className={css.skeleton}>Reading the field and today…</div>;
}
