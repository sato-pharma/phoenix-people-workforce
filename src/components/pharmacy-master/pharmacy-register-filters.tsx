"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { phxButtonPrimaryClassName, phxCheckInputClassName, phxFieldClassName, phxFormPanelClassName, phxLabelTextClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { registerHref, type RegisterQuery, type RegisterTerritories, type TerritoryChoice } from "@/lib/pharmacy-register/register-view";
import { cn } from "@/lib/utils";

/** Region, area, brick and one search box. Every choice is in the page's address, so a view can be opened again or sent. */
export function PharmacyRegisterFilters({ query, territories, withSearch }: { query: RegisterQuery; territories: RegisterTerritories; withSearch: boolean }) {
  const router = useRouter();
  const [search, setSearch] = useState(query.search);
  const [pending, startTransition] = useTransition();
  const go = (change: Partial<RegisterQuery>) => startTransition(() => router.push(registerHref(query, change)));
  const areas = territories.areas.filter((area) => !query.region || area.parent === query.region);
  const inScope = new Set(areas.map((area) => area.code));
  const bricks = territories.bricks.filter((brick) => (query.area ? brick.parent === query.area : inScope.has(brick.parent)));

  return (
    <form
      aria-busy={pending}
      className={cn(phxFormPanelClassName, "grid grid-cols-1 items-end gap-3 p-3 sm:grid-cols-2", withSearch ? "lg:grid-cols-5" : "lg:grid-cols-3")}
      onSubmit={(event) => {
        event.preventDefault();
        go({ search: search.trim() });
      }}
    >
      <Territory label="Region" value={query.region} choices={territories.regions} everything="All regions" onPick={(region) => go({ region })} />
      <Territory label="Area" value={query.area} choices={areas} everything="All areas" onPick={(area) => go({ area })} />
      <Territory label="Brick" value={query.brick} choices={bricks} everything="All bricks" onPick={(brick) => go({ brick })} />
      {withSearch ? (
        <div className="flex min-w-0 items-end gap-2 sm:col-span-2">
          <label className="min-w-0 flex-1">
            <span className={phxLabelTextClassName}>Pharmacy name, distributor code or Sato code</span>
            <input className={cn(phxFieldClassName, "mt-1.5")} dir="auto" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <button className={phxButtonPrimaryClassName} disabled={pending} type="submit">
            <Search aria-hidden className="h-4 w-4" />
            Search
          </button>
        </div>
      ) : null}
      {withSearch ? (
        <label className="flex min-h-10 items-center gap-2 text-phx-xs font-bold text-phx-ink-2 sm:col-span-2 lg:col-span-5">
          <input checked={query.twoBricks} className={phxCheckInputClassName} type="checkbox" onChange={(event) => go({ twoBricks: event.target.checked })} />
          Only pharmacies the distributors file under different bricks
        </label>
      ) : null}
    </form>
  );
}

function Territory({ label, value, choices, everything, onPick }: { label: string; value: string; choices: TerritoryChoice[]; everything: string; onPick: (code: string) => void }) {
  return (
    <label className="min-w-0">
      <span className={phxLabelTextClassName}>{label}</span>
      <SearchableSelect aria-label={label} className={cn(phxSelectClassName, "mt-1.5")} maxResults={700} value={value} wrapValue onValueChange={onPick}>
        <option value="">{everything}</option>
        {choices.map((choice) => (
          <option key={choice.code} value={choice.code}>
            {choice.name}
          </option>
        ))}
      </SearchableSelect>
    </label>
  );
}
