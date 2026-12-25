"use client";

import * as React from "react";

import { AdminTableShell } from "@/components/admin/admin-design-system";
import { FieldLabel, phxSelectClassName } from "@/components/ui/form-kit";
import { LoadingLine } from "@/components/ui/loading-line";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { readFailureMessage } from "@/lib/http/connection-words";
import type { CareKind, NearbyCare } from "@/lib/medical-insurance/nearest-care";
import { cn } from "@/lib/utils";
import type { MedicalInsuranceView } from "@/lib/medical-insurance/view";

import { cellClassName, headerClassName, textLinkClassName } from "./medical-insurance-parts";

type Answer = { confirmed?: boolean; message?: string; places?: NearbyCare[]; status?: "no_home" | "not_covered" | "ok" };

/** Kept here and not read from `nearest-care.ts`, whose list of 885 places would ride into the page with it. */
function distanceWords(km: number): string {
  if (km < 1) return `${Math.max(100, Math.round(km * 10) * 100)} m`;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/**
 * THE HOSPITALS AND CLINICS NEAREST TO AN EMPLOYEE'S HOME, for the moment someone rings from an emergency.
 *
 * Off the open map, and it says so: a hospital listed here is not thereby one Libano-Suisse pays for, and one that is
 * missing may exist. The home is never sent to the screen, only the distances from it.
 */
export function MedicalInsuranceNearestCareTab({ view }: { view: MedicalInsuranceView }) {
  const people = React.useMemo(
    () => view.members.filter((member) => member.open && member.memberType === "employee" && member.hrId).sort((a, b) => a.name.localeCompare(b.name, "en")),
    [view.members],
  );
  const [hrId, setHrId] = React.useState("");
  const [kind, setKind] = React.useState<CareKind>("hospital");
  const [answer, setAnswer] = React.useState<Answer | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const turn = React.useRef(0);

  async function look(nextHrId: string, nextKind: CareKind) {
    setHrId(nextHrId);
    setKind(nextKind);
    setAnswer(null);
    setError(null);
    turn.current += 1;
    const mine = turn.current;
    if (!nextHrId) {
      setBusy(false);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/medical-insurance/nearest-care?employee=${encodeURIComponent(nextHrId)}&kind=${nextKind}`, { cache: "no-store" });
      const body = (await response.json().catch(() => null)) as Answer | null;
      if (!response.ok || !body?.status) throw new Error(body?.message ?? "The nearest places could not be read. Try again.");
      if (mine === turn.current) setAnswer(body);
    } catch (caught) {
      if (mine === turn.current) setError(readFailureMessage(caught, "The nearest places could not be read. Try again."));
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }

  const places = answer?.places ?? [];
  const person = people.find((row) => row.hrId === hrId);

  return (
    <AdminTableShell
      description="Pick a covered employee to see the hospitals or clinics nearest to their home, with directions. Distances are in a straight line, so the drive is longer."
      title="Nearest hospitals"
    >
      <div className="space-y-4 p-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <div>
            <FieldLabel>Employee</FieldLabel>
            <SearchableSelect
              className={phxSelectClassName}
              onChange={(event) => void look(event.target.value, kind)}
              placeholder="Type a name"
              value={hrId}
            >
              <option value="">Pick an employee</option>
              {people.map((row) => (
                <option key={row.id} value={row.hrId ?? ""}>
                  {row.name}
                </option>
              ))}
            </SearchableSelect>
          </div>
          <div className="flex border border-phx-line" role="group">
            {(["hospital", "clinic"] as const).map((choice) => (
              <button
                aria-pressed={kind === choice}
                className={cn("h-10 flex-1 px-4 text-sm font-bold md:flex-none", kind === choice ? "bg-phx-ink text-white" : "bg-white text-phx-ink-soft hover:text-phx-ink")}
                key={choice}
                onClick={() => void look(hrId, choice)}
                type="button"
              >
                {choice === "hospital" ? "Hospitals" : "Clinics"}
              </button>
            ))}
          </div>
        </div>

        <p className="border border-phx-line bg-phx-accent-soft px-3 py-2 text-phx-xs font-semibold text-phx-ink">
          These come from the free open map, not from {view.policy.insurer}&apos;s network. Check that the insurer covers the place before a planned visit, and remember that a hospital can be missing here.
        </p>

        {busy ? <LoadingLine>Finding the nearest places</LoadingLine> : null}
        {error ? <p className="text-sm font-bold text-phx-warn">{error}</p> : null}
        {answer?.status === "no_home" ? (
          <p className="text-sm font-semibold text-phx-ink-soft">No home we can place is on record for {person?.name}. Add their home address on Employee Master and look again.</p>
        ) : null}
        {answer?.status === "not_covered" ? <p className="text-sm font-semibold text-phx-ink-soft">This person is not on the policy.</p> : null}

        {answer?.status === "ok" && places.length === 0 ? (
          <p className="text-sm font-semibold text-phx-ink-soft">The open map has no {kind === "hospital" ? "hospital" : "clinic"} within 40 km of this home. That is a gap in the map, not proof there is none.</p>
        ) : null}
        {answer?.status === "ok" && places.length > 0 ? (
          <>
            {answer.confirmed ? null : (
              <p className="text-phx-xs font-semibold text-phx-ink-soft">The home was placed from an imported address nobody has checked, so take the distances as a guide.</p>
            )}
            <div className="hidden md:block">
              <table className="w-full table-fixed border-collapse">
                <colgroup>
                  <col />
                  <col style={{ width: "8rem" }} />
                  <col style={{ width: "10rem" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className={headerClassName}>{kind === "hospital" ? "Hospital" : "Clinic"}</th>
                    <th className={cn(headerClassName, "text-right")}>From home</th>
                    <th className={headerClassName}>Map</th>
                  </tr>
                </thead>
                <tbody>
                  {places.map((place) => (
                    <tr key={place.mapUrl}>
                      <td className={cellClassName}>
                        <span className="block break-words text-left text-sm font-black text-phx-ink" dir="auto">{place.name}</span>
                        {place.emergency ? <span className="block text-phx-xs font-semibold text-phx-ink-soft">Emergency department</span> : null}
                      </td>
                      <td className={cn(cellClassName, "text-right text-sm font-black tabular-nums text-phx-ink")}>{distanceWords(place.distanceKm)}</td>
                      <td className={cellClassName}>
                        <a className={textLinkClassName} href={place.mapUrl} rel="noreferrer" target="_blank">Open in Google Maps</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-2 md:hidden">
              {places.map((place) => (
                <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border border-phx-line p-3" key={place.mapUrl}>
                  <span className="min-w-0">
                    <span className="block break-words text-left text-sm font-black text-phx-ink" dir="auto">{place.name}</span>
                    {place.emergency ? <span className="block text-phx-xs font-semibold text-phx-ink-soft">Emergency department</span> : null}
                    <a className={cn(textLinkClassName, "mt-1")} href={place.mapUrl} rel="noreferrer" target="_blank">Open in Google Maps</a>
                  </span>
                  <span className="text-right text-sm font-black tabular-nums text-phx-ink">{distanceWords(place.distanceKm)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        <p className="text-phx-xs font-semibold text-phx-ink-soft">Hospitals and clinics © OpenStreetMap contributors, by way of Healthsites.io, under the Open Database License.</p>
      </div>
    </AdminTableShell>
  );
}
