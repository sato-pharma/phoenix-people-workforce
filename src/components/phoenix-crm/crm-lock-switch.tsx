"use client";

/**
 * Settings: who opens Phoenix CRM with the phone's own fingerprint or face (owner, 26 Dec 2026: "A switch only you see in
 * Phoenix CRM Settings: off, chosen reps or everyone").
 *
 * A choice changes nothing by itself: the button under it says exactly who will be asked, and that press is his word. The
 * server asks the same rule again (`crmLockSwitchProblem`).
 */

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";

import { countText, plural } from "@/components/phoenix-crm/format";
import { CrmBlock, CrmButton, CrmCheck, CrmChoice, CrmPill, CrmSearchField } from "@/components/phoenix-crm/ui";
import { crmLockAsks, crmLockSwitchProblem, type CrmLockMode, type CrmLockSettings, type CrmLockSwitchView } from "@/lib/phoenix-crm/lock-rules";
import { foldedWordsMatch } from "@/lib/phoenix-crm/name-fold";
import { SUSPICIOUS_VISITS_PATHS } from "@/lib/phoenix-crm/suspicious-paths";

/** What he has picked and not saved yet. */
export type CrmLockDraft = { mode: CrmLockMode; named: readonly string[] };

const REPS_SHOWN = 12;

export function crmLockDraftOf(view: CrmLockSwitchView): CrmLockDraft {
  return { mode: view.mode, named: view.reps.filter((rep) => rep.named).map((rep) => rep.hrId) };
}

/** Is there anything to save? The ticks count only while "chosen reps" is the choice. */
export function crmLockChanged(view: CrmLockSwitchView, draft: CrmLockDraft | null): boolean {
  if (!draft) return false;
  if (draft.mode !== view.mode) return true;
  const saved = crmLockDraftOf(view).named;
  return draft.mode === "named" && (saved.length !== draft.named.length || saved.some((hrId) => !draft.named.includes(hrId)));
}

export function crmLockSavedText(view: CrmLockSwitchView): { title: string; message: string } {
  const asked = crmLockAsks(settingsOf(view, crmLockDraftOf(view)), view.reps).length;
  return view.mode === "off"
    ? { title: "The fingerprint is off", message: "Phoenix CRM opens for everybody with the usual sign-in." }
    : { title: `The fingerprint is on for ${plural(asked, "rep", "reps")}`, message: "Each of them is asked the next time they open Phoenix CRM. Nobody was sent a message." };
}

function settingsOf(view: CrmLockSwitchView, draft: CrmLockDraft): CrmLockSettings {
  return { ...draft, exempt: view.reps.filter((rep) => rep.letIn).map((rep) => rep.hrId) };
}

