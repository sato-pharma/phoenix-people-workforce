/**
 * The patterns, below the blocked tries on HR's Suspicious page: what several saves of one person say together. A table on a
 * laptop, cards on a phone.
 *
 * 🔴 Under `components/admin` for the reason `suspicious-visits-view.tsx` gives, and never on a manager's copy.
 */

import { AdminTableShell } from "@/components/admin/admin-design-system";
import { Said } from "@/components/admin/suspicious-visits-view";
import { PagedRows } from "@/components/ui/paged-rows";
import type { LocationPatternRow } from "@/lib/phoenix-crm/server/location-patterns";

function Who({ row }: { row: LocationPatternRow }) {
  return (
    <>
      <p className="text-sm font-bold text-slate-900">{row.person}</p>
      {row.territory ? <p className="text-xs text-slate-500">{row.territory}</p> : null}
    </>
  );
}

function What({ row }: { row: LocationPatternRow }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold text-slate-900">{row.title}</p>
      <p className="text-sm leading-6 text-slate-700">{row.said}</p>
      <p className="text-xs leading-5 text-slate-500">{row.seen}</p>
    </div>
  );
}

function Examples({ row }: { row: LocationPatternRow }) {
  if (row.examples.length === 0) return <p className="text-sm text-slate-500">The count is the evidence.</p>;
  return (
    <ul className="space-y-2">
      {row.examples.map((example) => (
        <li className="break-words text-left text-sm leading-6 text-slate-700" dir="auto" key={example}>
          <Said value={example} />
        </li>
      ))}
    </ul>
  );
}

export function LocationPatternsView({ rows }: { rows: readonly LocationPatternRow[] }) {
  const people = new Set(rows.map((row) => `${row.person}|${row.territory}`)).size;
  return (
    <AdminTableShell
      description={
        rows.length === 0
          ? "Nothing found. Phoenix looks after every visit and every start of work."
          : `${rows.length} found, for ${people} ${people === 1 ? "person" : "people"}. Something to ask about, not a verdict: nothing is refused for it, and nobody but you sees it.`
      }
      title="Several visits read together"
    >
      {rows.length === 0 ? null : (
        <PagedRows
          belongsTo="location-patterns"
          cols={[
            { label: "Who", percent: 18 },
            { label: "What was seen", percent: 42 },
            { label: "The latest", percent: 40 },
          ]}
          pageSize={10}
          rows={rows.map((row) => ({
            card: (
              <div className="space-y-3">
                <Who row={row} />
                <What row={row} />
                <div className="border-t border-slate-100 pt-3">
                  <Examples row={row} />
                </div>
              </div>
            ),
            cells: (
              <>
                <td className="px-5 py-4">
                  <Who row={row} />
                </td>
                <td className="px-5 py-4">
                  <What row={row} />
                </td>
                <td className="px-5 py-4">
                  <Examples row={row} />
                </td>
              </>
            ),
            key: row.id,
          }))}
        />
      )}
    </AdminTableShell>
  );
}
