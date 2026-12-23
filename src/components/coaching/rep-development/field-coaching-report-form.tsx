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
// MADE TO BE FILLED IN PROPERLY, FAST, ON A PHONE (owner, 13 Dec 2026, parts A to D):
//   - every skill is rated 1 to 4 or marked N/O on purpose; the Sign-off step lists what is still
//     missing before he may share (coaching-chain.ts, coachingReportShareProblems — the server asks
//     the same rule again), each item with a button to its step;
//   - the visit opens with what was agreed last visit, each action marked Done, Partly or Not yet;
//   - Phoenix CRM fills the calls observed, the specialties and the next visit into empty boxes only;
//     the lowest scores are offered as priorities; a new action's deadline starts on the next visit;
//   - the score summary shows the last visit beside this one; the four acknowledgements sit on a
//     tracker above every report; Print writes Salma's three pages in the house identity (print.ts);
//   - every change is kept in this browser until the report is saved, and offered back on reopening.
//
// THE TRAINING MANAGER'S ACTION UNDER EACH SKILL (Salma Labib, 15 Dec 2026): from the share until the
// Training Manager acknowledges, a box under every skill says what to work on at the next visit (never
// product and medical knowledge, the Product Manager's). The rep and the District Manager read it under
// the skill and on the Plan step; the District Manager's next report shows it beside the same skill.
//
// Every word comes from vocabulary.ts. The shell is the one form design (FormWizard).

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, CalendarClock, Check, CheckCircle2, FilePlus2, Lock, Minus, Plus, Printer } from "lucide-react";

import {
  FormBlockHeader,
  FormField,
  FormWizard,
  type FormWizardStep,
  phxButtonAccentClassName,
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
  phxFieldGridClassName,
  phxSelectClassName,
  phxTextareaClassName,
} from "@/components/ui/form-kit";
import { phxCheckTileClassName } from "@/components/ui/form-tokens";
import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { SurveyPanel, surveyBodyCell, surveyBodyRow, surveyHeadCell, surveyHeadRow } from "@/components/coaching/skills-survey/skills-survey-parts";
import {
  buildFollowUp,
  fieldCoachingTrend,
  formatScore,
  listTrainingManagerActions,
  normalizeTrainingManagerActions,
  previousFieldCoachingReport,
  priorityAreaLines,
  sameTrainingManagerActions,
  suggestFieldCoachingPriorities,
  summarizeFieldCoaching,
  unratedSkillsOfSection,
  type FieldCoachingFollowUpItem,
  type FieldCoachingPrioritySuggestion,
  type PlanRow,
  type RatingMap,
  type TextMap,
} from "@/lib/coaching/rep-development/calculations";
import { coachingReportShareProblems, PRIORITY_AREAS_MAX, type CoachingShareProblem } from "@/lib/coaching/rep-development/coaching-chain";
import {
  FIELD_COACHING_OTHER_MAX,
  FIELD_COACHING_OTHER_MIN,
  FIELD_COACHING_REASONS,
  parseFieldCoachingReason,
} from "@/lib/coaching/rep-development/plan-gate";
import { repDevelopmentReportToOpen } from "@/lib/coaching/rep-development/next-step";
import { doubleVisitDayLabel, suggestedVisitDate, type DoubleVisitDay, type FieldCoachingPrefill } from "@/lib/coaching/rep-development/prefill";
import { fieldCoachingPrintHtml } from "@/lib/coaching/rep-development/print";
import type { FieldCoachingReportView, RepDevelopmentRecord } from "@/lib/coaching/rep-development/service";
import {
  FIELD_COACHING_ACTION_MAX,
  FIELD_COACHING_NEXT_VISIT_MAX,
  fieldCoachingActionLabels,
  fieldCoachingActionSkillKeys,
  fieldCoachingChainSteps,
  fieldCoachingChainStepsByTrainingManager,
  fieldCoachingFollowUpLabels,
  fieldCoachingFollowUpOutcomes,
  fieldCoachingHeaderLabels,
  fieldCoachingLabels,
  fieldCoachingNextVisitLabels,
  fieldCoachingNotObserved,
  fieldCoachingScale,
  fieldCoachingSections,
  fieldCoachingSubtitle,
  fieldCoachingTitle,
  fieldCoachingVisitTypes,
  repDevelopmentAcknowledge,
  type FieldCoachingFollowUpOutcome,
  type FieldCoachingVisitType,
} from "@/lib/coaching/rep-development/vocabulary";
import { stableEnGbFormatter } from "@/lib/format/cairo-datetime";
import { cn } from "@/lib/utils";

import { PlanRowsEditor, ReadOnlyField, ReadOnlyText, WizardFooter, useRepDevelopmentSave, type PlanField } from "./rep-development-client";
import { Figure, FigureStrip, RailNote, Score, StatusText, formatFormDate, formatSignedDay } from "./rep-development-parts";

const STEPS: FormWizardStep[] = [
  { label: "Visit", description: "The visit and last visit's actions", title: "The Visit" },
  { label: "Skills", description: "1 to 4, or N/O", title: fieldCoachingLabels.skillsAssessment },
  { label: "Plan", description: "Strengths, priorities, actions", title: "Summary And Development Plan" },
  { label: "Sign-off", description: "Checklist and acknowledgement", title: "Sign-off" },
];

const actionPlanColumns: readonly PlanField[] = [
  { key: "area", label: fieldCoachingLabels.developmentArea },
  { key: "action", label: fieldCoachingLabels.agreedAction },
  { key: "support", label: fieldCoachingLabels.supportFromDm },
  { key: "deadline", label: fieldCoachingLabels.deadline, type: "date" },
];

const followUpOutcomeKeys = Object.keys(fieldCoachingFollowUpOutcomes) as FieldCoachingFollowUpOutcome[];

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

// ─── One skill: four score tiles and N/O, the level named under the choice ─────

