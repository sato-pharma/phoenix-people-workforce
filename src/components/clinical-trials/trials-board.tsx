import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { filterQuery, phaseLabel, RECENT_DAYS, statusLabel, trialDateLabel, trialUrl, type TrialFilters, type TrialRow } from "@/lib/clinical-trials/rules";
import type { ClinicalTrialsPage } from "@/lib/clinical-trials/service";
import { cn } from "@/lib/utils";

// The Clinical Trials board: five figures, the filters (a plain GET form, so a view is a link that can be
// sent), then a table where there is room for one and cards where there is not. The room is the board's own
// width, not the window's: the portal's sidebar leaves a small laptop too little for six columns.

type Props = { data: ClinicalTrialsPage; basePath: string };

const MAX_COUNTRIES = 4;
const MAX_SITES = 4;

function Mark({ children, tone }: { children: ReactNode; tone: "orange" | "slate" | "dark" }) {
  return (
    <span
      className={cn(
        "inline-block border px-1.5 py-0.5 text-phx-xs font-black uppercase tracking-wide",
        tone === "orange" && "border-orange-600 bg-orange-600 text-white",
        tone === "dark" && "border-slate-900 bg-slate-900 text-white",
        tone === "slate" && "border-slate-300 bg-slate-100 text-slate-700",
      )}
    >
      {children}
    </span>
  );
}

function Figures({ data, basePath }: Props) {
  const { filters, board } = data;
  const base: Partial<TrialFilters> = { egypt: false, kind: "all", recent: "", search: "", sponsor: "all", status: "live" };
  const cells = [
    { change: base, label: "Running now", value: board.figures.live },
    { change: { ...base, egypt: true }, label: "Running in Egypt", value: board.figures.egypt },
    { change: { ...base, egypt: true, kind: "ingredient" as const, status: "all" as const }, label: "In Egypt with our ingredient", value: board.figures.oursInEgypt },
    { change: { ...base, recent: "new" as const, status: "all" as const }, label: `New in the last ${RECENT_DAYS} days`, value: board.figures.fresh },
    { change: { ...base, recent: "changed" as const, status: "all" as const }, label: `Status changed in the last ${RECENT_DAYS} days`, value: board.figures.changed },
  ];
  return (
    <div className="grid grid-cols-2 border-l border-t border-slate-200 bg-white @2xl:grid-cols-5">
      {cells.map((cell) => (
        <Link className="block border-b border-r border-slate-200 p-4 transition first:col-span-2 hover:bg-slate-50 @2xl:first:col-span-1" href={`${basePath}?${filterQuery(filters, cell.change)}`} key={cell.label}>
          <span className="block text-2xl font-black tabular-nums text-slate-900">{cell.value.toLocaleString("en-US")}</span>
          <span className="mt-1 block text-xs font-bold text-slate-600">{cell.label}</span>
        </Link>
      ))}
    </div>
  );
}

function Filters({ data, basePath }: Props) {
  const { filters, watches, hasOwnProducts } = data;
  return (
    <form action={basePath} className="grid grid-cols-1 gap-3 border border-slate-200 bg-white p-4 @lg:grid-cols-3 @4xl:grid-cols-6" method="get">
      <label className="block">
        <span className={phxLabelClassName}>Product</span>
        <select className={phxSelectClassName} defaultValue={filters.product} name="product">
          {hasOwnProducts ? <option value="mine">My products</option> : null}
          <option value="all">All products</option>
          {watches
            .filter((watch) => watch.active)
            .map((watch) => (
              <option key={watch.id} value={watch.id}>
                {watch.productName}
              </option>
            ))}
        </select>
      </label>
      <label className="block">
        <span className={phxLabelClassName}>Compared with ours</span>
        <select className={phxSelectClassName} defaultValue={filters.kind} name="kind">
          <option value="all">Both kinds</option>
          <option value="ingredient">Same active ingredient</option>
          <option value="disease">Another treatment, same disease</option>
        </select>
      </label>
      <label className="block">
        <span className={phxLabelClassName}>Status</span>
        <select className={phxSelectClassName} defaultValue={filters.status} name="status">
          <option value="live">Running now</option>
          <option value="ended">Not running now</option>
          <option value="all">All</option>
        </select>
      </label>
      <label className="block">
        <span className={phxLabelClassName}>Run by</span>
        <select className={phxSelectClassName} defaultValue={filters.sponsor} name="sponsor">
          <option value="all">Anyone</option>
          <option value="company">Companies</option>
          <option value="other">Universities, hospitals and others</option>
        </select>
      </label>
      <label className="block">
        <span className={phxLabelClassName}>Where</span>
        <select className={phxSelectClassName} defaultValue={filters.egypt ? "1" : ""} name="egypt">
          <option value="">Any country</option>
          <option value="1">Egypt</option>
        </select>
      </label>
      <label className="block">
        <span className={phxLabelClassName}>Search</span>
        <input className={phxFieldClassName} defaultValue={filters.search} maxLength={80} name="q" placeholder="Drug, company or hospital" type="search" />
      </label>
      {filters.recent ? <input name="recent" type="hidden" value={filters.recent} /> : null}
      <div className="flex flex-wrap gap-2 @lg:col-span-3 @4xl:col-span-6">
        <button className={phxButtonPrimaryClassName} type="submit">
          Show
        </button>
        <Link className={phxButtonGhostClassName} href={basePath}>
          Clear
        </Link>
      </div>
    </form>
  );
}

