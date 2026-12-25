/**
 * How wide a table heading's longest word is, against the share of the table its column gets.
 *
 * Both shells force every heading to 0.78rem (`.admin-shell thead th`, `.employee-portal-shell thead th` in
 * app/globals.css), most tables set it in spaced capitals, and `break-words` splits a word that does not fit
 * instead of letting it out: "PHARMAC / IES", "EXCEPTIO / NS". The letter widths below were measured in a
 * browser in the app's own typeface, as a share of the type size, so the answer needs no browser.
 */

/** The table's width on a 1280px screen at 100% zoom, inside a panel with a border. */
export const TABLE_WIDTH_PX = 905;
const HEADING_PX = 0.78 * 16;

/** The same table on a landscape tablet (1024px) beside the admin menu, and on an upright one (768px) in the portal. */
export const TABLET_WIDTH_PX = 649;
export const PORTAL_TABLET_WIDTH_PX = 715;
/** Below a laptop, src/styles/whole-words.css sits a cell this far from its column's edge and closes the capitals up. */
export const TABLET_GAP_PX = 6;

const LETTER: Readonly<Record<string, number>> = {
  A: 0.7, B: 0.64, C: 0.62, D: 0.74, E: 0.53, F: 0.52, G: 0.71, H: 0.77, I: 0.32, J: 0.45, K: 0.65, L: 0.51, M: 0.96,
  N: 0.79, O: 0.76, P: 0.61, Q: 0.76, R: 0.65, S: 0.56, T: 0.59, U: 0.72, V: 0.67, W: 1, X: 0.66, Y: 0.61, Z: 0.61,
  a: 0.54, b: 0.62, c: 0.48, d: 0.62, e: 0.54, f: 0.38, g: 0.62, h: 0.6, i: 0.28, j: 0.28, k: 0.56, l: 0.28, m: 0.92,
  n: 0.6, o: 0.61, p: 0.62, q: 0.62, r: 0.4, s: 0.44, t: 0.39, u: 0.6, v: 0.54, w: 0.8, x: 0.55, y: 0.54, z: 0.48,
};
const letter = (character: string) => LETTER[character] ?? (/\d/.test(character) ? 0.58 : 0.35);

function tracking(className: string): number | null {
  const em = /tracking-\[(-?[\d.]+)em\]/.exec(className);
  if (em) return Number(em[1]);
  if (/tracking-widest/.test(className)) return 0.1;
  if (/tracking-wider/.test(className)) return 0.05;
  if (/tracking-wide\b/.test(className)) return 0.025;
  return null;
}

function sidePaddings(className: string): { left: number; right: number } {
  const last = (pattern: RegExp) => {
    const found = [...className.matchAll(pattern)].pop();
    if (!found) return null;
    return found[1].startsWith("[") ? Number.parseFloat(found[1].slice(1)) : Number(found[1]) * 4;
  };
  const both = last(/(?:^|\s)(?:\w+:)?px-(\[?[\d.]+(?:px\])?)/g) ?? last(/(?:^|\s)p-(\[?[\d.]+(?:px\])?)/g) ?? 0;
  const left = last(/(?:^|\s)pl-(\[?[\d.]+(?:px\])?)/g) ?? both;
  const right = last(/(?:^|\s)pr-(\[?[\d.]+(?:px\])?)/g) ?? both;
  return { left, right };
}

/**
 * The narrowest column, in px, that keeps every word of this heading whole. A word wraps only after a hyphen.
 * `tablet` says where the column stands, because the outer edges of a tablet's table keep their own padding.
 */
export function headingNeedsPx(
  heading: { className: string; sortable: boolean; text: string },
  rowClassName: string,
  tablet?: { first: boolean; last: boolean },
): number {
  const classes = `${rowClassName} ${heading.className}`;
  // A sortable heading is a button, and a button does not take the row's capitals: it is drawn as written.
  const upper = /uppercase/.test(classes) && !/normal-case/.test(heading.className) && !heading.sortable;
  const gap = tablet ? 0 : (tracking(heading.className) ?? tracking(rowClassName) ?? 0);
  const words = heading.text.split(/\s+/).flatMap((word) => word.split(/(?<=-)/));
  const widest = Math.max(
    0,
    ...words.map((word) => [...(upper ? word.toUpperCase() : word)].reduce((sum, c) => sum + (letter(c) + gap) * HEADING_PX, 0)),
  );
  if (widest === 0) return 0;
  // One px of border, and a sortable heading's arrow with its gap.
  const own = sidePaddings(heading.className);
  const left = tablet && !tablet.first && !/(?:^|\s)pl-/.test(heading.className) ? TABLET_GAP_PX : own.left;
  const right = tablet && !tablet.last && !/(?:^|\s)pr-/.test(heading.className) ? TABLET_GAP_PX : own.right;
  return Math.ceil(widest + left + right + 1 + (heading.sortable ? 16 : 0));
}

