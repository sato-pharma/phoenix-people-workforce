// Writes an exceljs workbook without holding the server's one thread while it does.
//
// 🔴 WHY (29 Dec 2026, 15:38 Cairo, and 30 Dec, 14:39). A twelve-month Monthly Closing was downloaded and
// `workbook.xlsx.writeBuffer()` ran as one block: the web process logged "Server froze for 27.2 s", and every
// page, every button and /api/healthz waited for it. exceljs turns all of a workbook's rows into models, styles
// them and writes their XML inside `forEach` loops that never let go.
//
// This does the same work in the same order with exceljs's OWN parts, a slice at a time, and gives the event
// loop a turn between slices (yield-to-event-loop.ts). The file is the same file: tests/unhurried-xlsx.test.ts
// compares every part of it with what `writeBuffer()` writes, byte for byte, so an exceljs upgrade that changes
// its insides turns that test red instead of quietly changing a workbook.
//
// It is also most of the time saved. exceljs works a cell's style out from scratch for every cell whose style
// OBJECT it has not met, and a sheet has one object per cell. `rememberStyles` asks it once per distinct style.
//
// A sheet's rows are dropped as soon as its XML is written, where exceljs holds every sheet's twice over.

import type ExcelJS from "exceljs";
import StreamBuf from "exceljs/lib/utils/stream-buf.js";
import XmlStream from "exceljs/lib/utils/xml-stream.js";
import { ZipWriter } from "exceljs/lib/utils/zip-stream.js";
import WorkbookXform from "exceljs/lib/xlsx/xform/book/workbook-xform.js";
import CommentsXform from "exceljs/lib/xlsx/xform/comment/comments-xform.js";
import VmlNotesXform from "exceljs/lib/xlsx/xform/comment/vml-notes-xform.js";
import RelationshipsXform from "exceljs/lib/xlsx/xform/core/relationships-xform.js";
import Merges from "exceljs/lib/xlsx/xform/sheet/merges.js";
import WorksheetXform from "exceljs/lib/xlsx/xform/sheet/worksheet-xform.js";
import SharedStringsXform from "exceljs/lib/xlsx/xform/strings/shared-strings-xform.js";
import StylesXform from "exceljs/lib/xlsx/xform/style/styles-xform.js";

import { createPacer, type Pacer } from "@/lib/platform/yield-to-event-loop";

type RowModel = { max: number; min: number; number: number };
type SheetModel = {
  cols: unknown;
  comments: unknown[];
  dimensions: { expand(top: number, left: number, bottom: number, right: number): void };
  id: number;
  rels?: unknown[];
  rows: RowModel[];
  tables: { id?: number; target?: string }[];
};
type BookModel = {
  commentRefs?: unknown[];
  created?: Date;
  creator?: string;
  drawings?: unknown[];
  lastModifiedBy?: string;
  media: unknown[];
  modified?: Date;
  properties: { date1904?: boolean };
  sharedStrings?: SharedStringsXform;
  styles?: StylesXform;
  tables?: unknown[];
  useSharedStrings?: boolean;
  useStyles?: boolean;
  worksheets: SheetModel[];
};
/** What exceljs keeps on a worksheet and a workbook but leaves out of its types. */
type SheetInside = { _rows: ({ model: RowModel | null } | undefined)[] };
type BookInside = { model: BookModel; worksheets: SheetInside[] };
type XlsxInside = Record<
  | "addApp" | "addContentTypes" | "addCore" | "addDrawings" | "addMedia" | "addOfficeRels" | "addSharedStrings"
  | "addStyles" | "addTables" | "addThemes" | "addWorkbook" | "addWorkbookRels",
  (zip: ZipWriter, model: BookModel) => Promise<void> | void
> & { _finalize(zip: ZipWriter): Promise<unknown> };

/** Stands where a sheet's rows go until they are written. No workbook text can hold it: it is not legal XML. */
const ROWS_GO_HERE = "\u0000rows\u0000";
/** exceljs's Enums.ValueType: only these two change what a style without a number format becomes. */
const NUMBER = 2;
const DATE = 4;

/**
 * Ask exceljs once per DISTINCT style. The key is everything `addStyleModel` reads, so two cells share an
 * answer only when exceljs would have given them the same one; the first of each still goes through it, in
 * the same order, so every style keeps the number it had.
 */
function rememberStyles(styles: StylesXform): void {
  const ask = styles.addStyleModel.bind(styles);
  const byObject = new WeakMap<object, number>();
  const byContent = new Map<string, number>();
  const parts = new WeakMap<object, string>();
  const partKey = (part: unknown): string => {
    if (!part || typeof part !== "object") return String(part ?? "");
    let key = parts.get(part);
    if (key === undefined) {
      key = JSON.stringify(part);
      parts.set(part, key);
    }
    return key;
  };
  styles.addStyleModel = (model, cellType) => {
    if (!model) return ask(model, cellType);
    const seen = byObject.get(model);
    if (seen !== undefined) return seen;
    const style = model as Partial<ExcelJS.Style>;
    const kind = cellType || NUMBER;
    const format = style.numFmt ? `=${partKey(style.numFmt)}` : kind === NUMBER ? "number" : kind === DATE ? "date" : "none";
    const key = [format, partKey(style.font), partKey(style.border), partKey(style.fill), partKey(style.alignment), partKey(style.protection)].join("\u0001");
    let id = byContent.get(key);
    if (id === undefined) {
      id = ask(model, cellType);
      byContent.set(key, id);
    }
    byObject.set(model, id);
    return id;
  };
}

