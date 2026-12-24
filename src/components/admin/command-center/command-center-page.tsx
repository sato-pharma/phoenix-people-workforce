import Link from "next/link";
import type { ReactNode } from "react";

import css from "@/components/admin/command-center/command-center.module.css";
import { financeActionTotal } from "@/components/admin/finance-command-center";
import {
  monthName,
  placesToGo,
  seatGroupTotal,
  type AdminCommandCenterBoard,
  type SeatBoard,
  type SeatGroup,
  type SeatLine,
} from "@/lib/admin/command-center-board";
import type { CeoCommandCenterData } from "@/lib/ceo/command-center";
import type { PublishedClosingSales } from "@/lib/ceo/published-closing-sales";
import { marketingSpendToPay, netPayrollTile, type FinanceCommandCenterView } from "@/lib/finance/command-center";
import { cairoDate, cairoDateTime12h } from "@/lib/format/cairo-datetime";

const n = (value: number) => Math.round(value).toLocaleString("en-US");

/** "EGP 15.4M", "EGP 425K", "EGP 89,700" — the figure as a person says it, never rounded away under 100K. */
export function egpShort(value: number, digits = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe) >= 1_000_000) return `${(safe / 1_000_000).toFixed(digits)}M`;
  if (Math.abs(safe) >= 100_000) return `${Math.round(safe / 1_000)}K`;
  return n(safe);
}

