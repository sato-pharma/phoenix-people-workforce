import Link from "next/link";
import { adminPanelDepthClassName } from "@/components/admin/admin-design-tokens";
import { phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { filterQuery, groupTrials, phaseLabel, RECENT_DAYS, statusLabel, trialUrl, whoRunsItHere, type TrialFilters, type TrialRow } from "@/lib/clinical-trials/rules";
import type { ClinicalTrialsPage } from "@/lib/clinical-trials/service";
import { cn } from "@/lib/utils";

import { Choice, FilterBar, SearchBox } from "./filter-bar";

// The Clinical Trials board: five figures, the filters, then a table where there is room for one and cards where there
// is not (the board's own width, not the window's). Every fact once (owner, 2026-12-27: "premium polish, tidy the
// table"): where a trial runs and whose medicine it tests are the heading above its rows, one line says what is tested
// and for what, and one date is shown. The rest is one press away, at the registry.

type Props = { data: ClinicalTrialsPage; basePath: string };

const MAX_COUNTRIES = 3;
const MAX_SITES = 1;

function Figures({ data, basePath }: Props) {
  const { filters, board } = data;
  const base: Partial<TrialFilters> = { egypt: false, kind: "all", recent: "", search: "", sponsor: "all", status: "live" };
  const cells = [
    { change: base, label: "Running now", value: board.figures.live },
    { change: { ...base, egypt: true }, label: "In Egypt", value: board.figures.egypt },
    { change: { ...base, egypt: true, kind: "ingredient" as const, status: "all" as const }, label: "In Egypt, our ingredient", value: board.figures.oursInEgypt },
    { change: { ...base, recent: "new" as const, status: "all" as const }, label: `New in ${RECENT_DAYS} days`, value: board.figures.fresh },
    { change: { ...base, recent: "changed" as const, status: "all" as const }, label: `Changed in ${RECENT_DAYS} days`, value: board.figures.changed },
  ];
  return (
    <div className={cn("grid grid-cols-2 border-l border-t border-slate-200 bg-white @2xl:grid-cols-5", adminPanelDepthClassName)}>
      {cells.map((cell) => (
        <Link className="block border-b border-r border-slate-200 p-4 transition first:col-span-2 hover:bg-slate-50 @2xl:first:col-span-1" href={`${basePath}?${filterQuery(filters, cell.change)}`} key={cell.label}>
          <span className="block text-2xl font-black tabular-nums text-slate-900">{cell.value.toLocaleString("en-US")}</span>
          <span className="mt-1 block text-xs font-bold text-slate-600">{cell.label}</span>
        </Link>
      ))}
    </div>
  );
}

const STATUS_CHOICES = { all: "All", ended: "Not running now", live: "Running now" } as const;

function Filters({ data, basePath }: Props) {
  const { filters, ownOnly, watches } = data;
  return (
    <FilterBar
      basePath={basePath}
      clearHref={basePath}
      more={
        <>
          <Choice label="Status" name="status" value={filters.status}>
            {(["live", "ended", "all"] as const).map((status) => (
              <option key={status} value={status}>
                {STATUS_CHOICES[status]}
              </option>
            ))}
          </Choice>
          <Choice label="Compared with ours" name="kind" value={filters.kind}>
            <option value="all">Both kinds</option>
            <option value="ingredient">Same active ingredient</option>
            <option value="disease">Another treatment, same disease</option>
          </Choice>
          <Choice label="Where" name="egypt" value={filters.egypt ? "1" : ""}>
            <option value="">Any country</option>
            <option value="1">Egypt</option>
          </Choice>
          <Choice label="Run by" name="sponsor" value={filters.sponsor}>
            <option value="all">Anyone</option>
            <option value="company">Companies</option>
            <option value="other">Universities, hospitals and others</option>
          </Choice>
        </>
      }
      moreIsUsed={filters.status !== "live" || filters.kind !== "all" || filters.egypt || filters.sponsor !== "all"}
    >
      <Choice label="Product" name="product" value={filters.product}>
        <option value="all">{ownOnly ? "All my products" : "All products"}</option>
        {watches
          .filter((watch) => watch.active)
          .map((watch) => (
            <option key={watch.id} value={watch.id}>
              {watch.productName}
            </option>
          ))}
      </Choice>
      <SearchBox placeholder="Medicine or hospital" value={filters.search} />
      {filters.recent ? <input name="recent" type="hidden" value={filters.recent} /> : null}
    </FilterBar>
  );
}

/** What is tested and for what, then the trial's own title, which opens it at the registry. */
function Trial({ row }: { row: TrialRow }) {
  return (
    <>
      <span className="block break-words font-bold leading-5 text-slate-900">
        {row.brief}
        {row.isNew ? <span className="ml-2 text-xs font-bold text-orange-700">New</span> : null}
      </span>
      <a className="mt-1 block break-words text-xs leading-5 text-slate-600 underline decoration-slate-300 underline-offset-2 hover:decoration-orange-600" href={trialUrl(row.nctId)} rel="noreferrer" target="_blank">
        {row.title}
      </a>
    </>
  );
}

/** In Egypt the hospital and who leads it, because a Product Manager can go there; abroad the countries. */
function RunBy({ row }: { row: TrialRow }) {
  const { lead, sites } = whoRunsItHere(row);
  const [places, most] = row.inEgypt ? [sites, MAX_SITES] : [row.countries, MAX_COUNTRIES];
  const rest = places.length - most;
  return (
    <>
      <span className="block break-words leading-5 text-slate-900">{row.sponsor ?? "Not given"}</span>
      {places.length > 0 ? (
        <span className="mt-1 block break-words text-xs leading-5 text-slate-600">
          {places.slice(0, most).join(row.inEgypt ? "; " : ", ")}
          {rest > 0 ? ` and ${rest} more` : ""}
        </span>
      ) : null}
      {lead ? <span className="block break-words text-xs leading-5 text-slate-600">Led by {lead}</span> : null}
    </>
  );
}

function Status({ row }: { row: TrialRow }) {
  const small = [phaseLabel(row), row.when].filter((text) => text !== null);
  return (
    <>
      <span className="block leading-5 text-slate-900">{statusLabel(row.status)}</span>
      {row.statusChanged && row.previousStatus ? <span className="block text-xs font-bold leading-5 text-orange-700">Was {statusLabel(row.previousStatus).toLowerCase()}</span> : null}
      {small.map((text) => (
        <span className="block text-xs leading-5 text-slate-600" key={text}>
          {text}
        </span>
      ))}
      {row.hasResults ? <span className="block text-xs font-bold leading-5 text-slate-700">Results published</span> : null}
      {row.stopReason ? <span className="block break-words text-xs leading-5 text-slate-600">{row.stopReason}</span> : null}
    </>
  );
}

type RowsProps = {
  groups: { label: string; rows: TrialRow[] }[];
  /** False when one product is chosen: its name is above, so no row repeats it. */
  named: boolean;
};

function names(row: TrialRow): string {
  return row.products.map((product) => product.name).join(", ");
}

function TrialsTable({ groups, named }: RowsProps) {
  return (
    <div className={cn("hidden bg-white @4xl:block", adminPanelDepthClassName)}>
      <table className="w-full table-fixed border-collapse text-sm">
        <colgroup>
          {named ? <col className="w-[15%]" /> : null}
          <col className={named ? "w-[41%]" : "w-[52%]"} />
          <col className={named ? "w-[24%]" : "w-[27%]"} />
          <col className={named ? "w-[20%]" : "w-[21%]"} />
        </colgroup>
        <thead>
          <tr>
            {named ? <th className="px-4 py-3">Our product</th> : null}
            <th className="px-4 py-3">Trial</th>
            <th className="px-4 py-3">Run by</th>
            <th className="px-4 py-3">Status</th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.label}>
            <tr className="bg-slate-100">
              <th className="px-4 py-2 text-left text-xs font-black text-slate-700" colSpan={named ? 4 : 3} scope="rowgroup">
                {group.label}
              </th>
            </tr>
            {group.rows.map((row) => (
              <tr className="align-top" key={row.nctId}>
                {named ? <td className="break-words px-4 py-3 leading-5 text-slate-900">{names(row)}</td> : null}
                <td className="px-4 py-3">
                  <Trial row={row} />
                </td>
                <td className="px-4 py-3">
                  <RunBy row={row} />
                </td>
                <td className="px-4 py-3">
                  <Status row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function TrialsCards({ groups, named }: RowsProps) {
  return (
    <div className="space-y-6 @4xl:hidden">
      {groups.map((group) => (
        <section key={group.label}>
          <h2 className="mb-2 text-sm font-black text-slate-900">{group.label}</h2>
          <ul className={cn("border border-slate-200 bg-white text-sm", adminPanelDepthClassName)}>
            {group.rows.map((row) => (
              <li className="space-y-3 border-b border-slate-200 p-4 last:border-b-0" key={row.nctId}>
                <div>
                  {named ? <p className="mb-1 break-words text-xs font-bold text-orange-700">{names(row)}</p> : null}
                  <Trial row={row} />
                </div>
                <div>
                  <RunBy row={row} />
                </div>
                <div>
                  <Status row={row} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function TrialsBoard({ data, basePath }: Props) {
  const { board, filters } = data;
  const groups = groupTrials(board.rows);
  const named = filters.product === "all" && data.watches.filter((watch) => watch.active).length > 1;
  const noun = board.total === 1 ? "trial" : "trials";
  const what = filters.recent === "new" ? `new ${noun}` : filters.recent === "changed" ? `${noun} with a changed status` : noun;
  return (
    <div className="@container space-y-4">
      <Figures basePath={basePath} data={data} />
      {/* Keyed by the view, so a link that changes the filters also changes what the boxes show. */}
      <Filters basePath={basePath} data={data} key={filterQuery(filters, {})} />
      <p className="text-sm text-slate-600">
        <span className="font-bold text-slate-700">
          {board.total.toLocaleString("en-US")} {what}
        </span>
      </p>
      {board.rows.length === 0 ? (
        <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">
          {data.lastCheckedAt ? "No trial matches these filters." : "The trials have not been read yet. The first read is on Sunday morning."}
        </p>
      ) : (
        <>
          <TrialsTable groups={groups} named={named} />
          <TrialsCards groups={groups} named={named} />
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
