import type { CSSProperties } from "react";

import css from "@/components/admin/command-center/command-center.module.css";
import { egpBeside, egpShort, percent } from "@/components/admin/command-center/command-center-words";
import { reachOf, SoldFeather, tenth } from "@/components/admin/command-center/sold-feather";
import { regionsOfLine } from "@/lib/admin/command-center-board";
import { featherPath } from "@/lib/admin/seat-wings";
import type { PublishedClosingSales } from "@/lib/ceo/published-closing-sales";

type Region = ReturnType<typeof regionsOfLine>["regions"][number];

/** The upright feather in pixels: 100% stands at the same height for every region of every line. */
const TALL = 172;
const WIDE = 42;
const QUILL = 11;
/** The room over the tallest feather for its percentage. */
const OVER = 24;

/** The same feather lying down on a phone. */
const LONG = 290;

const satoShare = (region: Region) => (region.value > 0 ? Math.max(0, (region.sato ?? 0) / region.value) : 0);

function RegionFeathers({ name, reach, regions }: { name: string; reach: number; regions: Region[] }) {
  const id = `cc-${name.toLowerCase().replace(/\W+/g, "-")}`;
  const ground = tenth(OVER + TALL * reach);
  return (
    <ol style={{ "--full": `${ground - TALL}px`, "--columns": Math.max(8, regions.length) } as CSSProperties}>
      {regions.map((region, index) => (
        <li key={region.name}>
          <svg aria-hidden="true" className={css.upright} height={ground + QUILL} viewBox={`0 0 ${WIDE + 14} ${ground + QUILL}`} width={WIDE + 14}>
            <g transform={`translate(${(WIDE + 14) / 2} ${ground}) rotate(-90)`}>
              {region.rate === null ? (
                <path className={css.noTarget} d={featherPath(TALL, WIDE)} />
              ) : (
                <SoldFeather fine full={TALL} id={`${id}-up-${index}`} rate={region.rate} satoShare={satoShare(region)} width={WIDE} />
              )}
            </g>
            {region.rate === null ? null : (
              <text className={css.share} textAnchor="middle" x={(WIDE + 14) / 2} y={tenth(ground - TALL * reachOf([region.rate]) - 9)}>
                {percent(region.value, region.target)}
              </text>
            )}
          </svg>
          <svg aria-hidden="true" className={css.lying} viewBox={`-10 -14 ${LONG + 12} 28`}>
            {region.rate === null ? (
              <path className={css.noTarget} d={featherPath(tenth(LONG / reach), 24)} />
            ) : (
              <SoldFeather full={tenth(LONG / reach)} id={`${id}-lie-${index}`} rate={region.rate} satoShare={satoShare(region)} width={24} />
            )}
          </svg>
          {region.rate === null ? null : <strong>{percent(region.value, region.target)}</strong>}
          <h4>{region.name}</h4>
          <p>
            <b>{egpBeside(region.value)}</b>
            <span>{region.rate === null ? "no target" : `of ${egpBeside(region.target)}`}</span>
          </p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Each line with its own regions against its own targets. The lines cut the country differently, so they are never
 * added together here. A region where the line has no target stands with the others, its feather left empty and dashed,
 * with its sales and no percentage; the Others bucket is no region, so it is a line of words.
 */
export function RegionLines({ lines }: { lines: PublishedClosingSales["regionsByLine"] }) {
  const shown = lines.map((line) => ({ line, ...regionsOfLine(line) }));
  const reach = reachOf(shown.flatMap(({ regions }) => regions.flatMap((region) => region.rate ?? [])));
  return (
    <div className={css.regionLines}>
      {shown.map(({ line, outside, regions }) => {
        const rate = percent(line.value, line.target);
        return (
          <section aria-label={`${line.name}, region by region`} key={line.name}>
            <header>
              <h3>{line.name}</h3>
              {rate ? <b>{rate}</b> : null}
              <p>
                EGP {egpShort(line.value)}
                {line.target > 0 ? ` of ${egpShort(line.target)}` : ", no target"}
              </p>
            </header>
            <div>
              <RegionFeathers name={line.name} reach={reach} regions={regions} />
              {outside.map((region) => (
                <p className={css.others} key={region.name}>
                  Outside these regions <b>{egpBeside(region.value)}</b>
                </p>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
