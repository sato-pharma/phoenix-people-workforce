// THE FIELD COACHING REPORT ON PAPER (owner, 13 Dec 2026, part D): Salma Labib's own three pages, in the
// house document identity SATO-DIS-2026-01 (src/lib/hiring-pack/house-identity.ts) — the mark, the
// engine-turned band, lines and type, no filled area but the 6% zebra row.
//
//   page 1   the visit, the rating scale, what was agreed last visit, and skills 1 to 4
//   page 2   skills 5 to 8 and the score summary
//   page 3   strengths, priorities, the agreed actions, the next visit, the rep's comments and the four
//            acknowledgements — District Manager, Medical Rep, Training Manager, second line
//
// PURE: it writes one HTML document from what the screen already holds; the screen opens it in a new
// window and prints it. Nothing is read or written. Pinned by tests/rep-development-coaching-polish.test.ts.

import { systemLegalEntity } from "@/config/system-settings";
import { formatScore, listTrainingManagerActions, summarizeFieldCoaching, type FieldCoachingFollowUpItem, type PlanRow } from "@/lib/coaching/rep-development/calculations";
import { HOUSE_IDENTITY_CSS, houseLetterhead } from "@/lib/hiring-pack/house-identity";
import { escapeHtml } from "@/lib/hiring-pack/render-shared";
import {
  fieldCoachingActionLabels,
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
  type FieldCoachingFollowUpOutcome,
  type FieldCoachingVisitType,
} from "@/lib/coaching/rep-development/vocabulary";