/** A column's own width: a share of the table, a set size, or null for one that shares what is left. */
type ColumnWidth = { percent: number } | { px: number } | null;

export type HeadingTable = {
  columns: ColumnWidth[];
  headings: { className: string; sortable: boolean; text: string }[];
  line: number;
  rowClassName: string;
  /** Hidden until a screen wider than a tablet, or until its own box is wide enough: a tablet draws cards instead. */
  laptopOnly: boolean;
  /** The narrowest a laptop draws it: a table marked `@[68rem]:table` never appears below 1088px. */
  widthPx: number;
};

function columnWidth(attributes: string): ColumnWidth | undefined {
  const widths = [...attributes.matchAll(/w-\[(\d+(?:\.\d+)?)(%|px|rem)\]|(?<![\w-])w-(\d+(?:\.\d+)?)(?![\w.%[])|width:\s*["'`](\d+(?:\.\d+)?)(%|px|rem)/g)];
  const last = widths[widths.length - 1];
  if (!last) return /width/.test(attributes) ? undefined : null;
  if (last[3]) return { px: Number(last[3]) * 4 };
  const size = Number(last[1] ?? last[4]);
  const unit = last[2] ?? last[5];
  return unit === "%" ? { percent: size } : { px: unit === "rem" ? size * 16 : size };
}

/** What each column measures in a table this wide. Shares alone always fill the table, as the browser draws them. */
export function columnPixels(columns: readonly ColumnWidth[], widthPx: number): number[] {
  const own = columns.map((column) => (column === null ? 0 : "px" in column ? column.px : (column.percent / 100) * widthPx));
  const taken = own.reduce((sum, px) => sum + px, 0);
  const open = columns.filter((column) => column === null).length;
  if (open === 0) return own.map((px) => (px / taken) * widthPx);
  return columns.map((column, index) => (column === null ? Math.max(0, widthPx - taken) / open : own[index]));
}

/** Class names one file exports and another uses for its headings (`crmThClassName`), by name. */
export function exportedClassNames(sources: Iterable<string>): Record<string, string> {
  const names: Record<string, string> = {};
  for (const source of sources) {
    for (const m of source.matchAll(/export const (\w+)(?::\s*string)?\s*=\s*(["'`])([^"'`]*)\2/g)) names[m[1]] ??= m[3];
  }
  return names;
}

/** Every table in a source file whose columns have written widths and whose headings are written out. */
export function readHeadingTables(rawSource: string, shared: Readonly<Record<string, string>> = {}): { skipped: number; tables: HeadingTable[] } {
  const source = rawSource.replace(/\r\n/g, "\n");
  const constants: Record<string, string> = { ...shared };
  for (const m of source.matchAll(/const (\w+)\s*(?::\s*string\s*)?=\s*(["'`])([^"'`]*)\2/g)) constants[m[1]] = m[3];
  const classOf = (attributes: string) => {
    const m = /className=(?:"([^"]*)"|\{(\w+)\}|\{([^}]*)\})/.exec(attributes);
    if (!m) return "";
    if (m[1] !== undefined) return m[1];
    if (m[2] !== undefined) return constants[m[2]] ?? "";
    return [...m[3].matchAll(/["'`]([^"'`]*)["'`]|(\w+)/g)].map((x) => x[1] ?? constants[x[2]] ?? "").join(" ");
  };

  const tables: HeadingTable[] = [];
  let skipped = 0;
  for (const group of source.matchAll(/<colgroup[\s\S]*?<\/colgroup>|<CrmTable\b[^>]*?\bcolumns=\{\[([^\]]*)\]\}/g)) {
    const inner = group[0].replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    // Two layouts in one group, or columns made by a loop: the shares cannot be read off the page.
    if (/\.map\(|\?|&&/.test(inner)) { skipped += 1; continue; }
    const columns =
      group[1] === undefined
        ? [...inner.matchAll(/<col\b([^>]*?)\/?>/g)].map((m) => columnWidth(m[1]))
        : [...group[1].matchAll(/["'](\d+(?:\.\d+)?)%["']|null/g)].map((m) => (m[1] ? { percent: Number(m[1]) } : null));
    const after = source.slice(group.index + group[0].length);
    const headEnd = after.search(/<\/thead>/);
    if (columns.length === 0 || columns.includes(undefined) || headEnd < 0 || headEnd > 12_000) { skipped += 1; continue; }
    const head = after.slice(0, headEnd).replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    const rowClassName = [...head.matchAll(/<(?:thead|tr)\b((?:[^>"{]|"[^"]*"|\{[^}]*\})*)>/g)].map((m) => classOf(m[1])).join(" ");

    let headings: HeadingTable["headings"] = [];
    const cell = /<(th|SortableTh)\b((?:[^>"'`{]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*?)(\/>|>([\s\S]*?)<\/\1>)/g;
    for (const m of head.matchAll(cell)) {
      const label = /label="([^"]+)"/.exec(m[2])?.[1];
      const body = m[4] ?? "";
      // A tick box, or anything worked out at run time, has no word to judge.
      const text = label ?? (/<input|<button|\{/.test(body) ? "" : body.replace(/<(\w+) className="sr-only">[^<]*<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&\w+;/g, " "));
      headings.push({
        className: `${m[1] === "SortableTh" ? "px-3 " : ""}${classOf(m[2])}`,
        sortable: m[1] === "SortableTh" && /sortKey/.test(m[2]),
        text: text.replace(/\s+/g, " ").trim(),
      });
    }
    // Headings written as a list: ["Rep", "Area"].map((label) => <th …>{label}</th>).
    if (headings.length === 1 && columns.length > 1) {
      const list = /\[((?:\s*["'][^"'\n]*["']\s*,?)+)\s*\](?:\s*as const)?\s*\)?\s*\.map/.exec(head);
      const labels = list ? [...list[1].matchAll(/["']([^"'\n]*)["']/g)].map((x) => x[1]) : [];
      if (labels.length === columns.length) headings = labels.map((text) => ({ ...headings[0], text }));
    }
    if (headings.length !== columns.length) { skipped += 1; continue; }
    const before = source.slice(0, group.index);
    const from = /@(?:min-)?\[(\d+(?:\.\d+)?)(rem|px)\]:table\b/.exec(before.slice(before.lastIndexOf("<table")));
    const widthPx = Math.max(TABLE_WIDTH_PX, from ? Number(from[1]) * (from[2] === "rem" ? 16 : 1) : 0);
    // The wrapper a few lines above says from which width the table is drawn: `hidden xl:block`, `hidden @4xl:block`.
    const wrapper = before.split("\n").slice(-14).join("\n");
    const shownFrom = [...wrapper.matchAll(/\bhidden (?:[^"'`\s]+ )*?([\w@[\].]+):(?:block|table|grid|flex)\b/g)].pop()?.[1];
    const laptopOnly = from !== null || /breakpoint="xl"/.test(wrapper) || (shownFrom !== undefined && /^(?:xl|2xl|@.*)$/.test(shownFrom));
    tables.push({ columns: columns as ColumnWidth[], headings, laptopOnly, line: before.split("\n").length, rowClassName, widthPx });
  }
  return { skipped, tables };
}

/** The headings of one table that a 1280px screen would cut inside a word. */
export function cutHeadings(table: HeadingTable): { givesPx: number; needsPercent: number; needsPx: number; text: string }[] {
  const widths = columnPixels(table.columns, table.widthPx);
  return table.headings.flatMap((heading, index) => {
    const needsPx = headingNeedsPx(heading, table.rowClassName);
    const givesPx = widths[index];
    if (givesPx >= needsPx) return [];
    return [{ givesPx: Math.floor(givesPx), needsPercent: Math.ceil((needsPx / table.widthPx) * 200) / 2, needsPx, text: heading.text }];
  });
}

/** The headings of one table that a tablet would cut inside a word. */
export function cutHeadingsOnTablet(table: HeadingTable, widthPx: number): ReturnType<typeof cutHeadings> {
  if (table.laptopOnly) return [];
  const widths = columnPixels(table.columns, widthPx);
  return table.headings.flatMap((heading, index) => {
    const needsPx = headingNeedsPx(heading, table.rowClassName, { first: index === 0, last: index === table.headings.length - 1 });
    const givesPx = widths[index];
    if (givesPx >= needsPx) return [];
    return [{ givesPx: Math.floor(givesPx), needsPercent: Math.ceil((needsPx / widthPx) * 200) / 2, needsPx, text: heading.text }];
  });
}
