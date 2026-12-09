"use client";

// THE MR COMPETENCY SURVEY — Salma Labib's paper of the same name, the Training Needs Analysis
// (owner, 9 Dec 2026). The Medical Rep rates himself on the twenty-one competencies, his District
// Manager rates him on his own, and neither reads the other's column until both are handed in: the
// paper's "before looking at the self-rating", kept by the service, which sends a hidden column to
// nobody (src/lib/coaching/rep-development/access.ts, `competencyVisibility`). Once both are in, the
// gaps, the priorities and the discussion points are the paper's own formulas, and the two agree a
// development action for every High and Medium row.
//
// Every word comes from vocabulary.ts. The shell is the one form design (FormWizard).

import { useMemo, useState } from "react";
import { EyeOff, Lock } from "lucide-react";

import {
  FormBlockHeader,
  FormField,
  FormWizard,
  RatingScale,
  type FormWizardStep,
  phxButtonAccentClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
  phxFieldGridClassName,
  phxTextareaClassName,
} from "@/components/ui/form-kit";
import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { surveyBodyCell, surveyBodyRow, surveyHeadCell, surveyHeadRow } from "@/components/coaching/skills-survey/skills-survey-parts";
import { type CompetencyRow, type RatingMap, type TextMap } from "@/lib/coaching/rep-development/calculations";
import type { RepDevelopmentRecord } from "@/lib/coaching/rep-development/service";
import {
  competencies,
  competencyGroupLabels,
  competencyHowTo,
  competencyHowToHeading,
  competencyLabels,
  competencyPriorities,
  competencyRules,
  competencyRulesHeading,
  competencyScale,
  competencySurveyHeaderLabels,
  competencySurveySubtitle,
  competencyTargetLevelsNote,
  repDevelopmentAcknowledge,
  type Competency,
  type CompetencyGroup,
  type CompetencyPriority,
} from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

import { LevelKey, ReadOnlyField, ReadOnlyText, WizardFooter, useRepDevelopmentSave } from "./rep-development-client";
import { Figure, FigureStrip, RailNote, Score, StatusText, formatFormDate, formatSignedDay } from "./rep-development-parts";

const STEPS: FormWizardStep[] = [
  { label: "How it works", description: "The scale and the rules", title: competencyHowToHeading },
  { label: "Technical", description: "T01 to T13", title: competencyGroupLabels.technical },
  { label: "Behavioral", description: "B01 to B08", title: competencyGroupLabels.behavioral },
  { label: "Summary", description: "Gaps, actions and sign-off", title: competencyLabels.summary },
];

const scaleOptions = competencyScale.map((entry) => ({
  label: String(entry.level),
  title: `${entry.level} - ${entry.name}`,
  value: entry.level,
}));

const priorityTone: Record<CompetencyPriority, string> = {
  [competencyPriorities.high]: "text-rose-700",
  [competencyPriorities.medium]: "text-amber-800",
  [competencyPriorities.met]: "text-emerald-700",
};

function levelName(level: number | null | undefined): string {
  return competencyScale.find((entry) => entry.level === level)?.name ?? "";
}

/** A rating someone else gave, printed where the tiles would be. */
function RatingPrint({ label, value, hidden }: { label: string; value: number | null | undefined; hidden?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">{label}</p>
      {hidden ? (
        <p className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
          <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          Shown once both sides are handed in.
        </p>
      ) : typeof value === "number" ? (
        <p className="mt-1 text-sm font-black text-slate-900">
          <span className="tabular-nums">{value}</span> <span className="font-semibold text-slate-600">{levelName(value)}</span>
        </p>
      ) : (
        <p className="mt-1 text-sm text-slate-400">-</p>
      )}
    </div>
  );
}

