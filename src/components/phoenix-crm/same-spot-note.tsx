"use client";

/**
 * Phoenix CRM — "Is it one of these?": the question a rep is asked when the hospital he is adding stands
 * where one he already has stands (owner, 23 Dec 2026, same-spot-rules.ts). It names the hospital and
 * leaves the answer to him. Never how near, never a reading (golden rule #1), and never a refusal.
 */

import { customerMetaText } from "@/components/phoenix-crm/labels";
import { CrmButton, CrmNote } from "@/components/phoenix-crm/ui";
import type { PhoenixCrmGrade, PhoenixCrmListType } from "@/lib/phoenix-crm/types";

export type SameSpotMatch = {
  customerId: string;
  name: string;
  listType: PhoenixCrmListType;
  grade: PhoenixCrmGrade | null;
  speciality: string | null;
  customerType?: string | null;
};

export function SameSpotNote({
  matches,
  onDifferent,
  onGoBack,
  saving,
}: {
  matches: ReadonlyArray<SameSpotMatch>;
  onDifferent: () => void;
  onGoBack: () => void;
  saving: boolean;
}) {
  return (
    <CrmNote className="mb-3" title={matches.length === 1 ? "Is it this one?" : "Is it one of these?"} tone="warn">
      <p>You already have {matches.length === 1 ? "this customer" : "these customers"} at the same place:</p>
      <ul className="mt-2 grid gap-2">
        {matches.map((match) => (
          <li className="min-w-0 border border-amber-200 bg-white px-3 py-2.5 text-slate-700" key={match.customerId}>
            <span className="block break-words font-black text-slate-950">
              <bdi>{match.name}</bdi>
            </span>
            <span className="block break-words text-xs font-semibold text-slate-500">{customerMetaText(match)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2">If it is the same one, go back: there is no need to add it again.</p>
      <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
        <CrmButton busy={saving} onClick={onDifferent}>
          No, save as a new one
        </CrmButton>
        <CrmButton disabled={saving} onClick={onGoBack}>
          Go back
        </CrmButton>
      </div>
    </CrmNote>
  );
}
