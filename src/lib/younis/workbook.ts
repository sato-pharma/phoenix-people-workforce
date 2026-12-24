/**
 * Younis as Excel — the screen's sheet, in the house identity (SATO-DIS-2026-01: the masthead, the Brand Blue
 * header band, the hairline grid, the 6% zebra and the status signal). It re-derives nothing: every cell is read
 * off the report `loadYounisReport` built and every word off `rules.ts`, so the file and the page say the same.
 *
 * ONE SHEET PER REP, because the manager asked not to open several things; a team file is the same sheet once per rep. The frozen head is ONLY the house title, the
 * "Where to look" line, one row of six key cards and the column header (owner, 18 Dec 2026: the figures above the
 * table took the page on a small laptop or a phone), so the table starts at row 6 — a row per doctor, a column per day with a tick where a visit landed (the visit count when
 * there were two), the total, the planned visits and his frequency, the visit days, the days between them, and
 * the note. One table so the filter works on it (by list, brick, result); two foot rows count each day's PM and AM
 * visits apart, never in one row. The month's figures for PM and AM APART and the key sit UNDER the table.
 * Colour is a signal, never decoration (`younisRowSignal`): a name, its visits and its result wear red for nobody
 * visited, amber for Above or Below once closed, green for Exact, with a bar down the name's edge; a
 * visit back inside a week is amber on its day; a lived field day with no visit reads a red 0 in the foot.
 * A rep's own file (`report.repView`) is the same sheet without the Note column, the amber and the red 0.
 */

import ExcelJS from "exceljs";
import JSZip from "jszip";

import { HOUSE_XLSX_COLORS, HOUSE_XLSX_FONT, HOUSE_XLSX_SIGNAL } from "@/lib/export/house-xlsx-palette";
import { houseGeneratedAt, writeHouseMasthead } from "@/lib/export/house-xlsx-identity";
import {
  gapsText,
  monthLabel,
  younisKeyText,
  younisSummaryLine,
  visitDaysText,
  visitsPerDay,
  YOUNIS_LIST_LABEL,
  YOUNIS_LISTS,
  younisCallRateNote,
  younisKeyCards,
  younisRowSignal,
  younisVisitNote,
  younisVisitPrompt,
  younisDroppedLine,
  younisIdleDay,
  younisSheetNames,
  younisWhereToLook,
  type YounisCardTone,
  type YounisVisitKind,
} from "@/lib/younis/rules";
import type { YounisReport } from "@/lib/younis/server";

export { younisSummaryLine } from "@/lib/younis/rules";

/** The ground of a day nobody works (Thursday, Friday, a national holiday) — a quiet grey, never a colour. */
const REST_FILL = "FFEEF1F5";
const HAIR = { color: { argb: HOUSE_XLSX_COLORS.hair }, style: "hair" as const };
const GRID = { bottom: HAIR, left: HAIR, right: HAIR, top: HAIR };

const LEAD = [
  { label: "Doctor", width: 22 },
  { label: "Speciality", width: 15 },
  { label: "Brick", width: 17 },
  { label: "List", width: 6 },
  { label: "Grade", width: 6 },
] as const;

const TAIL = [
  { label: "Visits", width: 7 },
  { label: "Planned", width: 8 },
  { label: "Frequency", width: 21 },
  { label: "Visit days", width: 26 },
  { label: "Days between", width: 14 },
  { label: "Note", width: 40 },
] as const;

/**
 * A tick's ground by how the visit was made (owner, 18 Dec 2026: "give the double visits a color and the chain visits
 * another color"): a visit made alone keeps the light brand ground; a double is indigo and a chain teal, both with
 * white ink, so they read from across the sheet. Neither is a signal colour — nothing here is good or bad.
 */
export const YOUNIS_KIND_FILL: Record<YounisVisitKind, { fill: string; ink: string } | null> = {
  chain: { fill: "FF0F766E", ink: "FFFFFFFF" },
  double: { fill: "FF4338CA", ink: "FFFFFFFF" },
  product_manager: null,
  single: null,
};