export function CompetencySurveyForm({ record, variant = "portal" }: { record: RepDevelopmentRecord; variant?: "portal" | "admin" }) {
  const survey = record.competency;
  const { viewer } = record;
  const { error, notice, save, saving, setError, setNotice } = useRepDevelopmentSave(record.rep.hrId, record.year);
  const [step, setStep] = useState(1);

  // The column this viewer fills: the rep his own, the District Manager his. Anyone else only reads.
  const side: "self" | "manager" | null = viewer.isRep ? "self" : viewer.canFill ? "manager" : null;
  const canEditOwn = side === "self" ? survey.canEditSelf : side === "manager" ? survey.canEditManager : false;
  const [ratings, setRatings] = useState<RatingMap>(() => ({ ...(side === "self" ? survey.selfRatings : survey.managerRatings) }));
  const [evidence, setEvidence] = useState<TextMap>(() => ({ ...(side === "self" ? survey.selfEvidence : survey.managerEvidence) }));
  const [actions, setActions] = useState<TextMap>(() => ({ ...survey.developmentActions }));
  const [priorities, setPriorities] = useState<string[]>(() => [0, 1, 2].map((index) => survey.topPriorities[index] ?? ""));

  const busy = saving !== null;
  const rated = useMemo(() => competencies.filter((entry) => typeof ratings[entry.id] === "number").length, [ratings]);
  const summaryRows = useMemo(() => new Map<string, CompetencyRow>((survey.summary?.rows ?? []).map((row) => [row.id, row])), [survey.summary]);
  const discussion = survey.summary?.rows.filter((row) => row.discussionPoint !== null) ?? [];
  // A manager-side reader has the gaps as soon as the manager hands in; what needs BOTH halves waits.
  const bothIn = survey.showSelf && survey.showManager;

  const changeStep = (next: number) => {
    setError(null);
    setStep(Math.min(Math.max(next, 1), STEPS.length));
  };

  const saveOwn = async (submit: boolean) => {
    if (!side) return;
    const saved = await save("competency", side === "self" ? "save-self" : "save-manager", { evidence, ratings, submit });
    if (saved) setNotice(submit ? "Your ratings are handed in." : "Your ratings are saved as a draft.");
  };

  const saveAgreed = async () => {
    const saved = await save("competency", "agree", { developmentActions: actions, topPriorities: priorities });
    if (saved) setNotice("The agreed actions are saved.");
  };

  const acknowledge = async () => {
    const saved = await save("competency", "acknowledge", {});
    if (saved) setNotice("You acknowledged the survey.");
  };

  const lastStep = step === STEPS.length;
  const footerActions = canEditOwn ? (
    <>
      <button className={phxButtonPrimaryClassName} disabled={busy} onClick={() => void saveOwn(false)} type="button">
        {busy ? "Saving" : "Save draft"}
      </button>
      {lastStep ? (
        <button className={phxButtonAccentClassName} disabled={busy || rated < competencies.length} onClick={() => void saveOwn(true)} type="button">
          Hand in
        </button>
      ) : null}
    </>
  ) : survey.canAgree || survey.canAcknowledge ? (
    <>
      {survey.canAgree ? (
        <button className={phxButtonPrimaryClassName} disabled={busy} onClick={() => void saveAgreed()} type="button">
          {busy ? "Saving" : "Save agreed actions"}
        </button>
      ) : null}
      {survey.canAcknowledge && lastStep ? (
        <button className={phxButtonAccentClassName} disabled={busy} onClick={() => void acknowledge()} type="button">
          Acknowledge
        </button>
      ) : null}
    </>
  ) : null;

  const badge = !canEditOwn && !survey.canAgree && !survey.canAcknowledge ? (
    <span className="inline-flex w-fit items-center gap-1.5 border border-slate-200 bg-slate-50 px-2.5 py-1 text-phx-2xs font-black uppercase tracking-[0.18em] text-slate-500">
      <Lock className="h-3.5 w-3.5 text-orange-500" />
      Read only
    </span>
  ) : undefined;

  const renderCompetency = (competency: Competency) => {
    const row = summaryRows.get(competency.id);
    const needsAction = row?.priority === competencyPriorities.high || row?.priority === competencyPriorities.medium;
    const ownLabel = side === "self" ? competencyLabels.self : competencyLabels.dm;
    return (
      <div key={competency.id} className="border border-slate-200">
        <FormBlockHeader
          action={
            <span className="shrink-0 text-phx-2xs font-black uppercase tracking-wide text-slate-500">
              {competencyLabels.target} <span className="text-sm tabular-nums text-slate-900">{competency.target}</span>
            </span>
          }
          label={
            <span className="break-words">
              <span className="tabular-nums text-slate-400">{competency.id}</span> {competency.name}
            </span>
          }
        />
        <div className="space-y-4 p-4">
          <p className="text-sm leading-6 text-slate-700">
            <span className="block text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">{competencyLabels.goodLooksLike}</span>
            {competency.goodLooksLike}
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {side ? (
              <div className="min-w-0">
                <p className="mb-1.5 text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">{ownLabel}</p>
                <RatingScale
                  ariaLabel={`${competency.name}: rating from 1 to 4`}
                  className="w-full sm:w-72"
                  columns={4}
                  disabled={!canEditOwn}
                  onChange={(next) =>
                    setRatings((current) => {
                      const updated = { ...current };
                      if (next === null) delete updated[competency.id];
                      else updated[competency.id] = next;
                      return updated;
                    })
                  }
                  options={scaleOptions}
                  value={ratings[competency.id] ?? null}
                />
                <p className="mt-1 min-h-[1.25rem] text-xs font-semibold text-slate-600">{levelName(ratings[competency.id])}</p>
              </div>
            ) : (
              <RatingPrint hidden={!survey.showSelf} label={competencyLabels.self} value={survey.selfRatings[competency.id]} />
            )}
            {side === "self" ? (
              <RatingPrint hidden={!survey.showManager} label={competencyLabels.dm} value={survey.managerRatings[competency.id]} />
            ) : side === "manager" ? (
              <RatingPrint hidden={!survey.showSelf} label={competencyLabels.self} value={survey.selfRatings[competency.id]} />
            ) : (
              <RatingPrint hidden={!survey.showManager} label={competencyLabels.dm} value={survey.managerRatings[competency.id]} />
            )}
          </div>
          {row && row.priority ? (
            <p className="border-l-4 border-slate-300 pl-3 text-sm text-slate-700">
              {competencyLabels.gap} <span className="font-black tabular-nums text-slate-900">{row.gap ?? "-"}</span>
              {" · "}
              <span className={cn("font-black", priorityTone[row.priority])}>{row.priority}</span>
              {row.discussionPoint ? (
                <>
                  {" · "}
                  <span className="font-black text-orange-700">{row.discussionPoint}</span>
                </>
              ) : null}
            </p>
          ) : null}
          {side && canEditOwn ? (
            <FormField htmlFor={`cs-evidence-${competency.id}`} label={competencyLabels.evidence}>
              <textarea
                className={phxTextareaClassName}
                id={`cs-evidence-${competency.id}`}
                maxLength={600}
                onChange={(event) => setEvidence((current) => ({ ...current, [competency.id]: event.target.value }))}
                rows={2}
                value={evidence[competency.id] ?? ""}
              />
            </FormField>
          ) : null}
          {/* Each side's example is printed unless it is the box this viewer is typing in above. */}
          {survey.showSelf && survey.selfEvidence[competency.id] && !(canEditOwn && side === "self") ? (
            <ReadOnlyText label={`${competencyLabels.evidence} · ${competencyLabels.selfColumn}`} value={survey.selfEvidence[competency.id] ?? ""} />
          ) : null}
          {survey.showManager && survey.managerEvidence[competency.id] && !(canEditOwn && side === "manager") ? (
            <ReadOnlyText label={`${competencyLabels.evidence} · ${competencyLabels.dmColumn}`} value={survey.managerEvidence[competency.id] ?? ""} />
          ) : null}
          {needsAction ? (
            survey.canAgree ? (
              <FormField htmlFor={`cs-action-${competency.id}`} label={competencyLabels.developmentAction}>
                <textarea
                  className={phxTextareaClassName}
                  id={`cs-action-${competency.id}`}
                  maxLength={600}
                  onChange={(event) => setActions((current) => ({ ...current, [competency.id]: event.target.value }))}
                  rows={2}
                  value={actions[competency.id] ?? ""}
                />
              </FormField>
            ) : bothIn ? (
              <ReadOnlyText label={competencyLabels.developmentAction} value={survey.developmentActions[competency.id] ?? ""} />
            ) : null
          ) : null}
        </div>
      </div>
    );
  };

  const renderGroup = (group: CompetencyGroup) => (
    <div className="space-y-4">{competencies.filter((entry) => entry.group === group).map(renderCompetency)}</div>
  );

  const waiting =
    side === "self" && survey.selfSubmittedAt && !survey.showManager
      ? "Your self-assessment is handed in. Your District Manager's ratings appear here once they are handed in too."
      : side === "manager" && survey.managerSubmittedAt && !survey.showSelf
        ? viewer.repsCanOpen
          ? "Your ratings are handed in. The Medical Representative's self-assessment appears here once it is handed in too."
          : "Your ratings are handed in, and the gaps and priorities are worked out from them. The self-assessment, the discussion points and the agreed actions open once Rep Development is opened to the Medical Representatives."
        : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-600">
          {record.year} · {competencySurveySubtitle}
        </p>
        <StatusText status={survey.status} />
      </div>
      {notice ? <RailNote tone="emerald">{notice}</RailNote> : null}
      {waiting ? <RailNote tone="orange">{waiting}</RailNote> : null}
      <FigureStrip>
        <Figure label={side ? "Rated by you" : "Rated by the District Manager"}>
          {side ? rated : competencies.filter((entry) => typeof survey.managerRatings[entry.id] === "number").length}
          <span className="text-base font-bold text-slate-400"> / {competencies.length}</span>
        </Figure>
        <Figure label={competencyLabels.highPriorityGaps}>{survey.summary ? survey.summary.highPriorityGaps : "-"}</Figure>
        <Figure label={competencyLabels.selfVsDmGaps}>{survey.summary && bothIn ? survey.summary.selfVsManagerGaps : "-"}</Figure>
        <Figure label={competencySurveyHeaderLabels.assessmentDate}>{formatFormDate(survey.assessmentDate) || "-"}</Figure>
      </FigureStrip>
      <FormWizard
        badge={badge}
        canJump={() => true}
        className={variant === "admin" ? adminPanelClassName : undefined}
        description={`${record.rep.name}. ${competencySurveySubtitle}.`}
        error={error}
        footer={<WizardFooter actions={footerActions} onStepChange={changeStep} step={step} total={STEPS.length} />}
        footnote="Neither side reads the other's ratings until both are handed in."
        header="strip"
        onStepChange={changeStep}
        step={step}
        steps={STEPS}
      >
        {step === 1 && (
          <div className="space-y-5">
            <div className={phxFieldGridClassName}>
              <ReadOnlyField label={competencySurveyHeaderLabels.rep} value={record.rep.name} />
              <ReadOnlyField
                label={competencySurveyHeaderLabels.line}
                value={[record.rep.lineName, record.rep.districtName].filter(Boolean).join(" / ")}
              />
              <ReadOnlyField label={competencySurveyHeaderLabels.districtManager} value={survey.managerName ?? record.rep.managerName ?? ""} />
            </div>
            <LevelKey heading="Rating scale" levels={competencyScale} />
            <RailNote>{competencyTargetLevelsNote}</RailNote>
            <div className="border border-slate-200">
              <FormBlockHeader label={competencyHowToHeading} />
              <ol className="divide-y divide-slate-100">
                {competencyHowTo.map((entry, index) => (
                  <li key={entry.who} className="flex gap-3 px-4 py-3 text-sm leading-6 text-slate-700">
                    <span className="w-6 shrink-0 font-black tabular-nums text-slate-400">{index + 1}</span>
                    <span className="min-w-0">
                      <span className="font-black text-slate-900">{entry.who}.</span> {entry.what}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="border border-slate-200">
              <FormBlockHeader label={competencyRulesHeading} />
              <dl className="divide-y divide-slate-100">
                {competencyRules.map((entry) => (
                  <div key={entry.measure} className="px-4 py-3 text-sm leading-6 text-slate-700">
                    <dt className="font-black text-slate-900">{entry.measure}</dt>
                    <dd>{entry.rule}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        )}

        {step === 2 && renderGroup("technical")}
        {step === 3 && renderGroup("behavioral")}

        {step === 4 && (
          <div className="space-y-5">
            {survey.summary ? (
              <>
                <div className="border border-slate-200">
                  <FormBlockHeader label={competencyLabels.summary} />
                  <table className="w-full table-fixed text-sm">
                    <colgroup>
                      <col />
                      <col className="w-20" />
                      <col className="w-20" />
                    </colgroup>
                    <thead>
                      <tr className={surveyHeadRow}>
                        <th className={surveyHeadCell}>{competencyLabels.summary}</th>
                        <th className={cn(surveyHeadCell, "text-right")}>{competencyLabels.selfColumn}</th>
                        <th className={cn(surveyHeadCell, "text-right")}>{competencyLabels.dmColumn}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className={surveyBodyRow}>
                        <td className={surveyBodyCell}>{competencyLabels.technicalAverage}</td>
                        <td className={cn(surveyBodyCell, "text-right font-bold")}>
                          <Score value={survey.summary.technicalAverage.self} />
                        </td>
                        <td className={cn(surveyBodyCell, "text-right font-bold")}>
                          <Score value={survey.summary.technicalAverage.manager} />
                        </td>
                      </tr>
                      <tr className={surveyBodyRow}>
                        <td className={surveyBodyCell}>{competencyLabels.behavioralAverage}</td>
                        <td className={cn(surveyBodyCell, "text-right font-bold")}>
                          <Score value={survey.summary.behavioralAverage.self} />
                        </td>
                        <td className={cn(surveyBodyCell, "text-right font-bold")}>
                          <Score value={survey.summary.behavioralAverage.manager} />
                        </td>
                      </tr>
                      <tr className={surveyBodyRow}>
                        <td className={surveyBodyCell}>{competencyLabels.highPriorityGaps}</td>
                        <td className={surveyBodyCell} aria-hidden="true" />
                        <td className={cn(surveyBodyCell, "text-right font-black tabular-nums")}>{survey.summary.highPriorityGaps}</td>
                      </tr>
                      <tr className={surveyBodyRow}>
                        <td className={surveyBodyCell}>{competencyLabels.selfVsDmGaps}</td>
                        <td className={surveyBodyCell} aria-hidden="true" />
                        <td className={cn(surveyBodyCell, "text-right font-black tabular-nums")}>{bothIn ? survey.summary.selfVsManagerGaps : "-"}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {discussion.length > 0 ? (
                  <div className="border border-slate-200">
                    <FormBlockHeader label="Discuss one-to-one" />
                    <ul className="divide-y divide-slate-100">
                      {discussion.map((row) => {
                        const competency = competencies.find((entry) => entry.id === row.id);
                        return (
                          <li key={row.id} className="px-4 py-3 text-sm leading-6 text-slate-700">
                            <span className="font-black text-slate-900">
                              {row.id} {competency?.name}
                            </span>
                            {" · "}
                            {competencyLabels.selfColumn} <span className="font-black tabular-nums">{row.self}</span>
                            {" · "}
                            {competencyLabels.dmColumn} <span className="font-black tabular-nums">{row.manager}</span>
                            {" · "}
                            <span className="font-black text-orange-700">{row.discussionPoint}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
                {bothIn ? (
                <div className="border border-slate-200">
                  <FormBlockHeader label={competencyLabels.topPriorities} />
                  <div className="space-y-3 p-4">
                    {[0, 1, 2].map((index) =>
                      survey.canAgree ? (
                        <FormField key={index} htmlFor={`cs-priority-${index}`} label={`Priority ${index + 1}`}>
                          <input
                            className={phxFieldClassName}
                            id={`cs-priority-${index}`}
                            maxLength={200}
                            onChange={(event) =>
                              setPriorities((current) => current.map((entry, at) => (at === index ? event.target.value : entry)))
                            }
                            value={priorities[index] ?? ""}
                          />
                        </FormField>
                      ) : (
                        <ReadOnlyField key={index} label={`Priority ${index + 1}`} value={survey.topPriorities[index] ?? ""} />
                      ),
                    )}
                  </div>
                </div>
                ) : null}
              </>
            ) : (
              <RailNote>
                The gaps, the priorities and the discussion points are worked out once both the Medical Representative and the District
                Manager have handed in their ratings.
              </RailNote>
            )}
            <div className={phxFieldGridClassName}>
              <ReadOnlyField
                hint={
                  survey.repAcknowledgedAt
                    ? `Acknowledged on ${formatSignedDay(survey.repAcknowledgedAt)}`
                    : survey.selfSubmittedAt
                      ? `Self-assessment handed in on ${formatSignedDay(survey.selfSubmittedAt)}`
                      : "Self-assessment not handed in yet"
                }
                label={competencyLabels.repSignature}
                value={survey.repAcknowledgedAt ? record.rep.name : ""}
              />
              <ReadOnlyField
                hint={
                  survey.managerAcknowledgedAt
                    ? `Confirmed on ${formatSignedDay(survey.managerAcknowledgedAt)}`
                    : survey.managerSubmittedAt
                      ? `Ratings handed in on ${formatSignedDay(survey.managerSubmittedAt)}`
                      : "Ratings not handed in yet"
                }
                label={competencyLabels.dmSignature}
                value={survey.managerAcknowledgedAt ? (survey.managerName ?? "") : ""}
              />
            </div>
            {canEditOwn ? (
              <RailNote tone="orange">
                {rated < competencies.length
                  ? `Rate every competency before you hand in: ${competencies.length - rated} still to rate. `
                  : ""}
                Once you hand in, your ratings can no longer be changed.
              </RailNote>
            ) : null}
            {survey.canAcknowledge ? (
              <RailNote tone="orange">{viewer.isRep ? repDevelopmentAcknowledge.rep : repDevelopmentAcknowledge.manager}</RailNote>
            ) : null}
            {viewer.isRep && bothIn && !survey.repAcknowledgedAt && !survey.managerAcknowledgedAt ? (
              <RailNote>You acknowledge the survey once your District Manager has confirmed the agreed actions.</RailNote>
            ) : null}
          </div>
        )}
      </FormWizard>
    </div>
  );
}
