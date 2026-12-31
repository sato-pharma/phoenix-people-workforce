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
  phxSelectClassName,
} from "@/components/ui/form-tokens";
import { LoadingSpinner } from "@/components/ui/loading-state";
import { badgeDayLabel } from "@/lib/badges/badge-day";
import { TRAINING_PASS_MAX_PEOPLE, TRAINING_TITLE_MAX, type AwardKind } from "@/lib/badges/training-pass-rules";
import type { RecordTrainingPassesResult, TrainingPassesView, TrainingPassRow } from "@/lib/badges/training-passes";
import { askText } from "@/components/ui/ask";
import { plural } from "@/lib/format/plural";

/**
 * HR records who passed a training; each person earns the Open Badge "Training passed" (owner,
 * 15 Dec 2026). The Super Admin also awards a finished project, "Project completed" (26 Dec 2026). Saving sends nothing to anyone: the badge link is copied from the list and shared by hand.
 */

const API = "/api/employees/training-passes";

const FORM = {
  project: {
    choice: "A finished project",
    day: "Day completed",
    description: "Each person chosen earns the badge “Project completed”, with the project's name and day on it. Nothing is emailed.",
    name: "Project",
    people: "People on the project",
    placeholder: "Phoenix CRM launch",
    title: "Award a project badge",
  },
  training: {
    choice: "A training passed",
    day: "Day passed",
    description: "Each person chosen earns the badge “Training passed”, with the training's name and day on it. Nothing is emailed.",
    name: "Training",
    people: "People who passed",
    placeholder: "Cardiology product training",
    title: "Record a training pass",
  },
} as const;

const KINDS: readonly AwardKind[] = ["training", "project"];

function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "Africa/Cairo", year: "numeric" }).format(new Date());
}

function resultLine(result: RecordTrainingPassesResult): string {
  const parts = [`${result.recorded} ${plural(result.recorded, "person", "people")} recorded`];
  if (result.alreadyRecorded > 0) parts.push(`${result.alreadyRecorded} were already recorded`);
  if (result.badgesIssued > 0) parts.push(`${result.badgesIssued} ${plural(result.badgesIssued, "badge")} issued`);
  return `${parts.join(", ")}.`;
}

type SourceFilter = "all" | TrainingPassRow["source"];

function sourceLine(row: TrainingPassRow): string {
  if (row.source === "pv_sheet") return "Signed PV training sheet";
  if (row.source === "project") return row.recordedByName ? `Awarded by ${row.recordedByName}` : "Awarded project";
  // Nobody records a video training: the assessment does (src/lib/training-courses/service.ts).
  return row.recordedByName ? `Recorded by ${row.recordedByName}` : "Video training and its assessment";
}