/** The pop-up's box: eight day columns wide, and as many rows tall as its text needs. */
const NOTE_COLUMNS = 8;
function noteRows(text: string): number {
  const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 44)), 0);
  return Math.min(18, Math.max(4, Math.ceil(lines * 0.8) + 1));
}

/**
 * ExcelJS draws every note in its default 2 × 4 cell box, which over the narrow day columns cuts the rep's comment
 * off. The box is the VML shape's `x:Anchor`, so it is rewritten here from each note's own row and column — nothing
 * else in the file is touched.
 */
async function sizeNoteBoxes(buffer: ArrayBuffer | Buffer, boxesBySheet: Map<number, Map<string, number>>): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  // ExcelJS writes a line break inside an attribute raw, and an XML reader turns it into a space — so the selected
  // tick's box would read as one run-on line. Excel itself writes it as &#10;.
  for (const name of Object.keys(zip.files).filter((file) => /^xl\/worksheets\/sheet\d+\.xml$/.test(file))) {
    const xml = await zip.file(name)!.async("string");
    zip.file(name, xml.replace(/ prompt="([^"]*)"/g, (_all, text: string) => ` prompt="${text.replace(/\r?\n/g, "&#10;")}"`));
  }
  for (const name of Object.keys(zip.files).filter((file) => /^xl\/drawings\/vmlDrawing\d+\.vml$/.test(file))) {
    const rowsByCell = boxesBySheet.get(Number(/vmlDrawing(\d+)\.vml$/.exec(name)?.[1]));
    if (!rowsByCell || rowsByCell.size === 0) continue;
    const vml = await zip.file(name)!.async("string");
    const sized = vml.replace(/<v:shape\b[\s\S]*?<\/v:shape>/g, (shape) => {
      const row = Number(/<x:Row>(\d+)<\/x:Row>/.exec(shape)?.[1]);
      const column = Number(/<x:Column>(\d+)<\/x:Column>/.exec(shape)?.[1]);
      const rows = rowsByCell.get(`${row}:${column}`);
      if (!Number.isFinite(row) || !Number.isFinite(column) || rows === undefined) return shape;
      const top = Math.max(row - 1, 0);
      const anchor = [column + 1, 6, top, 4, column + 1 + NOTE_COLUMNS, 2, top + rows, 4].join(", ");
      return shape.replace(/<x:Anchor>[^<]*<\/x:Anchor>/, `<x:Anchor>${anchor}</x:Anchor>`);
    });
    zip.file(name, sized);
  }
  return Buffer.from(await zip.generateAsync({ compression: "DEFLATE", type: "uint8array" }));
}

/** The signal's ink for a doctor's own text — plain is the house ink, never a colour. */
function signalInk(tone: YounisCardTone): string {
  if (tone === "plain") return HOUSE_XLSX_COLORS.ink;
  return cardInk(tone);
}

/** The signal's tint, for the "Frequency" cell of a marked row — the house status signal's own fill. */
function signalTint(tone: YounisCardTone): string | undefined {
  if (tone === "good") return HOUSE_XLSX_SIGNAL.good.tint;
  if (tone === "warn") return HOUSE_XLSX_SIGNAL.warn.tint;
  if (tone === "bad") return HOUSE_XLSX_SIGNAL.bad.tint;
  return undefined;
}

/** Grade A reads strongest, B in the brand blue, anything lower quiet — the eye finds the A doctors first. */
function gradeInk(grade: string): string {
  if (grade === "A") return HOUSE_XLSX_COLORS.deep;
  if (grade === "B") return HOUSE_XLSX_COLORS.blue;
  return HOUSE_XLSX_COLORS.muted;
}

/**
 * Row 2, the masthead's subtitle, becomes "Where to look": each list's counts behind the colours, worst first, in
 * their own ink — on the frozen head, so it costs no height and is the first thing read.
 */
