import { Fuel, TriangleAlert } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { Card } from "@/components/ui/card";
import { cairoDate, cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { roundedPounds, type FuelRateLine } from "@/lib/outstation/fuel-price";
import type { FuelPriceView } from "@/lib/outstation/fuel-price-watch";

/**
 * Petrol beside the per-km rate, on Outstation Policy: what petrol 92 cost when the rate was set, what it
 * costs now, and the rate that would match. Figures only; the rate is typed and saved below by hand.
 */
export function FuelPriceCard({ view }: { view: FuelPriceView | null }) {
  if (!view) {
    return (
      <AdminCallout tone="warning">
        <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <p className="font-semibold">Phoenix could not read the petrol prices just now. The rates below are not affected.</p>
      </AdminCallout>
    );
  }
  const { confirmedAt, current, lines, stale } = view;
  return (
    <Card className="border border-phx-line bg-white p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center bg-phx-accent/12 text-phx-accent-hover">
          <Fuel className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-black tracking-[-0.02em] text-phx-ink">Petrol price and the fuel rate</h2>
          <p className="mt-1 text-sm leading-6 text-phx-ink-soft">
            Petrol 92 is EGP {current.prices["92"].toFixed(2)} a litre since {cairoDate(current.effectiveOn)}. The rate per km changes only
            when it is saved below.
          </p>
        </div>
      </div>

      {lines.map((line) => (
        <RateLine key={`${line.rate}-${line.setOn}`} line={line} petrolNow={current.prices["92"]} showRoles={lines.length > 1} />
      ))}

      {stale ? (
        <div className="mt-4">
          <AdminCallout tone="warning">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="font-semibold">
              {confirmedAt
                ? `The two price pages have not agreed on a price since ${cairoDateTime12h(confirmedAt)}, so this may be out of date.`
                : "The two price pages have not confirmed this price yet."}
            </p>
          </AdminCallout>
        </div>
      ) : null}
      <p className="mt-4 text-xs leading-5 text-phx-ink-soft">
        Petrol 95 is EGP {current.prices["95"].toFixed(2)} and petrol 80 is EGP {current.prices["80"].toFixed(2)}. Read every morning from
        Masrawy and Banklive{stale ? "" : `, last on ${cairoDateTime12h(confirmedAt)}`}. The cost uses the average car fuel of the last
        three full months.
      </p>
    </Card>
  );
}

function RateLine({ line, petrolNow, showRoles }: { line: FuelRateLine; petrolNow: number; showRoles: boolean }) {
  const { matchingRate, monthlyDifference, petrolWhenSet, rate, roles, setOn } = line;
  return (
    <div className="mt-5">
      {showRoles ? <p className="mb-2 text-sm font-bold text-phx-ink">{roles.join(", ")}</p> : null}
      <dl className="grid gap-px border border-phx-line bg-phx-line sm:grid-cols-2 xl:grid-cols-4">
        <Figure label="Rate today" note={`Set on ${cairoDate(setOn)}`} value={`EGP ${rate.toFixed(2)} per km`} />
        {petrolWhenSet === null || matchingRate === null || monthlyDifference === null ? (
          <div className="bg-white p-4 text-sm leading-6 text-phx-ink-soft xl:col-span-3">
            Phoenix holds no petrol price from that day, so it cannot suggest a matching rate.
          </div>
        ) : (
          <>
            <Figure label="Petrol 92 that day" note={`Now EGP ${petrolNow.toFixed(2)}`} value={`EGP ${petrolWhenSet.toFixed(2)}`} />
            <Figure
              label="Rate matching petrol"
              note={matchingRate === rate ? "The same as today" : "Moved in step with petrol 92"}
              strong={matchingRate !== rate}
              value={`EGP ${matchingRate.toFixed(2)} per km`}
            />
            <MonthlyCost amount={monthlyDifference} />
          </>
        )}
      </dl>
    </div>
  );
}

function MonthlyCost({ amount }: { amount: number }) {
  const pounds = roundedPounds(amount);
  return (
    <Figure
      label="Cost of matching"
      note={pounds ? `About this much ${amount > 0 ? "more" : "less"} than today` : "The same as today"}
      value={pounds ? `${pounds} a month` : "No change"}
    />
  );
}

function Figure({ label, note, strong = false, value }: { label: string; note: string; strong?: boolean; value: string }) {
  return (
    <div className="bg-white p-4">
      <dt className="text-phx-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">{label}</dt>
      <dd className={`mt-2 text-lg font-black leading-6 ${strong ? "text-phx-accent-hover" : "text-phx-ink"}`}>{value}</dd>
      <dd className="mt-1 text-xs leading-5 text-phx-ink-soft">{note}</dd>
    </div>
  );
}