function dayLine(row: TrainingPassRow): string {
  return badgeDayLabel(row.passedOn) ?? (row.passedOn || "Not recorded");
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
      await askText("Copy the badge link", { title: "Badge link", confirmLabel: "Done", defaultValue: `${window.location.origin}${href}` });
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

export function TrainingPassesWorkspace({ canAwardProjects, canRecord }: { canAwardProjects: boolean; canRecord: boolean }) {
  const [view, setView] = useState<TrainingPassesView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [kind, setKind] = useState<AwardKind>("training");
  const form = FORM[kind];
  const [trainingTitle, setTrainingTitle] = useState("");
  const [passedOn, setPassedOn] = useState(cairoToday);
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [listSearch, setListSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(API, { cache: "no-store" });
        const payload = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setLoadError(payload.message ?? "The badges could not be read.");
          return;
        }
        setView(payload);
      } catch {
        if (!cancelled) setLoadError("The badges could not be read.");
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

  const shownPasses = useMemo(() => {
    const needle = listSearch.trim().toLowerCase();
    return (view?.passes ?? []).filter((row) =>
      (sourceFilter === "all" || row.source === sourceFilter) &&
      (!needle || `${row.personName} ${row.jobTitle ?? ""} ${row.trainingTitle}`.toLowerCase().includes(needle)));
  }, [listSearch, sourceFilter, view]);
  const hrCount = view?.passes.filter((row) => row.source === "hr").length ?? 0;
  const projectCount = view?.passes.filter((row) => row.source === "project").length ?? 0;
  const pvCount = view?.passes.filter((row) => row.source === "pv_sheet").length ?? 0;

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
        body: JSON.stringify({ hrIds: [...chosen], kind, passedOn, trainingTitle }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json();
      if (!response.ok) {
        setFormError(payload.message ?? "The badges could not be saved.");
        return;
      }
      setView(payload.view);
      const result = payload.result as RecordTrainingPassesResult;
      let line = resultLine(result);
      if (result.noSigningKey) line += " The badges wait for the signing key; saving again later issues them.";
      if (result.badgeFailures > 0) line += ` ${result.badgeFailures} ${plural(result.badgeFailures, "badge")} could not be issued; saving the same one again retries them.`;
      setNotice(line);
      setChosen(new Set());
      setSearch("");
    } catch {
      setFormError("The badges could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6">
      {canRecord ? (
        <PortalSection
          description={form.description}
          eyebrow="Record"
          title={form.title}
        >
          <form className="grid gap-4 p-4 sm:p-5" onSubmit={(event) => void submit(event)}>
            {canAwardProjects ? (
              <fieldset className="grid gap-2">
                <legend className={`mb-2 ${phxLabelTextClassName}`}>What it is for</legend>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {KINDS.map((option) => (
                    <CheckTile checked={kind === option} key={option} name="award-kind" onChange={() => setKind(option)} type="radio">
                      <span className="text-sm font-semibold text-slate-900">{FORM[option].choice}</span>
                    </CheckTile>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <FormField htmlFor="training-title" label={form.name} required>
                <input
                  className={phxFieldClassName}
                  id="training-title"
                  maxLength={TRAINING_TITLE_MAX}
                  onChange={(event) => setTrainingTitle(event.target.value)}
                  placeholder={form.placeholder}
                  value={trainingTitle}
                />
              </FormField>
              <FormField htmlFor="training-day" label={form.day} required>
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
                <span className={phxLabelTextClassName}>{`${form.people} (${chosen.size} chosen)`}</span>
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
                    <LoadingSpinner /> Loading people…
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
                  {saving ? "Saving…" : `Give the badge to ${chosen.size} ${plural(chosen.size, "person", "people")}`}
                </button>
              )}
            />
          </form>
        </PortalSection>
      ) : null}

      <PortalSection
        actions={view ? <Badge variant="neutral">{`${hrCount} ${plural(hrCount, "training")} · ${projectCount} ${plural(projectCount, "project")} · ${pvCount} from PV sheets`}</Badge> : null}
        description="Every training and project badge, newest first: those recorded here and the pharmacovigilance badges the signed PV training sheets earned. A badge's link opens its public page, which anyone can check."
        eyebrow="Badges"
        title="Badges given"
      >
        <div className="grid gap-4 p-4 sm:p-5">
          <FormError>{loadError}</FormError>
          {view === null && !loadError ? (
            <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-500">
              <LoadingSpinner /> Loading badges…
            </span>
          ) : null}
          {view ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <FormField htmlFor="pass-search" label="Find">
                <input
                  className={phxFieldClassName}
                  id="pass-search"
                  onChange={(event) => setListSearch(event.target.value)}
                  placeholder="Person, training or project"
                  value={listSearch}
                />
              </FormField>
              <FormField htmlFor="pass-source" label="Source">
                <select
                  className={phxSelectClassName}
                  id="pass-source"
                  onChange={(event) => setSourceFilter(event.target.value as SourceFilter)}
                  value={sourceFilter}
                >
                  <option value="all">{`All (${hrCount + projectCount + pvCount})`}</option>
                  <option value="hr">{`Trainings (${hrCount})`}</option>
                  <option value="project">{`Projects (${projectCount})`}</option>
                  <option value="pv_sheet">{`PV training sheets (${pvCount})`}</option>
                </select>
              </FormField>
            </div>
          ) : null}
          {view ? (
            <PortalResponsiveDataList
              empty={view.passes.length === 0
                ? <PortalEmptyState message="Record the first one above." title="No badges yet" />
                : <PortalEmptyState message="Change the search or the source." title="Nothing matches" />}
              getKey={(row) => row.id}
              items={shownPasses}
              renderCard={(row) => (
                <PortalRecordCard actions={<BadgeLink row={row} />} title={row.personName}>
                  <PortalRecordFields
                    fields={[
                      { label: row.source === "project" ? "Project" : "Training", value: row.trainingTitle, wide: true },
                      { label: "Day", value: dayLine(row) },
                      { label: "Source", value: sourceLine(row) },
                      { label: "Job title", value: row.jobTitle ?? "Not recorded", wide: true },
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
                      <th className="px-3 py-3">Training or project</th>
                      <th className="break-words px-3 py-3">Day</th>
                      <th className="break-words px-3 py-3">Source</th>
                      <th className="px-3 py-3">Badge</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {shownPasses.map((row) => (
                      <tr className="align-top" key={row.id}>
                        <td className="break-words px-3 py-2">
                          <span className="block font-semibold text-slate-950">{row.personName}</span>
                          {row.jobTitle ? <span className="block text-xs text-slate-500">{row.jobTitle}</span> : null}
                        </td>
                        <td className="break-words px-3 py-2">{row.trainingTitle}</td>
                        <td className="break-words px-3 py-2">{dayLine(row)}</td>
                        <td className="break-words px-3 py-2">{sourceLine(row)}</td>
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
