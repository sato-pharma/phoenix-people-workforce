/**
 * Sato composer — the words of a Word, Excel or PowerPoint file, with their tables kept as tables.
 *
 * Owner, 19 December 2026: "solve those 3 gaps". Two of them live here:
 *
 *   1. A Word table reached the assistant one cell per line (mammoth's raw text), so a rate card
 *      with four columns arrived as a column of forty loose figures, and the model had to guess
 *      which payout belonged to which achievement band. Here a table becomes `| a | b | c |` rows,
 *      one line per table row, so the row IS the rule, exactly as the paper prints it.
 *   2. An Excel workbook or a PowerPoint deck was refused outright. They are read here as each
 *      sheet's rows and each slide's lines, the same `| a | b |` rows for their tables.
 *
 * PURE: strings in, strings out. The unzipping (jszip) and the Word conversion (mammoth) happen in
 * `read-source-document.ts`; this file only reads the XML and HTML they hand over, which is what
 * the tests exercise without a single library call.
 *
 * Nothing here rewrites a word or reformats a figure the file did not format itself: a cell shows
 * what the sheet shows (15% stays 15%, 1,250.00 stays 1,250.00, a date stays the date), because the
 * figure check downstream compares the draft against THIS text, and a figure read differently from
 * how the sheet prints it would be named to the sender as one nobody wrote.
 */

/** The five XML entities and the numeric ones, decoded once. `&amp;` last, so `&amp;lt;` stays `&lt;`. */
export function decodeXmlEntities(value: string): string {
  return String(value ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => safeCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function safeCodePoint(code: number): string {
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
}

/** One cell as it sits inside a `|` row: one line, and a `|` of its own cannot split the row. */
function cellText(value: string): string {
  return value.replace(/\s+/g, " ").replace(/\|/g, "/").trim();
}

/** A table row as one line. A row whose every cell is empty is spacing, not content, and is dropped. */
function tableRow(cells: string[]): string | null {
  const tidy = cells.map(cellText);
  return tidy.some(Boolean) ? `| ${tidy.join(" | ")} |` : null;
}

/** Every attribute of one opening tag, by name. */
function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    found[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? "");
  }
  return found;
}

// -- Word: mammoth's HTML, read as lines and table rows ----------------------------------------

/** Inline HTML to words: a link keeps its address, a line break becomes a space, every other tag goes. */
function inlineText(html: string): string {
  const linked = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs: string, inner: string) => {
    const href = attributes(attrs).href?.trim() ?? "";
    const words = inlineText(inner).trim();
    // 🔴 THE ADDRESS IS KEPT, because mammoth's raw text dropped it. A Word file's links live in its
    // relationships, not its words, so "Read the policy here" reached the assistant with no address
    // behind it, and a draft that reproduced the link was refused as one nobody wrote.
    if (!/^(https?:|mailto:)/i.test(href)) return words;
    return words && words.toLowerCase() !== href.toLowerCase() ? `${words} (${href})` : href;
  });
  return decodeXmlEntities(linked.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""));
}

/**
 * The words of a Word document converted by `mammoth.convertToHtml`: headings and paragraphs as
 * lines, list items as `- ` lines, and every table as `| a | b |` rows.
 *
 * Mammoth's HTML is small and regular (p, h1-h6, ul/ol/li, table/tr/td/th, a, strong, em, br, img),
 * so this walks it with patterns rather than a parser. A table nested inside a cell is read first
 * and folded into that cell as `a / b; c / d`, so the outer table still reads one row per line.
 */
