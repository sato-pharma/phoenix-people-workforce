"use client";

// THE PERFORMANCE APPRAISAL — Salma Labib's paper "Medical Representative — Performance Appraisal"
// (owner, 9 Dec 2026). Final score = 60% Results + 40% Competencies, and any "No" on a compliance
// item caps it at 2.0: the paper's own arithmetic, in src/lib/coaching/rep-development/calculations.ts.
//
// Section A is never typed. The District Manager presses a button and Phoenix reads the figure it
// already holds — the published Monthly Closing for sales, the Phoenix CRM KPIs month by month for
// doctor coverage — and a KPI with no agreed measure in Phoenix says so and stays unscored, so the
// Results score is marked provisional until every KPI has one (vocabulary.ts, `appraisalKpiSources`).
//
// The Medical Rep is sent nothing of it until his District Manager shares it. Every word comes from
// vocabulary.ts. The shell is the one form design (FormWizard).

import { useMemo, useState, type ReactNode } from "react";
import { Lock, RefreshCw } from "lucide-react";

import {
  CheckTile,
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
import { surveyBodyCell, surveyBodyRow, surveyHeadCell, surveyHeadRow } from "@/components/coaching/skills-survey/skills-survey-parts";
import {
  buildAppraisalCompetencies,
  buildAppraisalOverall,
  formatScore,
  monthLabel,
  type AppraisalKpiFigure,
  type ComplianceAnswer,
  type ComplianceMap,
  type PlanRow,
  type RatingMap,
  type TextMap,
} from "@/lib/coaching/rep-development/calculations";
import type { RepDevelopmentRecord } from "@/lib/coaching/rep-development/service";
import {
  appraisalAchievementBands,
  appraisalBandsHeading,
  appraisalCompetencies,
  appraisalCompetencyLabels,
  appraisalCompetencyLevels,
  appraisalComplianceHeading,
  appraisalComplianceItems,
  appraisalComplianceLabels,
  appraisalDevelopmentLabels,
  appraisalFinalRatingHeading,
  appraisalFinalRatings,
  appraisalHeaderLabels,
  appraisalKpiSources,
  appraisalKpis,
  appraisalOverallLabels,
  appraisalParties,
  appraisalPotentials,
  appraisalProvisionalNote,
  appraisalRatingGuideHeading,
  appraisalResultsLabels,
  appraisalSubtitle,
  appraisalWorkedExample,
  repDevelopmentAcknowledge,
  type AppraisalPotential,
} from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

import { LevelKey, PlanRowsEditor, ReadOnlyField, ReadOnlyText, WizardFooter, useRepDevelopmentSave, type PlanField } from "./rep-development-client";
import { Figure, FigureStrip, RailNote, Score, StatusText, formatFormDate, formatSignedDay } from "./rep-development-parts";

const STEPS: FormWizardStep[] = [
  { label: "Overview", description: "The result and the rating guide", title: appraisalOverallLabels.heading },
  { label: "Results", description: "KPIs, 60% of the score", title: appraisalResultsLabels.heading },
  { label: "Competencies", description: "40% of the score", title: appraisalCompetencyLabels.heading },
  { label: "Compliance", description: "A No caps the rating at 2.0", title: appraisalComplianceHeading },
  { label: "Development", description: "Strengths, areas and the plan", title: appraisalDevelopmentLabels.heading },
  { label: "Sign-off", description: "Comments and signatures", title: appraisalDevelopmentLabels.signOff },
];

const levelOptions = appraisalCompetencyLevels.map((entry) => ({
  label: String(entry.level),
  title: `${entry.level} - ${entry.name}`,
  value: entry.level,
}));

const strengthColumns: readonly PlanField[] = [
  { key: "item", label: appraisalDevelopmentLabels.strength },
  { key: "example", label: appraisalDevelopmentLabels.example },
];
const developmentAreaColumns: readonly PlanField[] = [
  { key: "item", label: appraisalDevelopmentLabels.developmentArea },
  { key: "example", label: appraisalDevelopmentLabels.example },
];
const idpColumns: readonly PlanField[] = [
  { key: "goal", label: appraisalDevelopmentLabels.developmentGoal },
  { key: "action", label: appraisalDevelopmentLabels.actionTraining },
  { key: "support", label: appraisalDevelopmentLabels.supportFrom },
  { key: "targetDate", label: appraisalDevelopmentLabels.targetDate, type: "date" },
  { key: "status", label: appraisalDevelopmentLabels.status },
];

function levelName(level: number | null | undefined): string {
  return appraisalCompetencyLevels.find((entry) => entry.level === level)?.name ?? "";
}

/** A figure Phoenix read, written by its unit. Empty when there is none. */
function figureText(value: number | null | undefined, unit: AppraisalKpiFigure["unit"]): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  if (unit === "percent") return `${formatScore(value, 1)}%`;
  return Math.round(value).toLocaleString("en-US");
}

