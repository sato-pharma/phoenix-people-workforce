"use client";

import { useState } from "react";
import {
  AlertCircle,
  Award,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Save,
  Send,
  Sparkles,
  Target,
  UserRound,
} from "lucide-react";

import {
  AdminSectionHeader,
  adminInsetPanelClassName,
  adminPanelClassName,
  adminSoftPanelClassName,
} from "@/components/admin/admin-design-system";
import { Card } from "@/components/ui/card";
import {
  coachingMaxScore,
  coachingParameterLabels,
  coachingPerformanceZoneDisplayLabels,
  coachingScoreItems,
  type CoachingParameterKey,
  type CoachingScoreItemKey,
} from "@/lib/coaching/constants";
import { calculateCoachingScore } from "@/lib/coaching/scoring";
import type {
  CoachingPerformanceZone,
  CoachingReportDetail,
  CoachingScoreInput,
} from "@/lib/coaching/types";
import { cn, formatEmployeeDisplayName } from "@/lib/utils";
import { FormActions, FormField } from "@/components/ui/form-kit";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  phxButtonAccentClassName,
  phxButtonGhostClassName,
  phxFieldClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { humanizeCode } from "@/lib/format/code-label";
import { saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";


type CoachingEmployeeOption = {
  areaName: string | null;
  fullName: string;
  hrId: string;
  jobTitle: string | null;
  lineName: string | null;
  teamId: number | null;
};

type CoachingReportFormProps = {
  coach: {
    hrId: string | null;
    name: string;
    role: string;
  };
  employees: CoachingEmployeeOption[];
  /**
   * When provided, the form opens in "resume draft" mode: state is hydrated from
   * the existing draft and Save Draft / Submit Report act on that report id.
   */
  initialDraft?: CoachingReportDetail | null;
};

type FormMessage = {
  text: string;
  tone: "danger" | "success";
};

type ScoreItemNotes = Partial<Record<CoachingScoreItemKey, {
  areaToBeImproved: string;
  strengthPoint: string;
}>>;

type ApiResponse<T> = {
  data?: T;
  message?: string;
  error?: string;
};

const categoryOrder: CoachingParameterKey[] = [
  "knowledge",
  "call_structure_skills",
  "business_intelligence",
  "business_planning",
  "personal_skills",
];

const categoryLetters: Record<CoachingParameterKey, string> = {
  business_intelligence: "C",
  business_planning: "D",
  call_structure_skills: "B",
  knowledge: "A",
  personal_skills: "E",
};

const ratingMeanings = [
  { label: "No Score", value: "0" },
  { label: "Below Expectations", value: "1" },
  { label: "Needs Improvement", value: "2" },
  { label: "Within Average", value: "3" },
  { label: "Meets Expectations", value: "4" },
  { label: "Exceeds Expectations", value: "5" },
];

const zoneClassNames: Record<CoachingPerformanceZone, string> = {
  critical_red: "border-rose-200 bg-rose-50 text-rose-700",
  excellence_zone: "border-amber-200 bg-amber-50 text-amber-800",
  green_zone: "border-emerald-200 bg-emerald-50 text-emerald-700",
  red_zone: "border-rose-200 bg-rose-50 text-rose-700",
  yellow_zone: "border-orange-200 bg-orange-50 text-orange-700",
};

/** Today in Africa/Cairo — both the default coaching date and the picker's `max`. UTC would run a
 * day behind between 22:00 and 23:59 UTC (already tomorrow in Cairo) and block a coach entering
 * today's date. Mirrors the same rule the server enforces in coaching/service.ts. */
function todayIsoDate() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
}

function groupScoreItems() {
  return categoryOrder.map((category) => ({
    category,
    items: coachingScoreItems.filter((item) => item.category === category),
    label: coachingParameterLabels[category],
  }));
}

function scoreCompletion(scores: Partial<Record<CoachingScoreItemKey, number>>) {
  return coachingScoreItems.filter((item) => Number.isInteger(scores[item.key])).length;
}