export const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((100 * part) / whole)}%` : null);

const plural = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

function Arrow() {
  return (
    <svg aria-hidden="true" className={css.arrow} viewBox="0 0 16 16">
      <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeLinecap="square" strokeWidth="1.8" />
    </svg>
  );
}

export function GoLink({ children, href }: { children: ReactNode; href: string }) {
  return (
    <Link className={css.go} href={href}>
      {children}
      <Arrow />
    </Link>
  );
}

export function PaneHead({ action, sub, title }: { action?: ReactNode; sub?: string; title: string }) {
  return (
    <div className={css.head}>
      <div>
        <h2>{title}</h2>
        {sub ? <p>{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}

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

// ── The seats ────────────────────────────────────────────────────────────────

function Squares({ filled, due = 0, label, open, small = false }: { filled: number; due?: number; label: string; open: number; small?: boolean }) {
  const states = [...Array<string>(filled).fill("filled"), ...Array<string>(due).fill("due"), ...Array<string>(open).fill("open")];
  return (
    <div aria-label={label} className={`${css.squares} ${small ? css.small : ""}`} role="img">
      {states.map((state, index) => (
        <i className={css.seat} data-state={state} key={index} />
      ))}
    </div>
  );
}

export function VisitSquares({ notYet, visited }: { notYet: number; visited: number }) {
  return <Squares filled={visited} label={`${visited} visited, ${notYet} not yet`} open={notYet} small />;
}

function Group({ className, group, many, one }: { className: string; group: SeatGroup; many: string; one: string }) {
  const total = seatGroupTotal(group);
  const words = [`${group.filled + group.due} filled`, group.due > 0 ? `${group.due} with a probation decision due` : null, `${group.open} open`];
  return (
    <div className={`${css.group} ${className}`}>
      <p>
        {n(total)} {plural(total, one, many)}
      </p>
      <Squares due={group.due} filled={group.filled} label={words.filter(Boolean).join(", ")} open={group.open} />
    </div>
  );
}

function TargetBar({ max, target, value }: { max: number; target: number; value: number }) {
  const width = (part: number) => `${max > 0 ? Math.max(0, Math.min(100, (100 * part) / max)) : 0}%`;
  return (
    <div aria-hidden="true" className={css.bar}>
      <i className={css.sold} style={{ width: width(value) }} />
      {target > 0 ? <i className={css.target} style={{ width: width(target) }} /> : null}
    </div>
  );
}

function LineRow({ max, month, row }: { max: number; month: string | null; row: SeatLine }) {
  const open = row.others.open + (row.reps?.open ?? 0);
  const total = seatGroupTotal(row.others) + (row.reps ? seatGroupTotal(row.reps) : 0);
  const rate = row.sales ? percent(row.sales.value, row.sales.target) : null;
  return (
    <article className={css.lineRow}>
      <div className={css.name}>
        <h3>{row.line}</h3>
        <p>
          {n(total - open)} of {n(total)} filled
        </p>
        <p className={css.open}>{open > 0 ? `${n(open)} open` : "Full"}</p>
      </div>
      <div className={css.seats}>
        {row.reps ? (
          <>
            <Group className={css.managers} group={row.others} many="managers" one="manager" />
            <Group className={css.reps} group={row.reps} many="reps" one="rep" />
          </>
        ) : (
          <Group className="" group={row.others} many="seats" one="seat" />
        )}
      </div>
      {row.sales ? (
        <div>
          <p className={css.figure}>
            {rate ? <b>{rate}</b> : null}
            <span>
              EGP {egpShort(row.sales.value)}
              {row.sales.target > 0 ? ` of ${egpShort(row.sales.target)}` : `, no ${month ?? "monthly"} target`}
            </span>
          </p>
          <TargetBar max={max} target={row.sales.target} value={row.sales.value} />
        </div>
      ) : (
        <p className={css.outside}>{month ? "Outside the monthly closing, so no target." : "No published closing yet."}</p>
      )}
    </article>
  );
}

export function SeatBoardSection({
  data,
  published,
  seats,
}: {
  data: CeoCommandCenterData;
  published: PublishedClosingSales | null;
  seats: SeatBoard | null;
}) {
  const movement = data.trends.hireExit[data.trends.hireExit.length - 1];
  const month = published ? monthName(published.period) : null;
  if (!seats) {
    return (
      <section className={css.board}>
        <PaneHead title="The company, seat by seat" />
        <p className={css.unread}>The staff list could not be read just now. It fills in on the next refresh.</p>
      </section>
    );
  }
  const max = Math.max(...seats.lines.map((row) => Math.max(row.sales?.target ?? 0, row.sales?.value ?? 0)), 1);
  return (
    <section aria-labelledby="cc-seats" className={css.board}>
      <div className={css.head}>
        <div>
          <h2 id="cc-seats">
            {n(seats.total)} seats, {n(seats.filled)} filled
          </h2>
          {movement ? (
            <p>
              {n(movement.hires)} joined and {n(movement.exits)} left in the last 30 days.
            </p>
          ) : null}
        </div>
        <ul className={css.key}>
          <li>
            <i className={css.seat} data-state="filled" />
            Filled
          </li>
          <li>
            <i className={css.seat} data-state="due" />
            Probation decision due
          </li>
          <li>
            <i className={css.seat} data-state="open" />
            Open
          </li>
        </ul>
      </div>
      <div aria-hidden="true" className={css.columns}>
        <span>Line</span>
        <span>One square is one seat</span>
        <span>{month ? `${month} sales against target` : "Sales against target"}</span>
      </div>
      <div className={css.lines}>
        {seats.lines.map((row) => (
          <LineRow key={row.line} max={max} month={month} row={row} />
        ))}
      </div>
    </section>
  );
}

// ── The closed month, and money ──────────────────────────────────────────────

const TREND_MONTHS = 6;

function ClosingPane({ published }: { published: PublishedClosingSales | null }) {
  const action = <GoLink href="/sales/monthly-closing">Monthly closing</GoLink>;
  if (!published) {
    return (
      <section className={css.pane}>
        <PaneHead action={action} title="No published closing yet" />
        <p className={css.unread}>Sales appear here once a month is published on every line.</p>
      </section>
    );
  }
  const target = published.byLine.reduce((sum, row) => sum + row.target, 0);
  const rate = percent(published.totalValue, target);
  const regionMax = Math.max(...published.byRegion.map((row) => Math.max(row.value, row.target)), 1);
  const months = published.monthly.slice(-TREND_MONTHS);
  const monthMax = Math.max(...months.map((row) => Math.max(row.value, row.target)), 1);
  const height = (part: number) => `${Math.max(0, Math.min(100, (100 * part) / monthMax))}%`;
  return (
    <section className={css.pane}>
      <PaneHead
        action={action}
        sub={`${rate ? `${rate} of target. ` : ""}Solid is sold, the outline is the target.`}
        title={`${monthName(published.period)} closed at EGP ${egpShort(published.totalValue)}`}
      />
      <div className={css.closing}>
        <ul className={css.regions}>
          <li aria-hidden="true" className={css.regionHead}>
            <span>Region</span>
            <span />
            <span>EGP</span>
            <span>Of target</span>
          </li>
          {published.byRegion.map((row) => (
            <li key={row.name}>
              <span>{row.name}</span>
              <TargetBar max={regionMax} target={row.target} value={row.value} />
              <b>{egpShort(row.value)}</b>
              <span>{percent(row.value, row.target) ?? "no target"}</span>
            </li>
          ))}
        </ul>
        {months.length > 1 ? (
          <div className={css.months}>
            <p>{n(months.length)} months against target</p>
            <ol className={css.chart}>
              {months.map((row, index) => (
                <li data-now={index === months.length - 1} key={row.period}>
                  <b>{percent(row.value, row.target) ?? egpShort(row.value)}</b>
                  <span aria-hidden="true">
                    <i className={css.sold} style={{ height: height(row.value) }} />
                    {row.target > 0 ? <i className={css.target} style={{ height: height(row.target) }} /> : null}
                  </span>
                  <em>{monthName(row.period).slice(0, 3)}</em>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export type LedgerRow = { href: string; hot?: boolean; label: string; note?: string; value: string };

export function Ledger({ rows }: { rows: readonly LedgerRow[] }) {
  return (
    <ul className={css.ledger}>
      {rows.map((row) => (
        <li data-hot={row.hot ?? false} key={row.label}>
          <Link href={row.href}>
            <span>
              {row.label}
              {row.note ? <small>{row.note}</small> : null}
            </span>
            <b>{row.value}</b>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function daysOld(iso: string | null, now: number): number | null {
  const then = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(then) ? Math.max(0, Math.floor((now - then) / 86_400_000)) : null;
}

/** An unbooked direct order older than this is marked, the same week the Finance page allows. */
const UNBOOKED_LATE_DAYS = 7;

function MoneyPane({ finance, now }: { finance: FinanceCommandCenterView | null; now: number }) {
  const action = <GoLink href="/admin/m-payroll">Payroll</GoLink>;
  // `unavailable` names a finance read that failed; its zeros are placeholders and never shown as money.
  if (!finance || finance.unavailable.length > 0) {
    return (
      <section className={css.pane}>
        <PaneHead action={action} title="Money" />
        <p className={css.unread}>The Finance figures could not be read just now. They fill in on the next refresh.</p>
      </section>
    );
  }
  const { data } = finance;
  const months = data.payroll.committed.slice(-TREND_MONTHS);
  const latest = months[months.length - 1] ?? null;
  const max = Math.max(...months.map((row) => row.net), 1);
  const run = latest ? data.payroll.runs.find((row) => row.month_key.slice(0, 7) === latest.period.slice(0, 7)) : undefined;
  const toPay = marketingSpendToPay(data.marketing);
  const queue = financeActionTotal(data);
  const orders = data.directOrders;
  const oldest = daysOld(orders.awaitingOldest, now);
  const held = run?.on_hold_count ?? 0;
  return (
    <section className={css.pane}>
      <PaneHead
        action={action}
        sub={latest ? `${monthName(latest.period)}.${held > 0 ? ` ${n(held)} ${plural(held, "person is", "people are")} on hold.` : ""}` : "Not paid yet."}
        title={`EGP ${egpShort(netPayrollTile(data).net, 2)} net payroll`}
      />
      {months.length > 1 ? (
        <ol className={`${css.chart} ${css.pay}`}>
          {months.map((row, index) => (
            <li data-now={index === months.length - 1} key={row.period}>
              <b>{egpShort(row.net, 2)}</b>
              <span aria-hidden="true">
                <i className={css.sold} style={{ height: `${Math.max(0, (100 * row.net) / max)}%` }} />
              </span>
              <em>{monthName(row.period).slice(0, 3)}</em>
              <small>{n(row.employees)} paid</small>
            </li>
          ))}
        </ol>
      ) : null}
      <Ledger
        rows={[
          {
            href: "/admin/finance-command-center",
            hot: orders.awaitingCount > 0 && oldest !== null && oldest > UNBOOKED_LATE_DAYS,
            label: "Direct orders not booked",
            note: orders.awaitingCount === 0 ? "all booked" : oldest === null ? undefined : `the oldest has waited ${n(oldest)} ${plural(oldest, "day")}`,
            value: `EGP ${egpShort(orders.awaitingValue)}`,
          },
          {
            href: "/admin/finance-command-center",
            label: "Marketing to pay",
            note: toPay.count > 0 ? `${n(toPay.count)} waiting on Finance` : "nothing due",
            value: `EGP ${egpShort(toPay.value)}`,
          },
          { href: "/admin/finance-command-center", label: "In the Finance queue", note: "waiting on the Finance Manager", value: n(queue) },
          {
            href: "/resignations",
            label: "Final settlements to prepare",
            note: `${n(data.headcount.leavingThisMonth)} with a last working day this month`,
            value: n(data.headcount.resignedThisMonth),
          },
          {
            href: "/admin/m-payroll",
            label: "Cost to company",
            note: `gross, ${n(data.headcount.payrollEligible)} people on payroll`,
            value: `EGP ${egpShort(data.headcount.standingGross, 2)}`,
          },
        ]}
      />
    </section>
  );
}

export function ClosingAndMoney({
  finance,
  now,
  published,
}: {
  finance: FinanceCommandCenterView | null;
  now: number;
  published: PublishedClosingSales | null;
}) {
  return (
    <div className={css.pair}>
      <ClosingPane published={published} />
      <MoneyPane finance={finance} now={now} />
    </div>
  );
}

// ── Where to go ──────────────────────────────────────────────────────────────

export function PlacesToGo({ todayIso }: { todayIso: string }) {
  return (
    <nav aria-label="Go to" className={css.places}>
      {placesToGo(todayIso).map((group) => (
        <div key={group.title}>
          <h2>{group.title}</h2>
          <ul>
            {group.places.map((place) => (
              <li key={place.href}>
                <Link href={place.href}>{place.label}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function CommandCenterFrame({ children }: { children: ReactNode }) {
  return <div className={css.root}>{children}</div>;
}
