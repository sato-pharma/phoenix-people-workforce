"use client";

/**
 * Phoenix CRM — the filters over the Potential summary (owner, 27 Dec 2026: "me, based on my filter"): a line, a region
 * with its manager, a rep. They stand over every step, the choice lives in the address, and the table, its links and the
 * Excel file all follow it (`rangeView`). One with a single thing to choose is not drawn: a district manager has the reps.
 */

import { SmallLabel } from "@/components/phoenix-crm/potential-parts";
import { CrmChoice, CrmField, CrmPanel, CrmSelect } from "@/components/phoenix-crm/ui";
import type { PotentialRangesPage, RangeAsked, RangePick, RangeProduct, RangeRow } from "@/lib/phoenix-crm/potential-ranges-rules";

const EVERY = "";

export function RangeFilters({ onPick, page, pick, product }: { onPick: (asked: RangeAsked) => void; /** Everything in the reader's reach, never the narrowed page. */ page: PotentialRangesPage; pick: RangePick; product: RangeProduct | null }) {
  const lines = [...new Set(page.products.map((entry) => entry.lineName))];
  const several = pick.line === null && lines.length > 1;
  const worked = page.rows.filter((row) => row.repName !== null && (pick.line === null || row.lineName === pick.line));
  const teams = [...new Map(worked.map((row) => [row.teamId, row])).values()].sort((left, right) => left.teamName.localeCompare(right.teamName) || left.lineName.localeCompare(right.lineName));
  const reps = worked.filter((row) => pick.team === null || row.teamId === pick.team).sort((left, right) => (left.repName ?? "").localeCompare(right.repName ?? ""));
  if (lines.length <= 1 && teams.length <= 1 && worked.length <= 1) return null;

  const family = product?.family ?? null;
  const teamText = (team: RangeRow) => [team.teamName, several ? team.lineName : null, team.teamManager ?? "Seat vacant"].filter(Boolean).join(" · ");
  const repText = (rep: RangeRow) => [rep.repName, rep.areaName, several ? rep.lineName : null].filter(Boolean).join(" · ");
  const team = teams.find((entry) => entry.teamId === pick.team);
  const rep = reps.find((entry) => entry.seatId === pick.rep);
  return (
    <CrmPanel>
      <div className="grid min-w-0 gap-4 px-4 py-4 sm:px-5 lg:grid-cols-2">
        {lines.length > 1 ? (
          <div className="grid min-w-0 content-start gap-1.5 lg:col-span-2">
            <SmallLabel>Line</SmallLabel>
            <CrmChoice
              columns={4}
              label="Line"
              onChange={(line) => onPick({ product: line === product?.lineName ? family : null, line: line === EVERY ? null : line, team: null, rep: null })}
              options={[{ value: EVERY, label: "Every line" }, ...lines.map((name) => ({ value: name, label: name }))]}
              value={pick.line ?? EVERY}
            />
          </div>
        ) : null}
        {teams.length > 1 ? (
          <CrmField htmlFor="potential-summary-region" label="Region and manager">
            <CrmSelect id="potential-summary-region" onChange={(event) => onPick({ product: family, line: pick.line, team: event.target.value || null, rep: null })} value={pick.team ?? EVERY} wrapped={team ? teamText(team) : "Every region"}>
              <option value={EVERY}>Every region</option>
              {teams.map((entry) => (
                <option key={entry.teamId} value={entry.teamId}>
                  {teamText(entry)}
                </option>
              ))}
            </CrmSelect>
          </CrmField>
        ) : null}
        {worked.length > 1 ? (
          <CrmField htmlFor="potential-summary-rep" label="Medical rep">
            <CrmSelect id="potential-summary-rep" onChange={(event) => onPick({ product: family, line: pick.line, team: pick.team, rep: event.target.value || null })} value={pick.rep ?? EVERY} wrapped={rep ? repText(rep) : "Every rep"}>
              <option value={EVERY}>Every rep</option>
              {reps.map((entry) => (
                <option key={entry.seatId} value={entry.seatId}>
                  {repText(entry)}
                </option>
              ))}
            </CrmSelect>
          </CrmField>
        ) : null}
      </div>
    </CrmPanel>
  );
}