export function documentHtmlText(html: string): string {
  let value = String(html ?? "");
  if (value.length > MAX_DOCUMENT_HTML_CHARS) {
    // Far past anything the assistant reads. Cut where a paragraph or a table ends, so no row is
    // left half open; the sender is told the document was long by the length check downstream.
    const head = value.slice(0, MAX_DOCUMENT_HTML_CHARS);
    const end = Math.max(head.lastIndexOf("</p>"), head.lastIndexOf("</table>"));
    value = end > 0 ? head.slice(0, head.indexOf(">", end) + 1) : head;
  }
  value = value.replace(/<img\b[^>]*>/gi, "");

  // Innermost tables first: a table with no <table> inside it is matched, turned into rows, and put
  // back as text, until none is left. An outer table then only ever sees text in its cells.
  const innermost = /<table\b[^>]*>((?:(?!<table\b)[\s\S])*?)<\/table>/i;
  const marker = (index: number) => `\u0000TABLE${index}\u0000`;
  const tables: string[][] = [];
  for (let guard = 0; guard < 500 && innermost.test(value); guard += 1) {
    value = value.replace(innermost, (_, inner: string) => {
      const rows: string[] = [];
      for (const row of inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const cells = Array.from(row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi), (cell) =>
          blockText(restoreTables(cell[1], tables, "; ")).trim().replace(/\n+/g, " / "),
        );
        const line = tableRow(cells);
        if (line) rows.push(line);
      }
      tables.push(rows);
      return marker(tables.length - 1);
    });
  }

  return restoreTables(blockText(value), tables, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Puts each table's rows back where its marker stands — on their own lines, or folded into a cell. */
function restoreTables(text: string, tables: string[][], joiner: string): string {
  return text.replace(/\u0000TABLE(\d+)\u0000/g, (_, index: string) => {
    const rows = tables[Number(index)] ?? [];
    if (joiner === "\n") return rows.length ? `\n${rows.join("\n")}\n` : "";
    return rows.map((row) => row.replace(/^\|\s*|\s*\|$/g, "").replace(/\s*\|\s*/g, " / ")).join(joiner);
  });
}

/** Block HTML to lines: every paragraph, heading and list item on a line of its own. */
function blockText(html: string): string {
  return inlineText(
    html
      .replace(/<li\b[^>]*>/gi, "\n- ")
      // A list item ends where the next one begins, so its own closer adds no line of its own.
      .replace(/<\/li>/gi, "")
      .replace(/<\/(p|h[1-6]|ul|ol|div|blockquote)>/gi, "\n")
      .replace(/<(p|h[1-6]|ul|ol|div|blockquote)\b[^>]*>/gi, "\n"),
  )
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    // A list reads as consecutive lines, its nested items included.
    .replace(/\n\n+(?=- )/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
}

// -- Excel: shared strings, styles, sheets in workbook order -----------------------------------

/** The text of every `<t>` run under one element, phonetic guides (`<rPh>`) left out. */
function runs(xml: string): string {
  return decodeXmlEntities(
    Array.from(xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (m) => m[1]).join(""),
  );
}

/** Column A is 0, B is 1 … AA is 26, from a cell reference such as "C12". */
function columnIndex(reference: string | undefined, fallback: number): number {
  const letters = /^([A-Z]+)/.exec(reference ?? "")?.[1];
  if (!letters) return fallback;
  return [...letters].reduce((total, letter) => total * 26 + (letter.charCodeAt(0) - 64), 0) - 1;
}

/** Excel's built-in date formats (14–22, 45–47); every other built-in is a number. */
const BUILT_IN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const BUILT_IN_FORMATS: Record<number, string> = {
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  37: "#,##0",
  38: "#,##0",
  39: "#,##0.00",
  40: "#,##0.00",
};

/** One cell's number format: the format code, and whether it prints a date. */
type CellFormat = { code: string; date: boolean };

function readStyles(stylesXml: string): CellFormat[] {
  const custom = new Map<number, string>();
  for (const match of stylesXml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const attrs = attributes(match[1]);
    custom.set(Number(attrs.numFmtId), attrs.formatCode ?? "");
  }
  const cellXfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? "";
  return Array.from(cellXfs.matchAll(/<xf\b([^>]*?)\/?>/g), (match) => {
    const id = Number(attributes(match[1]).numFmtId ?? 0);
    const code = custom.get(id) ?? BUILT_IN_FORMATS[id] ?? "";
    // A custom code prints a date when, outside its quoted text and [colour] tags, it has a d or a y
    // ("dd/mm/yyyy", "mmm-yy"). An m alone is not enough: "#,##0" has none, but "0 \"mm\"" quotes it.
    const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    return { code, date: BUILT_IN_DATE_FORMATS.has(id) || (custom.has(id) && /[dy]/i.test(bare)) };
  });
}

/** A serial day number as the date it is: 1900 system, Excel's own leap-day bug included. */
function serialDate(serial: number): string {
  const whole = Math.floor(serial);
  const utc = Date.UTC(1899, 11, 30) + whole * 86_400_000;
  const day = new Date(utc).toISOString().slice(0, 10);
  const minutes = Math.round((serial - whole) * 1440);
  if (minutes <= 0) return day;
  return `${day} ${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** A number as the sheet prints it — its percent, its decimals and its thousands separator. */
function formattedNumber(raw: string, format: CellFormat | undefined): string {
  const value = Number(raw);
  if (!Number.isFinite(value) || raw.trim() === "") return raw;
  if (format?.date && value > 0 && value < 2_958_466) return serialDate(value);
  const section = (format?.code ?? "").split(";")[0].replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  // "0.00" prints two places and "0%" or "#,##0" none; only a code with no digit placeholder at all
  // (General) leaves the stored number as it is.
  const decimals = /\.(0+)/.exec(section)?.[1].length ?? (/[0#]/.test(section) ? 0 : null);
  if (section.includes("%")) {
    const percent = value * 100;
    return `${decimals === null ? cleanFloat(percent) : percent.toFixed(decimals)}%`;
  }
  if (decimals === null) return cleanFloat(value);
  const places = decimals;
  if (section.includes(",")) {
    return value.toLocaleString("en-US", { maximumFractionDigits: places, minimumFractionDigits: places });
  }
  return value.toFixed(places);
}

/** 0.30000000000000004 is 0.3: the binary noise Excel stores is not a figure anyone wrote. */
function cleanFloat(value: number): string {
  return String(Number.parseFloat(value.toPrecision(12)));
}

/**
 * The paths of a workbook's sheets, in the order the workbook lists them, hidden sheets left out:
 * a hidden sheet holds lookups and workings, not what the reader of the file sees.
 */
export function workbookSheetPaths(workbookXml: string, relsXml: string): Array<{ name: string; path: string }> {
  const targets = new Map(
    Array.from(relsXml.matchAll(/<Relationship\b([^>]*)\/?>/g), (match) => {
      const attrs = attributes(match[1]);
      return [attrs.Id, attrs.Target] as const;
    }),
  );
  const sheets: Array<{ name: string; path: string }> = [];
  Array.from(workbookXml.matchAll(/<sheet\b([^>]*)\/?>/g)).forEach((match, index) => {
    const attrs = attributes(match[1]);
    if (attrs.state === "hidden" || attrs.state === "veryHidden") return;
    const target = targets.get(attrs["r:id"]) ?? `worksheets/sheet${index + 1}.xml`;
    sheets.push({
      name: attrs.name || `Sheet ${index + 1}`,
      path: target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`,
    });
  });
  return sheets;
}