function writeWhereToLook(sheet: ExcelJS.Worksheet, report: YounisReport): void {
  const font = (color: string, bold = false) => ({ bold, color: { argb: color }, name: HOUSE_XLSX_FONT, size: 9 });
  const parts: Array<{ font: ReturnType<typeof font>; text: string }> = [];
  for (const list of YOUNIS_LISTS) {
    const items = younisWhereToLook(report.rows, list, report.month.inProgress);
    if (items.length === 0) continue;
    parts.push({ font: font(HOUSE_XLSX_COLORS.deep, true), text: `${parts.length ? "      " : ""}${list}  ` });
    items.forEach((item, index) => {
      parts.push({ font: font(cardInk(item.tone), true), text: `${index ? " · " : ""}${item.count} ` });
      parts.push({ font: font(HOUSE_XLSX_COLORS.body), text: item.text });
    });
  }
  if (parts.length === 0) return;
  parts.unshift({ font: font(HOUSE_XLSX_COLORS.muted, true), text: "WHERE TO LOOK   " });
  parts.push({ font: font(HOUSE_XLSX_COLORS.muted), text: "      figures and key under the table" });
  sheet.getCell(2, 1).value = { richText: parts };
}

function cardInk(tone: YounisCardTone): string {
  if (tone === "good") return HOUSE_XLSX_SIGNAL.good.ink;
  if (tone === "warn") return HOUSE_XLSX_SIGNAL.warn.ink;
  if (tone === "bad") return HOUSE_XLSX_SIGNAL.bad.ink;
  if (tone === "muted") return HOUSE_XLSX_COLORS.muted;
  return HOUSE_XLSX_COLORS.deep;
}

/** A card's width in Excel column units, so six cards across the lead and day columns come out even. */
const CARD_WIDTH = 24;

/**
 * The six key cards on ONE row: column A (frozen, so a phone always shows it) says what the strip is and where the
 * call rate stands; each card is a merged block — the measure in small capitals, the figure large, the count under
 * it. White ground and hairlines with a brand-blue rule on top, the ink rule's way (no fill); the call rate's figure
 * alone carries the status signal, because only it has a target.
 */
function writeKeyCards(sheet: ExcelJS.Worksheet, rowNumber: number, report: YounisReport, columnCount: number): void {
  const row = sheet.getRow(rowNumber);
  row.height = 46;
  const topRule = { color: { argb: HOUSE_XLSX_COLORS.blue }, style: "medium" as const };

  const lead = row.getCell(1);
  lead.value = {
    richText: [
      { font: { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 10 }, text: "Key figures\n" },
      { font: { color: { argb: HOUSE_XLSX_COLORS.muted }, name: HOUSE_XLSX_FONT, size: 8 }, text: `${monthLabel(report.month.month)}${report.month.inProgress ? ", so far" : ""}\n${younisCallRateNote(report.callRate)}` },
    ],
  };
  lead.alignment = { horizontal: "left", indent: 1, vertical: "middle", wrapText: true };
  lead.border = { bottom: HAIR, top: topRule };

  let column = 2;
  for (const card of younisKeyCards(report.summaries, report.callRate, report.month.inProgress)) {
    const start = column;
    let width = 0;
    while (width < CARD_WIDTH && column <= columnCount) {
      width += sheet.getColumn(column).width ?? 8;
      column += 1;
    }
    const end = column - 1;
    if (end < start) break;
    if (end > start) sheet.mergeCells(rowNumber, start, rowNumber, end);
    const cell = row.getCell(start);
    cell.value = {
      richText: [
        { font: { bold: true, color: { argb: HOUSE_XLSX_COLORS.muted }, name: HOUSE_XLSX_FONT, size: 7.5 }, text: `${card.label.toUpperCase()}\n` },
        { font: { bold: true, color: { argb: cardInk(card.tone) }, name: HOUSE_XLSX_FONT, size: card.value.length > 7 ? 13 : 17 }, text: `${card.value}\n` },
        { font: { color: { argb: HOUSE_XLSX_COLORS.body }, name: HOUSE_XLSX_FONT, size: 8 }, text: card.caption },
      ],
    };
    cell.alignment = { horizontal: "left", indent: 1, vertical: "middle", wrapText: true };
    // Each card is its own ruled block; a heavier hairline between the three measures pairs PM with AM.
    const pairEnd = card.list === "AM";
    const pairRule = { color: { argb: HOUSE_XLSX_COLORS.deep }, style: "thin" as const };
    for (let index = start; index <= end; index += 1) {
      row.getCell(index).border = {
        bottom: HAIR,
        top: topRule,
        ...(index === start ? { left: HAIR } : {}),
        ...(index === end ? { right: pairEnd ? pairRule : HAIR } : {}),
      };
    }
  }
}