function signedGap(gap: number | null): string {
  if (gap === null) return "-";
  return gap > 0 ? `+${gap}` : String(gap);
}

function Fact({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 bg-white px-3 py-2", className)}>
      <dt className="break-words text-phx-2xs font-black uppercase tracking-[0.12em] text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-black tabular-nums text-slate-900">{children}</dd>
    </div>
  );
}

function RatingPrint({ label, value, emptyText = "-" }: { label: string; value: number | null | undefined; emptyText?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">{label}</p>
      {typeof value === "number" ? (
        <p className="mt-1 text-sm font-black text-slate-900">
          <span className="tabular-nums">{value}</span> <span className="font-semibold text-slate-600">{levelName(value)}</span>
        </p>
      ) : (
        <p className="mt-1 text-sm text-slate-400">{emptyText}</p>
      )}
    </div>
  );
}

export function PerformanceAppraisalForm({ record, variant = "portal" }: { record: RepDevelopmentRecord; variant?: "portal" | "admin" }) {
  const appraisal = record.appraisal;
  const { error, notice, save, saving, setError, setNotice } = useRepDevelopmentSave(record.rep.hrId, record.year);
  const [step, setStep] = useState(1);
  const [reading, setReading] = useState<string | null>(null);

  const [reviewDate, setReviewDate] = useState(appraisal.reviewDate ?? "");
  const [potential, setPotential] = useState<AppraisalPotential | "">(appraisal.potential ?? "");
  const [kpiComments, setKpiComments] = useState<TextMap>(() => ({ ...appraisal.kpiComments }));
  const [managerRatings, setManagerRatings] = useState<RatingMap>(() => ({ ...appraisal.managerRatings }));
  const [selfRatings, setSelfRatings] = useState<RatingMap>(() => ({ ...appraisal.selfRatings }));
  const [evidence, setEvidence] = useState<TextMap>(() => ({ ...appraisal.evidence }));
  const [compliance, setCompliance] = useState<ComplianceMap>(() => ({ ...appraisal.compliance }));
  const [strengths, setStrengths] = useState<PlanRow[]>(() => appraisal.strengths.map((row) => ({ ...row })));
  const [developmentAreas, setDevelopmentAreas] = useState<PlanRow[]>(() => appraisal.developmentAreas.map((row) => ({ ...row })));
  const [idp, setIdp] = useState<PlanRow[]>(() => appraisal.idp.map((row) => ({ ...row })));
  const [managerComments, setManagerComments] = useState(appraisal.managerComments);
  const [employeeComments, setEmployeeComments] = useState(appraisal.employeeComments);
  const [hrComments, setHrComments] = useState(appraisal.hrComments);

  const { canEdit, canSelf, canHr } = appraisal;
  const busy = saving !== null;
  // The figures are the server's (they change only on a read); the ratings and answers are live.
  const competency = useMemo(() => buildAppraisalCompetencies(selfRatings, managerRatings), [managerRatings, selfRatings]);
  const overall = useMemo(() => buildAppraisalOverall(appraisal.results, competency, compliance), [appraisal.results, competency, compliance]);

  if (appraisal.hidden) {
    return <RailNote>Your District Manager has not shared your {record.year} appraisal with you yet. It appears here once it is shared.</RailNote>;
  }
  if (!appraisal.exists && !canEdit) {
    return <RailNote>No appraisal has been started for {record.year}.</RailNote>;
  }

  const changeStep = (next: number) => {
    setError(null);
    setStep(Math.min(Math.max(next, 1), STEPS.length));
  };

  const setRating = (setter: typeof setManagerRatings, key: string, value: number | null) => {
    setter((current) => {
      const next = { ...current };
      if (value === null) delete next[key];
      else next[key] = value;
      return next;
    });
  };

  const setComplianceEntry = (key: string, patch: Partial<{ answer: ComplianceAnswer | null; comment: string }>) => {
    setCompliance((current) => {
      // An item nobody has answered yet has no entry, whatever the record's type says.
      const previous = (current as Partial<typeof current>)[key] ?? { answer: null, comment: "" };
      return { ...current, [key]: { ...previous, ...patch } };
    });
  };

  const saveManager = async (share: boolean) => {
    const saved = await save("appraisal", "save", {
      // Sharing the appraisal is the District Manager's signature on it.
      acknowledge: share || Boolean(appraisal.sharedAt),
      compliance,
      developmentAreas,
      evidence,
      idp,
      kpiComments,
      managerComments,
      managerRatings,
      potential: potential || null,
      reviewDate: reviewDate || null,
      share,
      strengths,
    });
    if (saved) setNotice(share ? "The appraisal is saved and shared with the Medical Representative." : "The appraisal is saved.");
  };

  const readFigures = async (target: string) => {
    setReading(target);
    const saved = await save("appraisal", "read-figures", { target });
    setReading(null);
    if (saved) setNotice(target === "sales" ? "The sales figures are read." : `The Phoenix CRM figures for ${monthLabel(target)} are read.`);
  };

  const saveSelf = async (acknowledge: boolean) => {
    const saved = await save("appraisal", "self", { acknowledge, employeeComments, selfRatings });
    if (saved) setNotice(acknowledge ? "You acknowledged the appraisal." : "Your ratings and comments are saved.");
  };

  const saveHr = async (acknowledge: boolean) => {
    const saved = await save("appraisal", "hr", { acknowledge, hrComments });
    if (saved) setNotice(acknowledge ? "The appraisal is signed for HR / L&D." : "Your comments are saved.");
  };

  const lastStep = step === STEPS.length;
  const footerActions = (
    <>
      {canEdit ? (
        <button className={phxButtonPrimaryClassName} disabled={busy} onClick={() => void saveManager(false)} type="button">
          {busy ? "Saving" : appraisal.sharedAt ? "Save changes" : "Save draft"}
        </button>
      ) : null}
      {canEdit && !appraisal.sharedAt && lastStep ? (
        <button
          className={phxButtonAccentClassName}
          disabled={busy || competency.rated < appraisalCompetencies.length}
          onClick={() => void saveManager(true)}
          type="button"
        >
          Share with the rep
        </button>
      ) : null}
      {canSelf ? (
        <button className={phxButtonPrimaryClassName} disabled={busy} onClick={() => void saveSelf(false)} type="button">
          {busy ? "Saving" : "Save"}
        </button>
      ) : null}
      {canSelf && lastStep ? (
        <button className={phxButtonAccentClassName} disabled={busy} onClick={() => void saveSelf(true)} type="button">
          Acknowledge
        </button>
      ) : null}
      {canHr && lastStep ? (
        <>
          <button className={phxButtonPrimaryClassName} disabled={busy} onClick={() => void saveHr(false)} type="button">
            Save comments
          </button>
          <button className={phxButtonAccentClassName} disabled={busy} onClick={() => void saveHr(true)} type="button">
            Sign for HR / L&amp;D
          </button>
        </>
      ) : null}
    </>
  );

  const badge = !canEdit && !canSelf && !canHr ? (
    <span className="inline-flex w-fit items-center gap-1.5 border border-slate-200 bg-slate-50 px-2.5 py-1 text-phx-2xs font-black uppercase tracking-[0.18em] text-slate-500">
      <Lock className="h-3.5 w-3.5 text-orange-500" />
      Read only
    </span>
  ) : undefined;

  const complianceText =
    overall.compliancePassed === null ? "-" : overall.compliancePassed ? appraisalOverallLabels.passed : appraisalOverallLabels.failed;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-600">
          {record.year} · {appraisalSubtitle}
        </p>
        <StatusText status={appraisal.status} />
      </div>
      {notice ? <RailNote tone="emerald">{notice}</RailNote> : null}
      <FigureStrip>
        <Figure label={appraisalOverallLabels.resultsScore} note={appraisal.results.provisional ? `${appraisal.results.scoredWeight}% of the weight scored` : undefined}>
          <Score value={overall.resultsScore} />
        </Figure>
        <Figure label={appraisalOverallLabels.competencyScore}>
          <Score digits={0} value={overall.competencyScore} />
        </Figure>
        <Figure label={appraisalOverallLabels.finalRating} note={overall.provisional && overall.finalRating !== null ? "Provisional" : undefined}>
          <Score value={overall.finalRating} />
        </Figure>
        <Figure label={appraisalOverallLabels.rating}>{overall.rating ?? "-"}</Figure>
      </FigureStrip>
      <FormWizard
        badge={badge}
        canJump={() => true}
        className={variant === "admin" ? adminPanelClassName : undefined}
        description={`${record.rep.name}. ${appraisalSubtitle}.`}
        error={error}
        footer={<WizardFooter actions={footerActions} onStepChange={changeStep} step={step} total={STEPS.length} />}
        footnote="The Medical Representative sees the appraisal only after it is shared."
        header="strip"
        onStepChange={changeStep}
        step={step}
        steps={STEPS}
      >
        {step === 1 && (
          <div className="space-y-5">
            <div className={phxFieldGridClassName}>
              <ReadOnlyField label={appraisalHeaderLabels.employee} value={record.rep.name} />
              <ReadOnlyField
                label={appraisalHeaderLabels.territory}
                value={[record.rep.territory, record.rep.lineName].filter(Boolean).join(" / ")}
              />
              <ReadOnlyField label={appraisalHeaderLabels.districtManager} value={appraisal.managerName ?? record.rep.managerName ?? ""} />
              <ReadOnlyField label={appraisalHeaderLabels.reviewPeriod} value={`January to December ${record.year}`} />
              {canEdit ? (
                <>
                  <FormField htmlFor="pa-review-date" label={appraisalHeaderLabels.reviewDate}>
                    <input
                      className={phxFieldClassName}
                      id="pa-review-date"
                      max={record.today}
                      onChange={(event) => setReviewDate(event.target.value)}
                      type="date"
                      value={reviewDate}
                    />
                  </FormField>
                  <FormField htmlFor="pa-potential" label={appraisalOverallLabels.potential}>
                    <select
                      className={phxSelectClassName}
                      id="pa-potential"
                      onChange={(event) => setPotential(event.target.value as AppraisalPotential | "")}
                      value={potential}
                    >
                      <option value="">Not set</option>
                      {(Object.keys(appraisalPotentials) as AppraisalPotential[]).map((key) => (
                        <option key={key} value={key}>
                          {appraisalPotentials[key]}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </>
              ) : (
                <>
                  <ReadOnlyField label={appraisalHeaderLabels.reviewDate} value={formatFormDate(reviewDate)} />
                  <ReadOnlyField label={appraisalOverallLabels.potential} value={potential ? appraisalPotentials[potential] : ""} />
                </>
              )}
            </div>
            <div className="border border-slate-200">
              <FormBlockHeader label={appraisalOverallLabels.heading} />
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col />
                  <col className="w-28" />
                </colgroup>
                <tbody>
                  {[
                    { how: appraisalOverallLabels.resultsScoreHow, label: appraisalOverallLabels.resultsScore, value: formatScore(overall.resultsScore) },
                    { how: appraisalOverallLabels.competencyScoreHow, label: appraisalOverallLabels.competencyScore, value: formatScore(overall.competencyScore, 0) },
                    { how: appraisalOverallLabels.weightedScoreHow, label: appraisalOverallLabels.weightedScore, value: formatScore(overall.weightedScore) },
                    { how: appraisalOverallLabels.complianceCheckHow, label: appraisalOverallLabels.complianceCheck, value: complianceText === "-" ? "" : complianceText },
                    { how: appraisalOverallLabels.finalRatingHow, label: appraisalOverallLabels.finalRating, value: formatScore(overall.finalRating) },
                    { how: "", label: appraisalOverallLabels.rating, value: overall.rating ?? "" },
                  ].map((row) => (
                    <tr key={row.label} className={surveyBodyRow}>
                      <td className={surveyBodyCell}>
                        <span className="font-bold text-slate-900">{row.label}</span>
                        {row.how ? <span className="block text-xs leading-relaxed text-slate-500">{row.how}</span> : null}
                      </td>
                      <td className={cn(surveyBodyCell, "text-right font-black tabular-nums text-slate-900")}>
                        {row.value || <span className="font-normal text-slate-400">-</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {overall.provisional ? <RailNote tone="orange">{appraisalProvisionalNote}</RailNote> : null}
            <div className="border border-slate-200">
              <FormBlockHeader label={`${appraisalRatingGuideHeading} · ${appraisalBandsHeading}`} />
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col className="w-28" />
                  <col className="w-14" />
                  <col />
                </colgroup>
                <thead>
                  <tr className={surveyHeadRow}>
                    <th className={surveyHeadCell}>{appraisalResultsLabels.achievement}</th>
                    <th className={surveyHeadCell}>Score</th>
                    <th className={surveyHeadCell}>Meaning</th>
                  </tr>
                </thead>
                <tbody>
                  {appraisalAchievementBands.map((band) => (
                    <tr key={band.score} className={surveyBodyRow}>
                      <td className={surveyBodyCell}>{band.label}</td>
                      <td className={cn(surveyBodyCell, "font-black tabular-nums")}>{band.score}</td>
                      <td className={surveyBodyCell}>{band.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border border-slate-200">
              <FormBlockHeader label={appraisalFinalRatingHeading} />
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col className="w-24" />
                  <col />
                </colgroup>
                <thead>
                  <tr className={surveyHeadRow}>
                    <th className={surveyHeadCell}>Score</th>
                    <th className={surveyHeadCell}>{appraisalOverallLabels.rating}</th>
                  </tr>
                </thead>
                <tbody>
                  {appraisalFinalRatings.map((band) => (
                    <tr key={band.rating} className={surveyBodyRow}>
                      <td className={cn(surveyBodyCell, "tabular-nums")}>{band.label}</td>
                      <td className={surveyBodyCell}>
                        <span className="font-bold text-slate-900">{band.rating}</span>
                        <span className="block text-xs leading-relaxed text-slate-500">{band.meaning}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <RailNote>{appraisalWorkedExample}</RailNote>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <p className="text-sm leading-6 text-slate-600">{appraisalResultsLabels.lead}</p>
            {canEdit ? (
              <div className="border border-slate-200">
                <FormBlockHeader label="Read the figures from Phoenix" />
                <div className="space-y-3 p-4">
                  <p className="text-sm leading-6 text-slate-600">
                    Nothing in this section is typed. Read the sales from the published Monthly Closing, then the Phoenix CRM figures one month
                    at a time. A month can be read again when its figures change.
                  </p>
                  <button className={phxButtonGhostClassName} disabled={busy} onClick={() => void readFigures("sales")} type="button">
                    <RefreshCw className={cn("h-4 w-4", reading === "sales" && "animate-spin")} />
                    {appraisal.salesReadAt ? "Read sales again" : "Read sales"}
                  </button>
                  {/* One equal tile per month, so twelve of them read as a calendar and not a ragged column. */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
                    {appraisal.figureMonths.map((entry) => (
                      <button
                        key={entry.month}
                        className={cn(phxButtonGhostClassName, "w-full min-w-0 px-3 text-left")}
                        disabled={busy}
                        onClick={() => void readFigures(entry.month)}
                        type="button"
                      >
                        <RefreshCw className={cn("h-4 w-4 shrink-0", reading === entry.month && "animate-spin")} />
                        <span className="flex min-w-0 flex-col leading-tight">
                          <span className="break-words">{monthLabel(entry.month)}</span>
                          <span className={cn("text-phx-2xs font-black uppercase", entry.read ? (entry.found ? "text-emerald-700" : "text-amber-800") : "text-slate-400")}>
                            {entry.read ? (entry.found ? "Read" : "No CRM row") : "Not read"}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500">
                    {appraisal.salesReadAt ? `Sales read on ${formatSignedDay(appraisal.salesReadAt)}.` : "Sales not read yet."}{" "}
                    {appraisal.figureMonths.filter((entry) => entry.read).length} of {appraisal.figureMonths.length} Phoenix CRM months read.
                  </p>
                </div>
              </div>
            ) : null}
            {appraisal.results.rows.map((row) => {
              const kpi = appraisalKpis.find((entry) => entry.key === row.key);
              const figure = row.figure;
              return (
                <div key={row.key} className="border border-slate-200">
                  <FormBlockHeader
                    action={
                      <span className="shrink-0 text-phx-2xs font-black uppercase tracking-wide text-slate-500">
                        {appraisalResultsLabels.weight} <span className="text-sm tabular-nums text-slate-900">{row.weight}%</span>
                      </span>
                    }
                    label={<span className="break-words">{kpi?.name}</span>}
                  />
                  {row.parts.length > 0 ? (
                    // A KPI scored in halves, each on its own target and each with its own share of the
                    // weight: the two are never put into one percentage (owner, 2026-09-04 and 9 Dec 2026).
                    row.parts.map((part) => (
                      <dl className="grid grid-cols-2 gap-px border-b border-slate-200 bg-slate-200 sm:grid-cols-6" key={part.label}>
                        <Fact className="col-span-2 sm:col-span-1" label={`${formatScore(part.weight, 1)}% of the weight`}>
                          {part.label}
                        </Fact>
                        <Fact label={appraisalResultsLabels.target}>{figureText(part.target, part.unit) || "-"}</Fact>
                        <Fact label={appraisalResultsLabels.actual}>{figureText(part.actual, part.unit) || "-"}</Fact>
                        <Fact label={appraisalResultsLabels.achievement}>
                          {part.achievementPct === null ? "-" : `${formatScore(part.achievementPct, 1)}%`}
                        </Fact>
                        <Fact label={appraisalResultsLabels.score}>{part.score ?? "-"}</Fact>
                        <Fact className="col-span-2 sm:col-span-1" label={appraisalResultsLabels.weightedScore}>
                          {formatScore(part.weightedScore) || "-"}
                        </Fact>
                      </dl>
                    ))
                  ) : row.scored ? (
                    <dl className="grid grid-cols-2 gap-px border-b border-slate-200 bg-slate-200 sm:grid-cols-5">
                      <Fact label={appraisalResultsLabels.target}>{figureText(figure?.target, figure?.unit ?? "value") || "-"}</Fact>
                      <Fact label={appraisalResultsLabels.actual}>{figureText(figure?.actual, figure?.unit ?? "value") || "-"}</Fact>
                      <Fact label={appraisalResultsLabels.achievement}>
                        {row.achievementPct === null ? "-" : `${formatScore(row.achievementPct, 1)}%`}
                      </Fact>
                      <Fact label={appraisalResultsLabels.score}>{row.score ?? "-"}</Fact>
                      {/* The fifth cell takes the whole row on a phone, so the two-column grid leaves no empty grey cell. */}
                      <Fact className="col-span-2 sm:col-span-1" label={appraisalResultsLabels.weightedScore}>
                        {formatScore(row.weightedScore) || "-"}
                      </Fact>
                    </dl>
                  ) : null}
                  <div className="space-y-3 p-4">
                    <p className="text-xs leading-relaxed text-slate-600">
                      {figure?.unscored ?? appraisalKpiSources[row.key].source}
                      {figure?.covers ? ` Covers ${figure.covers}.` : ""}
                      {row.scored && !figure ? " Not read yet." : ""}
                      {row.scored && figure && row.scoredWeight === 0 ? " Phoenix holds no figure for this rep in the months read." : ""}
                    </p>
                    {figure?.evidence ? <p className="border-l-4 border-slate-300 pl-3 text-sm leading-6 text-slate-800">{figure.evidence}</p> : null}
                    {canEdit ? (
                      <FormField htmlFor={`pa-kpi-${row.key}`} label={appraisalResultsLabels.comments}>
                        <input
                          className={phxFieldClassName}
                          id={`pa-kpi-${row.key}`}
                          maxLength={400}
                          onChange={(event) => setKpiComments((current) => ({ ...current, [row.key]: event.target.value }))}
                          value={kpiComments[row.key] ?? ""}
                        />
                      </FormField>
                    ) : kpiComments[row.key] ? (
                      <ReadOnlyText label={appraisalResultsLabels.comments} value={kpiComments[row.key] ?? ""} />
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-slate-900 pt-3">
              <p className="min-w-0 break-words text-sm font-black text-slate-900">{appraisalResultsLabels.total}</p>
              <p className="text-xl font-black tabular-nums text-slate-900">
                <Score value={appraisal.results.resultsScore} />
              </p>
            </div>
            {appraisal.results.provisional ? <RailNote tone="orange">{appraisalProvisionalNote}</RailNote> : null}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <p className="text-sm leading-6 text-slate-600">{appraisalCompetencyLabels.lead}</p>
            <LevelKey heading="Competency levels" levels={appraisalCompetencyLevels} />
            {appraisalCompetencies.map((entry) => {
              const row = competency.rows.find((candidate) => candidate.key === entry.key);
              const surveyAverage = appraisal.surveyEvidence[entry.key];
              return (
                <div key={entry.key} className="border border-slate-200">
                  <FormBlockHeader
                    action={
                      <span className="shrink-0 text-phx-2xs font-black uppercase tracking-wide text-slate-500">
                        {appraisalCompetencyLabels.requiredLevel} <span className="text-sm tabular-nums text-slate-900">{entry.required}</span>
                      </span>
                    }
                    label={
                      <span className="break-words">
                        {entry.name} <span className="font-semibold normal-case text-slate-400">· {entry.type}</span>
                      </span>
                    }
                  />
                  <div className="space-y-4 p-4">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {canEdit ? (
                        <div className="min-w-0">
                          <p className="mb-1.5 text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">
                            {appraisalCompetencyLabels.managerRating}
                          </p>
                          <RatingScale
                            ariaLabel={`${entry.name}: manager rating from 1 to 4`}
                            className="w-full sm:w-72"
                            columns={4}
                            onChange={(next) => setRating(setManagerRatings, entry.key, next)}
                            options={levelOptions}
                            value={managerRatings[entry.key] ?? null}
                          />
                          <p className="mt-1 min-h-[1.25rem] text-xs font-semibold text-slate-600">{levelName(managerRatings[entry.key])}</p>
                        </div>
                      ) : (
                        <RatingPrint label={appraisalCompetencyLabels.managerRating} value={managerRatings[entry.key]} />
                      )}
                      {canSelf ? (
                        <div className="min-w-0">
                          <p className="mb-1.5 text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">
                            {appraisalCompetencyLabels.selfRating}
                          </p>
                          <RatingScale
                            ariaLabel={`${entry.name}: self rating from 1 to 4`}
                            className="w-full sm:w-72"
                            columns={4}
                            onChange={(next) => setRating(setSelfRatings, entry.key, next)}
                            options={levelOptions}
                            value={selfRatings[entry.key] ?? null}
                          />
                          <p className="mt-1 min-h-[1.25rem] text-xs font-semibold text-slate-600">{levelName(selfRatings[entry.key])}</p>
                        </div>
                      ) : (
                        <RatingPrint
                          emptyText={appraisal.sharedAt ? "-" : "After the appraisal is shared"}
                          label={appraisalCompetencyLabels.selfRating}
                          value={selfRatings[entry.key]}
                        />
                      )}
                    </div>
                    <p className="border-l-4 border-slate-300 pl-3 text-sm text-slate-700">
                      {appraisalCompetencyLabels.gap}{" "}
                      <span className={cn("font-black tabular-nums", (row?.gap ?? 0) < 0 ? "text-rose-700" : "text-slate-900")}>
                        {signedGap(row?.gap ?? null)}
                      </span>
                      {typeof surveyAverage === "number" ? (
                        <>
                          {" · "}Competency Survey, District Manager average{" "}
                          <span className="font-black tabular-nums text-slate-900">{formatScore(surveyAverage, 1)}</span>
                        </>
                      ) : null}
                    </p>
                    {canEdit ? (
                      <FormField htmlFor={`pa-evidence-${entry.key}`} label={appraisalCompetencyLabels.evidence}>
                        <textarea
                          className={phxTextareaClassName}
                          id={`pa-evidence-${entry.key}`}
                          maxLength={600}
                          onChange={(event) => setEvidence((current) => ({ ...current, [entry.key]: event.target.value }))}
                          rows={2}
                          value={evidence[entry.key] ?? ""}
                        />
                      </FormField>
                    ) : evidence[entry.key] ? (
                      <ReadOnlyText label={appraisalCompetencyLabels.evidence} value={evidence[entry.key] ?? ""} />
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div className="border border-slate-200">
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col />
                  <col className="w-24" />
                </colgroup>
                <tbody>
                  <tr className={surveyBodyRow}>
                    <td className={surveyBodyCell}>
                      {appraisalCompetencyLabels.average} · {appraisalCompetencyLabels.requiredLevel}
                    </td>
                    <td className={cn(surveyBodyCell, "text-right font-bold")}>
                      <Score value={competency.averageRequired} />
                    </td>
                  </tr>
                  <tr className={surveyBodyRow}>
                    <td className={surveyBodyCell}>
                      {appraisalCompetencyLabels.average} · {appraisalCompetencyLabels.selfRating}
                    </td>
                    <td className={cn(surveyBodyCell, "text-right font-bold")}>
                      <Score value={competency.averageSelf} />
                    </td>
                  </tr>
                  <tr className={surveyBodyRow}>
                    <td className={surveyBodyCell}>
                      {appraisalCompetencyLabels.average} · {appraisalCompetencyLabels.managerRating}
                    </td>
                    <td className={cn(surveyBodyCell, "text-right font-bold")}>
                      <Score value={competency.averageManager} />
                    </td>
                  </tr>
                  <tr className={surveyBodyRow}>
                    <td className={surveyBodyCell}>{appraisalCompetencyLabels.match}</td>
                    <td className={cn(surveyBodyCell, "text-right font-bold tabular-nums")}>
                      {competency.matchPct === null ? <span className="font-normal text-slate-400">-</span> : `${formatScore(competency.matchPct, 1)}%`}
                    </td>
                  </tr>
                  <tr className="border-t-2 border-slate-900 bg-white">
                    <td className={cn(surveyBodyCell, "font-black")}>{appraisalCompetencyLabels.score}</td>
                    <td className={cn(surveyBodyCell, "text-right font-black")}>
                      <Score digits={0} value={competency.score} />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            {competency.rated < appraisalCompetencies.length ? (
              <RailNote>
                The competency score waits for all {appraisalCompetencies.length} manager ratings: {competency.rated} rated so far.
              </RailNote>
            ) : null}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            {appraisalComplianceItems.map((item) => {
              const entry = compliance[item.key] ?? { answer: null, comment: "" };
              return (
                <div key={item.key} className="border border-slate-200">
                  <div className="space-y-3 p-4">
                    <p className="break-words text-sm font-bold text-slate-900">{item.requirement}</p>
                    {canEdit ? (
                      <>
                        <div className="grid grid-cols-2 gap-2 sm:w-64">
                          <CheckTile
                            checked={entry.answer === "yes"}
                            name={`pa-compliance-${item.key}`}
                            onChange={(next) => setComplianceEntry(item.key, { answer: next ? "yes" : null })}
                            type="radio"
                          >
                            {appraisalComplianceLabels.yes}
                          </CheckTile>
                          <CheckTile
                            checked={entry.answer === "no"}
                            name={`pa-compliance-${item.key}`}
                            onChange={(next) => setComplianceEntry(item.key, { answer: next ? "no" : null })}
                            type="radio"
                          >
                            {appraisalComplianceLabels.no}
                          </CheckTile>
                        </div>
                        <FormField htmlFor={`pa-compliance-comment-${item.key}`} label={appraisalComplianceLabels.comments}>
                          <input
                            className={phxFieldClassName}
                            id={`pa-compliance-comment-${item.key}`}
                            maxLength={600}
                            onChange={(event) => setComplianceEntry(item.key, { comment: event.target.value })}
                            value={entry.comment}
                          />
                        </FormField>
                      </>
                    ) : (
                      <>
                        <p className={cn("text-sm font-black", entry.answer === "no" ? "text-rose-700" : entry.answer === "yes" ? "text-emerald-700" : "text-slate-400")}>
                          {entry.answer === "yes" ? appraisalComplianceLabels.yes : entry.answer === "no" ? appraisalComplianceLabels.no : "Not answered"}
                        </p>
                        {entry.comment ? <ReadOnlyText label={appraisalComplianceLabels.comments} value={entry.comment} /> : null}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-slate-900 pt-3">
              <p className="text-sm font-black text-slate-900">{appraisalOverallLabels.complianceCheck}</p>
              <p
                className={cn(
                  "text-lg font-black",
                  overall.compliancePassed === false ? "text-rose-700" : overall.compliancePassed ? "text-emerald-700" : "text-slate-400",
                )}
              >
                {complianceText}
              </p>
            </div>
            {overall.compliancePassed === false ? (
              <RailNote tone="orange">A compliance item is answered No, so the final rating is capped at 2.0.</RailNote>
            ) : null}
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <PlanRowsEditor
              addLabel="Add a strength"
              disabled={!canEdit}
              emptyText="No strengths written yet."
              fields={strengthColumns}
              maxRows={6}
              onChange={setStrengths}
              rows={strengths}
              title={appraisalDevelopmentLabels.keyStrengths}
            />
            <PlanRowsEditor
              addLabel="Add a development area"
              disabled={!canEdit}
              emptyText="No development areas written yet."
              fields={developmentAreaColumns}
              maxRows={6}
              onChange={setDevelopmentAreas}
              rows={developmentAreas}
              title={appraisalDevelopmentLabels.developmentAreas}
            />
            <PlanRowsEditor
              addLabel="Add a goal"
              disabled={!canEdit}
              emptyText="No development goals written yet."
              fields={idpColumns}
              maxRows={8}
              onChange={setIdp}
              rows={idp}
              title={appraisalDevelopmentLabels.idp}
            />
          </div>
        )}

        {step === 6 && (
          <div className="space-y-5">
            {canEdit ? (
              <FormField htmlFor="pa-manager-comments" label={`${appraisalDevelopmentLabels.comments} · ${appraisalParties.districtManager}`}>
                <textarea
                  className={phxTextareaClassName}
                  id="pa-manager-comments"
                  maxLength={2000}
                  onChange={(event) => setManagerComments(event.target.value)}
                  rows={4}
                  value={managerComments}
                />
              </FormField>
            ) : (
              <ReadOnlyText label={`${appraisalDevelopmentLabels.comments} · ${appraisalParties.districtManager}`} value={managerComments} />
            )}
            {canSelf ? (
              <FormField htmlFor="pa-employee-comments" label={`${appraisalDevelopmentLabels.comments} · ${appraisalParties.employee}`}>
                <textarea
                  className={phxTextareaClassName}
                  id="pa-employee-comments"
                  maxLength={2000}
                  onChange={(event) => setEmployeeComments(event.target.value)}
                  rows={4}
                  value={employeeComments}
                />
              </FormField>
            ) : (
              <ReadOnlyText label={`${appraisalDevelopmentLabels.comments} · ${appraisalParties.employee}`} value={employeeComments} />
            )}
            {canHr ? (
              <FormField htmlFor="pa-hr-comments" label={`${appraisalDevelopmentLabels.comments} · ${appraisalParties.hr}`}>
                <textarea
                  className={phxTextareaClassName}
                  id="pa-hr-comments"
                  maxLength={2000}
                  onChange={(event) => setHrComments(event.target.value)}
                  rows={4}
                  value={hrComments}
                />
              </FormField>
            ) : (
              <ReadOnlyText label={`${appraisalDevelopmentLabels.comments} · ${appraisalParties.hr}`} value={hrComments} />
            )}
            <div className="border border-slate-200">
              <FormBlockHeader label={appraisalDevelopmentLabels.signOff} />
              <div className="p-4">
                <div className={phxFieldGridClassName}>
                  <ReadOnlyField
                    hint={appraisal.employeeAcknowledgedAt ? `Acknowledged on ${formatSignedDay(appraisal.employeeAcknowledgedAt)}` : "Not acknowledged yet"}
                    label={appraisalParties.employee}
                    value={appraisal.employeeAcknowledgedAt ? record.rep.name : ""}
                  />
                  <ReadOnlyField
                    hint={appraisal.sharedAt ? `Shared on ${formatSignedDay(appraisal.sharedAt)}` : "Not shared yet"}
                    label={appraisalParties.districtManager}
                    value={appraisal.managerAcknowledgedAt ? (appraisal.managerName ?? "") : ""}
                  />
                  <ReadOnlyField
                    hint={appraisal.hrAcknowledgedAt ? `Signed on ${formatSignedDay(appraisal.hrAcknowledgedAt)}` : "Not signed yet"}
                    label={appraisalParties.hr}
                    value={appraisal.hrAcknowledgedAt ? (appraisal.hrAcknowledgedByName ?? "") : ""}
                  />
                </div>
              </div>
            </div>
            {canEdit && !appraisal.sharedAt ? (
              <RailNote tone="orange">
                {competency.rated < appraisalCompetencies.length
                  ? `Rate every competency before sharing: ${appraisalCompetencies.length - competency.rated} still to rate. `
                  : ""}
                {repDevelopmentAcknowledge.manager} Sharing the appraisal signs it as the District Manager and lets the Medical
                Representative read it.
              </RailNote>
            ) : null}
            {canSelf ? <RailNote tone="orange">{repDevelopmentAcknowledge.rep} Once you acknowledge, the appraisal is closed.</RailNote> : null}
            {canHr ? <RailNote tone="orange">{repDevelopmentAcknowledge.hr}</RailNote> : null}
          </div>
        )}
      </FormWizard>
    </div>
  );
}
