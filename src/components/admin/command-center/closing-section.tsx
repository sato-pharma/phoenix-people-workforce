import css from "@/components/admin/command-center/command-center.module.css";
import { egpBeside, egpShort, GoLink, percent } from "@/components/admin/command-center/command-center-words";
import { MonthLine } from "@/components/admin/command-center/month-line";
import { ProductSides, SideMark } from "@/components/admin/command-center/product-sides";
import { featherLength, FeatherPaint, LONGEST, SoldFeather, soldPart, tenth } from "@/components/admin/command-center/sold-feather";
import { monthName } from "@/lib/admin/command-center-board";
import type { PublishedClosingSales } from "@/lib/ceo/published-closing-sales";

const PLUME_WIDTH = 74;
/** The room over the tallest feather for its share, and under every feather for its quill. */
const OVER = 26;
const UNDER = 10;

function RegionPlume({ rows }: { rows: PublishedClosingSales["byRegion"] }) {
  const size = (row: PublishedClosingSales["byRegion"][number]) => Math.max(row.target, row.value, 0);
  const largest = Math.max(...rows.map(size), 1);
  return (
    <div className={css.plume}>
      <ol style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
        {rows.map((row, index) => {
          const length = featherLength(size(row), largest);
          const width = tenth(18 + length * 0.135);
          const sold = soldPart(row.value, row.target);
          const sato = row.value > 0 ? sold * Math.max(0, (row.sato ?? 0) / row.value) : 0;
          const rate = percent(row.value, row.target);
          return (
            <li key={row.name}>
              <svg aria-hidden="true" className={css.upright} viewBox={`0 0 ${PLUME_WIDTH} ${OVER + LONGEST + UNDER}`}>
                <g transform={`translate(${PLUME_WIDTH / 2} ${OVER + LONGEST}) rotate(-90)`}>
                  <SoldFeather fine id={`cc-up-${index}`} length={length} sato={sato} sold={sold} width={width} />
                </g>
                {rate ? (
                  <text className={css.share} textAnchor="middle" x={PLUME_WIDTH / 2} y={tenth(OVER + LONGEST - length - 10)}>
                    {rate}
                  </text>
                ) : null}
              </svg>
              <svg aria-hidden="true" className={css.lying} viewBox="-10 -14 312 28">
                <SoldFeather id={`cc-lie-${index}`} length={length} sato={sato} sold={sold} width={Math.min(26, width)} />
              </svg>
              {rate ? <strong>{rate}</strong> : null}
              <h4>{row.name}</h4>
              <p>
                <b>{egpBeside(row.value)}</b>
                <span>{row.target > 0 ? `of ${egpBeside(row.target)}` : "no target"}</span>
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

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
      <ProductSides bySide={published.bySide} months={TREND_MONTHS} />
      <h3 className={css.regions}>Region by region</h3>
      <RegionPlume rows={published.byRegion} />
      <p className={css.reading}>
        <span>A whole feather is the region&apos;s target. The colour stops where its sales did.</span>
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
    </section>
  );
}