function SkillRating({
  name,
  score,
  notObserved,
  disabled,
  onScore,
  onNotObserved,
}: {
  name: string;
  score: number | null;
  notObserved: boolean;
  disabled: boolean;
  onScore: (score: number) => void;
  onNotObserved: () => void;
}) {
  const level = score === null ? null : fieldCoachingScale.find((entry) => entry.score === score);
  return (
    <div className="w-full shrink-0 md:w-80">
      <div aria-label={`${name}: rating from 1 to 4, or not observed`} className="grid grid-cols-5 gap-1.5" role="group">
        {fieldCoachingScale.map((entry) => {
          const checked = score === entry.score;
          return (
            <button
              key={entry.score}
              aria-label={`${entry.score} - ${entry.label}`}
              aria-pressed={checked}
              className={cn(
                phxCheckTileClassName(checked),
                "min-h-11 justify-center px-0 tabular-nums",
                checked && "font-black",
                disabled && "cursor-default opacity-70",
              )}
              disabled={disabled}
              onClick={() => onScore(entry.score)}
              title={`${entry.score} - ${entry.label}`}
              type="button"
            >
              {entry.score}
            </button>
          );
        })}
        <button
          aria-label={fieldCoachingNotObserved.label}
          aria-pressed={notObserved}
          className={cn(
            phxCheckTileClassName(notObserved),
            "min-h-11 justify-center px-0 text-xs",
            notObserved && "font-black",
            disabled && "cursor-default opacity-70",
          )}
          disabled={disabled}
          onClick={onNotObserved}
          title={fieldCoachingNotObserved.label}
          type="button"
        >
          {fieldCoachingNotObserved.short}
        </button>
      </div>
      <p className={cn("mt-1 text-xs font-semibold", level ? "text-slate-700" : "text-slate-400")}>
        {level ? `${level.score} · ${level.label}` : notObserved ? fieldCoachingNotObserved.label : "Not rated yet"}
      </p>
    </div>
  );
}

// ─── The Training Manager's action under a skill ───────────────────────────────

/** An action somebody reads: whose it is, then the words. */
function ActionNote({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0 border-l-2 border-orange-500 pl-3">
      <p className="break-words text-phx-2xs font-black uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-6 text-slate-900 [unicode-bidi:plaintext]" dir="auto">
        {text}
      </p>
    </div>
  );
}

/**
 * THE DAY HAS NO DOUBLE VISIT WITH HIM (owner, 20 Dec 2026): the calls and specialties come from the visits he
 * was on, so a day without one fills nothing. Say so, and offer his recent double visits with the rep.
 */
