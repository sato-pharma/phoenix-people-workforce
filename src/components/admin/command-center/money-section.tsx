import { FilePenLine, ListChecks, Megaphone, PackageX, WalletCards } from "lucide-react";

import css from "@/components/admin/command-center/command-center.module.css";
import { egpShort, GoLink, n, plural, SheetHead, Statement } from "@/components/admin/command-center/command-center-words";
import { MonthLine } from "@/components/admin/command-center/month-line";
import { financeActionTotal } from "@/components/admin/finance-command-center";
import { monthName } from "@/lib/admin/command-center-board";
import { marketingSpendToPay, netPayrollTile, type FinanceCommandCenterView } from "@/lib/finance/command-center";

const TREND_MONTHS = 6;

/** An unbooked direct order older than this is marked, the same week the Finance page allows. */
const UNBOOKED_LATE_DAYS = 7;

function daysOld(iso: string | null, now: number): number | null {
  const then = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(then) ? Math.max(0, Math.floor((now - then) / 86_400_000)) : null;
}

/** What the company paid, and what waits to be paid: two sheets side by side. */
export function MoneySection({ finance, now }: { finance: FinanceCommandCenterView | null; now: number }) {
  // `unavailable` names a finance read that failed; its zeros are placeholders and never shown as money.
  if (!finance || finance.unavailable.length > 0) {
    return (
      <section className={css.sheet}>
        <SheetHead action={<GoLink href="/admin/m-payroll">Payroll</GoLink>} title="Money" />
        <p className={css.unread}>The Finance figures could not be read just now. They fill in on the next refresh.</p>
      </section>
    );
  }
  const { data } = finance;
  const months = data.payroll.committed.slice(-TREND_MONTHS);
  const latest = months[months.length - 1] ?? null;
  const run = latest ? data.payroll.runs.find((row) => row.month_key.slice(0, 7) === latest.period.slice(0, 7)) : undefined;
  const toPay = marketingSpendToPay(data.marketing);
  const orders = data.directOrders;
  const oldest = daysOld(orders.awaitingOldest, now);
  const held = run?.on_hold_count ?? 0;
  return (
    <>
      <section className={css.sheet}>
        <SheetHead
          action={<GoLink href="/admin/m-payroll">Payroll</GoLink>}
          sub={latest ? `Net payroll for ${monthName(latest.period)}.${held > 0 ? ` ${n(held)} ${plural(held, "person is", "people are")} on hold.` : ""}` : "No month is paid yet."}
          title={`EGP ${egpShort(netPayrollTile(data).net, 2)}`}
        />
        {months.length > 1 ? (
          <MonthLine
            label="Paid each month"
            months={months.map((row) => ({
              key: row.period,
              name: monthName(row.period).slice(0, 3),
              note: `${n(row.employees)} paid`,
              top: egpShort(row.net, 2),
              value: row.net,
            }))}
            tone="ink"
          />
        ) : null}
        <Statement
          rows={[
            {
              href: "/admin/m-payroll",
              icon: WalletCards,
              label: "Cost to company",
              note: `gross, ${n(data.headcount.payrollEligible)} people on payroll`,
              value: `EGP ${egpShort(data.headcount.standingGross, 2)}`,
            },
          ]}
        />
      </section>
      <section className={css.sheet}>
        <SheetHead action={<GoLink href="/admin/finance-command-center">Finance</GoLink>} sub="With Finance now, until it is booked or paid." title="Money still waiting" />
        <Statement
          rows={[
            {
              href: "/admin/finance-command-center",
              hot: orders.awaitingCount > 0 && oldest !== null && oldest > UNBOOKED_LATE_DAYS,
              icon: PackageX,
              label: "Direct orders not booked",
              note: orders.awaitingCount === 0 ? "all booked" : oldest === null ? undefined : `the oldest has waited ${n(oldest)} ${plural(oldest, "day")}`,
              value: `EGP ${egpShort(orders.awaitingValue)}`,
            },
            {
              href: "/admin/finance-command-center",
              icon: Megaphone,
              label: "Marketing to pay",
              note: toPay.count > 0 ? `${n(toPay.count)} ${plural(toPay.count, "request")}` : "nothing due",
              value: `EGP ${egpShort(toPay.value)}`,
            },
            { href: "/admin/finance-command-center", icon: ListChecks, label: "In the Finance queue", note: "waiting on the Finance Manager", value: n(financeActionTotal(data)) },
            {
              href: "/resignations",
              icon: FilePenLine,
              label: "Final settlements to prepare",
              note: `${n(data.headcount.leavingThisMonth)} with a last working day this month`,
              value: n(data.headcount.resignedThisMonth),
            },
          ]}
        />
      </section>
    </>
  );
}
