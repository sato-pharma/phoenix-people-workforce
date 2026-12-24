import Link from "next/link";
import type { ReactNode } from "react";

import css from "@/components/admin/command-center/command-center.module.css";
import { Arrow, egpShort, n, plural } from "@/components/admin/command-center/command-center-words";
import { PhoenixOfSeats, type WingLine } from "@/components/admin/command-center/phoenix-of-seats";
import {
  monthName,
  type AdminCommandCenterBoard,
  type Seat,
  type SeatBoard,
  type SeatLine,
} from "@/lib/admin/command-center-board";
import { layoutSeatWings, splitWingLines } from "@/lib/admin/seat-wings";
import type { CeoCommandCenterData } from "@/lib/ceo/command-center";
import type { PublishedClosingSales } from "@/lib/ceo/published-closing-sales";
import { cairoDate, cairoDateTime12h } from "@/lib/format/cairo-datetime";

// ── Waiting for you ─────────────────────────────────────────────────────────

type Job = { key: string; count: number; title: string; detail?: string; href: string; action: string };

/** The attention rows that are not leave, resignation or probation, in the page's own words. */
const PLAIN_JOBS: Record<string, { one: string; many: string; action: string }> = {
  salaryFlags: { one: "salary flag to clear", many: "salary flags to clear", action: "Open payroll" },
  coaching: { one: "rep in the coaching red zone", many: "reps in the coaching red zone", action: "Open coaching" },
};

function waitingJobs(data: CeoCommandCenterData, board: AdminCommandCenterBoard): Job[] {
  const jobs: Job[] = [];
  const count = (key: string) => data.attention.find((item) => item.key === key)?.count ?? 0;

  const resignations = count("resignations");
  if (resignations > 0) {
    const first = data.adminSignals?.pendingResignations[0];
    const who = first
      ? [board.nameOf(first.employeeHrId, first.employeeName), first.jobTitle, first.lineName].filter(Boolean).join(", ")
      : null;
    jobs.push({
      key: "resignations",
      count: resignations,
      title: plural(resignations, "resignation to answer", "resignations to answer"),
      detail: who && first
        ? `${who}. Last day ${cairoDate(first.effectiveDate)}.${resignations > 1 ? ` And ${n(resignations - 1)} more.` : ""}`
        : undefined,
      href: "/resignations",
      action: resignations === 1 ? "Open the resignation" : "Open resignations",
    });
  }
  for (const [key, words] of Object.entries(PLAIN_JOBS)) {
    const item = data.attention.find((entry) => entry.key === key);
    if (item && item.count > 0) {
      jobs.push({ key, count: item.count, title: plural(item.count, words.one, words.many), href: item.href, action: words.action });
    }
  }
  const probation = count("probationDue");
  if (probation > 0) {
    const due = board.probation;
    jobs.push({
      key: "probation",
      count: probation,
      title: plural(probation, "probation decision", "probation decisions"),
      detail: due?.nextDate
        ? due.lastDate && due.lastDate !== due.nextDate
          ? `${n(due.onNextDate)} due on ${cairoDate(due.nextDate)}, the rest by ${cairoDate(due.lastDate)}.`
          : `Due on ${cairoDate(due.nextDate)}.`
        : undefined,
      href: "/probation",
      action: "Open probation",
    });
  }
  const plans = data.approvals.plansPending ?? 0;
  if (plans > 0) {
    jobs.push({ key: "plans", count: plans, title: plural(plans, "weekly plan to approve", "weekly plans to approve"), href: "/admin/approvals-hub", action: "Open approvals" });
  }
  const contracts = count("contracts");
  if (contracts > 0) {
    jobs.push({ key: "contracts", count: contracts, title: plural(contracts, "contract ending", "contracts ending"), detail: "Within the next 30 days.", href: "/contracts", action: "Open contracts" });
  }
  return jobs;
}

/** How many late requests are named before the rest become a number. */
const LATE_NAMED = 3;

function LeaveJob({ board, data }: { board: AdminCommandCenterBoard; data: CeoCommandCenterData }) {
  const waiting = data.approvals.leavePending ?? 0;
  const late = data.adminSignals?.overdueLeaveRequests ?? [];
  if (waiting === 0 && late.length === 0) return null;
  const onTime = Math.max(0, waiting - late.length);
  const hidden = late.length - LATE_NAMED;
  return (
    <article className={`${css.job} ${late.length > 0 ? css.lead : ""}`}>
      <p className={css.big}>{n(late.length > 0 ? late.length : waiting)}</p>
      <h3>
        {late.length > 0
          ? plural(late.length, "leave request is late", "leave requests are late")
          : plural(waiting, "leave request to answer", "leave requests to answer")}
      </h3>
      {late.length > 0 ? (
        <ul className={css.late}>
          {late.slice(0, LATE_NAMED).map((row) => (
            <li key={row.id}>
              <span>{board.nameOf(row.employeeHrId, row.employeeName)}</span>
              <span>
                {row.typeLabel}, {row.durationDays} {plural(row.durationDays, "day")}
              </span>
              <b>
                waiting {n(row.waitingDays)} {plural(row.waitingDays, "day")}
              </b>
            </li>
          ))}
        </ul>
      ) : (
        <p>None is late.</p>
      )}
      <div className={css.act}>
        <Link className={css.button} href="/admin/approvals/vacation">
          Answer leave requests
          <Arrow />
        </Link>
        {hidden > 0 || (late.length > 0 && onTime > 0) ? (
          <span>
            {[hidden > 0 ? `${n(hidden)} more ${plural(hidden, "is", "are")} late` : null, onTime > 0 ? `${n(onTime)} more on time` : null]
              .filter(Boolean)
              .join(", ")}
          </span>
        ) : null}
      </div>
    </article>
  );
}

