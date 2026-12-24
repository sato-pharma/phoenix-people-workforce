"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties, type PointerEvent } from "react";

import css from "@/components/admin/command-center/command-center.module.css";
import { featherPath, WINGS_VIEW_BOX, type Feather, type FeatherRow } from "@/lib/admin/seat-wings";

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

/** The small feather beside a word, so the key and the line names speak in the same shape as the wings. */
function FeatherMark({ row, state = "filled" }: { row?: FeatherRow; state?: Feather["state"] }) {
  return (
    <svg aria-hidden="true" className={css.mark} data-row={row} viewBox="-1 -7 42 14">
      <path className={css.vane} d={featherPath(40, 12)} data-state={state} />
      <path className={css.shaft} d="M2 0H37" data-state={state} />
    </svg>
  );
}

export type BesideLine = { line: string; filled: number; total: number };

const openWords = (filled: number, total: number) => (filled < total ? `${total - filled} open` : "full");

export function PhoenixOfSeats({
  beside,
  due,
  feathers,
  filled,
  lines,
  movement,
  open,
  total,
}: {
  /** Head Office: named at the top right, never a part of the bird. */
  beside: readonly BesideLine[];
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
      <div className={css.beside}>
        <p>{movement}</p>
        {beside.map((entry) => (
          <p key={entry.line}>
            <b>{entry.line}</b> {entry.filled} of {entry.total} seats filled, {openWords(entry.filled, entry.total)}
          </p>
        ))}
      </div>
      <div className={css.wings}>
        <svg
          aria-label={`The three lines as a phoenix, one feather for each of ${total} seats: ${filled} filled, ${open} open. Each line is listed below.`}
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
              <b>{openWords(entry.filled, entry.total)}</b>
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