function totalPartialScore(scores: Partial<Record<CoachingScoreItemKey, number>>) {
  return coachingScoreItems.reduce((total, item) => total + (scores[item.key] ?? 0), 0);
}

function completeScoreInput(scores: Partial<Record<CoachingScoreItemKey, number>>): CoachingScoreInput | null {
  if (scoreCompletion(scores) !== coachingScoreItems.length) return null;
  return Object.fromEntries(coachingScoreItems.map((item) => [item.key, scores[item.key]])) as CoachingScoreInput;
}

function completeScorePayload(
  scores: Partial<Record<CoachingScoreItemKey, number>>,
  notes: ScoreItemNotes,
): CoachingScoreInput | null {
  if (scoreCompletion(scores) !== coachingScoreItems.length) return null;
  return Object.fromEntries(coachingScoreItems.map((item) => [
    item.key,
    {
      areaToBeImproved: notes[item.key]?.areaToBeImproved.trim() || null,
      score: scores[item.key] as number,
      strengthPoint: notes[item.key]?.strengthPoint.trim() || null,
    },
  ])) as CoachingScoreInput;
}

async function parseApiResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as ApiResponse<T>;
  if (!response.ok) {
    throw new Error(replyMessage(payload, "Coaching request failed."));
  }
  if (!payload.data) {
    throw new Error("The report came back empty. Try again.");
  }
  return payload.data;
}

/**
 * 🔒 THE ONE FORM DESIGN (owner, 2026-10-06), and deliberately NOT the step wizard.
 *
 * Every label, hint and button below comes from `form-kit.tsx` / `form-tokens.ts`. Until
 * 2026-10-07 this file declared a `FieldLabel` of its own — same idea as the kit's, a different
 * weight and tracking — so the Adverse Drug Reaction form and the coaching report read as two
 * systems on the same screen size.
 *
 * It stays ONE scroll rather than becoming a `FormWizard`: the live score panel on the right
 * recomputes from all 20 ratings at once, and a coach moves back and forth between parameters
 * while watching it. Stepping the parameters would hide the thing the form is scored against,
 * which is a redesign of a working flow, not the design rule being applied.
 */

function DetailPill({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className={cn(adminInsetPanelClassName, "px-3 py-2.5")}>
      <p className="text-phx-2xs font-black uppercase tracking-[0.15em] text-phx-ink-faint">{label}</p>
      <p className="mt-1 min-w-0 break-words text-sm font-bold text-phx-ink">{value || "-"}</p>
    </div>
  );
}

function initialScoresFromDraft(draft: CoachingReportDetail | null | undefined) {
  const scores: Partial<Record<CoachingScoreItemKey, number>> = {};
  if (!draft) return scores;
  for (const item of draft.scores) {
    if (Number.isInteger(item.score)) scores[item.score_item_key] = item.score;
  }
  return scores;
}

function initialNotesFromDraft(draft: CoachingReportDetail | null | undefined) {
  const notes: ScoreItemNotes = {};
  if (!draft) return notes;
  for (const item of draft.scores) {
    notes[item.score_item_key] = {
      areaToBeImproved: item.area_to_be_improved ?? "",
      strengthPoint: item.strength_point ?? "",
    };
  }
  return notes;
}

