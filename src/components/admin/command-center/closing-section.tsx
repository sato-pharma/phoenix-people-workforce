import css from "@/components/admin/command-center/command-center.module.css";
import { egpShort, GoLink, percent } from "@/components/admin/command-center/command-center-words";
import { MonthLine } from "@/components/admin/command-center/month-line";
import { ProductSides, SideMark } from "@/components/admin/command-center/product-sides";
import { RegionLines } from "@/components/admin/command-center/region-lines";
import { FeatherPaint } from "@/components/admin/command-center/sold-feather";
import { monthName } from "@/lib/admin/command-center-board";
import type { PublishedClosingSales } from "@/lib/ceo/published-closing-sales";

const TREND_MONTHS = 6;

export function ClosingSection({ published }: { published: PublishedClosingSales | null }) {
  if (!published) {
    return (
      <section aria-labelledby="cc-closing" className={css.closing}>
        <h2 id="cc-closing">No published closing yet</h2>
        <p className={css.unread}>Sales appear here once a month is published on every line.</p>
        <GoLink href="/sales/monthly-closing">Monthly closing</GoLink>
      </section>
    );
  }
  const target = published.byLine.reduce((sum, row) => sum + row.target, 0);
  const rate = percent(published.totalValue, target);
  const months = published.monthly.slice(-TREND_MONTHS);
  return (
    <section aria-labelledby="cc-closing" className={css.closing}>
      <header>
        <div>
          <h2 id="cc-closing">
            <span>{monthName(published.period)} closed at</span>
            <b>
              <small>EGP</small> {egpShort(published.totalValue)}
            </b>
          </h2>
          <p>{rate ? `${rate} of the EGP ${egpShort(target)} target.` : "No target is set for this month."}</p>
          <GoLink href="/sales/monthly-closing">Monthly closing</GoLink>
        </div>
        {months.length > 1 ? (
          <MonthLine
            label={`${months.length} months against target`}
            months={months.map((row) => ({
              key: row.period,
              name: monthName(row.period).slice(0, 3),
              target: row.target,
              top: percent(row.value, row.target) ?? egpShort(row.value),
              value: row.value,
            }))}
          />
        ) : null}
      </header>
      <FeatherPaint />
      <p className={css.reading}>
        <span>A whole feather is 100% of the target. The colour stops at what was sold.</span>
        {published.bySide ? (
          <>
            <span>
              <SideMark owner="sato" /> Sato products
            </span>
            <span>
              <SideMark owner="outsource" /> Outsource products
            </span>
          </>
        ) : null}
      </p>
      <ProductSides bySide={published.bySide} months={TREND_MONTHS} />
      <RegionLines lines={published.regionsByLine} />
    </section>
  );
}
