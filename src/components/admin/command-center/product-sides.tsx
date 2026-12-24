import css from "@/components/admin/command-center/command-center.module.css";
import { egpBeside, egpShort, percent } from "@/components/admin/command-center/command-center-words";
import { MonthLine } from "@/components/admin/command-center/month-line";
import { featherLength, SoldFeather, soldPart, tenth } from "@/components/admin/command-center/sold-feather";
import { monthName } from "@/lib/admin/command-center-board";
import { featherPath } from "@/lib/admin/seat-wings";
import type { ClosingSide, PublishedClosingSales } from "@/lib/ceo/published-closing-sales";

const TITLE = { outsource: "Outsource products", sato: "Sato products" } as const;

export function SideMark({ owner }: { owner: "sato" | "outsource" }) {
  return (
    <svg aria-hidden="true" className={css.mark} viewBox="-1 -7 42 14">
      <path d={featherPath(40, 12)} fill={owner === "sato" ? "url(#cc-gold)" : "url(#cc-ember)"} />
    </svg>
  );
}

function Side({ largest, months, owner, side }: { largest: number; months: number; owner: "sato" | "outsource"; side: ClosingSide }) {
  const rate = percent(side.value, side.target);
  const monthly = side.monthly.slice(-months);
  return (
    <section aria-labelledby={`cc-side-${owner}`} className={css.side}>
      <header>
        <div>
          <h3 id={`cc-side-${owner}`}>
            <SideMark owner={owner} />
            {TITLE[owner]}
          </h3>
          <b>
            <small>EGP</small> {egpShort(side.value)}
          </b>
          <p>{rate ? `${rate} of the EGP ${egpShort(side.target)} target.` : "No target is set for this month."}</p>
        </div>
        {monthly.length > 1 ? (
          <MonthLine
            label={`${monthly.length} months against target`}
            months={monthly.map((row) => ({
              key: row.period,
              name: monthName(row.period).slice(0, 3),
              target: row.target,
              top: percent(row.value, row.target) ?? egpShort(row.value),
              value: row.value,
            }))}
            tone={owner === "sato" ? "gold" : "deep"}
          />
        ) : null}
      </header>
      <ol>
        {side.products.map((product, index) => {
          const length = featherLength(Math.max(product.target, product.value), largest);
          const sold = soldPart(product.value, product.target);
          return (
            <li key={product.name}>
              <h4>{product.name}</h4>
              <p>
                <b>{egpBeside(product.value)}</b> {product.target > 0 ? `of ${egpBeside(product.target)}` : "no target"}
              </p>
              <svg aria-hidden="true" viewBox="-10 -14 312 28">
                <SoldFeather id={`cc-${owner}-${index}`} length={length} sato={owner === "sato" ? sold : 0} sold={sold} width={Math.min(26, tenth(11 + length * 0.055))} />
              </svg>
              <strong>{percent(product.value, product.target) ?? ""}</strong>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Sato's own products beside the outsource ones: the same month, the same target, each side with its own months. */
export function ProductSides({ bySide, months }: { bySide: PublishedClosingSales["bySide"]; months: number }) {
  if (bySide === undefined) return null;
  if (bySide === null) return <p className={css.unread}>The product list could not be read, so Sato and outsource products are not shown apart.</p>;
  const largest = Math.max(...bySide.flatMap((side) => side.products.map((product) => Math.max(product.target, product.value))), 1);
  const unmarked = bySide.find((side) => side.owner === null && (side.value !== 0 || side.target !== 0));
  return (
    <>
      <div className={css.sides}>
        {(["sato", "outsource"] as const).map((owner) => {
          const side = bySide.find((one) => one.owner === owner);
          return side ? <Side key={owner} largest={largest} months={months} owner={owner} side={side} /> : null;
        })}
      </div>
      {unmarked ? (
        <p className={css.unread}>
          EGP {egpShort(unmarked.value)} is on products marked neither Sato nor outsource: {unmarked.products.map((product) => product.name).join(", ")}.
        </p>
      ) : null}
    </>
  );
}
