/**
 * The Suspicious report as HR and the managers read it: a table on a laptop, cards on a phone, every detail on both.
 *
 * 🔴 It lives under `components/admin`, never `components/phoenix-crm`: that folder is the rep-facing surface the blind half
 * sweeps, and a rep never opens this page. A server component with no state.
 */

import { type ReactNode } from "react";

import { AdminTableShell } from "@/components/admin/admin-design-system";
import { TryLocationsMap } from "@/components/admin/refused-try-map";
import { CrmPhotoThumb } from "@/components/phoenix-crm/photo";
import { PagedRows } from "@/components/ui/paged-rows";
import { splitMapLinks } from "@/lib/phoenix-crm/fake-location-notice";
import type { SuspiciousVisit } from "@/lib/phoenix-crm/server/suspicious-visits";

/** A detail in words, its map address as a link that says what it opens. */
export function Said({ value }: { value: string }): ReactNode {
  return splitMapLinks(value).map((part, index) =>
    part.isMap ? (
      <a className="font-semibold text-sky-700 underline" href={part.text} key={index} rel="noreferrer" target="_blank">
        Open in Google Maps
      </a>
    ) : (
      part.text
    ),
  );
}

function Attempt({ entry }: { entry: SuspiciousVisit }) {
  if (!entry.attempt) return null;
  const heavy = (entry.attemptNumber ?? 0) >= 3;
  return <span className={`inline-block border px-2 py-0.5 text-xs font-bold ${heavy ? "border-rose-300 bg-rose-50 text-rose-800" : "border-slate-300 bg-white text-slate-700"}`}>{entry.attempt}</span>;
}

function Who({ entry }: { entry: SuspiciousVisit }) {
  return (
    <>
      <p className="text-sm font-bold text-slate-900">{entry.person}</p>
      {entry.territory ? <p className="text-xs text-slate-500">{entry.territory}</p> : null}
      <div className="mt-2">
        <Attempt entry={entry} />
      </div>
    </>
  );
}

function What({ entry }: { entry: SuspiciousVisit }) {
  return (
    <>
      <p className="break-words text-left text-sm font-semibold text-slate-900" dir="auto">
        {entry.customer}
      </p>
      <p className="text-sm text-slate-700">{entry.at}</p>
      <p className="mt-2 text-xs text-slate-500">
        {entry.subject}, not saved. Told: {entry.told.join(", ")}.
      </p>
    </>
  );
}

function Details({ entry }: { entry: SuspiciousVisit }) {
  return (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-slate-700">
        <span className="font-bold text-slate-900">App: {entry.app}.</span> {entry.why}
      </p>
      {entry.details.length > 0 ? (
        <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
          {entry.details.map((detail) => (
            <div className="contents" key={detail.label}>
              <dt className="text-xs font-bold uppercase leading-6 tracking-wide text-slate-500">{detail.label}</dt>
              <dd className="break-words text-left leading-6 text-slate-800" dir="auto">
                <Said value={detail.value} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {entry.photoPath ? <CrmPhotoThumb alt={`Photo sent with it: ${entry.person}, ${entry.customer}`} caption={`${entry.person} · ${entry.customer} · ${entry.at}`} className="h-20 w-20" lazy path={entry.photoPath} /> : null}
      <Screens entry={entry} />
      <TryLocationsMap map={entry.map} savedPlace={entry.savedPlace} startOfWork={entry.subject === "Start of work"} tryPoint={entry.tryPoint} />
    </div>
  );
}

/** The picture is asked for only when it is opened, because every opening is written down (screenshot-views.ts). */
function Screens({ entry }: { entry: SuspiciousVisit }) {
  if (!entry.screens) return null;
  if (entry.screens.length === 0) return <p className="text-xs text-slate-500">No picture of the screen arrived for this attempt.</p>;
  return entry.screens.map((screen) => (
    <details className="border border-slate-200 bg-slate-50" key={screen.id}>
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-900">Screenshot of the Phoenix screen, {screen.at}</summary>
      {/* eslint-disable-next-line @next/next/no-img-element -- a private picture streamed by its own Super Admin route, never optimised or cached */}
      <img alt={`${entry.person}'s screen when this was blocked`} className="mx-auto block h-auto max-h-[40rem] w-auto max-w-full border-t border-slate-200" loading="lazy" src={`/api/admin/system-audit/screens/${screen.id}`} />
    </details>
  ));
}

export function SuspiciousVisitsView({ rows }: { rows: readonly SuspiciousVisit[] }) {
  const people = new Set(rows.map((row) => `${row.person}|${row.territory}`)).size;
  return (
    <AdminTableShell
      description={rows.length === 0 ? "No blocked visit to show." : `${rows.length} blocked, by ${people} ${people === 1 ? "person" : "people"}. Newest first. None of them was saved.`}
      title="Blocked for a fake location"
    >
      {rows.length === 0 ? null : (
        <PagedRows
          belongsTo="suspicious"
          cols={[
            { label: "Who", percent: 18 },
            { label: "What", percent: 24 },
            { label: "Every detail", percent: 58 },
          ]}
          pageSize={10}
          rows={rows.map((entry) => ({
            card: (
              <div className="space-y-3">
                <Who entry={entry} />
                <What entry={entry} />
                <div className="border-t border-slate-100 pt-3">
                  <Details entry={entry} />
                </div>
              </div>
            ),
            cells: (
              <>
                <td className="px-5 py-4">
                  <Who entry={entry} />
                </td>
                <td className="px-5 py-4">
                  <What entry={entry} />
                </td>
                <td className="px-5 py-4">
                  <Details entry={entry} />
                </td>
              </>
            ),
            key: entry.id,
          }))}
        />
      )}
    </AdminTableShell>
  );
}
