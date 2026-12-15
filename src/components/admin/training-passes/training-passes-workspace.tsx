"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

import {
  PortalDesktopTable,
  PortalEmptyState,
  PortalRecordCard,
  PortalRecordFields,
  PortalResponsiveDataList,
  PortalSection,
} from "@/components/employee-portal/portal-primitives";
import { Badge } from "@/components/ui/badge";
import { CheckTile, FormActions, FormError, FormField } from "@/components/ui/form-kit";
import {
  phxButtonAccentClassName,
  phxButtonGhostClassName,
  phxFieldClassName,
  phxLabelTextClassName,
} from "@/components/ui/form-tokens";
import { LoadingSpinner } from "@/components/ui/loading-state";
import { badgeDayLabel } from "@/lib/badges/badge-day";
import { TRAINING_PASS_MAX_PEOPLE, TRAINING_TITLE_MAX } from "@/lib/badges/training-pass-rules";
import type { RecordTrainingPassesResult, TrainingPassesView, TrainingPassRow } from "@/lib/badges/training-passes";

/**
 * HR records who passed a training; each person earns the Open Badge "Training passed" (owner,
 * 15 Dec 2026). Saving sends nothing to anyone: the badge link is copied from the list and shared by hand.
 */

const API = "/api/employees/training-passes";

function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "Africa/Cairo", year: "numeric" }).format(new Date());
}

function resultLine(result: RecordTrainingPassesResult): string {
  const parts = [`${result.recorded} pass(es) recorded`];
  if (result.alreadyRecorded > 0) parts.push(`${result.alreadyRecorded} were already recorded`);
  if (result.badgesIssued > 0) parts.push(`${result.badgesIssued} badge(s) issued`);
  return `${parts.join(", ")}.`;
}