export function CrmLockSwitch({
  busy,
  draft,
  locked,
  notice,
  onChange,
  onSave,
  view,
}: {
  busy: boolean;
  draft: CrmLockDraft | null;
  /** Another save is running. */
  locked: boolean;
  notice: ReactNode;
  /** Null puts the saved choice back. */
  onChange: (next: CrmLockDraft | null) => void;
  onSave: (next: CrmLockDraft) => void;
  view: CrmLockSwitchView;
}) {
  const searchId = useId();
  const [search, setSearch] = useState("");
  const [allShown, setAllShown] = useState(false);

  const now = crmLockAsks(settingsOf(view, crmLockDraftOf(view)), view.reps).length;
  const picked = draft ?? crmLockDraftOf(view);
  const next = settingsOf(view, picked);
  const asked = crmLockAsks(next, view.reps);
  const changed = crmLockChanged(view, draft);
  const problem = crmLockSwitchProblem(next, view.reps);
  const letIn = view.reps.filter((rep) => rep.letIn);
  const found = view.reps.filter((rep) => foldedWordsMatch(search, [rep.name, rep.territory]));
  const shown = allShown || search.trim() ? found : found.slice(0, REPS_SHOWN);

  const tick = (hrId: string, on: boolean) => {
    if (!locked) onChange({ ...picked, named: on ? [...picked.named, hrId] : picked.named.filter((entry) => entry !== hrId) });
  };

  return (
    <CrmBlock
      actions={<CrmPill tone={now > 0 ? "good" : "neutral"}>{view.mode === "off" ? "Off now" : `On now for ${plural(now, "rep", "reps")}`}</CrmPill>}
      title="Fingerprint or face"
    >
      {notice}
      <p className="break-words text-sm font-medium leading-6 text-slate-500">
        A rep opens Phoenix CRM with the phone&apos;s own fingerprint or face, once every 3 hours. Managers are not asked. Only you see this switch.
      </p>
      <CrmChoice
        className="mt-3 grid-cols-1"
        columns={3}
        label="Who opens Phoenix CRM with a fingerprint or face"
        onChange={(mode) => (locked ? undefined : onChange({ ...picked, mode }))}
        options={[
          { value: "off", label: "Off", note: "The usual sign-in alone", disabled: locked },
          { value: "named", label: "Chosen reps", note: "Only the reps you tick", disabled: locked },
          { value: "everyone", label: "Everyone", note: `All ${plural(view.reps.length, "rep", "reps")} who hold a territory`, disabled: locked },
        ]}
        value={picked.mode}
      />

      {picked.mode === "named" ? (
        <div className="mt-4 grid min-w-0 gap-3">
          <div className="min-w-0 md:max-w-md">
            <CrmSearchField id={searchId} label="Find a rep" onChange={setSearch} placeholder="Name, area or line" value={search} />
          </div>
          {shown.length === 0 ? <p className="text-sm font-semibold text-slate-500">No rep matches this search.</p> : null}
          <ul className="grid min-w-0 gap-x-5 gap-y-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((rep) => (
              <li className="min-w-0" key={rep.hrId}>
                <CrmCheck checked={picked.named.includes(rep.hrId)} disabled={locked} onChange={(on) => tick(rep.hrId, on)}>
                  {rep.name}
                  <span className="block text-xs font-semibold leading-5 text-slate-500">
                    {rep.territory}
                    {rep.letIn ? " · let in without it" : ""}
                  </span>
                </CrmCheck>
              </li>
            ))}
          </ul>
          {shown.length < found.length ? (
            <div>
              <CrmButton onClick={() => setAllShown(true)} size="sm">
                Show all {countText(found.length)} reps
              </CrmButton>
            </div>
          ) : null}
          {asked.length > 0 ? (
            <p aria-live="polite" className="break-words text-sm font-semibold leading-6 text-slate-700">
              {plural(asked.length, "rep", "reps")} chosen: {asked.map((rep) => rep.name).join(", ")}
            </p>
          ) : null}
        </div>
      ) : null}

      {picked.mode !== "off" && letIn.length > 0 ? (
        <p className="mt-3 break-words text-sm font-medium leading-6 text-slate-500">
          Let in without it: {letIn.map((rep) => rep.name).join(", ")}. You change that on{" "}
          <Link className="font-bold text-orange-700 underline underline-offset-2" href={SUSPICIOUS_VISITS_PATHS.admin}>
            Suspicious
          </Link>
          .
        </p>
      ) : null}

      {changed ? (
        <div className="mt-4 grid min-w-0 gap-3 border-t border-slate-100 pt-4">
          <p className={problem ? "break-words text-sm font-bold leading-6 text-rose-700" : "break-words text-sm font-semibold leading-6 text-slate-700"}>
            {problem ??
              (picked.mode === "off"
                ? "Phoenix CRM will open for everybody with the usual sign-in, within 30 seconds."
                : `${plural(asked.length, "rep", "reps")} will be asked the next time they open Phoenix CRM. It starts within 30 seconds, and nobody is sent a message.`)}
          </p>
          <div className="flex min-w-0 flex-wrap gap-2">
            <CrmButton busy={busy} disabled={locked || problem !== null} onClick={() => onSave(picked)} variant="primary">
              {picked.mode === "off" ? "Turn it off" : `Turn it on for ${picked.mode === "everyone" ? "everyone" : plural(asked.length, "rep", "reps")}`}
            </CrmButton>
            <CrmButton disabled={locked} onClick={() => onChange(null)}>
              Leave it as it was
            </CrmButton>
          </div>
        </div>
      ) : null}
    </CrmBlock>
  );
}