/**
 * One rep's month, on one sheet — the rep's own file, named with his name.
 */
export async function buildYounisWorkbook(report: YounisReport, generatedAtIso: string): Promise<Buffer> {
  return buildYounisTeamWorkbook([report], generatedAtIso);
}

/**
 * THE TEAM FILE (owner, 18 Dec 2026: "in the export to Excel every tab is made, and the tab in the Excel is named with
 * the name of the rep … so every rep has a page"): one sheet per rep, in the order chosen, each the very sheet his own
 * file holds and each tab named with his name (`younisSheetNames`).
 */
export async function buildYounisTeamWorkbook(reports: readonly YounisReport[], generatedAtIso: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Phoenix Workforce";
  workbook.created = new Date(generatedAtIso);
  const names = younisSheetNames(reports.map((report) => report.territory));
  /** Each sheet's pop-up boxes, by the sheet's id — ExcelJS writes sheet N's notes to vmlDrawingN.vml. */
  const boxesBySheet = new Map<number, Map<string, number>>();
  reports.forEach((report, index) => {
    const sheet = workbook.addWorksheet(names[index] as string, { properties: { defaultRowHeight: 18 } });
    boxesBySheet.set(sheet.id, writeYounisSheet(workbook, sheet, report, generatedAtIso));
  });
  const buffer = await workbook.xlsx.writeBuffer();
  return sizeNoteBoxes(buffer as ArrayBuffer, boxesBySheet);
}

