"use client";

// THE FIELD COACHING REPORT — Salma Labib's paper of the same name, one coaching visit at a time
// (owner, 9 Dec 2026). The District Manager rates the twenty-five customer-facing skills 1 to 4, or
// leaves a skill on N/O; the section averages and the overall average are the paper's own
// (src/lib/coaching/rep-development/calculations.ts), live while he fills it. He shares it with the
// Medical Rep, who adds his comments and acknowledges it — the paper's two signatures.
//
// THE CHAIN AFTER THE REP (owner, 13 Dec 2026): the Training Manager acknowledges, then the second
// line — the District Manager's own manager (coaching-chain.ts). And THE WEEKLY PLAN'S DEBT (owner,
// 13 and 14 Dec 2026; plan-gate.ts), from 2 Jan 2027: every day a rep CONFIRMED with him — recorded a
// double visit with him — owes a report, one per rep per day; a confirmed day he had not planned is
// marked "Not in your plan" and he picks why he changed it; a planned day the rep did not confirm owes
// the reason he did not go, picked from the owner's short list. The list sits above his reports. His
// next weekly plan is not sent while anything on it is owed.
//
// Every word comes from vocabulary.ts. The shell is the one form design (FormWizard).

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarClock, CheckCircle2, FilePlus2, Lock } from "lucide-react";

import {
  FormBlockHeader,
  FormField,
  FormWizard,
  RatingScale,
  type FormWizardStep,
  phxButtonAccentClassName,
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
  phxFieldGridClassName,
  phxSelectClassName,
  phxTextareaClassName,
} from "@/components/ui/form-kit";
import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { SurveyPanel, surveyBodyCell, surveyBodyRow, surveyHeadCell, surveyHeadRow } from "@/components/coaching/skills-survey/skills-survey-parts";
import { summarizeFieldCoaching, type PlanRow, type RatingMap, type TextMap } from "@/lib/coaching/rep-development/calculations";
import {
  FIELD_COACHING_OTHER_MAX,
  FIELD_COACHING_OTHER_MIN,
  FIELD_COACHING_REASONS,
  parseFieldCoachingReason,
} from "@/lib/coaching/rep-development/plan-gate";
import { repDevelopmentReportToOpen } from "@/lib/coaching/rep-development/next-step";
import type { FieldCoachingReportView, RepDevelopmentRecord } from "@/lib/coaching/rep-development/service";
import {
  fieldCoachingHeaderLabels,
  fieldCoachingLabels,
  fieldCoachingNotObserved,
  fieldCoachingScale,
  fieldCoachingSections,
  fieldCoachingSubtitle,
  fieldCoachingTitle,
  fieldCoachingVisitTypes,
  repDevelopmentAcknowledge,
  type FieldCoachingVisitType,
} from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

import { PlanRowsEditor, ReadOnlyField, ReadOnlyText, WizardFooter, useRepDevelopmentSave, type PlanField } from "./rep-development-client";
import { Figure, FigureStrip, RailNote, Score, StatusText, formatFormDate, formatSignedDay } from "./rep-development-parts";

const STEPS: FormWizardStep[] = [
  { label: "Visit", description: "Who, where and when", title: "The Visit" },
  { label: "Skills", description: "1 to 4, or not observed", title: fieldCoachingLabels.skillsAssessment },
  { label: "Plan", description: "Strengths, priorities, actions", title: "Summary And Development Plan" },
  { label: "Sign-off", description: "Comments and acknowledgement", title: "Sign-off" },
];

const scaleOptions = fieldCoachingScale.map((entry) => ({
  label: String(entry.score),
  title: `${entry.score} - ${entry.label}`,
  value: entry.score,
}));

const actionPlanColumns: readonly PlanField[] = [
  { key: "area", label: fieldCoachingLabels.developmentArea },
  { key: "action", label: fieldCoachingLabels.agreedAction },
  { key: "support", label: fieldCoachingLabels.supportFromDm },
  { key: "deadline", label: fieldCoachingLabels.deadline, type: "date" },
];

function levelName(level: number | null): string {
  return level === null ? "-" : (fieldCoachingScale.find((entry) => entry.score === level)?.label ?? "-");
}