export function WaitingBand({ board, data }: { board: AdminCommandCenterBoard; data: CeoCommandCenterData }) {
  const jobs = waitingJobs(data, board);
  const leaveUnread = data.approvals.leavePending === null;
  const plansUnread = data.approvals.plansPending === null;
  const leave = (data.approvals.leavePending ?? 0) > 0 || (data.adminSignals?.overdueLeaveRequests.length ?? 0) > 0;
  const missing = new Set(data.dataUnavailable);
  if (leaveUnread) missing.add("Leave requests");
  if (plansUnread) missing.add("Weekly plans");
  // A failed read is never "nothing waiting": the band says all clear only when everything answered.
  const clear = jobs.length === 0 && !leave;
  return (
    <>
      {missing.size > 0 ? (
        <p className={css.notice}>Could not be read just now, so not counted here: {[...missing].join(", ")}.</p>
      ) : null}
      <section aria-labelledby="cc-waiting" className={css.wait} data-clear={clear}>
        <div className={css.waitHead}>
          <h2 id="cc-waiting">{!clear ? "Waiting for you" : missing.size > 0 ? "Nothing else is waiting for you" : "Nothing is waiting for you"}</h2>
          <p>Figures read {cairoDateTime12h(data.generatedAt)}</p>
        </div>
        {clear ? null : (
          <div className={css.jobs}>
            <LeaveJob board={board} data={data} />
            {jobs.map((job) => (
              <article className={css.job} key={job.key}>
                <p className={css.big}>{n(job.count)}</p>
                <h3>{job.title}</h3>
                {job.detail ? <p>{job.detail}</p> : null}
                <div className={css.act}>
                  <Link href={job.href}>
                    {job.action}
                    <Arrow />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

// ── The company, one feather a seat ──────────────────────────────────────────

function wingLine(row: SeatLine, wing: WingLine["row"], month: string | null): WingLine {
  const total = row.seats.length;
  const open = row.seats.filter((seat) => seat.state === "open").length;
  const { sales } = row;
  const target = sales?.target ?? 0;
  return {
    line: row.line,
    row: wing,
    filled: total - open,
    total,
    rate: sales && target > 0 ? Math.round((100 * sales.value) / target) : null,
    target: !month ? "No published closing yet" : !sales ? "Outside the monthly closing" : target > 0 ? `of the ${month} target` : `No ${month} target`,
    sales: sales ? `EGP ${egpShort(sales.value)}${target > 0 ? ` of ${egpShort(target)}` : ""}` : null,
  };
}

export function CompanyAsPhoenix({
  data,
  published,
  seats,
}: {
  data: CeoCommandCenterData;
  published: PublishedClosingSales | null;
  seats: SeatBoard | null;
}) {
  if (!seats) {
    return (
      <section className={css.closing}>
        <h2>The three lines, seat by seat</h2>
        <p className={css.unread}>The staff list could not be read just now. It fills in on the next refresh.</p>
      </section>
    );
  }
  const movement = data.trends.hireExit[data.trends.hireExit.length - 1];
  const month = published ? monthName(published.period) : null;
  const { beside, wings } = splitWingLines(seats.lines);
  const feathers = layoutSeatWings(wings);
  const count = (state: Seat["state"]) => feathers.filter((feather) => feather.state === state).length;
  return (
    <PhoenixOfSeats
      beside={beside.map((row) => ({ line: row.line, filled: row.seats.filter((seat) => seat.state !== "open").length, total: row.seats.length }))}
      due={count("due")}
      feathers={feathers}
      filled={feathers.length - count("open")}
      lines={wings.map((row, index) => wingLine(row, index as WingLine["row"], month))}
      movement={movement ? `${n(movement.hires)} joined and ${n(movement.exits)} left in the last 30 days` : null}
      open={count("open")}
      total={feathers.length}
    />
  );
}

export function CommandCenterFrame({ children }: { children: ReactNode }) {
  return <div className={css.root}>{children}</div>;
}