/** The workbook's model with every sheet's rows left out, which is what makes exceljs's own getter quick. */
function modelWithoutRows(workbook: BookInside): BookModel {
  const sheets = workbook.worksheets;
  const kept = sheets.map((sheet) => sheet._rows);
  try {
    for (const sheet of sheets) sheet._rows = [];
    return workbook.model;
  } finally {
    sheets.forEach((sheet, index) => {
      sheet._rows = kept[index];
    });
  }
}

/** `await workbook.xlsx.writeBuffer()`, letting everyone else be answered while it works. */
export async function writeWorkbookUnhurried(workbook: ExcelJS.Workbook, pace: Pacer = createPacer()): Promise<Buffer> {
  const book = workbook as unknown as BookInside;
  const xlsx = workbook.xlsx as unknown as XlsxInside;

  // ── exceljs's prepareModel(), in its order ──
  const model = modelWithoutRows(book);
  model.creator = model.creator || "ExcelJS";
  model.lastModifiedBy = model.lastModifiedBy || "ExcelJS";
  model.created = model.created || new Date();
  model.modified = model.modified || new Date();
  model.useSharedStrings = true;
  model.useStyles = true;
  model.sharedStrings = new SharedStringsXform();
  model.styles = new StylesXform(true);
  rememberStyles(model.styles);
  new WorkbookXform().prepare(model);
  model.drawings = [];
  model.commentRefs = [];
  model.tables = [];
  const shared = {
    commentRefs: model.commentRefs,
    date1904: model.properties.date1904,
    drawings: model.drawings,
    drawingsCount: 0,
    media: model.media,
    sharedStrings: model.sharedStrings,
    styles: model.styles,
  };

  // ── Each sheet: its rows modelled, styled and written a slice at a time, then let go ──
  const written: { name: string; xml: string }[] = [];
  let tableCount = 0;
  for (const [position, sheet] of model.worksheets.entries()) {
    for (const table of sheet.tables) {
      tableCount += 1;
      table.target = `table${tableCount}.xml`;
      table.id = tableCount;
      model.tables.push(table);
    }

    const xform = new WorksheetXform();
    const rowXform = xform.map.sheetData.childXform;
    const own = { ...shared, comments: [] as unknown[], formulae: {}, hyperlinks: [] as unknown[], index: 0, merges: new Merges(), siFormulae: 0 };
    // The columns' styles are numbered before the rows', as exceljs numbers them.
    xform.map.cols.prepare(sheet.cols, own);

    const chunks: string[] = [];
    let stream = new XmlStream();
    let count = 0;
    for (const row of book.worksheets[position]._rows) {
      const rowModel = row?.model;
      if (!rowModel) continue;
      sheet.dimensions.expand(rowModel.number, rowModel.min, rowModel.number, rowModel.max);
      own.index = count;
      rowXform.prepare(rowModel, own);
      rowXform.render(stream, rowModel, count);
      count += 1;
      if (pace.due()) {
        chunks.push(stream.xml);
        stream = new XmlStream();
        await pace.rest();
      }
    }
    chunks.push(stream.xml);

    // The sheet around its rows, by exceljs itself. Its rows are done, so it is handed what they collected.
    const { sheetData } = xform.map;
    sheetData.prepare = (_rows, options) => {
      const into = options as typeof own;
      into.merges = own.merges;
      for (const link of own.hyperlinks) into.hyperlinks.push(link);
      for (const comment of own.comments) into.comments.push(comment);
    };
    if (count > 0) sheetData.render = (out) => out.writeXml(`<sheetData>${ROWS_GO_HERE}</sheetData>`);
    xform.prepare(sheet, shared);
    const around = new XmlStream();
    xform.render(around, sheet);
    const [before, after] = around.xml.split(ROWS_GO_HERE);
    written.push({ name: `xl/worksheets/sheet${sheet.id}.xml`, xml: after === undefined ? before : before + chunks.join("") + after });

    if (sheet.rels?.length) {
      const rels = new XmlStream();
      new RelationshipsXform().render(rels, sheet.rels);
      written.push({ name: `xl/worksheets/_rels/sheet${sheet.id}.xml.rels`, xml: rels.xml });
    }
    if (sheet.comments.length > 0) {
      const comments = new XmlStream();
      new CommentsXform().render(comments, sheet);
      written.push({ name: `xl/comments${sheet.id}.xml`, xml: comments.xml });
      const notes = new XmlStream();
      new VmlNotesXform().render(notes, sheet);
      written.push({ name: `xl/drawings/vmlDrawing${sheet.id}.vml`, xml: notes.xml });
    }
    await pace.rest();
  }

  // ── exceljs's write(), in its order ──
  const stream = new StreamBuf();
  const zip = new ZipWriter();
  zip.pipe(stream);
  await xlsx.addContentTypes(zip, model);
  await xlsx.addOfficeRels(zip, model);
  await xlsx.addWorkbookRels(zip, model);
  for (const part of written) zip.append(part.xml, { name: part.name });
  await pace.rest();
  await xlsx.addSharedStrings(zip, model);
  await pace.rest();
  await xlsx.addDrawings(zip, model);
  await xlsx.addTables(zip, model);
  await xlsx.addThemes(zip, model);
  await xlsx.addStyles(zip, model);
  await xlsx.addMedia(zip, model);
  await xlsx.addApp(zip, model);
  await xlsx.addCore(zip, model);
  await xlsx.addWorkbook(zip, model);
  // JSZip packs in small pieces of its own, each behind a setImmediate.
  await xlsx._finalize(zip);
  return stream.read();
}