function BadgeLink({ row }: { row: TrainingPassRow }) {
  const [copied, setCopied] = useState(false);
  if (!row.badgeId) return <span className="text-xs font-semibold text-slate-500">Not issued yet</span>;
  const href = `/badges/${row.badgeId}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${href}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy the badge link", `${window.location.origin}${href}`);
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button className="text-xs font-bold text-orange-700 underline-offset-2 hover:underline" onClick={() => void copy()} type="button">
        {copied ? "Copied" : "Copy badge link"}
      </button>
      <a className="text-xs font-bold text-slate-700 underline-offset-2 hover:underline" href={href} rel="noreferrer" target="_blank">
        Open
      </a>
    </span>
  );
}

export function TrainingPassesWorkspace({ canRecord }: { canRecord: boolean }) {
  const [view, setView] = useState<TrainingPassesView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [trainingTitle, setTrainingTitle] = useState("");
  const [passedOn, setPassedOn] = useState(cairoToday);
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(API, { cache: "no-store" });
        const payload = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setLoadError(payload.message ?? "The training passes could not be read.");
          return;
        }
        setView(payload);
      } catch {
        if (!cancelled) setLoadError("The training passes could not be read.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const shownPeople = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const people = view?.people ?? [];
    if (!needle) return people;
    return people.filter((person) => `${person.name} ${person.jobTitle ?? ""}`.toLowerCase().includes(needle));
  }, [search, view]);

  function toggle(hrId: string, next: boolean) {
    setChosen((current) => {
      const copy = new Set(current);
      if (next) copy.add(hrId);
      else copy.delete(hrId);
      return copy;
    });
  }

  function chooseShown() {
    setChosen((current) => {
      const copy = new Set(current);
      for (const person of shownPeople) copy.add(person.hrId);
      return copy;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setNotice(null);
    if (chosen.size > TRAINING_PASS_MAX_PEOPLE) {
      setFormError(`Record at most ${TRAINING_PASS_MAX_PEOPLE} people at a time.`);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(API, {
        body: JSON.stringify({ hrIds: [...chosen], passedOn, trainingTitle }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json();
      if (!response.ok) {
        setFormError(payload.message ?? "The training passes could not be saved.");
        return;
      }
      setView(payload.view);
      const result = payload.result as RecordTrainingPassesResult;
      let line = resultLine(result);
      if (result.noSigningKey) line += " The badges wait for the signing key; saving again later issues them.";
      if (result.badgeFailures > 0) line += ` ${result.badgeFailures} badge(s) could not be issued; saving the same training again retries them.`;
      setNotice(line);
      setChosen(new Set());
      setSearch("");
    } catch {
      setFormError("The training passes could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6">
      {canRecord ? (
        <PortalSection
          description="Each person chosen earns the badge “Training passed”, with the training's name and day on it. Nothing is emailed."
          eyebrow="Record"
          title="Record a training pass"
        >
          <form className="grid gap-4 p-4 sm:p-5" onSubmit={(event) => void submit(event)}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <FormField htmlFor="training-title" label="Training" required>
                <input
                  className={phxFieldClassName}
                  id="training-title"
                  maxLength={TRAINING_TITLE_MAX}
                  onChange={(event) => setTrainingTitle(event.target.value)}
                  placeholder="Cardiology product training"
                  value={trainingTitle}
                />
              </FormField>
              <FormField htmlFor="training-day" label="Day passed" required>
                <input
                  className={phxFieldClassName}
                  id="training-day"
                  max={cairoToday()}
                  onChange={(event) => setPassedOn(event.target.value)}
                  type="date"
                  value={passedOn}
                />
              </FormField>
            </div>

            <div className="grid gap-2">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <span className={phxLabelTextClassName}>{`People who passed (${chosen.size} chosen)`}</span>
                <span className="flex flex-wrap gap-2">
                  <button className={phxButtonGhostClassName} disabled={!view || shownPeople.length === 0} onClick={chooseShown} type="button">
                    Choose all shown
                  </button>
                  <button className={phxButtonGhostClassName} disabled={chosen.size === 0} onClick={() => setChosen(new Set())} type="button">
                    Clear
                  </button>
                </span>
              </div>
              <input
                aria-label="Find a person"
                className={phxFieldClassName}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find by name or job title"
                value={search}
              />
              <div className="max-h-80 overflow-y-auto border border-slate-200 bg-slate-50 p-2">
                {view === null ? (
                  <span className="inline-flex items-center gap-2 p-2 text-xs font-bold text-slate-500">
                    <LoadingSpinner /> Loading people...
                  </span>
                ) : shownPeople.length === 0 ? (
                  <p className="p-2 text-sm font-semibold text-slate-600">Nobody matches that search.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                    {shownPeople.map((person) => (
                      <CheckTile checked={chosen.has(person.hrId)} key={person.hrId} onChange={(next) => toggle(person.hrId, next)}>
                        <span className="min-w-0 break-words">
                          <span className="block text-sm font-semibold text-slate-900">{person.name}</span>
                          {person.jobTitle ? <span className="block text-xs text-slate-500">{person.jobTitle}</span> : null}
                        </span>
                      </CheckTile>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <FormError>{formError}</FormError>
            {notice ? <p className="border-l-2 border-emerald-600 bg-white px-3 py-2 text-sm font-semibold text-slate-800" role="status">{notice}</p> : null}

            <FormActions
              right={(
                <button className={phxButtonAccentClassName} disabled={saving || chosen.size === 0} type="submit">
                  {saving ? <LoadingSpinner /> : null}
                  {saving ? "Recording..." : `Record ${chosen.size} pass(es)`}
                </button>
              )}
            />
          </form>
        </PortalSection>
      ) : null}

      <PortalSection
        actions={view ? <Badge variant="neutral">{`${view.passes.length} pass(es)`}</Badge> : null}
        description="The newest first. A badge's link opens its public page, which anyone can check."
        eyebrow="Badges"
        title="Training passes"
      >
        <div className="grid gap-4 p-4 sm:p-5">
          <FormError>{loadError}</FormError>
          {view === null && !loadError ? (
            <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-500">
              <LoadingSpinner /> Loading training passes...
            </span>
          ) : null}
          {view ? (
            <PortalResponsiveDataList
              empty={<PortalEmptyState message="Record the first training above." title="No training passes yet" />}
              getKey={(row) => row.id}
              items={view.passes}
              renderCard={(row) => (
                <PortalRecordCard actions={<BadgeLink row={row} />} title={row.personName}>
                  <PortalRecordFields
                    fields={[
                      { label: "Training", value: <span className="break-words">{row.trainingTitle}</span> },
                      { label: "Passed on", value: badgeDayLabel(row.passedOn) ?? row.passedOn },
                      { label: "Job title", value: row.jobTitle ?? "Not recorded" },
                      { label: "Recorded by", value: row.recordedByName ?? "Not recorded" },
                    ]}
                  />
                </PortalRecordCard>
              )}
              renderTable={() => (
                <PortalDesktopTable
                  cols={(
                    <colgroup>
                      <col className="w-[24%]" />
                      <col className="w-[28%]" />
                      <col className="w-[13%]" />
                      <col className="w-[17%]" />
                      <col className="w-[18%]" />
                    </colgroup>
                  )}
                >
                  <thead className="bg-slate-50 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">
                    <tr>
                      <th className="px-3 py-3">Person</th>
                      <th className="px-3 py-3">Training</th>
                      <th className="break-words px-3 py-3">Passed on</th>
                      <th className="break-words px-3 py-3">Recorded by</th>
                      <th className="px-3 py-3">Badge</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {view.passes.map((row) => (
                      <tr className="align-top" key={row.id}>
                        <td className="break-words px-3 py-2">
                          <span className="block font-semibold text-slate-950">{row.personName}</span>
                          {row.jobTitle ? <span className="block text-xs text-slate-500">{row.jobTitle}</span> : null}
                        </td>
                        <td className="break-words px-3 py-2">{row.trainingTitle}</td>
                        <td className="break-words px-3 py-2">{badgeDayLabel(row.passedOn) ?? row.passedOn}</td>
                        <td className="break-words px-3 py-2">{row.recordedByName ?? "Not recorded"}</td>
                        <td className="px-3 py-2"><BadgeLink row={row} /></td>
                      </tr>
                    ))}
                  </tbody>
                </PortalDesktopTable>
              )}
            />
          ) : null}
        </div>
      </PortalSection>
    </div>
  );
}