/**
 * The part names `workbookText` reads — the reader unzips these and nothing else. A pattern, not a
 * function, because the unzipping happens in a bounded thread (`cv-text-isolation.ts`) that can only
 * be handed data.
 */
export const WORKBOOK_PARTS = /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/;

/**
 * An Excel workbook as words: each visible sheet under its name, each row with anything in it as
 * one `| a | b |` line, the columns that are empty all the way down left out.
 */
export function workbookText(parts: ReadonlyMap<string, string>): string {
  const shared = Array.from((parts.get("xl/sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g), (m) =>
    runs(m[1]),
  );
  const styles = readStyles(parts.get("xl/styles.xml") ?? "");
  const out: string[] = [];
  let written = 0;
  for (const sheet of workbookSheetPaths(parts.get("xl/workbook.xml") ?? "", parts.get("xl/_rels/workbook.xml.rels") ?? "")) {
    const xml = parts.get(sheet.path);
    if (!xml) continue;
    const grid: string[][] = [];
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      if (written > OFFICE_TEXT_STOP_CHARS) break;
      const cells: string[] = [];
      Array.from(row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)).forEach((cell, index) => {
        const attrs = attributes(cell[1]);
        const inner = cell[2] ?? "";
        const raw = decodeXmlEntities(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
        const value =
          attrs.t === "s"
            ? (shared[Number(raw)] ?? "")
            : attrs.t === "inlineStr"
              ? runs(inner)
              : attrs.t === "b"
                ? raw === "1"
                  ? "TRUE"
                  : "FALSE"
                : attrs.t === "str" || attrs.t === "e"
                  ? raw
                  : formattedNumber(raw, styles[Number(attrs.s ?? 0)]);
        cells[columnIndex(attrs.r, index)] = value;
      });
      if (cells.some((value) => value && value.trim())) {
        grid.push(Array.from(cells, (value) => value ?? ""));
        // The line it becomes: "| a | b |" is each cell plus three characters, plus the row's end.
        written += Array.from(cells, (value) => value ?? "").reduce((total, value) => total + value.length + 3, 2);
      }
    }
    if (grid.length === 0) continue;
    const width = Math.max(...grid.map((row) => row.length));
    const used = Array.from({ length: width }, (_, column) => grid.some((row) => (row[column] ?? "").trim()));
    out.push(`Sheet: ${sheet.name}`);
    for (const row of grid) {
      const line = tableRow(Array.from({ length: width }, (_, column) => row[column] ?? "").filter((_, column) => used[column]));
      if (line) out.push(line);
    }
    out.push("");
    if (written > OFFICE_TEXT_STOP_CHARS) break;
  }
  return out.join("\n").trim();
}

// -- PowerPoint: slides in the deck's own order ------------------------------------------------

/** The paths of a deck's slides in the order the deck shows them (not the order they were made). */
export function presentationSlidePaths(presentationXml: string, relsXml: string): string[] {
  const targets = new Map(
    Array.from(relsXml.matchAll(/<Relationship\b([^>]*)\/?>/g), (match) => {
      const attrs = attributes(match[1]);
      return [attrs.Id, attrs.Target] as const;
    }),
  );
  return Array.from(presentationXml.matchAll(/<p:sldId\b([^>]*)\/?>/g))
    .map((match) => targets.get(attributes(match[1])["r:id"]))
    .filter((target): target is string => Boolean(target))
    .map((target) => (target.startsWith("/") ? target.slice(1) : `ppt/${target.replace(/^\.\//, "")}`));
}

/** The part names `presentationText` reads (see WORKBOOK_PARTS for why a pattern). */
export const PRESENTATION_PARTS = /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/;

/**
 * How many characters these readers write before they stop. The assistant reads 24,000
 * (`SATO_EMAIL_SOURCE_MAX_CHARS`); a little past that is enough for the cut to land on a whole line
 * and for the sender to be told the file was long. Stopping here is what keeps a 60 MB sheet from
 * holding the web process while rows nobody will read are turned into text.
 */
export const OFFICE_TEXT_STOP_CHARS = 30_000;

/** The HTML `documentHtmlText` reads, cut at the last whole block before this many characters. */
const MAX_DOCUMENT_HTML_CHARS = 2_000_000;

/** One `<a:p>` paragraph's words; a soft line break (`<a:br/>`) is a space. */
function slideParagraph(xml: string): string {
  return decodeXmlEntities(
    Array.from(xml.replace(/<a:br\b[^>]*\/>/g, "<a:t> </a:t>").matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g), (m) => m[1]).join(""),
  )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A PowerPoint deck as words: each slide in the deck's order, its paragraphs as lines and its tables
 * as `| a | b |` rows. Speaker notes are left out — they are what the presenter says, not the deck.
 */
export function presentationText(parts: ReadonlyMap<string, string>): string {
  let paths = presentationSlidePaths(parts.get("ppt/presentation.xml") ?? "", parts.get("ppt/_rels/presentation.xml.rels") ?? "");
  if (paths.length === 0) {
    // No deck order to follow (a damaged or hand-built file): the slide numbers are the next best.
    paths = Array.from(parts.keys())
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]));
  }
  const out: string[] = [];
  let written = 0;
  paths.forEach((path, index) => {
    const xml = parts.get(path);
    if (!xml || written > OFFICE_TEXT_STOP_CHARS) return;
    const lines: string[] = [];
    // A table is matched whole where it starts, so the paragraphs inside its cells are never read
    // twice — once as cells, once as loose lines.
    for (const block of xml.matchAll(/<a:tbl\b[\s\S]*?<\/a:tbl>|<a:p\b[^>]*>[\s\S]*?<\/a:p>/g)) {
      if (block[0].startsWith("<a:tbl")) {
        for (const row of block[0].matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)) {
          const cells = Array.from(row[1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g), (cell) =>
            Array.from(cell[1].matchAll(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g), (p) => slideParagraph(p[0]))
              .filter(Boolean)
              .join(" / "),
          );
          const line = tableRow(cells);
          if (line) lines.push(line);
        }
      } else {
        const words = slideParagraph(block[0]);
        if (words) lines.push(words);
      }
    }
    if (lines.length > 0) {
      out.push(`Slide ${index + 1}`, ...lines, "");
      written += lines.reduce((total, line) => total + line.length + 1, 0);
    }
  });
  return out.join("\n").trim();
}
