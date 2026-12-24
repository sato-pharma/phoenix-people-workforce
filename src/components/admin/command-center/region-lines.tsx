import type { CSSProperties } from "react";

import css from "@/components/admin/command-center/command-center.module.css";
import { egpBeside, egpShort, percent } from "@/components/admin/command-center/command-center-words";
import { rateOf, reachOf, SoldFeather, tenth } from "@/components/admin/command-center/sold-feather";
import type { PublishedClosingSales } from "@/lib/ceo/published-closing-sales";

type Line = PublishedClosingSales["regionsByLine"][number];
type Region = Line["regions"][number];

/** The upright feather in pixels: 100% stands at the same height for every region of every line. */
const TALL = 172;
const WIDE = 42;
const QUILL = 11;
/** The room over the tallest feather for its percentage. */
const OVER = 24;

/** The same feather lying down on a phone. */
const LONG = 290;

const satoShare = (region: Region) => (region.value > 0 ? Math.max(0, (region.sato ?? 0) / region.value) : 0);

function RegionFeathers({ line, reach }: { line: Line; reach: number }) {
  const measured = line.regions
    .flatMap((region) => {
      const rate = rateOf(region.value, region.target);
      return rate === null ? [] : [{ ...region, rate }];
    })
    .sort((left, right) => right.rate - left.rate || right.value - left.value);
  const id = `cc-${line.name.toLowerCase().replace(/\W+/g, "-")}`;
  const ground = tenth(OVER + TALL * reach);
  return (
    <ol style={{ "--full": `${ground - TALL}px` } as CSSProperties}>
      {measured.map((region, index) => (
        <li key={region.name}>
          <svg aria-hidden="true" className={css.upright} height={ground + QUILL} viewBox={`0 0 ${WIDE + 14} ${ground + QUILL}`} width={WIDE + 14}>
            <g transform={`translate(${(WIDE + 14) / 2} ${ground}) rotate(-90)`}>
              <SoldFeather fine full={TALL} id={`${id}-up-${index}`} rate={region.rate} satoShare={satoShare(region)} width={WIDE} />
            </g>
            <text className={css.share} textAnchor="middle" x={(WIDE + 14) / 2} y={tenth(ground - TALL * reachOf([region.rate]) - 9)}>
              {percent(region.value, region.target)}
            </text>
          </svg>
          <svg aria-hidden="true" className={css.lying} viewBox={`-10 -14 ${LONG + 12} 28`}>
            <SoldFeather full={tenth(LONG / reach)} id={`${id}-lie-${index}`} rate={region.rate} satoShare={satoShare(region)} width={24} />
          </svg>
          <strong>{percent(region.value, region.target)}</strong>
          <h4>{region.name}</h4>
          <p>
            <b>{egpBeside(region.value)}</b>
            <span>of {egpBeside(region.target)}</span>
          </p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Each line with its own regions against its own targets. The lines cut the country differently, so they are never
 * added together here, and a region where the line has no target is named with its sales and given no percentage.
 */
export function RegionLines({ lines }: { lines: PublishedClosingSales["regionsByLine"] }) {
  const reach = reachOf(lines.flatMap((line) => line.regions.flatMap((region) => rateOf(region.value, region.target) ?? [])));
  return (
    <div className={css.regionLines}>
      {lines.map((line) => {
        const untargeted = line.regions.filter((region) => !(region.target > 0) && region.value !== 0);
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
              <RegionFeathers line={line} reach={reach} />
              {untargeted.length > 0 ? (
                <p className={css.untargeted}>
                  <span>Sold with no target</span>
                  {untargeted.map((region) => (
                    <span key={region.name}>
                      {region.name} <b>{egpBeside(region.value)}</b>
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}
