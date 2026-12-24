import css from "@/components/admin/command-center/command-center.module.css";
import { featherPath } from "@/lib/admin/seat-wings";

export const tenth = (value: number) => Math.round(value * 10) / 10;

/** A feather past its target grows past the 100% line, up to here; beyond it the figure says the rest. */
const FURTHEST = 1.3;

/** What was sold over its target, 1 is 100%. Null without a target: there is no 100% to measure against. */
export const rateOf = (value: number, target: number) => (target > 0 ? Math.max(0, value / target) : null);

/** How far past the 100% line the longest of these feathers reaches, so each picture leaves the room it needs. */
export const reachOf = (rates: readonly number[]) => Math.min(FURTHEST, Math.max(1, ...rates));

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
 * One feather, lying along x. 100% of the target is at `full` on every feather, whoever's it is, so two feathers can
 * be compared by eye; the colour stops at the share that was sold. `satoShare` is the part of the sales that is Sato's
 * own products, in gold at the tip end of the colour.
 */
export function SoldFeather({ fine = false, full, id, rate, satoShare, width }: { fine?: boolean; full: number; id: string; rate: number; satoShare: number; width: number }) {
  const length = tenth(full * reachOf([rate]));
  const sold = tenth(Math.min(length, full * rate));
  const gold = tenth(sold * Math.min(1, Math.max(0, satoShare)));
  const lines = fine ? barbs(length, width) : null;
  const vane = featherPath(length, width);
  return (
    <>
      <defs>
        <clipPath id={`${id}-vane`}>
          <path d={vane} />
        </clipPath>
        <clipPath id={`${id}-sold`}>
          <rect height={2 * width} width={sold + 1} x="-1" y={-width} />
        </clipPath>
      </defs>
      <path className={css.toSell} d={vane} />
      <g clipPath={`url(#${id}-vane)`}>
        {lines ? <path className={css.barbs} d={lines} /> : null}
        <g clipPath={`url(#${id}-sold)`}>
          {gold < sold ? <rect fill="url(#cc-ember)" height={2 * width} width={length} x="0" y={-width} /> : null}
          {gold > 0 ? <rect fill="url(#cc-gold)" height={2 * width} width={gold} x={tenth(sold - gold)} y={-width} /> : null}
          {lines ? <path className={css.soldBarbs} d={lines} /> : null}
        </g>
        {rate > 0 && rate !== 1 ? <path className={css.level} d={`M${rate < 1 ? sold : full} ${-width}V${width}`} /> : null}
      </g>
      <path className={css.quill} d={`M-9 0H${tenth(length * 0.95)}`} />
    </>
  );
}
