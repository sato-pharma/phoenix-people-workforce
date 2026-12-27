import Link from "next/link";
import type { ReactNode } from "react";

import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";

// One row of what people really choose, and the rest under "More filters". A plain GET form, so a view is a link that
// can be sent. Clinical Trials and Market Watch share it.

export function Choice({ children, label, name, value }: { children: ReactNode; label: string; name: string; value: string | number }) {
  return (
    <label className="block min-w-0">
      <span className={phxLabelClassName}>{label}</span>
      <select className={phxSelectClassName} defaultValue={value} name={name}>
        {children}
      </select>
    </label>
  );
}

export function SearchBox({ placeholder, value }: { placeholder: string; value: string }) {
  return (
    <label className="block min-w-0">
      <span className={phxLabelClassName}>Search</span>
      <input className={phxFieldClassName} defaultValue={value} maxLength={80} name="q" placeholder={placeholder} type="search" />
    </label>
  );
}

export function FilterBar({ basePath, children, clearHref, more, moreIsUsed }: { basePath: string; children: ReactNode; clearHref: string; more: ReactNode; moreIsUsed: boolean }) {
  return (
    <form action={basePath} className="border border-slate-200 bg-white p-4" method="get">
      <div className="grid grid-cols-1 items-end gap-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        {children}
        <div className="flex flex-wrap gap-2">
          <button className={phxButtonPrimaryClassName} type="submit">
            Show
          </button>
          <Link className={phxButtonGhostClassName} href={clearHref}>
            Clear
          </Link>
        </div>
      </div>
      <details className="mt-4" open={moreIsUsed}>
        <summary className="w-fit cursor-pointer text-xs font-bold text-slate-600 hover:text-slate-900">More filters</summary>
        <div className="mt-3 grid grid-cols-1 gap-4 @lg:grid-cols-2">{more}</div>
      </details>
    </form>
  );
}
