/**
 * What stood before Phoenix refused a fake location, for the Super Admin alone: one line a person, and that person's visits when
 * his line is opened. A server component with no state; the open person is in the address.
 */

import Link from "next/link";

import { AdminTableShell } from "@/components/admin/admin-design-system";
import { PagedRows } from "@/components/ui/paged-rows";
import type { SuspiciousHistory, SuspiciousHistoryPerson, SuspiciousHistoryVisit } from "@/lib/phoenix-crm/server/suspicious-history";
import { SUSPICIOUS_VISITS_PATHS } from "@/lib/phoenix-crm/suspicious-paths";

const VISITS_ID = "history-visits";

function Who({ entry }: { entry: SuspiciousHistoryPerson }) {
  return (
    <>
      <p className="text-sm font-bold text-slate-900">{entry.person}</p>
      {entry.territory ? <p className="text-xs text-slate-500">{entry.territory}</p> : null}
    </>
  );
}

function Counts({ entry }: { entry: SuspiciousHistoryPerson }) {
  return (
    <>
      <p className="text-sm font-semibold text-slate-900">
        AM {entry.am} · PM {entry.pm} · Pharmacies {entry.pharmacies}
      </p>
      <p className="text-xs text-slate-500">{entry.first === entry.last ? entry.first : `${entry.first} to ${entry.last}`}</p>
    </>
  );
}

function Why({ entry }: { entry: SuspiciousHistoryPerson }) {
  return (
    <>
      {entry.reasons.map((reason) => (
        <p className="text-sm leading-6 text-slate-700" key={reason}>
          {reason}.
        </p>
      ))}
      <Link className="mt-1 inline-block text-sm font-semibold text-sky-700 underline" href={`${SUSPICIOUS_VISITS_PATHS.admin}?person=${encodeURIComponent(entry.key)}#${VISITS_ID}`}>
        Show the visits
      </Link>
    </>
  );
}

function VisitWhat({ visit }: { visit: SuspiciousHistoryVisit }) {
  return (
    <>
      <p className="break-words text-left text-sm font-semibold text-slate-900" dir="auto">
        {visit.customer}
      </p>
      <p className="text-xs text-slate-500">{visit.list}</p>
    </>
  );
}

function VisitWhy({ visit }: { visit: SuspiciousHistoryVisit }) {
  return (
    <>
      <p className="text-sm leading-6 text-slate-700">{visit.reason}.</p>
      <p className="text-xs text-slate-500">
        {visit.error ? `Claimed error ${visit.error}. ` : null}
        {visit.map ? (
          <a className="font-semibold text-sky-700 underline" href={visit.map} rel="noreferrer" target="_blank">
            Open in Google Maps
          </a>
        ) : null}
      </p>
    </>
  );
}

export function SuspiciousHistoryView({ history }: { history: SuspiciousHistory }) {
  if (history.people.length === 0) return null;
  return (
    <>
      <AdminTableShell
        description="Visits that were saved with a fake location and that you ruled out of the KPIs. Only you see this part. Managers see attempts from 26 December 2026 onwards."
        title="Before Phoenix refused them"
      >
        <PagedRows
          belongsTo="suspicious-history"
          cols={[
            { label: "Who", percent: 26 },
            { label: "Visits", percent: 30 },
            { label: "Why", percent: 44 },
          ]}
          pageSize={20}
          rows={history.people.map((entry) => ({
            card: (
              <div className="space-y-2">
                <Who entry={entry} />
                <Counts entry={entry} />
                <Why entry={entry} />
              </div>
            ),
            cells: (
              <>
                <td className="px-5 py-4">
                  <Who entry={entry} />
                </td>
                <td className="px-5 py-4">
                  <Counts entry={entry} />
                </td>
                <td className="px-5 py-4">
                  <Why entry={entry} />
                </td>
              </>
            ),
            key: entry.key,
          }))}
        />
      </AdminTableShell>
      {history.open ? (
        <div className="scroll-mt-28" id={VISITS_ID}>
          <AdminTableShell description="Newest first. The position is the one the phone claimed, not where the rep was." title={`${history.open.person.person}: every visit ruled out`}>
            <PagedRows
              belongsTo={`suspicious-history-${history.open.person.key}`}
              cols={[
                { label: "Customer", percent: 36 },
                { label: "When", percent: 22 },
                { label: "Why", percent: 42 },
              ]}
              pageSize={20}
              rows={history.open.visits.map((visit) => ({
                card: (
                  <div className="space-y-2">
                    <VisitWhat visit={visit} />
                    <p className="text-sm text-slate-700">{visit.at}</p>
                    <VisitWhy visit={visit} />
                  </div>
                ),
                cells: (
                  <>
                    <td className="px-5 py-3">
                      <VisitWhat visit={visit} />
                    </td>
                    <td className="px-5 py-3 text-sm text-slate-700">{visit.at}</td>
                    <td className="px-5 py-3">
                      <VisitWhy visit={visit} />
                    </td>
                  </>
                ),
                key: visit.id,
              }))}
            />
          </AdminTableShell>
        </div>
      ) : null}
    </>
  );
}