function DoubleVisitDays({
  days,
  onChoose,
  repName,
}: {
  days: readonly DoubleVisitDay[];
  onChoose: (date: string) => void;
  repName: string;
}) {
  return (
    <div className="space-y-3 border border-l-4 border-slate-200 border-l-slate-400 bg-white p-4">
      <p className="text-sm font-black text-slate-900">No double visit with you on this day in Phoenix CRM</p>
      <p className="text-xs leading-relaxed text-slate-600">
        {days.length > 0
          ? `The calls and specialties fill in from the visits you were on with ${repName}. Your recent double visits together that have no report yet:`
          : `The calls and specialties fill in from the visits you were on with ${repName}. You have no other double visit together without a report in the last month.`}
      </p>
      {days.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {days.map((day) => (
            <button key={day.date} className={phxButtonGhostClassName} onClick={() => onChoose(day.date)} type="button">
              <CalendarClock className="h-4 w-4" />
              {doubleVisitDayLabel(day)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ─── Against the last visit ────────────────────────────────────────────────────

function TrendMark({ current, previous }: { current: number | null | undefined; previous: number | null | undefined }) {
  const trend = fieldCoachingTrend(current, previous);
  if (trend === "up") return <ArrowUp aria-label="Up on the last visit" className="inline h-3.5 w-3.5 text-emerald-600" />;
  if (trend === "down") return <ArrowDown aria-label="Down on the last visit" className="inline h-3.5 w-3.5 text-red-600" />;
  if (trend === "same") return <Minus aria-label="The same as the last visit" className="inline h-3.5 w-3.5 text-slate-400" />;
  return null;
}

// ─── What was agreed at the last visit ─────────────────────────────────────────

function FollowUpBlock({
  items,
  previousVisitDate,
  readOnly,
  onMark,
}: {
  items: readonly FieldCoachingFollowUpItem[];
  previousVisitDate: string | null;
  readOnly: boolean;
  onMark: (index: number, patch: Partial<Pick<FieldCoachingFollowUpItem, "outcome" | "note">>) => void;
}) {
  return (
    <div className="border border-l-4 border-slate-200 border-l-orange-500">
      <FormBlockHeader
        action={
          previousVisitDate ? (
            <span className="shrink-0 text-phx-2xs font-black uppercase tracking-wide text-slate-500">Visit of {formatFormDate(previousVisitDate)}</span>
          ) : undefined
        }
        label={fieldCoachingFollowUpLabels.heading}
      />
      {items.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-600">{fieldCoachingFollowUpLabels.none}</p>
      ) : (
        <>
          {readOnly ? null : <p className="px-4 pt-3 text-xs leading-relaxed text-slate-600">{fieldCoachingFollowUpLabels.lead}</p>}
          <ol className="divide-y divide-slate-100">
            {items.map((item, index) => (
              <li key={`${index}-${item.action}`} className="space-y-2.5 px-4 py-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-black text-slate-900">
                    <span className="tabular-nums text-slate-400">{index + 1}.</span> {item.action || item.area}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">
                    {[item.area && item.action ? item.area : "", item.support ? `Support: ${item.support}` : "", item.deadline ? `Deadline ${formatFormDate(item.deadline)}` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {readOnly ? (
                  <p className="break-words text-sm text-slate-800">
                    <span className="font-black">
                      {item.outcome ? fieldCoachingFollowUpOutcomes[item.outcome as FieldCoachingFollowUpOutcome] : "Not marked"}
                    </span>
                    {item.note ? <span className="text-slate-600"> · {item.note}</span> : null}
                  </p>
                ) : (
                  <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:items-start">
                    <div aria-label={`${item.action || item.area}: ${fieldCoachingFollowUpLabels.outcome}`} className="grid grid-cols-3 gap-1.5" role="group">
                      {followUpOutcomeKeys.map((key) => {
                        const checked = item.outcome === key;
                        return (
                          <button
                            key={key}
                            aria-pressed={checked}
                            className={cn(phxCheckTileClassName(checked), "min-h-11 justify-center px-1 text-xs", checked && "font-black")}
                            onClick={() => onMark(index, { outcome: key })}
                            type="button"
                          >
                            {fieldCoachingFollowUpOutcomes[key]}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      aria-label={`${item.action || item.area}: ${fieldCoachingFollowUpLabels.note}`}
                      className={phxFieldClassName}
                      maxLength={600}
                      onChange={(event) => onMark(index, { note: event.target.value })}
                      placeholder={`${fieldCoachingFollowUpLabels.note} (optional)`}
                      value={item.note}
                    />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

// ─── The four acknowledgements, on every report ────────────────────────────────

type ChainPoint = { at: string | null; name: string };

function ChainTracker({ points, byTrainingManager = false }: { points: readonly ChainPoint[]; byTrainingManager?: boolean }) {
  const current = points.findIndex((point) => !point.at);
  const steps = byTrainingManager ? fieldCoachingChainStepsByTrainingManager : fieldCoachingChainSteps;
  return (
    <ol aria-label="Who has acknowledged this report" className="grid grid-cols-1 gap-px border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map((step, index) => {
        const point = points[index];
        const done = Boolean(point?.at);
        const waiting = index === current;
        return (
          <li key={step.key} className="flex min-w-0 items-start gap-3 bg-white px-4 py-3">
            <span
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center border text-xs font-black tabular-nums",
                done ? "border-emerald-600 bg-emerald-600 text-white" : waiting ? "border-orange-500 text-orange-600" : "border-slate-300 text-slate-500",
              )}
            >
              {done ? <Check className="h-4 w-4" /> : index + 1}
            </span>
            <span className="min-w-0">
              <span className="block break-words text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">{step.label}</span>
              <span className={cn("block break-words text-sm font-bold", done ? "text-slate-900" : "text-slate-500")}>
                {done ? point?.name || "-" : waiting ? (index === 0 ? "Not shared yet" : "Waiting") : "Next"}
              </span>
              {done ? <span className="block text-xs text-slate-500">{formatSignedDay(point?.at)}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ─── Before the report is shared ───────────────────────────────────────────────

function ShareChecklist({ problems, onGo }: { problems: readonly CoachingShareProblem[]; onGo: (step: number) => void }) {
  if (problems.length === 0) {
    return <RailNote tone="emerald">The report is complete. Share it with the Medical Representative when you are ready.</RailNote>;
  }
  return (
    <div className="border border-l-4 border-slate-200 border-l-orange-500">
      <FormBlockHeader
        action={<span className="shrink-0 text-phx-2xs font-black uppercase tracking-wide text-slate-500">{problems.length} to finish</span>}
        label="Before you share"
      />
      <ul className="divide-y divide-slate-100">
        {problems.map((problem, index) => (
          <li key={`${problem.step}-${index}`} className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="min-w-0 break-words text-sm text-slate-800">{problem.message}</p>
            <button className={cn(phxButtonGhostClassName, "shrink-0 self-start sm:self-auto")} onClick={() => onGo(problem.step)} type="button">
              Go to {STEPS[problem.step - 1]?.label ?? "the step"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── The draft kept in the browser while he types ──────────────────────────────
// A dropped connection on a pharmacy's doorstep loses nothing: every change is kept on this device
// until the report is saved, and the report offers it back the next time it is opened.

const DRAFT_EVENT = "phx:field-coaching-draft";

type DraftState = {
  visitDate: string;
  visitType: FieldCoachingVisitType;
  territory: string;
  callsObserved: string;
  specialties: string;
  scores: RatingMap;
  notObserved: string[];
  observations: TextMap;
  nextVisitActions: TextMap;
  followUp: FieldCoachingFollowUpItem[];
  keyStrengths: string;
  priorityAreas: string;
  actionPlan: PlanRow[];
  nextVisitDate: string;
  followUpFocus: string;
};

function subscribeDraft(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(DRAFT_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(DRAFT_EVENT, callback);
  };
}

function writeDraft(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // A full or blocked storage keeps no draft; the report itself still saves.
  }
  window.dispatchEvent(new Event(DRAFT_EVENT));
}

function useStoredDraft(key: string | null): string | null {
  return useSyncExternalStore(
    subscribeDraft,
    () => {
      if (!key) return null;
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
}

function readDraft(raw: string | null): { savedAt: string; state: DraftState } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { savedAt?: unknown; state?: Partial<DraftState> };
    const state = parsed.state;
    if (!state || typeof state !== "object" || typeof parsed.savedAt !== "string") return null;
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    const visitType = text(state.visitType) as FieldCoachingVisitType;
    return {
      savedAt: parsed.savedAt,
      state: {
        actionPlan: Array.isArray(state.actionPlan) ? state.actionPlan.filter((row) => row && typeof row === "object").slice(0, 6) : [],
        callsObserved: text(state.callsObserved),
        followUp: Array.isArray(state.followUp) ? state.followUp : [],
        followUpFocus: text(state.followUpFocus),
        keyStrengths: text(state.keyStrengths),
        nextVisitActions: state.nextVisitActions && typeof state.nextVisitActions === "object" ? state.nextVisitActions : {},
        nextVisitDate: text(state.nextVisitDate),
        notObserved: Array.isArray(state.notObserved) ? state.notObserved.filter((key) => typeof key === "string") : [],
        observations: state.observations && typeof state.observations === "object" ? state.observations : {},
        priorityAreas: text(state.priorityAreas),
        scores: state.scores && typeof state.scores === "object" ? state.scores : {},
        specialties: text(state.specialties),
        territory: text(state.territory),
        visitDate: /^\d{4}-\d{2}-\d{2}$/.test(text(state.visitDate)) ? text(state.visitDate) : "",
        visitType: visitType in fieldCoachingVisitTypes ? visitType : "coaching",
      },
    };
  } catch {
    return null;
  }
}

/** The Training Manager's unsent actions, kept on this device the same way. */
function readActionsDraft(raw: string | null): { savedAt: string; actions: TextMap } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { savedAt?: unknown; actions?: unknown };
    return typeof parsed.savedAt === "string" ? { actions: normalizeTrainingManagerActions(parsed.actions), savedAt: parsed.savedAt } : null;
  } catch {
    return null;
  }
}

function savedAtLabel(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return stableEnGbFormatter({ day: "numeric", hour: "2-digit", minute: "2-digit", month: "short", timeZone: "Africa/Cairo" }).format(parsed);
}

// ─── The report ───────────────────────────────────────────────────────────────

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
  const [notObserved, setNotObserved] = useState<string[]>(() => [...(report?.notObserved ?? [])]);
  const [observations, setObservations] = useState<TextMap>(() => ({ ...(report?.observations ?? {}) }));
  const [nextVisitActions, setNextVisitActions] = useState<TextMap>(() => ({ ...(report?.nextVisitActions ?? {}) }));
  const [followUpMarks, setFollowUpMarks] = useState<FieldCoachingFollowUpItem[]>(() => report?.followUp.map((item) => ({ ...item })) ?? []);
  const [keyStrengths, setKeyStrengths] = useState(report?.keyStrengths ?? "");
  const [priorityAreas, setPriorityAreas] = useState(report?.priorityAreas ?? "");
  const [actionPlan, setActionPlan] = useState<PlanRow[]>(() => report?.actionPlan.map((row) => ({ ...row })) ?? []);
  const [nextVisitDate, setNextVisitDate] = useState(report?.nextVisitDate ?? "");
  const [followUpFocus, setFollowUpFocus] = useState(report?.followUpFocus ?? "");
  const [repComments, setRepComments] = useState(report?.repComments ?? "");
  const [tmActions, setTmActions] = useState<TextMap>(() => ({ ...(report?.tmActions ?? {}) }));
  const [tmTouched, setTmTouched] = useState(false);
  const [offPlanCode, setOffPlanCode] = useState("");
  const [offPlanOther, setOffPlanOther] = useState("");
  const [prefill, setPrefill] = useState<FieldCoachingPrefill | null>(null);
  const [touched, setTouched] = useState(false);
  const prefillRef = useRef<FieldCoachingPrefill | null>(null);
  // A NEW REPORT OPENS ON HIS LAST DOUBLE VISIT WITH THE REP (owner, 20 Dec 2026) — once, and only while he
  // has not chosen the day himself and the report was not opened from an owed day.
  const dateChosenRef = useRef(Boolean(report) || Boolean(presetDate));
  const [dateNote, setDateNote] = useState<string | null>(null);
  const chooseVisitDate = (next: string) => {
    dateChosenRef.current = true;
    setDateNote(null);
    setVisitDate(next);
  };

  const canEdit = report ? report.canEdit : record.viewer.canWriteCoaching;
  // THE TRAINING MANAGER'S OWN REPORT (owner, 20 Dec 2026): she is named as its writer, and the rep's
  // District Manager is its second line (coaching-chain.ts).
  const byTrainingManager = report ? report.writtenByTrainingManager : record.viewer.role === "Training Manager";
  const writerLabel = byTrainingManager ? fieldCoachingHeaderLabels.trainingManager : fieldCoachingHeaderLabels.districtManager;
  const canComment = Boolean(report?.canComment);
  const canTmAcknowledge = Boolean(report?.canTmAcknowledge);
  const canSecondLineAcknowledge = Boolean(report?.canSecondLineAcknowledge);
  // The Training Manager writes an action under each skill; everybody else reads what was sent.
  const canWriteTmActions = Boolean(report?.canWriteTmActions);
  const sentTmActions = report?.tmActions ?? {};
  const shownTmActions = canWriteTmActions ? tmActions : sentTmActions;
  const tmActionsChanged = canWriteTmActions && !sameTrainingManagerActions(normalizeTrainingManagerActions(tmActions), sentTmActions);
  const readOnly = !canEdit;
  const firstShare = canEdit && !report?.sharedAt;
  const summary = useMemo(() => summarizeFieldCoaching(scores), [scores]);
  const busy = saving !== null;
  // A day the rep confirmed with him that was not in his plan: the report is shared with why he changed it.
  const offPlanDay =
    canEdit && !report?.sharedAt && !report?.offPlanReason
      ? (record.coaching.owedDays.find((day) => day.kind === "report" && day.offPlan && day.date === visitDate) ?? null)
      : null;
  const touch = () => setTouched(true);

  // THE VISIT THIS ONE FOLLOWS UP — the same rule the server applies when it saves (calculations.ts).
  const previous = useMemo(
    () =>
      previousFieldCoachingReport(
        record.coaching.reports.map((entry) => ({
          entry,
          id: entry.id,
          notHeld: Boolean(entry.notHeldReason),
          shared: Boolean(entry.sharedAt),
          visitDate: entry.visitDate,
        })),
        { excludeId: report?.id ?? null, visitDate },
      )?.entry ?? null,
    [record.coaching.reports, report?.id, visitDate],
  );
  const followUp = useMemo(
    () => (canEdit ? buildFollowUp(previous?.actionPlan ?? [], followUpMarks) : (report?.followUp ?? [])),
    [canEdit, followUpMarks, previous, report?.followUp],
  );
  const shownPrevious = canEdit ? previous : null;
  const showFollowUp = canEdit ? previous !== null : followUp.length > 0;

  const problems = useMemo(
    () =>
      firstShare
        ? coachingReportShareProblems({
            actionPlan,
            followUp,
            keyStrengths,
            nextVisitDate: nextVisitDate || null,
            notObserved,
            observations,
            priorityAreas,
            scores,
            visitDate,
          })
        : [],
    [actionPlan, firstShare, followUp, keyStrengths, nextVisitDate, notObserved, observations, priorityAreas, scores, visitDate],
  );
  const suggestions = useMemo(
    () => (canEdit && priorityAreaLines(priorityAreas).length < PRIORITY_AREAS_MAX ? suggestFieldCoachingPriorities(scores, priorityAreas) : []),
    [canEdit, priorityAreas, scores],
  );

  // ─── Phoenix CRM's suggestions: only into an empty box, or one still holding the last suggestion ───
  useEffect(() => {
    if (!firstShare || !/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) return;
    const controller = new AbortController();
    void fetch(`/api/coaching/rep-development/prefill?rep=${encodeURIComponent(record.rep.hrId)}&date=${visitDate}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => (response.ok ? (response.json() as Promise<{ data?: FieldCoachingPrefill }>) : null))
      .then((body) => {
        const data = body?.data;
        if (!data) return;
        const last = prefillRef.current;
        prefillRef.current = data;
        setPrefill(data);
        if (!dateChosenRef.current) {
          dateChosenRef.current = true;
          const opened = suggestedVisitDate(data.doubleVisitDays ?? [], visitDate);
          const day = opened ? data.doubleVisitDays.find((entry) => entry.date === opened) : undefined;
          if (opened && day) {
            setDateNote(`Opened on ${doubleVisitDayLabel(day)}: your last double visit with ${record.rep.name} in Phoenix CRM. Change the date if this report is for another day.`);
            setVisitDate(opened);
            return;
          }
        }
        const lastCalls = last?.callsObserved === null || last === null ? "" : String(last.callsObserved);
        setCallsObserved((current) =>
          current.trim() === "" || current === lastCalls ? (data.callsObserved === null ? "" : String(data.callsObserved)) : current,
        );
        setSpecialties((current) => (current.trim() === "" || current === (last?.specialties ?? "") ? data.specialties : current));
        setNextVisitDate((current) => (current === "" || current === (last?.nextVisitDate ?? "") ? (data.nextVisitDate ?? "") : current));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [firstShare, record.rep.hrId, record.rep.name, visitDate]);

  // ─── The draft in this browser ───
  const draftKey = canEdit ? `phx:fcr-draft:${record.rep.hrId}:${report?.id ?? `new:${presetDate ?? "any"}`}` : null;
  const draftJson = useMemo(
    () =>
      JSON.stringify({
        actionPlan,
        callsObserved,
        followUp: followUpMarks,
        followUpFocus,
        keyStrengths,
        nextVisitActions,
        nextVisitDate,
        notObserved,
        observations,
        priorityAreas,
        scores,
        specialties,
        territory,
        visitDate,
        visitType,
      } satisfies DraftState),
    [
      actionPlan,
      callsObserved,
      followUpFocus,
      followUpMarks,
      keyStrengths,
      nextVisitActions,
      nextVisitDate,
      notObserved,
      observations,
      priorityAreas,
      scores,
      specialties,
      territory,
      visitDate,
      visitType,
    ],
  );
  const [openedJson] = useState(draftJson);
  const storedDraft = readDraft(useStoredDraft(draftKey));
  const offerDraft = Boolean(draftKey && storedDraft && !touched && JSON.stringify(storedDraft.state) !== openedJson);

  useEffect(() => {
    if (!draftKey || !touched) return;
    const timer = window.setTimeout(() => writeDraft(draftKey, `{"savedAt":${JSON.stringify(new Date().toISOString())},"state":${draftJson}}`), 500);
    return () => window.clearTimeout(timer);
  }, [draftJson, draftKey, touched]);

  // ─── The Training Manager's unsent actions in this browser ───
  const actionsDraftKey = canWriteTmActions && report ? `phx:fcr-tm-actions:${report.id}` : null;
  const storedActions = readActionsDraft(useStoredDraft(actionsDraftKey));
  const offerActions = Boolean(actionsDraftKey && storedActions && !tmTouched && !sameTrainingManagerActions(storedActions.actions, sentTmActions));

  useEffect(() => {
    if (!actionsDraftKey || !tmTouched) return;
    const timer = window.setTimeout(
      () => writeDraft(actionsDraftKey, JSON.stringify({ actions: tmActions, savedAt: new Date().toISOString() })),
      500,
    );
    return () => window.clearTimeout(timer);
  }, [actionsDraftKey, tmActions, tmTouched]);

  const restoreActions = () => {
    if (!storedActions) return;
    setTmTouched(true);
    setTmActions(storedActions.actions);
  };

  const restoreDraft = () => {
    if (!storedDraft) return;
    const state = storedDraft.state;
    setTouched(true);
    setActionPlan(state.actionPlan);
    setCallsObserved(state.callsObserved);
    setFollowUpMarks(state.followUp);
    setFollowUpFocus(state.followUpFocus);
    setKeyStrengths(state.keyStrengths);
    setNextVisitActions(state.nextVisitActions);
    setNextVisitDate(state.nextVisitDate);
    setNotObserved(state.notObserved);
    setObservations(state.observations);
    setPriorityAreas(state.priorityAreas);
    setScores(state.scores);
    setSpecialties(state.specialties);
    setTerritory(state.territory);
    if (state.visitDate) chooseVisitDate(state.visitDate);
    setVisitType(state.visitType);
  };

  // ─── Marking ───
  const setScore = (key: string, value: number) => {
    touch();
    setScores((current) => ({ ...current, [key]: value }));
    setNotObserved((current) => current.filter((entry) => entry !== key));
  };
  const markNotObserved = (keys: readonly string[]) => {
    if (keys.length === 0) return;
    touch();
    const marked = new Set(keys);
    setScores((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !marked.has(key))));
    setNotObserved((current) => [...new Set([...current, ...keys])]);
  };
  const markFollowUp = (index: number, patch: Partial<Pick<FieldCoachingFollowUpItem, "outcome" | "note">>) => {
    touch();
    setFollowUpMarks(followUp.map((item, at) => (at === index ? { ...item, ...patch } : item)));
  };
  const addPriority = (suggestion: FieldCoachingPrioritySuggestion) => {
    touch();
    setPriorityAreas((current) => {
      if (priorityAreaLines(current).length >= PRIORITY_AREAS_MAX) return current;
      return current.trimEnd() ? `${current.trimEnd()}\n${suggestion.name}` : suggestion.name;
    });
    setActionPlan((rows) =>
      rows.length >= 6 || rows.some((row) => (row.area ?? "").trim().toLowerCase() === suggestion.name.toLowerCase())
        ? rows
        : [...rows, { action: "", area: suggestion.name, deadline: nextVisitDate, support: "" }],
    );
  };

  const changeStep = (next: number) => {
    setError(null);
    setStep(Math.min(Math.max(next, 1), STEPS.length));
  };

  const saveReport = async (share: boolean) => {
    if (share && problems.length > 0) {
      setStep(STEPS.length);
      setError(`${problems.length === 1 ? "One thing is" : `${problems.length} things are`} still missing. Each one is listed below with the step it is on.`);
      return;
    }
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
      followUp,
      followUpFocus,
      keyStrengths,
      nextVisitActions,
      nextVisitDate: nextVisitDate || null,
      notObserved,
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
    if (saved) {
      if (draftKey) writeDraft(draftKey, null);
      onClose(share ? "The report is saved and shared with the Medical Representative." : "The report is saved as a draft.");
    }
  };

  const saveComment = async (acknowledge: boolean) => {
    if (!report) return;
    const saved = await save("coaching", "rep-comment", { acknowledge, repComments, reportId: report.id });
    if (saved) onClose(acknowledge ? "You acknowledged the report." : "Your comments are saved.");
  };

  /** Sends the actions as they stand; true once they are saved. */
  const sendTmActions = async (): Promise<boolean> => {
    if (!report) return false;
    const saved = await save("coaching", "tm-actions", { actions: tmActions, reportId: report.id });
    if (!saved) return false;
    if (actionsDraftKey) writeDraft(actionsDraftKey, null);
    return true;
  };

  const saveTmActions = async () => {
    const none = listTrainingManagerActions(tmActions).length === 0;
    if (await sendTmActions()) {
      onClose(
        none
          ? "The actions are taken back. Nobody is told."
          : `Your actions are sent to ${record.rep.name} and ${report?.coachName ?? "the District Manager"}.`,
      );
    }
  };

  const acknowledgeInChain = async () => {
    if (!report) return;
    // Actions written and not sent yet go first: the acknowledgement closes them.
    if (canTmAcknowledge && tmActionsChanged && !(await sendTmActions())) return;
    const saved = await save("coaching", canTmAcknowledge ? "tm-acknowledge" : "second-line-acknowledge", { reportId: report.id });
    if (saved) onClose("You acknowledged the report.");
  };

  const chain: ChainPoint[] = [
    { at: report?.sharedAt ?? null, name: report?.coachName ?? record.viewer.name ?? "" },
    { at: report?.repAcknowledgedAt ?? null, name: record.rep.name },
    { at: report?.tmAcknowledgedAt ?? null, name: report?.tmName ?? "" },
    { at: report?.secondLineAcknowledgedAt ?? null, name: report?.secondLineName ?? "" },
  ];

  const printReport = () => {
    const signatureLabels = [
      byTrainingManager ? fieldCoachingLabels.trainingManagerWriterSignature : fieldCoachingLabels.managerSignature,
      fieldCoachingLabels.repSignature,
      fieldCoachingLabels.trainingManagerSignature,
      fieldCoachingLabels.secondLineSignature,
    ];
    const html = fieldCoachingPrintHtml({
      actionPlan,
      callsObserved,
      coachLabel: writerLabel,
      coachName: report?.coachName ?? record.viewer.name ?? record.rep.managerName ?? "",
      followUp,
      followUpFocus,
      keyStrengths,
      lineName: report?.lineName || record.rep.lineName || "",
      nextVisitActions,
      nextVisitDate,
      notObserved,
      observations,
      origin: window.location.origin,
      priorityAreas,
      repComments: report?.repComments ?? repComments,
      repName: record.rep.name,
      scores,
      signatures: chain.map((point, index) => ({
        day: point.at ? formatSignedDay(point.at) : "",
        label: signatureLabels[index] ?? "",
        name: point.at ? point.name : "",
      })),
      specialties,
      territory,
      tmActions: shownTmActions,
      visitDate,
      visitType,
    });
    const tab = window.open("", "_blank");
    if (!tab) {
      setError("The browser blocked the print window. Allow pop-ups for this site, then press Print again.");
      return;
    }
    tab.document.open();
    tab.document.write(html);
    tab.document.close();
    let printed = false;
    const print = () => {
      if (printed) return;
      printed = true;
      tab.focus();
      tab.print();
    };
    tab.addEventListener("load", print);
    window.setTimeout(print, 1500);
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
  ) : canWriteTmActions || canTmAcknowledge || canSecondLineAcknowledge ? (
    <>
      {canWriteTmActions ? (
        <button className={phxButtonPrimaryClassName} disabled={busy || !tmActionsChanged} onClick={() => void saveTmActions()} type="button">
          {busy ? "Saving" : "Send the actions"}
        </button>
      ) : null}
      {(canTmAcknowledge || canSecondLineAcknowledge) && step === STEPS.length ? (
        <button className={phxButtonAccentClassName} disabled={busy} onClick={() => void acknowledgeInChain()} type="button">
          {busy ? "Saving" : "Acknowledge"}
        </button>
      ) : null}
    </>
  ) : null;

  const badge = readOnly && !canWriteTmActions ? (
    <span className="inline-flex w-fit items-center gap-1.5 border border-slate-200 bg-slate-50 px-2.5 py-1 text-phx-2xs font-black uppercase tracking-[0.18em] text-slate-500">
      <Lock className="h-3.5 w-3.5 text-orange-500" />
      Read only
    </span>
  ) : undefined;

  const fromCrm = (field: "calls" | "specialties" | "next"): ReactNode => {
    if (!prefill || readOnly) return undefined;
    if (field === "calls" && prefill.callsObserved !== null && callsObserved === String(prefill.callsObserved)) {
      return "From Phoenix CRM: the visits logged with you that day.";
    }
    if (field === "specialties" && prefill.specialties && specialties === prefill.specialties) return "From Phoenix CRM: the customers visited that day.";
    if (field === "next" && prefill.nextVisitDate && nextVisitDate === prefill.nextVisitDate) return "From your weekly plan: your next day with this rep.";
    return undefined;
  };

  const notObservedSet = new Set(notObserved);
  const previousAverage = (key: string) => shownPrevious?.summary.sections.find((entry) => entry.key === key)?.average ?? null;

  return (
    <div className="space-y-4" onChangeCapture={canEdit ? touch : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button className={phxButtonGhostClassName} onClick={() => onClose()} type="button">
          All reports
        </button>
        <span className="flex flex-wrap items-center gap-3">
          {report ? <StatusText status={report.status} /> : <span className="text-sm font-bold text-slate-500">New report</span>}
          <button className={phxButtonGhostClassName} onClick={printReport} type="button">
            <Printer className="h-4 w-4" />
            Print
          </button>
        </span>
      </div>
      {offerDraft && storedDraft ? (
        <div className="flex flex-col gap-3 border border-l-4 border-slate-200 border-l-orange-500 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 break-words text-sm text-slate-800">
            <span className="font-black">Unsaved changes on this device</span>
            {savedAtLabel(storedDraft.savedAt) ? ` from ${savedAtLabel(storedDraft.savedAt)}` : ""}. Bring them back?
          </p>
          <span className="flex shrink-0 flex-wrap gap-2">
            <button className={phxButtonPrimaryClassName} onClick={restoreDraft} type="button">
              Bring them back
            </button>
            <button className={phxButtonGhostClassName} onClick={() => draftKey && writeDraft(draftKey, null)} type="button">
              Discard
            </button>
          </span>
        </div>
      ) : null}
      {offerActions && storedActions ? (
        <div className="flex flex-col gap-3 border border-l-4 border-slate-200 border-l-orange-500 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 break-words text-sm text-slate-800">
            <span className="font-black">Actions not sent yet on this device</span>
            {savedAtLabel(storedActions.savedAt) ? ` from ${savedAtLabel(storedActions.savedAt)}` : ""}. Bring them back?
          </p>
          <span className="flex shrink-0 flex-wrap gap-2">
            <button className={phxButtonPrimaryClassName} onClick={restoreActions} type="button">
              Bring them back
            </button>
            <button className={phxButtonGhostClassName} onClick={() => actionsDraftKey && writeDraft(actionsDraftKey, null)} type="button">
              Discard
            </button>
          </span>
        </div>
      ) : null}
      <FigureStrip>
        <Figure
          label={fieldCoachingLabels.overallAverage}
          note={
            shownPrevious?.summary.overallAverage !== null && shownPrevious?.summary.overallAverage !== undefined ? (
              <span className="inline-flex items-center gap-1">
                Last visit {formatScore(shownPrevious.summary.overallAverage)}
                <TrendMark current={summary.overallAverage} previous={shownPrevious.summary.overallAverage} />
              </span>
            ) : undefined
          }
        >
          <Score value={summary.overallAverage} />
        </Figure>
        <Figure label={fieldCoachingLabels.overallLevel}>{levelName(summary.overallLevel)}</Figure>
        <Figure label="Skills rated" note={notObserved.length > 0 ? `${notObserved.length} marked N/O` : undefined}>
          {summary.rated}
          <span className="text-base font-bold text-slate-400"> / {summary.total}</span>
        </Figure>
        <Figure label={fieldCoachingHeaderLabels.visitDate}>{formatFormDate(visitDate) || "-"}</Figure>
      </FigureStrip>
      <ChainTracker byTrainingManager={byTrainingManager} points={chain} />
      <FormWizard
        badge={badge}
        canJump={() => true}
        className={variant === "admin" ? adminPanelClassName : undefined}
        description={`${record.rep.name}. ${fieldCoachingSubtitle}.`}
        error={error}
        footer={<WizardFooter actions={actions} onStepChange={changeStep} step={step} total={STEPS.length} />}
        footnote={
          canEdit
            ? "The Medical Representative sees this report only after you share it."
            : canWriteTmActions
              ? "The Medical Rep and the District Manager read your actions as soon as you send them."
              : undefined
        }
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
                label={writerLabel}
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
                      onChange={(event) => chooseVisitDate(event.target.value)}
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
                  <FormField hint={fromCrm("calls")} htmlFor="fcr-calls" label={fieldCoachingHeaderLabels.callsObserved}>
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
                  <FormField hint={fromCrm("specialties")} htmlFor="fcr-specialties" label={fieldCoachingHeaderLabels.specialties}>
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
            {dateNote && firstShare ? <RailNote tone="orange">{dateNote}</RailNote> : null}
            {firstShare && prefill && prefill.callsObserved === null ? (
              <DoubleVisitDays
                days={(prefill.doubleVisitDays ?? []).filter((day) => !day.reported && day.date !== visitDate).slice(0, 6)}
                onChoose={chooseVisitDate}
                repName={record.rep.name}
              />
            ) : null}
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
            {showFollowUp ? (
              <FollowUpBlock
                items={followUp}
                onMark={markFollowUp}
                previousVisitDate={canEdit ? (previous?.visitDate ?? null) : null}
                readOnly={readOnly}
              />
            ) : null}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <ScaleKey />
            {canWriteTmActions ? <RailNote tone="orange">{fieldCoachingActionLabels.lead}</RailNote> : null}
            {fieldCoachingSections.map((section) => {
              const average = summary.sections.find((entry) => entry.key === section.key)?.average ?? null;
              const open = unratedSkillsOfSection(section.key, scores, notObserved);
              const low = section.skills.some((skill) => (scores[skill.key] ?? 5) <= 2);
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
                        <span className="tabular-nums text-slate-500">{section.number}.</span> {section.name}
                      </span>
                    }
                  />
                  <div className="divide-y divide-slate-100">
                    {section.skills.map((skill) => {
                      const score = typeof scores[skill.key] === "number" ? scores[skill.key] : null;
                      const lastAction = shownPrevious?.tmActions[skill.key];
                      const lastPlanned = shownPrevious?.nextVisitActions[skill.key];
                      const sentAction = sentTmActions[skill.key];
                      const nextVisitText = nextVisitActions[skill.key] ?? "";
                      return (
                        <div key={skill.key} className="space-y-3 px-4 py-3">
                          <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                            <p className="min-w-0 break-words pt-0 text-sm font-semibold text-slate-800 md:pt-3">{skill.name}</p>
                            <SkillRating
                              disabled={readOnly}
                              name={skill.name}
                              notObserved={notObservedSet.has(skill.key) || (readOnly && score === null)}
                              onNotObserved={() => markNotObserved([skill.key])}
                              onScore={(next) => setScore(skill.key, next)}
                              score={score}
                            />
                          </div>
                          {lastPlanned ? <ActionNote label={fieldCoachingNextVisitLabels.lastVisit} text={lastPlanned} /> : null}
                          {lastAction ? <ActionNote label={fieldCoachingActionLabels.lastVisit} text={lastAction} /> : null}
                          {/* THE WRITER'S ACTION / SUPPORT FOR THE NEXT VISIT (owner, 20 Dec 2026): optional, under every skill. */}
                          {canEdit ? (
                            <FormField
                              hint={fieldCoachingNextVisitLabels.hint}
                              htmlFor={`fcr-next-visit-${skill.key}`}
                              label={fieldCoachingNextVisitLabels.write}
                            >
                              <textarea
                                aria-label={`${skill.name}: ${fieldCoachingNextVisitLabels.write}`}
                                className={phxTextareaClassName}
                                dir="auto"
                                id={`fcr-next-visit-${skill.key}`}
                                maxLength={FIELD_COACHING_NEXT_VISIT_MAX}
                                onChange={(event) => {
                                  touch();
                                  setNextVisitActions((current) => ({ ...current, [skill.key]: event.target.value }));
                                }}
                                rows={2}
                                value={nextVisitText}
                              />
                            </FormField>
                          ) : nextVisitText.trim() ? (
                            <ActionNote label={fieldCoachingNextVisitLabels.heading} text={nextVisitText} />
                          ) : null}
                          {canWriteTmActions ? (
                            fieldCoachingActionSkillKeys.has(skill.key) ? (
                              <FormField htmlFor={`fcr-tm-action-${skill.key}`} label={fieldCoachingActionLabels.write}>
                                <textarea
                                  aria-label={`${skill.name}: ${fieldCoachingActionLabels.write}`}
                                  className={phxTextareaClassName}
                                  dir="auto"
                                  id={`fcr-tm-action-${skill.key}`}
                                  maxLength={FIELD_COACHING_ACTION_MAX}
                                  onChange={(event) => {
                                    setTmTouched(true);
                                    setTmActions((current) => ({ ...current, [skill.key]: event.target.value }));
                                  }}
                                  rows={2}
                                  value={tmActions[skill.key] ?? ""}
                                />
                              </FormField>
                            ) : (
                              <p className="text-xs leading-relaxed text-slate-600">{fieldCoachingActionLabels.productManager}</p>
                            )
                          ) : sentAction ? (
                            <ActionNote label={fieldCoachingActionLabels.read} text={sentAction} />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                  {!readOnly && open.length > 0 && open.length < section.skills.length ? (
                    <div className="border-t border-slate-100 px-4 py-2.5">
                      <button className={phxButtonGhostClassName} onClick={() => markNotObserved(open)} type="button">
                        Mark the {open.length === 1 ? "skill" : `${open.length} skills`} not rated as {fieldCoachingNotObserved.short}
                      </button>
                    </div>
                  ) : null}
                  <div className="border-t border-slate-100 p-4">
                    {readOnly ? (
                      <ReadOnlyText label={fieldCoachingLabels.observations} value={observations[section.key] ?? ""} />
                    ) : (
                      <FormField
                        hint={low ? "A 1 or 2 needs a line on what you observed." : undefined}
                        htmlFor={`fcr-observations-${section.key}`}
                        label={fieldCoachingLabels.observations}
                        required={low}
                      >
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
                  <col className="w-24" />
                  {shownPrevious ? <col className="w-24" /> : null}
                </colgroup>
                <thead>
                  <tr className={surveyHeadRow}>
                    <th className={surveyHeadCell}>{fieldCoachingLabels.section}</th>
                    <th className={cn(surveyHeadCell, "text-right")}>{shownPrevious ? "This visit" : fieldCoachingLabels.average}</th>
                    {shownPrevious ? <th className={cn(surveyHeadCell, "text-right")}>Last visit</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {fieldCoachingSections.map((section) => {
                    const average = summary.sections.find((entry) => entry.key === section.key)?.average;
                    return (
                      <tr key={section.key} className={surveyBodyRow}>
                        <td className={cn(surveyBodyCell, "break-words")}>
                          {section.number}. {section.name}
                        </td>
                        <td className={cn(surveyBodyCell, "text-right font-bold")}>
                          <span className="inline-flex items-center justify-end gap-1">
                            {shownPrevious ? <TrendMark current={average} previous={previousAverage(section.key)} /> : null}
                            <Score value={average} />
                          </span>
                        </td>
                        {shownPrevious ? (
                          <td className={cn(surveyBodyCell, "text-right text-slate-500")}>
                            <Score value={previousAverage(section.key)} />
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                  <tr className="border-t-2 border-slate-900 bg-white">
                    <td className={cn(surveyBodyCell, "font-black")}>{fieldCoachingLabels.overallAverage}</td>
                    <td className={cn(surveyBodyCell, "text-right font-black")}>
                      <Score value={summary.overallAverage} />
                    </td>
                    {shownPrevious ? (
                      <td className={cn(surveyBodyCell, "text-right font-bold text-slate-500")}>
                        <Score value={shownPrevious.summary.overallAverage} />
                      </td>
                    ) : null}
                  </tr>
                  <tr className="bg-white">
                    <td className={cn(surveyBodyCell, "font-black")}>{fieldCoachingLabels.overallLevel}</td>
                    <td className={cn(surveyBodyCell, "break-words text-right font-black")}>{levelName(summary.overallLevel)}</td>
                    {shownPrevious ? (
                      <td className={cn(surveyBodyCell, "break-words text-right font-bold text-slate-500")}>
                        {levelName(shownPrevious.summary.overallLevel)}
                      </td>
                    ) : null}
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
                <FormField htmlFor="fcr-strengths" label={fieldCoachingLabels.keyStrengths} required>
                  <textarea
                    className={phxTextareaClassName}
                    id="fcr-strengths"
                    maxLength={2000}
                    onChange={(event) => setKeyStrengths(event.target.value)}
                    rows={3}
                    value={keyStrengths}
                  />
                </FormField>
                <FormField
                  hint={`One per line, at most ${PRIORITY_AREAS_MAX}.`}
                  htmlFor="fcr-priorities"
                  label={fieldCoachingLabels.priorityAreas}
                  required
                >
                  <textarea
                    className={phxTextareaClassName}
                    id="fcr-priorities"
                    maxLength={2000}
                    onChange={(event) => setPriorityAreas(event.target.value)}
                    rows={3}
                    value={priorityAreas}
                  />
                </FormField>
                {suggestions.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-slate-600">The lowest scores of this visit. Tap one to add it as a priority with an action to agree.</p>
                    <div className="flex flex-wrap gap-2">
                      {suggestions.map((suggestion) => (
                        <button
                          key={suggestion.key}
                          className={cn(phxCheckTileClassName(false), "min-h-11 py-2 text-left text-xs")}
                          onClick={() => addPriority(suggestion)}
                          type="button"
                        >
                          <Plus className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                          <span className="min-w-0 break-words">
                            {suggestion.name}
                            <span className="font-black tabular-nums text-slate-900"> · {suggestion.score}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            )}
            <PlanRowsEditor
              addLabel="Add an action"
              disabled={readOnly}
              emptyText="No actions agreed yet."
              fields={actionPlanColumns}
              maxRows={6}
              newRow={() => ({ deadline: nextVisitDate })}
              onChange={(rows) => {
                touch();
                setActionPlan(rows);
              }}
              rows={actionPlan}
              title={fieldCoachingLabels.actionPlan}
            />
            {listTrainingManagerActions(shownTmActions).length > 0 ? (
              <div className="border border-slate-200">
                <FormBlockHeader
                  action={
                    report?.tmActionsAt && !tmActionsChanged ? (
                      <span className="min-w-0 break-words text-xs text-slate-600">
                        {[report.tmActionsName, formatSignedDay(report.tmActionsAt)].filter(Boolean).join(" · ")}
                      </span>
                    ) : canWriteTmActions ? (
                      <span className="text-xs font-bold text-slate-800">Not sent yet</span>
                    ) : undefined
                  }
                  label={fieldCoachingActionLabels.heading}
                />
                <ul className="divide-y divide-slate-100">
                  {listTrainingManagerActions(shownTmActions).map((entry) => (
                    <li key={entry.key} className="px-4 py-3">
                      <p className="break-words text-sm font-black text-slate-900">{entry.name}</p>
                      <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800 [unicode-bidi:plaintext]" dir="auto">
                        {entry.text}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className={phxFieldGridClassName}>
              {readOnly ? (
                <>
                  <ReadOnlyField label={fieldCoachingLabels.nextVisit} value={formatFormDate(nextVisitDate)} />
                  <ReadOnlyField label={fieldCoachingLabels.followUpFocus} value={followUpFocus} />
                </>
              ) : (
                <>
                  <FormField hint={fromCrm("next")} htmlFor="fcr-next" label={fieldCoachingLabels.nextVisit} required>
                    <input
                      className={phxFieldClassName}
                      id="fcr-next"
                      min={visitDate}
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
            {firstShare ? <ShareChecklist onGo={changeStep} problems={problems} /> : null}
            {canTmAcknowledge ? <RailNote tone="orange">{repDevelopmentAcknowledge.trainingManager}</RailNote> : null}
            {canWriteTmActions ? (
              <RailNote>
                {canTmAcknowledge
                  ? "Acknowledging closes your actions for the next visit. Any you have written and not sent go out with it."
                  : "You can send your actions for the next visit now. You acknowledge the report after the Medical Rep does."}
              </RailNote>
            ) : null}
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
            {firstShare && problems.length > 0 ? (
              <RailNote>Save a draft to keep working. The report can be shared once every item above is done.</RailNote>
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
  const [open, setOpen] = useState<string | null>(() => repDevelopmentReportToOpen(requested, reports, record.viewer.canWriteCoaching));
  const [seenRequest, setSeenRequest] = useState(requested);
  if (requested !== seenRequest) {
    setSeenRequest(requested);
    const asked = repDevelopmentReportToOpen(requested, reports, record.viewer.canWriteCoaching);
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
          record.viewer.canWriteCoaching ? (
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
              : record.viewer.canWriteCoaching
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
                  {Object.keys(report.tmActions).length > 0 ? (
                    <p className="mt-0.5 break-words text-xs font-bold leading-relaxed text-slate-800">
                      {fieldCoachingActionLabels.heading}: {Object.keys(report.tmActions).length}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <StatusText className="text-sm" status={report.status} />
                  <button className={phxButtonGhostClassName} onClick={() => setOpen(report.id)} type="button">
                    {report.canEdit
                      ? "Open"
                      : report.canComment
                        ? "Read and comment"
                        : report.canWriteTmActions
                          ? report.canTmAcknowledge
                            ? "Write actions and acknowledge"
                            : "Read and write actions"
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
