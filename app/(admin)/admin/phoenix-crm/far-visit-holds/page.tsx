import Link from "next/link";
import { redirect } from "next/navigation";
import { MapPinned, Users, XCircle } from "lucide-react";

import { AdminCallout, AdminPageHero, AdminStatCard, AdminTableShell } from "@/components/admin/admin-design-system";
import { PlaceRecheckActions } from "@/components/admin/place-recheck-actions";
import { TryLocationsMap } from "@/components/admin/refused-try-map";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import {
  DEFAULT_HOLD_SORT,
  FAR_VISIT_HOLDS_PATH,
  farVisitHoldFilterOptions,
  filterFarVisitHolds,
  holdFilterNarrows,
  HOLD_BASIS_LABELS,
  HOLD_DISTANCE_LABELS,
  HOLD_SORT_LABELS,
  parseFarVisitHoldFilter,
  type FarVisitHoldFilter,
} from "@/lib/phoenix-crm/far-visit-hold-filter-rules";
import { RECHECK_LOOKBACK_DAYS, STUCK_LOOKBACK_DAYS } from "@/lib/phoenix-crm/far-visit-safeguards";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import {
  canDecideFarVisitHolds,
  FAR_VISIT_HOLDS_DECIDED_DAYS,
  loadFarVisitHolds,
  type FarVisitHoldRow,
} from "@/lib/phoenix-crm/server/far-visit-safeguards";
import { loadPlacesToRecheck, PLACES_TO_RECHECK_SHOWN, type PlaceToRecheckRow } from "@/lib/phoenix-crm/server/places-to-recheck";

export const dynamic = "force-dynamic";

/**
 * Far visits held — a rep's visit submitted away from the customer's saved place and KEPT AS A REFUSED ATTEMPT,
 * after five far refusals from one tight spot on one customer (owner, 2026-11-10: "how to avoid these issues so
 * they never happen again?", answer C). Five refusals from one spot can mean the customer's saved PLACE is
 * wrong — PD-0005 was refused 51 times at Dr. Dalia Shaker's door because her place was saved 8.3 km away
 * from an indoor Wi-Fi guess.
 *
 * 🔴 THIS PAGE DECIDES NOTHING (owner, 9 Dec 2026: "it is by default refused because it is not meeting the
 * requirement. But you will also keep the same screen and the same map to know who failed trying to submit our
 * visits … No option to approve … The screen is only showing me their trials"). From 10 Nov to 9 Dec 2026 a visit
 * waited here for the SFE, who could approve it into the counts. Now every row is refused as it is saved; there
 * is no Approve, no Refuse and no door that changes a row. Never bring one back.
 *
 * Since 2026-11-11 (owner: "Build all six fixes") the tries are read SEVEN days back, a visit logged before
 * the customer had a place and found past the line of it is held here too, and the page ends with the places
 * worth a second look — two readings that disagree, refusals from one spot, visits never inside the line —
 * so a wrong place is seen before it has refused anybody five times.
 *
 * The Super Admin and the SFE Manager only (`canDecideFarVisitHolds`, asked here and in the service; the name
 * is from the days they decided). No row here counts, bar one approved before 9 Dec 2026. The map is the
 * refused-readings board's own: where the rep stood beside the customer's saved place. A wrong place is moved
 * under Places to re-check, which changes the place and no visit.
 *
 * Since 23 Nov 2026 (owner: "make me advanced filters top") a GET form above the held visits narrows and
 * orders them — why held, rep, territory, visit days, distance, a name search — through
 * `far-visit-hold-filter-rules.ts`. It reads nothing new; the cards still count every attempt.
 */
