import css from "@/components/admin/command-center/command-center.module.css";

export type MonthPoint = { key: string; name: string; note?: string; target?: number; top: string; value: number };

/** The room kept over the highest month, so its dot is never cut. */
const HEADROOM = 1.06;

const round = (value: number) => Math.round(value * 100) / 100;

/** One line through the months, level at each one, so no month reads higher or lower than it was. */
function curve(points: ReadonlyArray<readonly [number, number]>) {
  return points
    .map(([x, y], index) => {
      if (index === 0) return `M${x} ${y}`;
      const [fromX, fromY] = points[index - 1];
      const middle = round((fromX + x) / 2);
      return `C${middle} ${fromY} ${middle} ${y} ${x} ${y}`;
    })
    .join("");
}

/** The months as one line over its own fade, from zero, with the target as a dashed line when there is one. */
export function MonthLine({ label, months, tone = "ember" }: { label: string; months: readonly MonthPoint[]; tone?: "ember" | "ink" | "gold" | "deep" }) {
  const top = Math.max(...months.map((month) => Math.max(month.value, month.target ?? 0)), 1) * HEADROOM;
  const y = (value: number) => round(100 - (100 * Math.max(0, value)) / top);
  const line = curve(months.map((month, index) => [index + 0.5, y(month.value)] as const));
  const targets = months.every((month) => (month.target ?? 0) > 0)
    ? curve(months.map((month, index) => [index + 0.5, y(month.target ?? 0)] as const))
    : null;
  return (
    <figure className={css.months} data-noted={months.some((month) => month.note)} data-tone={tone}>
      <figcaption>
        {label}
        {targets ? <span>target</span> : null}
      </figcaption>
      <div>
        <svg aria-hidden="true" preserveAspectRatio="none" viewBox={`0 0 ${months.length} 100`}>
          <defs>
            <linearGradient id={`cc-fade-${tone}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.34" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line}L${months.length - 0.5} 100L0.5 100Z`} fill={`url(#cc-fade-${tone})`} />
          {targets ? <path className={css.targetLine} d={targets} /> : null}
          <path className={css.valueLine} d={line} />
        </svg>
        <ol style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
          {months.map((month, index) => (
            <li data-now={index === months.length - 1} key={month.key}>
              <b>{month.top}</b>
              <span aria-hidden="true">
                <i style={{ top: `${y(month.value)}%` }} />
              </span>
              <em>{month.name}</em>
              {month.note ? <small>{month.note}</small> : null}
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