function Countries({ row }: { row: TrialRow }) {
  if (row.countries.length === 0) return <>Not given</>;
  const ordered = row.inEgypt ? ["Egypt", ...row.countries.filter((country) => country !== "Egypt")] : row.countries;
  const rest = ordered.length - MAX_COUNTRIES;
  return (
    <>
      {ordered.slice(0, MAX_COUNTRIES).map((country, index) => (
        <span className={country === "Egypt" ? "font-black text-slate-900" : undefined} key={country}>
          {index > 0 ? ", " : ""}
          {country}
        </span>
      ))}
      {rest > 0 ? ` and ${rest} more` : ""}
    </>
  );
}

function StatusCell({ row }: { row: TrialRow }) {
  return (
    <>
      <span className="block font-bold text-slate-900">{statusLabel(row.status)}</span>
      {row.statusChanged && row.previousStatus ? <span className="mt-0.5 block text-xs font-bold text-orange-700">Was: {statusLabel(row.previousStatus)}</span> : null}
      {row.stopReason ? <span className="mt-0.5 block break-words text-xs text-slate-600">{row.stopReason}</span> : null}
      {row.hasResults ? <span className="mt-0.5 block text-xs font-bold text-slate-700">Results published{row.resultsPosted ? ` ${trialDateLabel(row.resultsPosted)}` : ""}</span> : null}
    </>
  );
}

function TrialTitle({ row }: { row: TrialRow }) {
  return (
    <>
      <span className="mb-1 flex flex-wrap gap-1 empty:hidden">
        {row.isNew ? <Mark tone="orange">New</Mark> : null}
        {row.inEgypt ? <Mark tone="dark">Egypt</Mark> : null}
      </span>
      <a className="break-words font-black text-slate-900 underline underline-offset-2" href={trialUrl(row.nctId)} rel="noreferrer" target="_blank">
        {row.title}
      </a>
      <span className="mt-0.5 block text-xs text-slate-500">{phaseLabel(row)}</span>
    </>
  );
}

function Products({ row }: { row: TrialRow }) {
  return (
    <>
      {row.products.map((product) => (
        <span className="mb-1 block" key={product.name}>
          <span className="block break-words font-bold text-slate-900">{product.name}</span>
          <span className="block text-xs text-slate-600">{product.kind === "ingredient" ? "Same ingredient" : "Same disease"}</span>
        </span>
      ))}
    </>
  );
}

/** Who runs it here: a Product Manager can visit the hospital, and knows who to ask for. */
function InEgypt({ row }: { row: TrialRow }) {
  const rest = row.egyptSites.length - MAX_SITES;
  return (
    <>
      {row.egyptSites.length > 0 ? (
        <span className="block break-words">
          <span className="font-black text-slate-900">Hospitals in Egypt: </span>
          {row.egyptSites.slice(0, MAX_SITES).join("; ")}
          {rest > 0 ? ` and ${rest} more` : ""}
        </span>
      ) : null}
      {row.leadResearcher ? (
        <span className="block break-words">
          <span className="font-black text-slate-900">Led by: </span>
          {[row.leadResearcher, row.leadAffiliation].filter(Boolean).join(", ")}
        </span>
      ) : null}
    </>
  );
}

const namesEgypt = (row: TrialRow) => row.inEgypt && (row.egyptSites.length > 0 || row.leadResearcher !== null);

function tested(row: TrialRow): string {
  return row.interventions.length > 0 ? row.interventions.join(", ") : "Not given";
}

