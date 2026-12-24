"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties, type PointerEvent } from "react";

import css from "@/components/admin/command-center/command-center.module.css";
import { WINGS_VIEW_BOX, type Feather, type FeatherRow } from "@/lib/admin/seat-wings";

/** One line under the wings: its name in its row's colour, its seats, and the closed month against target. */
export type WingLine = {
  line: string;
  row: FeatherRow;
  filled: number;
  total: number;
  /** Sold as a share of the target, 0 to 100 and over. Null for a line outside the closing or with no target. */
  rate: number | null;
  /** What the share is of, or why there is none. */
  target: string;
  /** "EGP 12.7M of 15.5M". Null when there is nothing to divide. */
  sales: string | null;
};

const round = (value: number) => Math.round(value * 10) / 10;

/** A feather lying along x from its quill, `length` long and `width` across, a little fuller below the shaft. */
function featherPath(length: number, width: number) {
  const x = (part: number) => round(length * part);
  const y = (part: number) => round(width * part);
  return `M0 0C${x(0.22)} ${y(-0.34)} ${x(0.62)} ${y(-0.56)} ${x(0.86)} ${y(-0.42)}C${x(0.97)} ${y(-0.34)} ${length} ${y(-0.1)} ${length} 0C${x(0.99)} ${y(0.3)} ${x(0.8)} ${y(0.5)} ${x(0.6)} ${y(0.48)}C${x(0.36)} ${y(0.44)} ${x(0.14)} ${y(0.2)} 0 0Z`;
}

/** The small feather beside a word, so the key and the line names speak in the same shape as the wings. */
function FeatherMark({ row, state = "filled" }: { row?: FeatherRow; state?: Feather["state"] }) {
  return (
    <svg aria-hidden="true" className={css.mark} data-row={row} viewBox="-1 -7 42 14">
      <path className={css.vane} d={featherPath(40, 12)} data-state={state} />
      <path className={css.shaft} d="M2 0H37" data-state={state} />
    </svg>
  );
}

export function PhoenixOfSeats({
  due,
  feathers,
  filled,
  lines,
  movement,
  open,
  total,
}: {
  due: number;
  feathers: readonly Feather[];
  filled: number;
  lines: readonly WingLine[];
  movement: string | null;
  open: number;
  total: number;
}) {
  const router = useRouter();
  const [seat, setSeat] = useState<number | null>(null);
  const [line, setLine] = useState<WingLine | null>(null);
  const shown = seat === null ? null : feathers[seat];
  const row = line?.row ?? null;

  const seatAt = (event: PointerEvent<SVGSVGElement>) => {
    const at = (event.target as Element).closest("[data-seat]")?.getAttribute("data-seat");
    return at ? Number(at) : null;
  };

  return (
    <section aria-labelledby="cc-seats" className={css.phoenix}>
      <div className={css.wings}>
        <svg
          aria-label={`The company as a phoenix, one feather for each of ${total} seats: ${filled} filled, ${open} open. Each line is listed below.`}
          className={css.bird}
          data-row={row ?? undefined}
          data-seat={seat ?? undefined}
          onPointerDown={(event) => setSeat(seatAt(event))}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") setSeat(null);
          }}
          onPointerMove={(event) => {
            const at = seatAt(event);
            if (at !== seat) setSeat(at);
          }}
          onPointerUp={(event) => {
            // A finger reads the name first and follows the link under it; a mouse has already read it.
            const at = seatAt(event);
            if (event.pointerType === "mouse" && event.button === 0 && at !== null) router.push(feathers[at].href);
          }}
          role="img"
          viewBox={WINGS_VIEW_BOX}
        >
          {feathers.map((feather, index) => (
            <g
              data-off={row !== null && row !== feather.row ? "" : undefined}
              data-on={index === seat ? "" : undefined}
              data-row={feather.row}
              data-seat={index}
              key={index}
              transform={`translate(${feather.x} ${feather.y}) scale(${feather.side} 1) rotate(${feather.angle})`}
            >
              <g className={css.feather} style={{ "--rank": feather.rank } as CSSProperties}>
                <path className={css.vane} d={featherPath(feather.length, feather.width)} data-state={feather.state} />
                <path className={css.shaft} d={`M${round(feather.length * 0.06)} 0H${round(feather.length * 0.93)}`} data-state={feather.state} />
              </g>
            </g>
          ))}
        </svg>
        <div className={css.heart}>
          {shown ? (
            <Link className={css.person} href={shown.href}>
              <b>{shown.who}</b>
              <span>{shown.what}</span>
              {shown.state === "due" ? <em>Probation decision due</em> : null}
            </Link>
          ) : null}
          <h2 data-hidden={shown ? "" : undefined} id="cc-seats">
            <b>{line ? line.filled : filled}</b>
            <span>{line ? `of ${line.total} seats filled in ${line.line}` : `of ${total} seats filled`}</span>
          </h2>
        </div>
        <ul className={css.key}>
          {due > 0 ? (
            <li>
              <FeatherMark state="due" />
              {due} probation {due === 1 ? "decision" : "decisions"} due
            </li>
          ) : null}
          <li>
            <FeatherMark state="open" />
            {open === 0 ? "No open seat" : `${open} open ${open === 1 ? "seat" : "seats"}`}
          </li>
        </ul>
        {movement ? <p className={css.movement}>{movement}</p> : null}
      </div>
      <ul className={css.lines} data-count={lines.length}>
        {lines.map((entry) => (
          <li key={entry.line} onPointerEnter={() => setLine(entry)} onPointerLeave={() => setLine(null)}>
            <h3>
              <FeatherMark row={entry.row} />
              {entry.line}
            </h3>
            <p>
              {entry.filled} of {entry.total} seats filled
              <b>{entry.filled < entry.total ? `${entry.total - entry.filled} open` : "full"}</b>
            </p>
            {entry.rate !== null ? (
              <div aria-hidden="true" className={css.meter}>
                <i style={{ width: `${Math.min(100, Math.max(0, entry.rate))}%` }} />
              </div>
            ) : null}
            <p>
              {entry.rate !== null ? <strong>{entry.rate}%</strong> : null}
              {entry.target}
            </p>
            {entry.sales ? <p className={css.sum}>{entry.sales}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