export type FieldCoachingPrintInput = {
  /** The site's own address, so the mark loads in a window opened from the page. */
  origin: string;
  repName: string;
  /** The writer's title: "District Manager", or "Training Manager" on her own report. */
  coachLabel?: string;
  coachName: string;
  territory: string;
  lineName: string;
  visitDate: string;
  visitType: FieldCoachingVisitType;
  callsObserved: string;
  specialties: string;
  scores: Readonly<Record<string, number>>;
  notObserved: readonly string[];
  observations: Readonly<Record<string, string>>;
  /** The writer's own action / support for the next visit, per skill (optional on every skill). */
  nextVisitActions?: Readonly<Record<string, string>>;
  /** The Training Manager's action for the next visit, per skill. */
  tmActions: Readonly<Record<string, string>>;
  followUp: readonly FieldCoachingFollowUpItem[];
  keyStrengths: string;
  priorityAreas: string;
  actionPlan: readonly PlanRow[];
  nextVisitDate: string;
  followUpFocus: string;
  repComments: string;
  /** The four acknowledgements in the chain's order: who, and the Cairo day, or empty while waiting. */
  signatures: ReadonlyArray<{ label: string; name: string; day: string }>;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function day(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : "";
}

function text(value: string | null | undefined): string {
  const trimmed = String(value ?? "").trim();
  return trimmed ? escapeHtml(trimmed).replace(/\n/g, "<br>") : `<span class="empty">-</span>`;
}

function levelName(level: number | null): string {
  return level === null ? "-" : (fieldCoachingScale.find((entry) => entry.score === level)?.label ?? "-");
}

const STYLE = `
  @page { size: A4 portrait; margin: 12mm 13mm 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Arial, sans-serif; color: var(--phx-doc-body); font-size: 8.6pt; line-height: 1.45; }
  h2 { margin: 5mm 0 1.6mm; color: var(--phx-doc-deep); font-size: 10pt; font-weight: 700; letter-spacing: .02em; text-transform: uppercase; border-bottom: .8pt solid var(--phx-doc-blue); padding-bottom: .8mm; }
  h3 { margin: 3.2mm 0 1mm; color: var(--phx-doc-deep); font-size: 9pt; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th { color: var(--phx-doc-deep); font-size: 7.4pt; font-weight: 700; text-align: left; padding: 1.2mm 1.6mm; border-bottom: .8pt solid var(--phx-doc-deep); }
  td { padding: 1.2mm 1.6mm; vertical-align: top; border-bottom: .4pt solid var(--phx-doc-hair); word-wrap: break-word; }
  tbody tr:nth-child(even) td { background: var(--phx-doc-tint); border-bottom-color: transparent; }
  .num { text-align: center; font-variant-numeric: tabular-nums; }
  .right { text-align: right; font-variant-numeric: tabular-nums; }
  .tick { color: var(--phx-doc-deep); font-weight: 700; }
  .empty { color: var(--phx-doc-muted); }
  .facts td.k { width: 30%; color: var(--phx-doc-muted); font-weight: 600; }
  .facts td.v { font-weight: 600; }
  .note { margin: 1.4mm 0 0; padding: 1.2mm 1.6mm; border-left: .9pt solid var(--phx-doc-light); }
  .note b { color: var(--phx-doc-deep); }
  .total td { border-top: .8pt solid var(--phx-doc-deep); font-weight: 700; background: none !important; }
  .page { break-before: page; page-break-before: always; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm 8mm; margin-top: 4mm; }
  .sign div { border-top: .6pt solid var(--phx-doc-ink); padding-top: 1.2mm; min-height: 15mm; }
  .sign span { display: block; color: var(--phx-doc-muted); font-size: 7.2pt; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
  .sign strong { display: block; margin-top: .6mm; font-size: 9pt; }
  .foot { margin-top: 6mm; color: var(--phx-doc-muted); font-size: 7pt; border-top: .4pt solid var(--phx-doc-hair); padding-top: 1.2mm; }
  section { break-inside: avoid; page-break-inside: avoid; }
`;

function skillSection(section: (typeof fieldCoachingSections)[number], input: FieldCoachingPrintInput, average: number | null): string {
  const skipped = new Set(input.notObserved);
  const rows = section.skills
    .map((skill) => {
      const score = input.scores[skill.key];
      const cells = fieldCoachingScale
        .map((entry) => `<td class="num">${score === entry.score ? `<span class="tick">&#10003;</span>` : ""}</td>`)
        .join("");
      const notObserved = typeof score !== "number" && skipped.has(skill.key);
      return `<tr><td>${escapeHtml(skill.name)}</td>${cells}<td class="num">${notObserved ? `<span class="tick">&#10003;</span>` : ""}</td></tr>`;
    })
    .join("");
  return `<section>
    <h3>${section.number}. ${escapeHtml(section.name)}</h3>
    <table>
      <colgroup><col><col style="width:9mm"><col style="width:9mm"><col style="width:9mm"><col style="width:9mm"><col style="width:11mm"></colgroup>
      <thead><tr><th>${fieldCoachingLabels.skill}</th>${fieldCoachingScale.map((entry) => `<th class="num">${entry.score}</th>`).join("")}<th class="num">${fieldCoachingNotObserved.short}</th></tr></thead>
      <tbody>${rows}</tbody>
      <tbody><tr class="total"><td>${fieldCoachingLabels.sectionAverage}</td><td class="right" colspan="5">${formatScore(average) || "-"}</td></tr></tbody>
    </table>
    <p class="note"><b>${fieldCoachingLabels.observations}:</b> ${text(input.observations[section.key])}</p>
  </section>`;
}

/** The whole printable document. */
export function fieldCoachingPrintHtml(input: FieldCoachingPrintInput): string {
  const summary = summarizeFieldCoaching({ ...input.scores });
  const averageOf = (key: string) => summary.sections.find((entry) => entry.key === key)?.average ?? null;
  const facts: Array<[string, string]> = [
    [fieldCoachingHeaderLabels.rep, input.repName],
    [input.coachLabel ?? fieldCoachingHeaderLabels.districtManager, input.coachName],
    [fieldCoachingHeaderLabels.territory, input.territory],
    [fieldCoachingHeaderLabels.visitDate, day(input.visitDate)],
    [fieldCoachingHeaderLabels.line, input.lineName],
    [fieldCoachingHeaderLabels.callsObserved, input.callsObserved],
    [fieldCoachingHeaderLabels.specialties, input.specialties],
    [fieldCoachingHeaderLabels.visitType, fieldCoachingVisitTypes[input.visitType]],
  ];
  const followUp =
    input.followUp.length === 0
      ? ""
      : `<h2>${fieldCoachingFollowUpLabels.heading}</h2>
    <table>
      <colgroup><col style="width:26%"><col><col style="width:20mm"><col style="width:18mm"><col style="width:26%"></colgroup>
      <thead><tr><th>${fieldCoachingLabels.developmentArea}</th><th>${fieldCoachingLabels.agreedAction}</th><th>${fieldCoachingLabels.deadline}</th><th>${fieldCoachingFollowUpLabels.outcome}</th><th>${fieldCoachingFollowUpLabels.note}</th></tr></thead>
      <tbody>${input.followUp
        .map(
          (item) =>
            `<tr><td>${text(item.area)}</td><td>${text(item.action)}</td><td>${text(day(item.deadline))}</td><td>${text(
              fieldCoachingFollowUpOutcomes[item.outcome as FieldCoachingFollowUpOutcome] ?? "",
            )}</td><td>${text(item.note)}</td></tr>`,
        )
        .join("")}</tbody>
    </table>`;
  const firstHalf = fieldCoachingSections.filter((section) => section.number <= 4);
  const secondHalf = fieldCoachingSections.filter((section) => section.number > 4);
  const tmActions = listTrainingManagerActions({ ...input.tmActions });
  // The writer's own action / support per skill, in the paper's order (the same lister: it reads any skill's text).
  const nextVisitActions = listTrainingManagerActions({ ...(input.nextVisitActions ?? {}) });
  const actions =input.actionPlan.filter((row) => Object.values(row).some((value) => String(value ?? "").trim()));

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<base href="${escapeHtml(input.origin.replace(/\/?$/, "/"))}">
<title>${escapeHtml(`${fieldCoachingTitle} - ${input.repName} - ${day(input.visitDate)}`)}</title>
<style>${HOUSE_IDENTITY_CSS}${STYLE}</style>
</head>
<body>
  ${houseLetterhead({
    legalNameAr: systemLegalEntity.legalNameAr,
    legalNameEn: systemLegalEntity.legalNameEn,
    subtitleEn: fieldCoachingSubtitle,
    titleAr: "تقرير التدريب الميداني",
    titleEn: fieldCoachingTitle,
  })}
  <h2>The visit</h2>
  <table class="facts"><tbody>${facts.map(([label, value]) => `<tr><td class="k">${escapeHtml(label)}</td><td class="v">${text(value)}</td></tr>`).join("")}</tbody></table>
  <h2>Rating scale</h2>
  <table><tbody><tr>${fieldCoachingScale.map((entry) => `<td><b>${entry.score}</b> ${escapeHtml(entry.label)}</td>`).join("")}<td><b>${fieldCoachingNotObserved.short}</b> ${escapeHtml(fieldCoachingNotObserved.label)}</td></tr></tbody></table>
  ${followUp}
  <h2>${fieldCoachingLabels.skillsAssessment}</h2>
  ${firstHalf.map((section) => skillSection(section, input, averageOf(section.key))).join("")}

  <div class="page"></div>
  ${secondHalf.map((section) => skillSection(section, input, averageOf(section.key))).join("")}
  <section>
    <h2>${fieldCoachingLabels.scoreSummary}</h2>
    <table>
      <colgroup><col><col style="width:30mm"></colgroup>
      <thead><tr><th>${fieldCoachingLabels.section}</th><th class="right">${fieldCoachingLabels.average}</th></tr></thead>
      <tbody>${fieldCoachingSections.map((section) => `<tr><td>${section.number}. ${escapeHtml(section.name)}</td><td class="right">${formatScore(averageOf(section.key)) || "-"}</td></tr>`).join("")}</tbody>
      <tbody>
        <tr class="total"><td>${fieldCoachingLabels.overallAverage}</td><td class="right">${formatScore(summary.overallAverage) || "-"}</td></tr>
        <tr class="total"><td>${fieldCoachingLabels.overallLevel}</td><td class="right">${escapeHtml(levelName(summary.overallLevel))}</td></tr>
      </tbody>
    </table>
  </section>

  <div class="page"></div>
  <h2>Summary and development plan</h2>
  <h3>${fieldCoachingLabels.keyStrengths}</h3>
  <p class="note">${text(input.keyStrengths)}</p>
  <h3>${fieldCoachingLabels.priorityAreas}</h3>
  <p class="note">${text(input.priorityAreas)}</p>
  <h3>${fieldCoachingLabels.actionPlan}</h3>
  <table>
    <colgroup><col style="width:24%"><col><col style="width:24%"><col style="width:22mm"></colgroup>
    <thead><tr><th>${fieldCoachingLabels.developmentArea}</th><th>${fieldCoachingLabels.agreedAction}</th><th>${fieldCoachingLabels.supportFromDm}</th><th>${fieldCoachingLabels.deadline}</th></tr></thead>
    <tbody>${
      actions.length === 0
        ? `<tr><td colspan="4"><span class="empty">-</span></td></tr>`
        : actions.map((row) => `<tr><td>${text(row.area)}</td><td>${text(row.action)}</td><td>${text(row.support)}</td><td>${text(day(row.deadline ?? ""))}</td></tr>`).join("")
    }</tbody>
  </table>
  <table class="facts" style="margin-top:3mm"><tbody>
    <tr><td class="k">${fieldCoachingLabels.nextVisit}</td><td class="v">${text(day(input.nextVisitDate))}</td></tr>
    <tr><td class="k">${fieldCoachingLabels.followUpFocus}</td><td class="v">${text(input.followUpFocus)}</td></tr>
  </tbody></table>
  ${
    nextVisitActions.length === 0
      ? ""
      : `<h3>${escapeHtml(fieldCoachingNextVisitLabels.heading)}</h3>
  <table>
    <colgroup><col style="width:34%"><col></colgroup>
    <thead><tr><th>${fieldCoachingLabels.skill}</th><th>${escapeHtml(fieldCoachingNextVisitLabels.write)}</th></tr></thead>
    <tbody>${nextVisitActions.map((entry) => `<tr><td>${text(entry.name)}</td><td>${text(entry.text)}</td></tr>`).join("")}</tbody>
  </table>`
  }
  ${
    tmActions.length === 0
      ? ""
      : `<h3>${escapeHtml(fieldCoachingActionLabels.heading)}</h3>
  <table>
    <colgroup><col style="width:34%"><col></colgroup>
    <thead><tr><th>${fieldCoachingLabels.skill}</th><th>${fieldCoachingActionLabels.write}</th></tr></thead>
    <tbody>${tmActions.map((entry) => `<tr><td>${text(entry.name)}</td><td>${text(entry.text)}</td></tr>`).join("")}</tbody>
  </table>`
  }
  <h3>${fieldCoachingLabels.repComments}</h3>
  <p class="note">${text(input.repComments)}</p>
  <h2>Acknowledgements</h2>
  <div class="sign">${input.signatures
    .map((entry) => `<div><span>${escapeHtml(entry.label)}</span><strong>${entry.name ? escapeHtml(entry.name) : "&nbsp;"}</strong>${entry.day ? `<span>${escapeHtml(entry.day)}</span>` : ""}</div>`)
    .join("")}</div>
  <p class="foot">Printed from Phoenix Workforce, Rep Development. Every figure is the report as saved; the section averages leave N/O out.</p>
</body>
</html>`;
}