function TrialsTable({ rows }: { rows: TrialRow[] }) {
  return (
    <div className="hidden border border-slate-200 bg-white @4xl:block">
      <table className="w-full table-fixed border-collapse text-sm">
        <colgroup>
          <col className="w-[12%]" />
          <col className="w-[25%]" />
          <col className="w-[18%]" />
          <col className="w-[14%]" />
          <col className="w-[14%]" />
          <col className="w-[17%]" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-300 text-left text-phx-xs font-black uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2">Our product</th>
            <th className="px-3 py-2">Trial</th>
            <th className="px-3 py-2">Treatments tested</th>
            <th className="px-3 py-2">Run by · Where</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Dates</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Fragment key={row.nctId}>
              <tr className="border-t border-slate-200 align-top first:border-t-0">
                <td className="px-3 py-3">
                  <Products row={row} />
                </td>
                <td className="px-3 py-3">
                  <TrialTitle row={row} />
                </td>
                <td className="break-words px-3 py-3 text-slate-700">{tested(row)}</td>
                <td className="break-words px-3 py-3">
                  <span className="block font-bold text-slate-900">{row.sponsor ?? "Not given"}</span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    <Countries row={row} />
                  </span>
                </td>
                <td className="px-3 py-3">
                  <StatusCell row={row} />
                </td>
                <td className="px-3 py-3 text-xs text-slate-600">
                  <span className="block">{row.dates.start}</span>
                  <span className="block">{row.dates.end}</span>
                  <span className="block">Updated {trialDateLabel(row.lastUpdatePosted)}</span>
                </td>
              </tr>
              {namesEgypt(row) ? (
                <tr>
                  <td />
                  <td className="px-3 pb-3 text-xs text-slate-700" colSpan={5}>
                    <InEgypt row={row} />
                  </td>
                </tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TrialsCards({ rows }: { rows: TrialRow[] }) {
  return (
    <ul className="space-y-2 @4xl:hidden">
      {rows.map((row) => (
        <li className="space-y-2 border border-slate-200 bg-white p-3 text-sm" key={row.nctId}>
          <div>
            <TrialTitle row={row} />
          </div>
          {row.products.map((product) => (
            <p className="break-words text-xs text-slate-700" key={product.name}>
              <span className="font-black text-slate-900">For {product.name}: </span>
              {product.kind === "ingredient" ? "same active ingredient" : "another treatment for the same disease"}
            </p>
          ))}
          <p className="break-words text-xs text-slate-700">
            <span className="font-black text-slate-900">Tests: </span>
            {tested(row)}
          </p>
          <p className="break-words text-xs text-slate-700">
            <span className="font-black text-slate-900">{row.sponsor ?? "Sponsor not given"}</span> · <Countries row={row} />
          </p>
          {namesEgypt(row) ? (
            <p className="text-xs text-slate-700">
              <InEgypt row={row} />
            </p>
          ) : null}
          <div className="border-t border-slate-200 pt-2">
            <StatusCell row={row} />
            <p className="mt-1 text-xs text-slate-600">
              {row.dates.start} · {row.dates.end} · Updated {trialDateLabel(row.lastUpdatePosted)}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function TrialsBoard({ data, basePath }: Props) {
  const { board, filters } = data;
  const recent = filters.recent === "new" ? "new " : filters.recent === "changed" ? "with a changed status" : "";
  return (
    <div className="@container space-y-4">
      <Figures basePath={basePath} data={data} />
      {/* Keyed by the view, so a link that changes the filters also changes what the boxes show. */}
      <Filters basePath={basePath} data={data} key={filterQuery(filters, {})} />
      <p className="text-sm text-slate-600">
        <span className="font-bold text-slate-700">
          {filters.recent === "changed" ? `${board.total} ${board.total === 1 ? "trial" : "trials"} ${recent}` : `${board.total} ${recent}${board.total === 1 ? "trial" : "trials"}`}
        </span>
        {board.total > 1 ? ". Trials in Egypt come first, starting with our own ingredients, then the latest updates." : null}
      </p>
      {board.rows.length === 0 ? (
        <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">
          {data.lastCheckedAt ? "No trial matches these filters." : "The trials have not been read yet. The first read is on Sunday morning."}
        </p>
      ) : (
        <>
          <TrialsTable rows={board.rows} />
          <TrialsCards rows={board.rows} />
        </>
      )}
      {board.pages > 1 ? (
        <nav aria-label="Pages of trials" className="flex flex-wrap items-center gap-3">
          {board.page > 1 ? (
            <Link className={phxButtonGhostClassName} href={`${basePath}?${filterQuery(filters, { page: board.page - 1 })}`}>
              Previous
            </Link>
          ) : null}
          <span className="text-sm font-bold text-slate-700">
            Page {board.page} of {board.pages}
          </span>
          {board.page < board.pages ? (
            <Link className={phxButtonGhostClassName} href={`${basePath}?${filterQuery(filters, { page: board.page + 1 })}`}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