function cairo(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function cairoDay(value: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${value}T12:00:00Z`));
}

function distanceWords(entry: FarVisitHoldRow): string {
  if (entry.distanceMeters === null) return `Past the ${entry.farMeters} m line from the saved place.`;
  const away = entry.distanceMeters < 1000 ? `${entry.distanceMeters} m` : `${(entry.distanceMeters / 1000).toFixed(1)} km`;
  return `${away} from the saved place; a visit is refused past ${entry.farMeters} m.`;
}

/**
 * What became of the attempt. Read-only: nothing on this page changes a row (owner, 9 Dec 2026). A row left
 * waiting from before that day reads as refused too, because it counts in nothing and nobody can approve it.
 */
function Outcome({ entry }: { entry: FarVisitHoldRow }) {
  const verb = entry.status === "approved" ? "Approved before 9 Dec 2026. It counts." : "Refused. It does not count.";
  return (
    <span className="text-sm text-slate-700">
      <span className="font-semibold text-slate-900">{verb}</span>
      {entry.decidedBy || entry.decidedAt ? (
        <span className="block text-xs text-slate-500">
          {[entry.decidedBy, entry.decidedAt ? cairo(entry.decidedAt) : null].filter(Boolean).join(" · ")}
        </span>
      ) : null}
    </span>
  );
}

function What({ entry }: { entry: FarVisitHoldRow }) {
  return (
    <>
      <p className="text-sm leading-6 text-slate-700">
        {entry.basis === "before_place"
          ? "Logged before this customer had a place. Measured against the place the customer was then validated at, it is past the line, so it does not count. "
          : `Refused ${entry.tries} ${entry.tries === 1 ? "time" : "times"} from the same spot in the ${STUCK_LOOKBACK_DAYS} days up to this visit, then this visit was kept as a refused attempt. `}
        {distanceWords(entry)}
      </p>
      <div className="mt-3">
        <TryLocationsMap map={entry.map} savedPlace={entry.place} tryPoint={entry.spot} />
      </div>
    </>
  );
}

function Recheck({ entry }: { entry: PlaceToRecheckRow }) {
  return (
    <>
      {entry.sentences.map((sentence, index) => (
        <p className="text-sm leading-6 text-slate-700" key={`${index}-${sentence}`}>
          {sentence}
        </p>
      ))}
      {entry.map ? (
        <div className="mt-3">
          <TryLocationsMap map={entry.map} savedPlace={entry.place} tryPoint={entry.candidate} />
        </div>
      ) : null}
    </>
  );
}

function entries<K extends string>(labels: Record<K, string>): Array<[K, string]> {
  return Object.entries(labels) as Array<[K, string]>;
}

function Choice({ name, label, value, any, options }: { name: string; label: string; value: string | null; any: string; options: ReadonlyArray<readonly [string, string] | string> }) {
  return (
    <label className="min-w-0">
      <span className={phxLabelClassName}>{label}</span>
      <select name={name} defaultValue={value ?? ""} className={phxSelectClassName}>
        <option value="">{any}</option>
        {options.map((option) => {
          const [optionValue, optionLabel] = typeof option === "string" ? [option, option] : option;
          return (
            <option key={optionValue} value={optionValue}>
              {optionLabel}
            </option>
          );
        })}
      </select>
    </label>
  );
}

function HoldFilters({ filter, reps, territories }: { filter: FarVisitHoldFilter; reps: string[]; territories: string[] }) {
  return (
    <form action={FAR_VISIT_HOLDS_PATH} method="get" className="grid grid-cols-1 gap-3 border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="min-w-0 sm:col-span-2">
        <span className={phxLabelClassName}>Find a name</span>
        <input type="search" name="q" defaultValue={filter.q ?? ""} placeholder="Rep, customer or territory" className={phxFieldClassName} />
      </label>
      <Choice name="basis" label="Why held" value={filter.basis} any="Every reason" options={entries(HOLD_BASIS_LABELS)} />
      <Choice name="rep" label="Rep" value={filter.rep} any="Every rep" options={reps} />
      <Choice name="territory" label="Territory" value={filter.territory} any="Every territory" options={territories} />
      <label className="min-w-0">
        <span className={phxLabelClassName}>Visit from</span>
        <input type="date" name="from" defaultValue={filter.from ?? ""} className={phxFieldClassName} />
      </label>
      <label className="min-w-0">
        <span className={phxLabelClassName}>Visit to</span>
        <input type="date" name="to" defaultValue={filter.to ?? ""} className={phxFieldClassName} />
      </label>
      <Choice name="distance" label="Distance from the saved place" value={filter.distance} any="Any distance" options={entries(HOLD_DISTANCE_LABELS)} />
      <label className="min-w-0">
        <span className={phxLabelClassName}>Order</span>
        <select name="sort" defaultValue={filter.sort} className={phxSelectClassName}>
          {entries(HOLD_SORT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="flex min-w-0 flex-wrap items-end gap-2 sm:col-span-2">
        <button type="submit" className={phxButtonPrimaryClassName}>
          Show
        </button>
        {holdFilterNarrows(filter) || filter.sort !== DEFAULT_HOLD_SORT ? (
          <Link href={FAR_VISIT_HOLDS_PATH} className={phxButtonGhostClassName}>
            Clear
          </Link>
        ) : null}
      </div>
    </form>
  );
}

export default async function PhoenixCrmFarVisitHoldsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await resolveAccessContextFromPage();
  // Gate one before the organogram: a per-account module lock on Phoenix CRM closes this page as well,
  // which `canDecideFarVisitHolds` alone — a role test — would not.
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canDecideFarVisitHolds(viewer)) redirect("/admin");

  const [holds, recheck, params] = await Promise.all([loadFarVisitHolds(viewer), loadPlacesToRecheck(viewer), searchParams]);
  // An attempt is every row that does not count: refused by rule, or left waiting from before 9 Dec 2026.
  const attempts = holds.filter((entry) => entry.status !== "approved");
  const repsWhoTried = new Set(attempts.map((entry) => entry.repName)).size;
  // The cards above count every attempt; the filter narrows only the rows drawn below them.
  const filter = parseFarVisitHoldFilter(params);
  const options = farVisitHoldFilterOptions(holds);
  const shown = filterFarVisitHolds(holds, filter);
  const narrowed = holdFilterNarrows(filter);

  return (
    <div className="space-y-5">
      <AdminPageHero
        eyebrow="CRM"
        title="Far visits held"
        description={`A visit submitted away from the customer's saved place does not meet the requirement, so it is refused and does not count. Nothing on this page is approved. It shows who tried: after five refusals within ${STUCK_LOOKBACK_DAYS} days from the same spot at one customer, the rep's next visit from that spot is kept here, and so is a visit logged before the customer had a place and found past the line of it. Each map shows where the rep stood beside the saved place. If a saved place is wrong, move it under Places to re-check. An attempt stays on the page for ${FAR_VISIT_HOLDS_DECIDED_DAYS} days.`}
        icon={<MapPinned className="h-3.5 w-3.5" />}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <AdminStatCard icon={<XCircle className="h-5 w-5" />} label="Refused attempts" value={attempts.length} description={`In the last ${FAR_VISIT_HOLDS_DECIDED_DAYS} days. None of them counts`} tone="rose" size="compact" />
        <AdminStatCard icon={<Users className="h-5 w-5" />} label="Reps who tried" value={repsWhoTried} description={`In the last ${FAR_VISIT_HOLDS_DECIDED_DAYS} days`} tone="orange" size="compact" />
        <AdminStatCard icon={<MapPinned className="h-5 w-5" />} label="Places to re-check" value={recheck.total} description={`From the last ${RECHECK_LOOKBACK_DAYS} days' readings`} tone="blue" size="compact" />
      </div>

      {holds.length === 0 ? (
        <AdminCallout tone="success">
          <span>No far visit was kept in the last {FAR_VISIT_HOLDS_DECIDED_DAYS} days.</span>
        </AdminCallout>
      ) : null}

      {holds.length > 0 ? <HoldFilters filter={filter} reps={options.reps} territories={options.territories} /> : null}

      {holds.length > 0 && shown.length === 0 ? (
        <AdminCallout tone="neutral">
          <span>
            No attempt matches this choice.{" "}
            <Link href={FAR_VISIT_HOLDS_PATH} className="font-semibold text-slate-900 underline underline-offset-2">
              Show every attempt
            </Link>
          </span>
        </AdminCallout>
      ) : null}

      {shown.length > 0 ? (
        <AdminTableShell
          action={
            recheck.total > 0 ? (
              <a className={phxButtonGhostClassName} href="#places-to-recheck">
                Go to places to re-check
              </a>
            ) : undefined
          }
          title={narrowed ? `Far visits kept · ${shown.length} of ${holds.length}` : `Far visits kept · ${holds.length}`}
          description={`${HOLD_SORT_LABELS[filter.sort]}. Each row's map shows where the rep stood beside the customer's saved place. Nothing here is decided.`}
        >
          {/* Desktop: the full table. `table-fixed` with a colgroup, never a min-width in a scroller. */}
          <div className="hidden lg:block">
            <table className="w-full table-fixed border-collapse">
              <colgroup>
                <col className="w-[20%]" />
                <col className="w-[52%]" />
                <col className="w-[28%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">Rep and customer</th>
                  <th className="px-5 py-3">What happened</th>
                  <th className="px-5 py-3">Outcome</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((entry) => (
                  <tr key={entry.visitId} className="border-b border-slate-100 align-top even:bg-slate-50/60">
                    <td className="px-5 py-4 text-sm">
                      <div className="font-semibold text-slate-900">{entry.repName}</div>
                      <div className="text-slate-700">{entry.customerName}</div>
                      <div className="text-xs text-slate-500">{entry.territory}</div>
                      <div className="mt-1 text-xs text-slate-500">
                        Visit of {cairoDay(entry.visitDate)} · held {cairo(entry.heldAt)}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <What entry={entry} />
                    </td>
                    <td className="px-5 py-4">
                      <Outcome entry={entry} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile: the same visits as cards. */}
          <div className="space-y-3 px-5 py-4 lg:hidden sm:px-6">
            {shown.map((entry) => (
              <div key={entry.visitId} className="border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="text-sm font-bold text-slate-900">{entry.repName}</span>
                  <span className="text-xs text-slate-500">held {cairo(entry.heldAt)}</span>
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  {entry.customerName} · {entry.territory}
                </p>
                <div className="mt-3">
                  <What entry={entry} />
                </div>
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <Outcome entry={entry} />
                </div>
              </div>
            ))}
          </div>
        </AdminTableShell>
      ) : null}

      {recheck.total === 0 ? (
        <AdminCallout tone="success">
          <span>No place needs a second look. No saved place holds two readings that disagree, and none was refused or missed again and again in the last {RECHECK_LOOKBACK_DAYS} days.</span>
        </AdminCallout>
      ) : (
        <div className="scroll-mt-28" id="places-to-recheck">
          <AdminTableShell
            title={`Places to re-check (${recheck.total})`}
            description={`A saved place whose own readings disagree, or that reps were refused at from one spot, or that was visited and never once inside its line, in the last ${RECHECK_LOOKBACK_DAYS} days. Nothing here is held or changed. Marker 1 is where the readings say the place may belong.${recheck.total > recheck.rows.length ? ` The first ${PLACES_TO_RECHECK_SHOWN} are shown, most refused first.` : ""}`}
          >
            <div className="hidden lg:block">
              <table className="w-full table-fixed border-collapse">
                <colgroup>
                  <col className="w-[20%]" />
                  <col className="w-[52%]" />
                  <col className="w-[28%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-5 py-3">What the readings show</th>
                    <th className="px-5 py-3">Move</th>
                  </tr>
                </thead>
                <tbody>
                  {recheck.rows.map((entry) => (
                    <tr key={entry.placeId} className="border-b border-slate-100 align-top even:bg-slate-50/60">
                      <td className="px-5 py-4 text-sm">
                        <div className="font-semibold text-slate-900">{entry.customerName}</div>
                        <div className="text-slate-700">{entry.repName ?? "No rep on this territory"}</div>
                        <div className="text-xs text-slate-500">{entry.territory}</div>
                      </td>
                      <td className="px-5 py-4">
                        <Recheck entry={entry} />
                      </td>
                      <td className="px-5 py-4">
                        <PlaceRecheckActions placeId={entry.placeId} seatId={entry.seatId} spot={entry.candidate} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 px-5 py-4 lg:hidden sm:px-6">
              {recheck.rows.map((entry) => (
                <div key={entry.placeId} className="border border-slate-200 bg-white p-4">
                  <p className="text-sm font-bold text-slate-900">{entry.customerName}</p>
                  <p className="mt-1 text-sm text-slate-700">
                    {entry.repName ?? "No rep on this territory"} · {entry.territory}
                  </p>
                  <div className="mt-3">
                    <Recheck entry={entry} />
                  </div>
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <PlaceRecheckActions placeId={entry.placeId} seatId={entry.seatId} spot={entry.candidate} />
                  </div>
                </div>
              ))}
            </div>
          </AdminTableShell>
        </div>
      )}
    </div>
  );
}