export function CoachingReportForm({ coach, employees, initialDraft }: CoachingReportFormProps) {
  const [selectedHrId, setSelectedHrId] = useState(initialDraft?.report.medical_rep_hr_id ?? "");
  const [coachingDate, setCoachingDate] = useState(
    initialDraft?.report.coaching_date?.slice(0, 10) ?? todayIsoDate(),
  );
  const [areaOfDevelopment, setAreaOfDevelopment] = useState(initialDraft?.report.area_of_development ?? "");
  const [strengthPoints, setStrengthPoints] = useState(initialDraft?.report.strength_points ?? "");
  const [generalRemarks, setGeneralRemarks] = useState(initialDraft?.report.general_remarks ?? "");
  const [scores, setScores] = useState<Partial<Record<CoachingScoreItemKey, number>>>(
    () => initialScoresFromDraft(initialDraft),
  );
  const [scoreNotes, setScoreNotes] = useState<ScoreItemNotes>(() => initialNotesFromDraft(initialDraft));
  const [draftId, setDraftId] = useState<string | null>(initialDraft?.report.id ?? null);
  const [result, setResult] = useState<CoachingReportDetail | null>(null);
  const [message, setMessage] = useState<FormMessage | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedEmployee = employees.find((employee) => employee.hrId === selectedHrId) ?? null;
  const completedScores = scoreCompletion(scores);
  const partialScore = totalPartialScore(scores);
  const completeScores = completeScoreInput(scores);
  const completeScorePayloadWithNotes = completeScorePayload(scores, scoreNotes);
  const liveScore = completeScores ? calculateCoachingScore(completeScores) : null;
  const groups = groupScoreItems();

  function validateDraftFields() {
    if (!selectedHrId) throw new Error("Select a Medical Rep.");
    if (!coachingDate) throw new Error("Coaching date is required.");
  }

  function validateSubmitFields() {
    validateDraftFields();
    if (!areaOfDevelopment.trim()) throw new Error("Overall Area of Development is required.");
    if (!strengthPoints.trim()) throw new Error("Overall Strength Points is required.");
    if (!generalRemarks.trim()) throw new Error("General Remarks is required.");
  }

  function buildPayload(includeScores: boolean) {
    return {
      areaOfDevelopment: areaOfDevelopment.trim(),
      coachingDate,
      generalRemarks: generalRemarks.trim(),
      medicalRepHrId: selectedHrId,
      ...(includeScores && completeScorePayloadWithNotes ? { scores: completeScorePayloadWithNotes } : {}),
      strengthPoints: strengthPoints.trim(),
    };
  }

  function updateScoreNote(
    key: CoachingScoreItemKey,
    noteKey: "areaToBeImproved" | "strengthPoint",
    value: string,
  ) {
    setScoreNotes((current) => ({
      ...current,
      [key]: {
        areaToBeImproved: current[key]?.areaToBeImproved ?? "",
        strengthPoint: current[key]?.strengthPoint ?? "",
        [noteKey]: value,
      },
    }));
  }

  function handleSaveDraft() {
    void (async () => {
      setIsSaving(true);
      try {
        setMessage(null);
        validateDraftFields();
        const payload = buildPayload(Boolean(completeScores));
        const response = await fetch(draftId ? `/api/coaching/reports/${draftId}` : "/api/coaching/reports", {
          body: JSON.stringify(payload),
          headers: { "Content-Type": "application/json" },
          method: draftId ? "PATCH" : "POST",
        });
        const detail = await parseApiResponse<CoachingReportDetail>(response);
        setDraftId(detail.report.id);
        setResult(detail);
        setMessage({
          text: `Draft saved${detail.report.report_number ? `: ${detail.report.report_number}` : ""}.`,
          tone: "success",
        });
      } catch (error) {
        setMessage({
          text: saveFailureMessage(error, "Failed to save coaching draft."),
          tone: "danger",
        });
      } finally {
        setIsSaving(false);
      }
    })();
  }

  function handleSubmitReport() {
    void (async () => {
      setIsSubmitting(true);
      try {
        setMessage(null);
        validateSubmitFields();
        if (!completeScores || !completeScorePayloadWithNotes) {
          throw new Error("Submit requires all 20 scoring items.");
        }

        let activeDraftId = draftId;
        if (!activeDraftId) {
          const createResponse = await fetch("/api/coaching/reports", {
            body: JSON.stringify(buildPayload(true)),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          });
          const created = await parseApiResponse<CoachingReportDetail>(createResponse);
          activeDraftId = created.report.id;
          setDraftId(activeDraftId);
        } else {
          const patchResponse = await fetch(`/api/coaching/reports/${activeDraftId}`, {
            body: JSON.stringify(buildPayload(true)),
            headers: { "Content-Type": "application/json" },
            method: "PATCH",
          });
          await parseApiResponse<CoachingReportDetail>(patchResponse);
        }

        const submitResponse = await fetch(`/api/coaching/reports/${activeDraftId}/submit`, {
          body: JSON.stringify({
            areaOfDevelopment: areaOfDevelopment.trim(),
            generalRemarks: generalRemarks.trim(),
            scores: completeScorePayloadWithNotes,
            strengthPoints: strengthPoints.trim(),
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const submitted = await parseApiResponse<CoachingReportDetail>(submitResponse);
        setResult(submitted);
        setMessage({
          text: `Report submitted: ${submitted.report.report_number} (${submitted.report.status}).`,
          tone: "success",
        });
      } catch (error) {
        setMessage({
          text: saveFailureMessage(error, "Failed to submit coaching report."),
          tone: "danger",
        });
      } finally {
        setIsSubmitting(false);
      }
    })();
  }

  const isBusy = isSaving || isSubmitting;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-6">
        <Card className={`${adminPanelClassName} overflow-hidden p-0`}>
          <AdminSectionHeader
            description="Coach identity is locked to the active session. Medical Rep selection uses HR ID as the submitted value."
            title="Coaching Context"
          />
          <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-2">
            <div className={`${adminSoftPanelClassName} p-4`}>
              <div className="mb-4 flex items-center gap-3">
                <div className="bg-phx-accent-soft p-3 text-phx-accent">
                  <UserRound className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-phx-xs font-black uppercase tracking-[0.18em] text-phx-ink-soft">Coach</p>
                  <h2 className="text-base font-black tracking-[-0.03em] text-phx-ink sm:text-lg">{coach.name}</h2>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <DetailPill label="Coach Role" value={coach.role} />
                <DetailPill label="Coach HR ID" value={coach.hrId ?? "Linked account required"} />
              </div>
            </div>

            <div className={`${adminSoftPanelClassName} p-4`}>
              <FormField label="Medical Rep" required>
                <SearchableSelect
                  className="w-full px-3"
                  onChange={(event) => setSelectedHrId(event.target.value)}
                  value={selectedHrId}
                >
                  <option value="">Select Medical Rep by HR_ID…</option>
                  {employees.map((employee) => (
                    <option key={employee.hrId} value={employee.hrId}>
                      {formatEmployeeDisplayName(employee.fullName)} - {employee.hrId}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <DetailPill label="HR ID" value={selectedEmployee?.hrId} />
                <DetailPill label="Job Title" value={selectedEmployee?.jobTitle} />
                <DetailPill label="Line" value={selectedEmployee?.lineName} />
                <DetailPill label="Area" value={selectedEmployee?.areaName} />
                {selectedEmployee?.teamId ? (
                  <DetailPill label="Team" value={`Team ${selectedEmployee.teamId}`} />
                ) : null}
              </div>
            </div>

            <FormField className="lg:col-span-2" label="Coaching Date" required>
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-phx-ink-faint" />
                <input
                  className={cn(phxFieldClassName, "pl-10")}
                  max={todayIsoDate()}
                  onChange={(event) => setCoachingDate(event.target.value)}
                  type="date"
                  value={coachingDate}
                />
              </div>
            </FormField>
          </div>
        </Card>

        <Card className={`${adminPanelClassName} overflow-hidden p-0`}>
          <AdminSectionHeader
            description="Rate every field observation from 0 to 5. The score panel updates when all 20 items are complete."
            title="Structured Scoring"
          />
          <div className="border-b border-phx-line bg-phx-paper px-4 py-3 sm:px-5">
            <div className="grid phx-tiles-6 [--tile-min:9rem] gap-2">
              {ratingMeanings.map((meaning) => (
                <div className="border border-phx-line bg-white px-3 py-2" key={meaning.value}>
                  <p className="text-xs font-black text-phx-ink">{meaning.value}</p>
                  <p className="mt-0.5 text-phx-xs font-semibold leading-4 text-phx-ink-soft">{meaning.label}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-4 p-4 sm:p-5">
            {groups.map((group) => (
              <div className={`${adminSoftPanelClassName} overflow-hidden`} key={group.category}>
                <div className="flex flex-col gap-2 border-b border-phx-line bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-phx-2xs font-black uppercase tracking-[0.18em] text-phx-accent-press">
                      {categoryLetters[group.category]}) Parameter
                    </p>
                    <h3 className="mt-1 text-base font-black tracking-[-0.02em] text-phx-ink">{group.label}</h3>
                  </div>
                  <span className="border border-phx-line bg-phx-paper px-3 py-1 text-xs font-bold text-phx-ink-soft">
                    {group.items.length} scoring items
                  </span>
                </div>
                <div className="divide-y divide-phx-line">
                  {group.items.map((item) => (
                    <div className="grid gap-3 px-4 py-3" key={item.key}>
                      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                        <div>
                          <p className="text-sm font-bold text-phx-ink">{item.label}</p>
                          <p className="mt-1 text-xs font-semibold uppercase tracking-[0.12em] text-phx-ink-faint">
                            Point {item.displayOrder} of {coachingScoreItems.length}
                          </p>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                          {[0, 1, 2, 3, 4, 5].map((rating) => {
                            const selected = scores[item.key] === rating;
                            return (
                              <button
                                className={cn(
                                  "h-10 w-full border text-sm font-black transition lg:w-10",
                                  selected
                                    ? "border-orange-600 bg-orange-600 text-white shadow-[0_10px_20px_rgba(249,115,22,0.22)]"
                                    : "border-phx-line bg-white text-phx-ink-2 hover:border-phx-accent-line hover:bg-phx-accent-soft",
                                )}
                                key={rating}
                                onClick={() => setScores((current) => ({ ...current, [item.key]: rating }))}
                                type="button"
                              >
                                {rating}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="grid gap-3 lg:grid-cols-2">
                        <FormField label="Area to be Improved">
                          <textarea
                            className={cn(phxTextareaClassName, "min-h-20 leading-5")}
                            onChange={(event) => updateScoreNote(item.key, "areaToBeImproved", event.target.value)}
                            placeholder="What should be improved for this point?"
                            value={scoreNotes[item.key]?.areaToBeImproved ?? ""}
                          />
                        </FormField>
                        <FormField label="Strength Point">
                          <textarea
                            className={cn(phxTextareaClassName, "min-h-20 leading-5")}
                            onChange={(event) => updateScoreNote(item.key, "strengthPoint", event.target.value)}
                            placeholder="What was strong in this point?"
                            value={scoreNotes[item.key]?.strengthPoint ?? ""}
                          />
                        </FormField>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className={`${adminPanelClassName} overflow-hidden p-0`}>
          <AdminSectionHeader
            description="Feedback text becomes part of the employee review record and later acknowledgment flow."
            title="Development Feedback"
          />
          <div className="grid gap-4 p-4 sm:p-5">
            {[
              ["Overall Area of Development", areaOfDevelopment, setAreaOfDevelopment],
              ["Overall Strength Points", strengthPoints, setStrengthPoints],
              ["General Remarks", generalRemarks, setGeneralRemarks],
            ].map(([label, value, setValue]) => (
              <FormField key={label as string} label={label as string} required>
                <textarea
                  className={cn(phxTextareaClassName, "min-h-28 leading-6")}
                  onChange={(event) => (setValue as React.Dispatch<React.SetStateAction<string>>)(event.target.value)}
                  placeholder={`Write ${String(label).toLowerCase()}...`}
                  value={value as string}
                />
              </FormField>
            ))}
          </div>
        </Card>
      </div>

      <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start">
        <Card className={`${adminPanelClassName} overflow-hidden p-0`}>
          <div className="border-b border-phx-line bg-phx-ink px-5 py-5 text-white">
            <div className="flex items-center gap-3">
              <div className="bg-white/10 p-3 text-phx-accent">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="text-phx-2xs font-black uppercase tracking-[0.2em] text-phx-accent">Live Score</p>
                <h2 className="text-xl font-black tracking-[-0.04em]">Field Excellence</h2>
              </div>
            </div>
          </div>

          <div className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-3">
              <DetailPill label="Actual Score" value={`${partialScore} / ${coachingMaxScore}`} />
              <DetailPill label="Completed" value={`${completedScores} / ${coachingScoreItems.length}`} />
            </div>

            <div className={`${adminSoftPanelClassName} p-4`}>
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-phx-xs font-black uppercase tracking-[0.16em] text-phx-ink-soft">Completion</p>
                <p className="text-xs font-black text-phx-ink">{Math.round((completedScores / coachingScoreItems.length) * 100)}%</p>
              </div>
              <div className="h-2 overflow-hidden bg-phx-line">
                <div
                  className="h-full bg-phx-accent transition-all"
                  style={{ width: `${(completedScores / coachingScoreItems.length) * 100}%` }}
                />
              </div>
            </div>

            {liveScore ? (
              <>
                <div className={`${adminSoftPanelClassName} p-4`}>
                  <p className="text-phx-xs font-black uppercase tracking-[0.16em] text-phx-ink-soft">Final Score</p>
                  <div className="mt-2 flex items-end justify-between gap-3">
                    <p className="text-3xl font-black tracking-[-0.05em] text-phx-ink sm:text-4xl">{liveScore.finalScorePercent}%</p>
                    <p className="pb-1 text-sm font-bold text-phx-ink-soft">{liveScore.actualScore} / {liveScore.maxScore}</p>
                  </div>
                </div>

                <div className={cn("border px-4 py-3 text-sm font-black", zoneClassNames[liveScore.performanceZone])}>
                  {coachingPerformanceZoneDisplayLabels[liveScore.performanceZone]}
                </div>

                <div className="grid gap-3">
                  <div className={`${adminInsetPanelClassName} p-4`}>
                    <div className="flex items-start gap-3">
                      <Award className="mt-0.5 h-4 w-4 text-emerald-600" />
                      <div>
                        <p className="text-phx-2xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Strongest Parameter</p>
                        <p className="mt-1 text-sm font-black text-phx-ink">{liveScore.strongestParameter.label}</p>
                      </div>
                    </div>
                  </div>
                  <div className={`${adminInsetPanelClassName} p-4`}>
                    <div className="flex items-start gap-3">
                      <Target className="mt-0.5 h-4 w-4 text-phx-accent" />
                      <div>
                        <p className="text-phx-2xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Key Development Area</p>
                        <p className="mt-1 text-sm font-black text-phx-ink">{liveScore.keyDevelopmentArea.label}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="border border-dashed border-phx-line-strong bg-phx-paper p-4 text-sm font-semibold leading-6 text-phx-ink-soft">
                Complete all 20 ratings to calculate the final score, zone, strongest parameter, and key development area.
              </div>
            )}

            {message ? (
              <div
                className={cn(
                  "flex items-start gap-3 border px-4 py-3 text-sm font-semibold leading-6",
                  message.tone === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-800",
                )}
              >
                {message.tone === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4" /> : <AlertCircle className="mt-0.5 h-4 w-4" />}
                <span>{message.text}</span>
              </div>
            ) : null}

            {result ? (
              <div className={`${adminInsetPanelClassName} p-4`}>
                <p className="text-phx-2xs font-black uppercase tracking-[0.16em] text-phx-ink-soft">Latest Result</p>
                <p className="mt-1 text-sm font-black text-phx-ink">{result.report.report_number}</p>
                <p className="mt-1 text-xs font-semibold uppercase tracking-[0.12em] text-phx-accent-press">{humanizeCode(result.report.status)}</p>
              </div>
            ) : null}

            <FormActions
              className="flex-wrap"
              left={
                <button className={phxButtonGhostClassName} disabled={isBusy} onClick={handleSaveDraft} type="button">
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Save draft
                </button>
              }
              right={
                <button className={phxButtonAccentClassName} disabled={isBusy} onClick={handleSubmitReport} type="button">
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Submit Report
                </button>
              }
            />

            <div className="flex items-start gap-3 border border-phx-line bg-phx-paper p-4 text-xs font-semibold leading-5 text-phx-ink-soft">
              <ClipboardCheck className="mt-0.5 h-4 w-4 text-phx-accent" />
              <p>No notification or employee acknowledgment UI is triggered from this screen yet.</p>
            </div>
          </div>
        </Card>
      </aside>
    </div>
  );
}