/** Draws one rep's month on its sheet; returns that sheet's pop-up boxes for `sizeNoteBoxes`. */
function writeYounisSheet(workbook: ExcelJS.Workbook, sheet: ExcelJS.Worksheet, report: YounisReport, generatedAtIso: string): Map<string, number> {

  const days = report.days;
  const dayStart = LEAD.length + 1;
  const tailStart = dayStart + days.length;
  // The note judges how a rep spaced his visits, so his own file has no column for it.
  const tail = report.repView ? TAIL.filter((column) => column.label !== "Note") : TAIL;
  const columnCount = tailStart + tail.length - 1;

  LEAD.forEach((column, index) => (sheet.getColumn(index + 1).width = column.width));
  days.forEach((_, index) => (sheet.getColumn(dayStart + index).width = 4.2));
  tail.forEach((column, index) => (sheet.getColumn(tailStart + index).width = column.width));

  const title = `${report.territory.repNames} — ${monthLabel(report.month.month)}`;
  let row = writeHouseMasthead(workbook, sheet, {
    columns: columnCount,
    provenance: [houseGeneratedAt(generatedAtIso), report.territory.territory],
    subtitle: ["Younis", report.territory.territory, ...(report.month.inProgress ? ["month still running"] : []), "every figure and the key under the table"].join(" · "),
    title,
  });
  writeWhereToLook(sheet, report);

  // ── The key cards, one ruled strip, then the header — the frozen head is the title, the cards and the header and
  // nothing more (owner, 18 Dec 2026: the lines of figures above the table took the page on a small laptop or a
  // phone; then "the coverage of the AM and the PM, and the frequency percentage, and the call rate in key cards
  // aside each other"). The full figures and the key go UNDER the table.
  writeKeyCards(sheet, row, report, columnCount);
  row += 1;
  const headerRowNumber = row;
  const header = sheet.getRow(row);
  header.height = 26;
  const headerCell = (column: number, value: string, center: boolean, muted = false) => {
    const cell = header.getCell(column);
    cell.value = value;
    cell.font = { bold: true, color: { argb: muted ? HOUSE_XLSX_COLORS.light : HOUSE_XLSX_COLORS.white }, name: HOUSE_XLSX_FONT, size: center ? 8.5 : 9.5 };
    cell.alignment = { horizontal: center ? "center" : "left", indent: center ? 0 : 1, vertical: "middle", wrapText: true };
    cell.fill = { fgColor: { argb: HOUSE_XLSX_COLORS.blue }, pattern: "solid", type: "pattern" };
    cell.border = {
      bottom: { color: { argb: HOUSE_XLSX_COLORS.deep }, style: "medium" },
      left: { color: { argb: HOUSE_XLSX_COLORS.deep }, style: "thin" },
      right: { color: { argb: HOUSE_XLSX_COLORS.deep }, style: "thin" },
      top: { color: { argb: HOUSE_XLSX_COLORS.deep }, style: "medium" },
    };
  };
  LEAD.forEach((column, index) => headerCell(index + 1, column.label, false));
  days.forEach((day, index) => headerCell(dayStart + index, `${day.day}\n${day.weekday.slice(0, 2)}`, true, !day.working));
  tail.forEach((column, index) => headerCell(tailStart + index, column.label, index < 2));
  row += 1;

  // ── One row per doctor ───────────────────────────────────────────────────────────────────────────
  const firstDataRow = row;
  /** Each pop-up's box height, keyed by the note's zero-based "row:column" as the VML names it. */
  const noteBoxes = new Map<string, number>();
  report.rows.forEach((doctor, index) => {
    const excelRow = sheet.getRow(row);
    const zebra = index % 2 === 1;
    const put = (column: number, value: string | number | null, options: { center?: boolean; ink?: string; bold?: boolean; fill?: string } = {}) => {
      const cell = excelRow.getCell(column);
      cell.value = value === null || value === "" ? null : value;
      cell.font = { bold: Boolean(options.bold), color: { argb: options.ink ?? HOUSE_XLSX_COLORS.body }, name: HOUSE_XLSX_FONT, size: 9.5 };
      cell.alignment = { horizontal: options.center ? "center" : "left", indent: options.center ? 0 : 1, vertical: "middle", wrapText: !options.center };
      cell.border = GRID;
      const fill = options.fill ?? (zebra ? HOUSE_XLSX_COLORS.tint : null);
      if (fill) cell.fill = { fgColor: { argb: fill }, pattern: "solid", type: "pattern" };
    };
    const signal = younisRowSignal(doctor, report.month.inProgress);
    put(1, doctor.name, { bold: true, ink: signalInk(signal.tone) });
    // The highlight: a bar down the name's edge in the signal's ink, for the rows worth stopping at.
    if (signal.marked) excelRow.getCell(1).border = { ...GRID, left: { color: { argb: signalInk(signal.tone) }, style: "thick" } };
    put(2, doctor.speciality, { ink: HOUSE_XLSX_COLORS.blue });
    put(3, doctor.brick, { ink: HOUSE_XLSX_COLORS.muted });
    put(4, doctor.list, { bold: true, center: true, ink: HOUSE_XLSX_COLORS.deep });
    put(5, doctor.grade, { bold: true, center: true, ink: gradeInk(doctor.grade) });
    days.forEach((day, dayIndex) => {
      const count = doctor.byDay[day.iso] ?? 0;
      if (count > 0) {
        // A double or chain visit wears its own ground; a visit back inside a week wears the amber signal on the day
        // itself — on a double or a chain as an amber frame, so both are still read.
        const close = doctor.closeDays.includes(day.iso);
        const kind = YOUNIS_KIND_FILL[doctor.dayKinds[day.iso] ?? "single"];
        put(dayStart + dayIndex, count > 1 ? count : "✓", {
          bold: true,
          center: true,
          fill: kind ? kind.fill : close ? HOUSE_XLSX_SIGNAL.warn.tint : HOUSE_XLSX_COLORS.light,
          ink: kind ? kind.ink : close ? HOUSE_XLSX_SIGNAL.warn.ink : HOUSE_XLSX_COLORS.deep,
        });
        const tick = excelRow.getCell(dayStart + dayIndex);
        if (kind && close) {
          const amber = { color: { argb: "FFF59E0B" }, style: "medium" as const };
          tick.border = { bottom: amber, left: amber, right: amber, top: amber };
        }
        // The pop-up: the time, who went, the products and the rep's own words, each visit of the day in its block.
        const blocks = younisVisitNote(doctor.dayVisits[day.iso] ?? []);
        if (blocks.length > 0) {
          const texts = blocks.flatMap((block, index) => [
            { font: { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 9 }, text: `${index ? "\n\n" : ""}${block.title}\n` },
            { font: { color: { argb: HOUSE_XLSX_COLORS.ink }, name: HOUSE_XLSX_FONT, size: 9 }, text: block.body },
          ]);
          // ONE box per tick: the one a click, a tap or the arrow keys open. A hover note is added only to a day too
          // long for that box — a tick with both opened two at once (owner, 18 Dec 2026: "the excel note is doubled").
          const prompt = younisVisitPrompt(doctor.dayVisits[day.iso] ?? []);
          if (prompt) {
            // "any" (no rule, nothing refused) is ExcelJS's own runtime value; its typings list only the rule kinds.
            tick.dataValidation = { formulae: [], prompt: prompt.prompt, promptTitle: prompt.title, showInputMessage: true, type: "any" } as unknown as ExcelJS.DataValidation;
          }
          if (!prompt?.whole) {
            tick.note = { editAs: "absolute", texts } as ExcelJS.Comment;
            noteBoxes.set(`${row - 1}:${dayStart + dayIndex - 1}`, noteRows(texts.map((part) => part.text).join("")));
          }
        }
      } else {
        put(dayStart + dayIndex, null, { center: true, fill: day.working ? undefined : REST_FILL });
      }
    });
    put(tailStart, doctor.visits, { bold: true, center: true, ink: signalInk(signal.tone) });
    put(tailStart + 1, doctor.target, { center: true });
    put(tailStart + 2, doctor.resultLabel, { bold: true, fill: signal.marked ? signalTint(signal.tone) : undefined, ink: signalInk(signal.tone) });
    put(tailStart + 3, visitDaysText(doctor));
    put(tailStart + 4, gapsText(doctor.gaps), { bold: doctor.closeRepeats > 0, ink: doctor.closeRepeats > 0 ? HOUSE_XLSX_SIGNAL.warn.ink : undefined });
    if (!report.repView) put(tailStart + 5, doctor.note);
    row += 1;
  });
  const lastDataRow = row - 1;

  // ── Each day's PM and AM visits, apart ───────────────────────────────────────────────────────────
  if (report.rows.length > 0) {
    row += 1;
    for (const list of YOUNIS_LISTS) {
      const perDay = visitsPerDay(report.rows, list);
      const excelRow = sheet.getRow(row);
      sheet.mergeCells(row, 1, row, LEAD.length);
      const label = excelRow.getCell(1);
      label.value = `${YOUNIS_LIST_LABEL[list]} — visits that day`;
      label.font = { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 9.5 };
      label.alignment = { horizontal: "right", indent: 1, vertical: "middle" };
      days.forEach((day, dayIndex) => {
        const cell = excelRow.getCell(dayStart + dayIndex);
        // A lived field day with no visit at all is the one figure on this row that must be seen: a red 0.
        const idle = younisIdleDay(day, perDay[day.iso] ?? 0, report.dropped[list], report.repView);
        cell.value = idle ? 0 : (perDay[day.iso] ?? null);
        cell.font = { bold: true, color: { argb: idle ? HOUSE_XLSX_SIGNAL.bad.ink : HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 8.5 };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = { bottom: { color: { argb: HOUSE_XLSX_COLORS.blue }, style: "thin" }, top: { color: { argb: HOUSE_XLSX_COLORS.blue }, style: "thin" } };
        if (!day.working) cell.fill = { fgColor: { argb: REST_FILL }, pattern: "solid", type: "pattern" };
      });
      const total = excelRow.getCell(tailStart);
      total.value = report.summaries[list].visits;
      total.font = { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 10 };
      total.alignment = { horizontal: "center", vertical: "middle" };
      total.border = { bottom: { color: { argb: HOUSE_XLSX_COLORS.blue }, style: "double" }, top: { color: { argb: HOUSE_XLSX_COLORS.blue }, style: "thin" } };
      row += 1;
    }
  } else {
    sheet.mergeCells(row, 1, row, columnCount);
    const empty = sheet.getCell(row, 1);
    empty.value = "No validated doctor on this territory's list this month.";
    empty.font = { color: { argb: HOUSE_XLSX_COLORS.muted }, italic: true, name: HOUSE_XLSX_FONT, size: 10 };
  }

  // ── The month's figures, PM and AM apart, and the key — under the table, out of the frozen head ─────────
  row += 2;
  const lines = [
    ...YOUNIS_LISTS.map((list) => ({ emphasis: true, text: younisSummaryLine(list, report.summaries[list], report.repView) })),
    ...YOUNIS_LISTS.flatMap((list) => {
      const line = younisDroppedLine(list, report.dropped[list]);
      return line ? [{ emphasis: false, text: line }] : [];
    }),
    ...YOUNIS_LISTS.filter((list) => report.waitingForValidation[list] > 0).map((list) => ({
      emphasis: false,
      text: `${report.waitingForValidation[list]} ${YOUNIS_LIST_LABEL[list]} are waiting for validation — not on this sheet, and their visits count in nothing until they are validated.`,
    })),
    {
      emphasis: false,
      text: younisKeyText(report.repView),
    },
    ...(report.holidaysUnread ? [{ emphasis: false, text: "The holiday calendar could not be read, so a holiday may show as a working day." }] : []),
  ];
  for (const line of lines) {
    sheet.mergeCells(row, 1, row, columnCount);
    const cell = sheet.getCell(row, 1);
    cell.value = line.text;
    cell.font = { bold: line.emphasis, color: { argb: line.emphasis ? HOUSE_XLSX_COLORS.deep : HOUSE_XLSX_COLORS.body }, name: HOUSE_XLSX_FONT, size: 10 };
    cell.alignment = { horizontal: "left", indent: 1, vertical: "middle", wrapText: true };
    cell.border = { left: { color: { argb: HOUSE_XLSX_COLORS.light }, style: "thick" } };
    sheet.getRow(row).height = 18;
    row += 1;
  }

  sheet.views = [{ showGridLines: false, state: "frozen", xSplit: 1, ySplit: headerRowNumber }];
  if (lastDataRow >= firstDataRow) {
    sheet.autoFilter = { from: { column: 1, row: headerRowNumber }, to: { column: columnCount, row: lastDataRow } };
  }
  sheet.pageSetup = { fitToHeight: 0, fitToPage: true, fitToWidth: 1, margins: { bottom: 0.4, footer: 0.2, header: 0.2, left: 0.3, right: 0.3, top: 0.4 }, orientation: "landscape", paperSize: 9 };

  return noteBoxes;
}
