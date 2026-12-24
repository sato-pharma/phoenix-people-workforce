import css from "@/components/admin/command-center/command-center.module.css";
import { featherPath } from "@/lib/admin/seat-wings";

/** The longest feather, and the shortest one that still reads as a feather. */
export const LONGEST = 290;
const SHORTEST = 34;

export const tenth = (value: number) => Math.round(value * 10) / 10;

/** The size of a feather is its area, so its length goes by the square root. */
export const featherLength = (size: number, largest: number) =>
  tenth(Math.max(SHORTEST, LONGEST * Math.sqrt(Math.max(0, size) / Math.max(largest, 1))));

/** The fine lines of the vane, as an engraver cuts them. */
function barbs(length: number, width: number) {
  let path = "";
  for (let at = 0.16; at < 0.96; at += 6.5 / length) {
    const x = length * at;
    const half = width * 0.5 * Math.sin(Math.min(1, at * 1.15) * Math.PI * 0.62);
    path += `M${tenth(x)} 0L${tenth(x + half * 0.9)} ${tenth(-half * 1.02)}M${tenth(x)} 0L${tenth(x + half * 0.9)} ${tenth(half * 0.94)}`;
  }
  return path;
}

/** Red for the outsource products and gold for Sato's own, once for every feather on the page. */
export function FeatherPaint() {
  return (
    <svg aria-hidden="true" className={css.paint}>
      <linearGradient id="cc-ember" x1="0" x2="1">
        <stop offset="0" stopColor="#7d1f05" />
        <stop offset="0.45" stopColor="#c2410c" />
        <stop offset="1" stopColor="#ea6412" />
      </linearGradient>
      <linearGradient id="cc-gold" x1="0" x2="1">
        <stop offset="0" stopColor="#e8890b" />
        <stop offset="1" stopColor="#ffc24d" />
      </linearGradient>
    </svg>
  );
}

/**
 * The feather itself, lying along x: the whole of it is the target, the coloured part is what was sold. `sato` is the
 * part of the target that Sato's own products sold; it lies at the tip end of the colour, in gold.
 */
export function SoldFeather({ fine = false, id, length, sato, sold, width }: { fine?: boolean; id: string; length: number; sato: number; sold: number; width: number }) {
  const lines = fine ? barbs(length, width) : null;
  const top = tenth(length * sold);
  const gold = tenth(length * Math.min(sold, Math.max(0, sato)));
  return (
    <>
      <defs>
        <clipPath id={`${id}-vane`}>
          <path d={featherPath(length, width)} />
        </clipPath>
        <clipPath id={`${id}-sold`}>
          <rect height={2 * width} width={top + 1} x="-1" y={-width} />
        </clipPath>
      </defs>
      <path className={css.toSell} d={featherPath(length, width)} />
      <g clipPath={`url(#${id}-vane)`}>
        {lines ? <path className={css.barbs} d={lines} /> : null}
        <g clipPath={`url(#${id}-sold)`}>
          {gold < top ? <rect fill="url(#cc-ember)" height={2 * width} width={length} x="0" y={-width} /> : null}
          {gold > 0 ? <rect fill="url(#cc-gold)" height={2 * width} width={gold} x={tenth(top - gold)} y={-width} /> : null}
          {lines ? <path className={css.soldBarbs} d={lines} /> : null}
        </g>
        {sold > 0 && sold < 1 ? <path className={css.level} d={`M${top} ${-width}V${width}`} /> : null}
      </g>
      <path className={css.quill} d={`M-9 0H${tenth(length * 0.95)}`} />
    </>
  );
}

/** How much of the target was sold, 0 to 1; without a target the whole feather is coloured. */
export const soldPart = (value: number, target: number) => (target > 0 ? Math.min(1, Math.max(0, value / target)) : value > 0 ? 1 : 0);