function ScaleKey() {
  return (
    <div className="border border-slate-200">
      <FormBlockHeader label="Rating scale" />
      <dl className="grid grid-cols-2 sm:grid-cols-5">
        {fieldCoachingScale.map((entry) => (
          <div key={entry.score} className="flex items-center gap-2 border-b border-r border-slate-100 px-3 py-2.5">
            <dt className="flex h-7 w-7 shrink-0 items-center justify-center bg-slate-900 text-xs font-black tabular-nums text-white">
              {entry.score}
            </dt>
            <dd className="min-w-0 break-words text-xs font-bold text-slate-800">{entry.label}</dd>
          </div>
        ))}
        <div className="col-span-2 flex items-center gap-2 px-3 py-2.5 sm:col-span-1">
          <dt className="flex h-7 shrink-0 items-center justify-center border border-dashed border-slate-300 px-2 text-phx-2xs font-black uppercase text-slate-500">
            {fieldCoachingNotObserved.short}
          </dt>
          <dd className="min-w-0 break-words text-xs font-bold text-slate-800">{fieldCoachingNotObserved.label}</dd>
        </div>
      </dl>
    </div>
  );
}

function ReportEditor({
  record,
  report,
  variant,
  onClose,
  presetDate,
}: {
  record: RepDevelopmentRecord;
  report: FieldCoachingReportView | null;
  variant: "portal" | "admin";
  onClose: (notice?: string) => void;
  /** The planned day a new report is written for, from the owed list. */
  presetDate?: string | null;
}) {
  const { error, save, saving, setError } = useRepDevelopmentSave(record.rep.hrId, record.year);
  const [step, setStep] = useState(1);
  const [visitDate, setVisitDate] = useState(report?.visitDate ?? presetDate ?? record.today);
  const [visitType, setVisitType] = useState<FieldCoachingVisitType>(report?.visitType ?? "coaching");
  const [territory, setTerritory] = useState(report?.territory || record.rep.territory || "");
  const [callsObserved, setCallsObserved] = useState(report?.callsObserved === null || report === null ? "" : String(report.callsObserved));
  const [specialties, setSpecialties] = useState(report?.specialties ?? "");
  const [scores, setScores] = useState<RatingMap>(() => ({ ...(report?.scores ?? {}) }));
  const [observations, setObservations] = useState<TextMap>(() => ({ ...(report?.observations ?? {}) }));
  const [keyStrengths, setKeyStrengths] = useState(report?.keyStrengths ?? "");
  const [priorityAreas, setPriorityAreas] = useState(report?.priorityAreas ?? "");
  const [actionPlan, setActionPlan] = useState<PlanRow[]>(() => report?.actionPlan.map((row) => ({ ...row })) ?? []);
  const [nextVisitDate, setNextVisitDate] = useState(report?.nextVisitDate ?? "");
  const [followUpFocus, setFollowUpFocus] = useState(report?.followUpFocus ?? "");
  const [repComments, setRepComments] = useState(report?.repComments ?? "");
  const [offPlanCode, setOffPlanCode] = useState("");
  const [offPlanOther, setOffPlanOther] = useState("");

  const canEdit = report ? report.canEdit : record.viewer.canFill;
  const canComment = Boolean(report?.canComment);
  const canTmAcknowledge = Boolean(report?.canTmAcknowledge);
  const canSecondLineAcknowledge = Boolean(report?.canSecondLineAcknowledge);
  const readOnly = !canEdit;
  const summary = useMemo(() => summarizeFieldCoaching(scores), [scores]);
  const busy = saving !== null;
  // A day the rep confirmed with him that was not in his plan: the report is shared with why he changed it.
  const offPlanDay =
    canEdit && !report?.sharedAt && !report?.offPlanReason
      ? (record.coaching.owedDays.find((day) => day.kind === "report" && day.offPlan && day.date === visitDate) ?? null)
      : null;

  const setScore = (key: string, value: number | null) => {
    setScores((current) => {
      const next = { ...current };
      if (value === null) delete next[key];
      else next[key] = value;
      return next;
    });
  };

  const changeStep = (next: number) => {
    setError(null);
    setStep(Math.min(Math.max(next, 1), STEPS.length));
  };

  const saveReport = async (share: boolean) => {
    const calls = callsObserved.trim() === "" ? null : Number(callsObserved);
    const offPlan = offPlanDay && offPlanCode ? parseFieldCoachingReason(offPlanCode, offPlanOther) : null;
    if (offPlan && !offPlan.ok) {
      setError(offPlan.error);
      return;
    }
    if (share && offPlanDay && !offPlan) {
      setError("This day was not in your plan. Choose why you changed it before you share the report.");
      setStep(1);
      return;
    }
    const saved = await save("coaching", "save", {
      actionPlan,
      callsObserved: calls,
      followUpFocus,
      keyStrengths,
      nextVisitDate: nextVisitDate || null,
      observations,
      offPlanReason: offPlan ? offPlanOther : null,
      offPlanReasonCode: offPlan ? offPlanCode : null,
      priorityAreas,
      reportId: report?.id ?? null,
      scores,
      share,
      specialties,
      territory,
      visitDate,
      visitType,
    });
    if (saved) onClose(share ? "The report is saved and shared with the Medical Representative." : "The report is saved as a draft.");
  };

  const saveComment = async (acknowledge: boolean) => {
    if (!report) return;
    const saved = await save("coaching", "rep-comment", { acknowledge, repComments, reportId: report.id });
    if (saved) onClose(acknowledge ? "You acknowledged the report." : "Your comments are saved.");
  };

  const acknowledgeInChain = async () => {
    if (!report) return;
    const saved = await save("coaching", canTmAcknowledge ? "tm-acknowledge" : "second-line-acknowledge", { reportId: report.id });
    if (saved) onClose("You acknowledged the report.");
  };

  const actions = canEdit ? (
    <>
      <button className={phxButtonPrimaryClassName} disabled={busy} onClick={() => void saveReport(false)} type="button">
        {busy ? "Saving" : report?.sharedAt ? "Save changes" : "Save draft"}
      </button>
      {report?.sharedAt ? null : (
        <button className={phxButtonAccentClassName} disabled={busy} onClick={() => void saveReport(true)} type="button">
          Share with the rep
        </button>
      )}
    </>
  ) : canComment && step === STEPS.length ? (
    <>
      <button className={phxButtonPrimaryClassName} disabled={busy} onClick={() => void saveComment(false)} type="button">
        Save comments
      </button>
      <button className={phxButtonAccentClassName} disabled={busy} onClick={() => void saveComment(true)} type="button">
        Acknowledge
      </button>
    </>
  ) : (canTmAcknowledge || canSecondLineAcknowledge) && step === STEPS.length ? (
    <button className={phxButtonAccentClassName} disabled={busy} onClick={() => void acknowledgeInChain()} type="button">
      {busy ? "Saving" : "Acknowledge"}
    </button>
  ) : null;

  const badge = readOnly ? (
    <span className="inline-flex w-fit items-center gap-1.5 border border-slate-200 bg-slate-50 px-2.5 py-1 text-phx-2xs font-black uppercase tracking-[0.18em] text-slate-500">
      <Lock className="h-3.5 w-3.5 text-orange-500" />
      Read only
    </span>
  ) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button className={phxButtonGhostClassName} onClick={() => onClose()} type="button">
          All reports
        </button>
        {report ? <StatusText status={report.status} /> : <span className="text-sm font-bold text-slate-500">New report</span>}
      </div>
      <FigureStrip>
        <Figure label={fieldCoachingLabels.overallAverage}>
          <Score value={summary.overallAverage} />
        </Figure>
        <Figure label={fieldCoachingLabels.overallLevel}>{levelName(summary.overallLevel)}</Figure>
        <Figure label="Skills rated">
          {summary.rated}
          <span className="text-base font-bold text-slate-400"> / {summary.total}</span>
        </Figure>
        <Figure label={fieldCoachingHeaderLabels.visitDate}>{formatFormDate(visitDate) || "-"}</Figure>
      </FigureStrip>
      <FormWizard
        badge={badge}
        canJump={() => true}
        className={variant === "admin" ? adminPanelClassName : undefined}
        description={`${record.rep.name}. ${fieldCoachingSubtitle}.`}
        error={error}
        footer={<WizardFooter actions={actions} onStepChange={changeStep} step={step} total={STEPS.length} />}
        footnote="The Medical Representative sees this report only after you share it."
        header="strip"
        onStepChange={changeStep}
        step={step}
        steps={STEPS}
      >
        {step === 1 && (
          <div className="space-y-6">
            <div className={phxFieldGridClassName}>
              <ReadOnlyField label={fieldCoachingHeaderLabels.rep} value={record.rep.name} />
              <ReadOnlyField
                label={fieldCoachingHeaderLabels.districtManager}
                value={report?.coachName ?? record.viewer.name ?? record.rep.managerName ?? ""}
              />
              <ReadOnlyField label={fieldCoachingHeaderLabels.line} value={report?.lineName || record.rep.lineName || ""} />
              {readOnly ? (
                <>
                  <ReadOnlyField label={fieldCoachingHeaderLabels.territory} value={territory} />
                  <ReadOnlyField label={fieldCoachingHeaderLabels.visitDate} value={formatFormDate(visitDate)} />
                  <ReadOnlyField label={fieldCoachingHeaderLabels.visitType} value={fieldCoachingVisitTypes[visitType]} />
                  <ReadOnlyField label={fieldCoachingHeaderLabels.callsObserved} value={callsObserved} />
                  <ReadOnlyField label={fieldCoachingHeaderLabels.specialties} value={specialties} />
                </>
              ) : (
                <>
                  <FormField htmlFor="fcr-territory" label={fieldCoachingHeaderLabels.territory}>
                    <input
                      className={phxFieldClassName}
                      id="fcr-territory"
                      maxLength={200}
                      onChange={(event) => setTerritory(event.target.value)}
                      value={territory}
                    />
                  </FormField>
                  <FormField htmlFor="fcr-date" label={fieldCoachingHeaderLabels.visitDate} required>
                    <input
                      className={phxFieldClassName}
                      id="fcr-date"
                      max={record.today}
                      onChange={(event) => setVisitDate(event.target.value)}
                      type="date"
                      value={visitDate}
                    />
                  </FormField>
                  <FormField htmlFor="fcr-type" label={fieldCoachingHeaderLabels.visitType}>
                    <select
                      className={phxSelectClassName}
                      id="fcr-type"
                      onChange={(event) => setVisitType(event.target.value as FieldCoachingVisitType)}
                      value={visitType}
                    >
                      {(Object.keys(fieldCoachingVisitTypes) as FieldCoachingVisitType[]).map((key) => (
                        <option key={key} value={key}>
                          {fieldCoachingVisitTypes[key]}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField htmlFor="fcr-calls" label={fieldCoachingHeaderLabels.callsObserved}>
                    <input
                      className={cn(phxFieldClassName, "tabular-nums")}
                      id="fcr-calls"
                      inputMode="numeric"
                      max={60}
                      min={0}
                      onChange={(event) => setCallsObserved(event.target.value)}
                      step={1}
                      type="number"
                      value={callsObserved}
                    />
                  </FormField>
                  <FormField htmlFor="fcr-specialties" label={fieldCoachingHeaderLabels.specialties}>
                    <input
                      className={phxFieldClassName}
                      id="fcr-specialties"
                      maxLength={300}
                      onChange={(event) => setSpecialties(event.target.value)}
                      value={specialties}
                    />
                  </FormField>
                </>
              )}
            </div>
            {offPlanDay ? (
              <div className="space-y-3 border border-l-4 border-slate-200 border-l-orange-500 bg-white p-4">
                <p className="text-sm font-black text-slate-900">Not in your plan</p>
                <p className="text-xs leading-relaxed text-slate-600">
                  {record.rep.name} recorded a double visit with you on {offPlanDay.label}, but this day was not in your weekly plan. Choose why you
                  changed it. It is needed before you share the report.
                </p>
                <ReasonPicker code={offPlanCode} id="fcr-off-plan" onCode={setOffPlanCode} onOther={setOffPlanOther} other={offPlanOther} />
              </div>
            ) : report?.offPlanReason && !record.viewer.isRep ? (
              <ReadOnlyField label="Not in the plan: why it changed" value={report.offPlanReason} />
            ) : null}
            <ScaleKey />
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            {fieldCoachingSections.map((section) => {
              const average = summary.sections.find((entry) => entry.key === section.key)?.average ?? null;
              return (
                <div key={section.key} className="border border-slate-200">
                  <FormBlockHeader
                    action={
                      <span className="shrink-0 text-phx-2xs font-black uppercase tracking-wide text-slate-500">
                        {fieldCoachingLabels.sectionAverage}{" "}
                        <span className="text-sm text-slate-900">
                          <Score value={average} />
                        </span>
                      </span>
                    }
                    label={
                      <span className="break-words">
                        <span className="tabular-nums text-slate-400">{section.number}.</span> {section.name}
                      </span>
                    }
                  />
                  <div className="divide-y divide-slate-100">
                    {section.skills.map((skill) => (
                      <div key={skill.key} className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between">
                        <p className="min-w-0 break-words text-sm font-semibold text-slate-800">{skill.name}</p>
                        <RatingScale
                          ariaLabel={`${skill.name}: rating from 1 to 4`}
                          className="w-full shrink-0 md:w-80"
                          columns={4}
                          disabled={readOnly}
                          emptyLabel={fieldCoachingNotObserved.short}
                          onChange={(next) => setScore(skill.key, next)}
                          options={scaleOptions}
                          value={scores[skill.key] ?? null}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="border-t border-slate-100 p-4">
                    {readOnly ? (
                      <ReadOnlyText label={fieldCoachingLabels.observations} value={observations[section.key] ?? ""} />
                    ) : (
                      <FormField htmlFor={`fcr-observations-${section.key}`} label={fieldCoachingLabels.observations}>
                        <textarea
                          className={phxTextareaClassName}
                          id={`fcr-observations-${section.key}`}
                          maxLength={1200}
                          onChange={(event) => setObservations((current) => ({ ...current, [section.key]: event.target.value }))}
                          rows={2}
                          value={observations[section.key] ?? ""}
                        />
                      </FormField>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="border border-slate-200">
              <FormBlockHeader label={fieldCoachingLabels.scoreSummary} />
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col />
                  <col className="w-28" />
                </colgroup>
                <thead>
                  <tr className={surveyHeadRow}>
                    <th className={surveyHeadCell}>{fieldCoachingLabels.section}</th>
                    <th className={cn(surveyHeadCell, "text-right")}>{fieldCoachingLabels.average}</th>
                  </tr>
                </thead>
                <tbody>
                  {fieldCoachingSections.map((section) => (
                    <tr key={section.key} className={surveyBodyRow}>
                      <td className={surveyBodyCell}>
                        {section.number}. {section.name}
                      </td>
                      <td className={cn(surveyBodyCell, "text-right font-bold")}>
                        <Score value={summary.sections.find((entry) => entry.key === section.key)?.average} />
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-900 bg-white">
                    <td className={cn(surveyBodyCell, "font-black")}>{fieldCoachingLabels.overallAverage}</td>
                    <td className={cn(surveyBodyCell, "text-right font-black")}>
                      <Score value={summary.overallAverage} />
                    </td>
                  </tr>
                  <tr className="bg-white">
                    <td className={cn(surveyBodyCell, "font-black")}>{fieldCoachingLabels.overallLevel}</td>
                    <td className={cn(surveyBodyCell, "text-right font-black")}>{levelName(summary.overallLevel)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {readOnly ? (
              <>
                <ReadOnlyText label={fieldCoachingLabels.keyStrengths} value={keyStrengths} />
                <ReadOnlyText label={fieldCoachingLabels.priorityAreas} value={priorityAreas} />
              </>
            ) : (
              <>
                <FormField htmlFor="fcr-strengths" label={fieldCoachingLabels.keyStrengths}>
                  <textarea
                    className={phxTextareaClassName}
                    id="fcr-strengths"
                    maxLength={2000}
                    onChange={(event) => setKeyStrengths(event.target.value)}
                    rows={3}
                    value={keyStrengths}
                  />
                </FormField>
                <FormField htmlFor="fcr-priorities" label={fieldCoachingLabels.priorityAreas}>
                  <textarea
                    className={phxTextareaClassName}
                    id="fcr-priorities"
                    maxLength={2000}
                    onChange={(event) => setPriorityAreas(event.target.value)}
                    rows={3}
                    value={priorityAreas}
                  />
                </FormField>
              </>
            )}
            <PlanRowsEditor
              addLabel="Add an action"
              disabled={readOnly}
              emptyText="No actions agreed yet."
              fields={actionPlanColumns}
              maxRows={6}
              onChange={setActionPlan}
              rows={actionPlan}
              title={fieldCoachingLabels.actionPlan}
            />
            <div className={phxFieldGridClassName}>
              {readOnly ? (
                <>
                  <ReadOnlyField label={fieldCoachingLabels.nextVisit} value={formatFormDate(nextVisitDate)} />
                  <ReadOnlyField label={fieldCoachingLabels.followUpFocus} value={followUpFocus} />
                </>
              ) : (
                <>
                  <FormField htmlFor="fcr-next" label={fieldCoachingLabels.nextVisit}>
                    <input
                      className={phxFieldClassName}
                      id="fcr-next"
                      onChange={(event) => setNextVisitDate(event.target.value)}
                      type="date"
                      value={nextVisitDate}
                    />
                  </FormField>
                  <FormField htmlFor="fcr-focus" label={fieldCoachingLabels.followUpFocus}>
                    <input
                      className={phxFieldClassName}
                      id="fcr-focus"
                      maxLength={600}
                      onChange={(event) => setFollowUpFocus(event.target.value)}
                      value={followUpFocus}
                    />
                  </FormField>
                </>
              )}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div className={phxFieldGridClassName}>
              <ReadOnlyField
                hint={report?.sharedAt ? `Shared on ${formatSignedDay(report.sharedAt)}` : "Not shared yet"}
                label={fieldCoachingLabels.managerSignature}
                value={report?.coachName ?? record.viewer.name ?? ""}
              />
              <ReadOnlyField
                hint={report?.repAcknowledgedAt ? `Acknowledged on ${formatSignedDay(report.repAcknowledgedAt)}` : "Not acknowledged yet"}
                label={fieldCoachingLabels.repSignature}
                value={report?.repAcknowledgedAt ? record.rep.name : ""}
              />
              <ReadOnlyField
                hint={report?.tmAcknowledgedAt ? `Acknowledged on ${formatSignedDay(report.tmAcknowledgedAt)}` : "Not acknowledged yet"}
                label={fieldCoachingLabels.trainingManagerSignature}
                value={report?.tmName ?? ""}
              />
              <ReadOnlyField
                hint={
                  report?.secondLineAcknowledgedAt ? `Acknowledged on ${formatSignedDay(report.secondLineAcknowledgedAt)}` : "Not acknowledged yet"
                }
                label={fieldCoachingLabels.secondLineSignature}
                value={report?.secondLineName ?? ""}
              />
            </div>
            {canTmAcknowledge ? <RailNote tone="orange">{repDevelopmentAcknowledge.trainingManager}</RailNote> : null}
            {canSecondLineAcknowledge ? <RailNote tone="orange">{repDevelopmentAcknowledge.secondLine}</RailNote> : null}
            {canComment ? (
              <>
                <FormField htmlFor="fcr-rep-comments" label={fieldCoachingLabels.repComments}>
                  <textarea
                    className={phxTextareaClassName}
                    id="fcr-rep-comments"
                    maxLength={2000}
                    onChange={(event) => setRepComments(event.target.value)}
                    rows={4}
                    value={repComments}
                  />
                </FormField>
                <RailNote tone="orange">{repDevelopmentAcknowledge.rep} Once you acknowledge, the report is closed.</RailNote>
              </>
            ) : (
              <ReadOnlyText label={fieldCoachingLabels.repComments} value={report?.repComments ?? ""} />
            )}
            {canEdit && !report?.sharedAt ? (
              <RailNote>Save a draft to keep working, or share the report so the Medical Representative can read it and comment.</RailNote>
            ) : null}
          </div>
        )}
      </FormWizard>
    </div>
  );
}

/** Takes `report` (and its `date`) out of the address once the report it named is closed, so a reload shows the list. */
function clearReportRequest() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("report") && !url.searchParams.has("date")) return;
  url.searchParams.delete("report");
  url.searchParams.delete("date");
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

/** The owner's short list (plan-gate.ts FIELD_COACHING_REASONS), and a typed reason for Other. */
function ReasonPicker({
  id,
  code,
  other,
  onCode,
  onOther,
}: {
  id: string;
  code: string;
  other: string;
  onCode: (code: string) => void;
  onOther: (text: string) => void;
}) {
  return (
    <div className="space-y-3">
      <FormField htmlFor={`${id}-code`} label="Reason" required>
        <select className={phxSelectClassName} id={`${id}-code`} onChange={(event) => onCode(event.target.value)} value={code}>
          <option value="">Choose a reason</option>
          {FIELD_COACHING_REASONS.map((reason) => (
            <option key={reason.code} value={reason.code}>
              {reason.label}
            </option>
          ))}
        </select>
      </FormField>
      {code === "other" ? (
        <FormField htmlFor={`${id}-other`} label={`Write the reason (at least ${FIELD_COACHING_OTHER_MIN} characters)`} required>
          <textarea
            className={phxTextareaClassName}
            id={`${id}-other`}
            maxLength={FIELD_COACHING_OTHER_MAX}
            onChange={(event) => onOther(event.target.value)}
            rows={3}
            value={other}
          />
        </FormField>
      ) : null}
    </div>
  );
}

/**
 * Everything this District Manager still owes for this rep (plan-gate.ts): a report for each day the rep
 * recorded a double visit with him, why he changed his plan for such a day he had not planned, and why he
 * did not go out on a planned day the rep recorded nothing for. His next weekly plan waits for them.
 */
function OwedDays({
  record,
  onWrite,
  onNotice,
}: {
  record: RepDevelopmentRecord;
  onWrite: (open: string, date: string) => void;
  onNotice: (message: string) => void;
}) {
  const { error, save, saving, setError } = useRepDevelopmentSave(record.rep.hrId, record.year);
  const [explaining, setExplaining] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [other, setOther] = useState("");
  const owed = record.coaching.owedDays;
  if (owed.length === 0) return null;

  const keyOf = (day: (typeof owed)[number]) => `${day.date}|${day.kind}`;

  const giveReason = async (day: (typeof owed)[number]) => {
    const picked = parseFieldCoachingReason(code, other);
    if (!picked.ok) {
      setError(picked.error);
      return;
    }
    const saved =
      day.kind === "offPlanReason"
        ? await save("coaching", "off-plan-reason", { reason: other, reasonCode: code, reportId: day.sharedReportId })
        : await save("coaching", "not-held", { reason: other, reasonCode: code, visitDate: day.date });
    if (saved) {
      setExplaining(null);
      setCode("");
      setOther("");
      onNotice(day.kind === "offPlanReason" ? "The reason you changed your plan is recorded." : "The reason you did not go out is recorded.");
    }
  };

  return (
    <section className="border border-l-4 border-slate-200 border-l-orange-500 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-black text-slate-900">
          <CalendarClock className="h-4 w-4 shrink-0 text-orange-500" />
          Owed before your next weekly plan
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          A day counts once {record.rep.name} records a double visit with you. Write the report for each of those days, and choose a reason for
          each planned day without one. You can send next week&apos;s plan once all of these are done.
        </p>
      </div>
      <ul className="divide-y divide-slate-200">
        {owed.map((day) => (
          <li key={keyOf(day)} className="space-y-3 px-4 py-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="break-words text-sm font-black text-slate-900">
                  {day.label}
                  {day.offPlan ? (
                    <span className="ml-2 border border-orange-300 px-1.5 py-0.5 text-phx-2xs font-black uppercase tracking-[0.14em] text-orange-700">
                      Not in your plan
                    </span>
                  ) : null}
                  {day.draftReportId ? <span className="ml-2 text-xs font-bold text-slate-500">Draft started</span> : null}
                </p>
                <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">{day.kindLabel}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {day.kind === "report" ? (
                  <button className={phxButtonAccentClassName} onClick={() => onWrite(day.draftReportId ?? "new", day.date)} type="button">
                    {day.draftReportId ? "Finish the report" : "Write the report"}
                  </button>
                ) : (
                  <button
                    className={phxButtonAccentClassName}
                    onClick={() => {
                      setError(null);
                      setCode("");
                      setOther("");
                      setExplaining(explaining === keyOf(day) ? null : keyOf(day));
                    }}
                    type="button"
                  >
                    Choose why
                  </button>
                )}
              </div>
            </div>
            {explaining === keyOf(day) ? (
              <div className="space-y-3 border border-slate-200 bg-slate-50 p-3">
                {day.kind === "reason" ? (
                  <p className="text-xs leading-relaxed text-slate-600">
                    If you did go out with {day.repName} that day, ask {day.repName} to record the double visit instead. The report is then owed
                    for it.
                  </p>
                ) : null}
                <ReasonPicker code={code} id={`fcr-reason-${day.date}`} onCode={setCode} onOther={setOther} other={other} />
                {error ? <p className="text-sm font-semibold text-red-700">{error}</p> : null}
                <div className="flex flex-wrap gap-2">
                  <button className={phxButtonPrimaryClassName} disabled={saving !== null} onClick={() => void giveReason(day)} type="button">
                    {saving !== null ? "Saving" : "Record the reason"}
                  </button>
                  <button className={phxButtonGhostClassName} onClick={() => setExplaining(null)} type="button">
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FieldCoachingReportForm({ record, variant = "portal" }: { record: RepDevelopmentRecord; variant?: "portal" | "admin" }) {
  const reports = record.coaching.reports;
  // THE ADDRESS CAN NAME THE REPORT TO OPEN (`?report=new`, `draft`, `latest` or a report's id): the
  // list's coaching cell and every "next step" link land on the report itself, not on the list of them.
  // Only a report this viewer was sent can be opened, and "new" only by somebody who fills.
  const searchParams = useSearchParams();
  const requested = searchParams.get("report");
  const requestedDate = searchParams.get("date");
  const [presetDate, setPresetDate] = useState<string | null>(() => (/^\d{4}-\d{2}-\d{2}$/.test(requestedDate ?? "") ? requestedDate : null));
  const [open, setOpen] = useState<string | null>(() => repDevelopmentReportToOpen(requested, reports, record.viewer.canFill));
  const [seenRequest, setSeenRequest] = useState(requested);
  if (requested !== seenRequest) {
    setSeenRequest(requested);
    const asked = repDevelopmentReportToOpen(requested, reports, record.viewer.canFill);
    if (asked) setOpen(asked);
  }
  const [notice, setNotice] = useState<string | null>(null);
  const average = record.coaching.yearAverage;

  if (open !== null) {
    const report = open === "new" ? null : (reports.find((entry) => entry.id === open) ?? null);
    return (
      <ReportEditor
        key={open}
        onClose={(message) => {
          setNotice(message ?? null);
          setOpen(null);
          setPresetDate(null);
          clearReportRequest();
        }}
        presetDate={report ? null : presetDate}
        record={record}
        report={report}
        variant={variant}
      />
    );
  }

  return (
    <div className="space-y-4">
      {notice ? (
        <p className="flex items-start gap-2 border border-l-4 border-slate-200 border-l-emerald-600 bg-white px-4 py-3 text-sm font-semibold text-slate-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          {notice}
        </p>
      ) : null}
      <OwedDays
        onNotice={setNotice}
        onWrite={(target, date) => {
          setNotice(null);
          setPresetDate(date);
          setOpen(target);
        }}
        record={record}
      />
      <FigureStrip>
        <Figure label={`Reports in ${record.year}`}>{average.count}</Figure>
        <Figure label={fieldCoachingLabels.overallAverage} note={average.count > 1 ? "Average of the reports" : undefined}>
          <Score value={average.overallAverage} />
        </Figure>
        <Figure label="Last visit">{formatFormDate(reports[0]?.visitDate) || "-"}</Figure>
        <Figure label={fieldCoachingLabels.nextVisit}>{formatFormDate(reports[0]?.nextVisitDate) || "-"}</Figure>
      </FigureStrip>
      <SurveyPanel
        action={
          record.viewer.canFill ? (
            <button className={phxButtonAccentClassName} onClick={() => setOpen("new")} type="button">
              <FilePlus2 className="h-4 w-4" />
              New report
            </button>
          ) : undefined
        }
        lead={fieldCoachingSubtitle}
        title={fieldCoachingTitle}
      >
        {reports.length === 0 ? (
          <p className="text-sm text-slate-600">
            {record.viewer.isRep
              ? "No Field Coaching Report has been shared with you yet."
              : record.viewer.canFill
                ? "No report yet. Start one after your next coaching visit."
                : "No Field Coaching Report has been written yet."}
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 border border-slate-200">
            {reports.map((report) =>
              report.notHeldReason ? (
                <li key={report.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-black text-slate-900">{formatFormDate(report.visitDate)} · Planned visit</p>
                    <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">
                      {report.coachName} · {fieldCoachingLabels.notHeldReason}: {report.notHeldReason}
                    </p>
                  </div>
                  <StatusText className="shrink-0 text-sm" status={report.status} />
                </li>
              ) : (
              <li key={report.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="break-words text-sm font-black text-slate-900">
                    {formatFormDate(report.visitDate)} · {fieldCoachingVisitTypes[report.visitType]}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">
                    {report.coachName} · {fieldCoachingLabels.overallAverage}{" "}
                    <span className="font-bold text-slate-900">
                      <Score value={report.summary.overallAverage} />
                    </span>{" "}
                    · {report.summary.rated} of {report.summary.total} skills rated
                  </p>
                  {report.offPlanReason && !record.viewer.isRep ? (
                    <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">Not in the plan: {report.offPlanReason}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <StatusText className="text-sm" status={report.status} />
                  <button className={phxButtonGhostClassName} onClick={() => setOpen(report.id)} type="button">
                    {report.canEdit
                      ? "Open"
                      : report.canComment
                        ? "Read and comment"
                        : report.canTmAcknowledge || report.canSecondLineAcknowledge
                          ? "Read and acknowledge"
                          : "Read"}
                  </button>
                </div>
              </li>
              ),
            )}
          </ul>
        )}
      </SurveyPanel>
    </div>
  );
}
