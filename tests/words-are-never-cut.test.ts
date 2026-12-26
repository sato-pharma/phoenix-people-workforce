import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { stripComments } from "./support/comment-strip.ts";
import { cachedIsDirectory, cachedReaddir, cachedReadFile } from "./support/source-corpus.ts";

// ─────────────────────────────────────────────────────────────────────────────
// 🔒 THE WHOLE-WORDS GOLDEN RULE (owner, 25 Dec 2026: "NEVER TRUNCATE … fix system wide", "in desktop, in
// tablet, in mobile, in everywhere … never under any circumstances").
//
// Twelve tiles on his calendar read "ATTE / NDA / NCE". Nothing was wrong with the words: the row chose twelve
// columns from the WINDOW (`xl:grid-cols-12`), and the menu, the cards and the zoom had already taken a third of
// it. So a row of tiles chooses from its OWN width (`phx-tiles-N`, src/styles/whole-words.css), and this refuses
// every way a word gets cut again. A table's heading is table-headings-keep-words-whole.test.ts,
// and "…" is no-ellipsis-truncation-ratchet.test.ts, which stands at zero.
// ─────────────────────────────────────────────────────────────────────────────

const SHEET = "src/styles/whole-words.css";
const REM = 16;

/** The narrowest room a row has at each step of the WINDOW: either shell, the menu open, inside one card. */
const ROOM: Readonly<Record<string, number>> = { sm: 576, md: 678, lg: 618, xl: 873, "2xl": 1120 };
/** The room a ten-letter label in spaced capitals takes with its padding ("ATTENDANCE"). */
const TILE_PX = 130;

/**
 * Rows that may still choose by the window, how many each file has, and why no word is cut in them.
 * Adding one means the same proof: what the widest word is, and the width it gets.
 */
const BY_THE_WINDOW: Readonly<Record<string, { count: number; why: string }>> = {
  "src/components/clinical-trials/watch-list.tsx": { count: 1, why: "a twelve-track row whose cells span two or three" },
  "src/components/coaching/coaching-report-form.tsx": { count: 1, why: "the six score buttons, one digit each" },
  "src/components/coaching/rep-development/performance-appraisal-form.tsx": { count: 1, why: "cells span two or more" },
  "src/components/contracts/contract-renewal.tsx": { count: 1, why: "day numbers" },
  "src/components/employee-portal/marketing-request-drafts.tsx": { count: 1, why: "a form whose fields span two or three" },
  "src/components/employee-portal/marketing-validation-workspace.tsx": { count: 3, why: "forms whose fields span two or three" },
  "src/components/employee-portal/medical-rep-expenses.tsx": { count: 2, why: "a form whose fields span three, and photo thumbnails" },
  "src/components/hiring-documents/hiring-documents-manager.tsx": { count: 1, why: "SUBMITTED takes 109px of 117" },
  "src/components/hr-reminders/reminder-calendars.tsx": { count: 1, why: "the seven days of a week" },
  "src/components/market-watch/names-list.tsx": { count: 1, why: "a twelve-track row whose cells span two or five" },
  "src/components/marketing-functions/field-feedback-form.tsx": { count: 1, why: "a form whose fields span two or three" },
  "src/components/marketing-functions/marketing-functions-workspace.tsx": { count: 1, why: "a form whose fields span two or three" },
  "src/components/pharmacy-master/pharmacy-register-filters.tsx": { count: 1, why: "three short dropdowns, and a search that spans two" },
  "src/components/phoenix-crm/list-tab.tsx": { count: 1, why: "the days of a week, three letters each" },
  "src/components/phoenix-crm/other-days-question.tsx": { count: 1, why: "the days of a week, three letters each" },
  "src/components/phoenix-crm/phoenix-crm-app.tsx": { count: 7, why: "tab names: Directory, the widest, takes 79px" },
  "src/components/phoenix-crm/timings-editor.tsx": { count: 1, why: "the days of a week, three letters each" },
  "src/components/phoenix-crm/ui.tsx": { count: 2, why: "choices in small letters: the widest word takes 90px" },
  "src/components/recruitment/job-post-builder.tsx": { count: 1, why: "pictures of the ten designs" },
  "src/components/ui/loading-state.tsx": { count: 1, why: "an empty placeholder" },
  "src/components/vacation/vacation-report-kit.tsx": { count: 1, why: "a six-track row whose cells span two or three" },
  "src/components/visits-list/visits-report-filters.tsx": { count: 1, why: "a twelve-track row whose fields span three or six" },
  "src/components/younis/younis-screen.tsx": { count: 1, why: "FREQUENCY takes 98px of 117" },
};

function screens(folder: string): string[] {
  return cachedReaddir(folder).flatMap((name) => {
    const file = path.posix.join(folder, name);
    if (cachedIsDirectory(file)) return screens(file);
    return name.endsWith(".tsx") && !/\.test\./.test(name) ? [file] : [];
  });
}

/** The quoted class strings of a source, with their line. */
function classStrings(source: string): { line: number; text: string }[] {
  return stripComments(source.replace(/\r\n/g, "\n"))
    .split("\n")
    .flatMap((line, index) => [...line.matchAll(/["'`]([^"'`]*)["'`]/g)].map((m) => ({ line: index + 1, text: m[1] })));
}

/** The steps at which this row's columns are narrower than a tile's word. */
export function tooManyAcross(text: string): string[] {
  return [...text.matchAll(/(?:^|\s)(sm|md|lg|xl|2xl|min-\[(\d+)px\]):grid-cols-(\d+)(?=\s|$)/g)].flatMap((m) => {
    const room = ROOM[m[1]] ?? Math.max(296, Math.min(Number(m[2]) - 64, 560));
    const count = Number(m[3]);
    return (room - (count - 1) * 8) / count < TILE_PX ? [m[0].trim()] : [];
  });
}

/** A phone's one-line box, after its padding and its icon, holds this many letters of a hint. */
const HINT_LETTERS = 33;

/**
 * The letters a box of a named width shows after its padding (an icon's room included). A phone draws every box at
 * 16px (app/globals.css), 8.3px a letter; a width named for a wider window only is read at the box's own size.
 */
function narrowBox(tag: string): number {
  const padding = /<TableSearchInput\b/.test(tag) ? 62 : 14 + Number(/(?:^|[\s"'`])pl-(\d+)(?=[\s"'`])/.exec(tag)?.[1] ?? 3) * 4;
  const small = /(?:^|[\s"'`])text-(?:xs|phx-xs|\[1[0-2]px\])(?=[\s"'`])/.test(tag);
  const fits = [...tag.matchAll(/(?:^|[\s"'`])((?:sm|md|lg|xl|2xl):)?w-(\d+)(?=[\s"'`])/g)]
    .filter((m) => Number(m[2]) >= 20)
    .map((m) => Math.floor((Number(m[2]) * 4 - padding) / (m[1] ? (small ? 6.2 : 7.2) : 8.3)));
  return Math.min(HINT_LETTERS, ...fits);
}

/** The hints written on one-line boxes, with their line and the letters the box shows; one chosen by a condition too. A multi-line box wraps its own. */
function hints(source: string): { line: number; text: string; fits: number }[] {
  return [...source.matchAll(/\bplaceholder=(?=["'{])/g)].flatMap((m) => {
    let at = m.index;
    for (let depth = 0; at >= 0; at -= 1) {
      if (source[at] === "}") depth += 1;
      else if (source[at] === "{") depth -= 1;
      else if (source[at] === "<" && depth <= 0 && /[A-Za-z]/.test(source[at + 1])) break;
    }
    if (/^<(?:\w*Text[aA]rea\w*|textarea)\b/.test(source.slice(at, at + 40))) return [];
    const start = m.index + m[0].length;
    let end = start;
    for (let depth = 0; end < source.length; end += 1) {
      if (source[end] === "{") depth += 1;
      else if (source[end] === "}" && (depth -= 1) === 0) break;
      else if (depth === 0 && end > start && source[end] === source[start]) break;
    }
    if (/^\s*\n?\s*multiline\b/m.test(source.slice(at, start))) return [];
    const line = source.slice(0, m.index).split("\n").length;
    let close = end + 1;
    for (let depth = 0; close < source.length; close += 1) {
      if (source[close] === "{") depth += 1;
      else if (source[close] === "}") depth -= 1;
      else if (source[close] === ">" && depth === 0) break;
    }
    // A frame of a named width right around the box holds it as its own width would.
    const frame = /<(?:div|label) className="([^"]*)">\s*$/.exec(source.slice(Math.max(0, at - 160), at))?.[0] ?? "";
    const fits = narrowBox(frame + source.slice(at, start) + source.slice(end + 1, close));
    return [...source.slice(start, end + 1).matchAll(/(["'`])((?:(?!\1)[\s\S])*)\1/g)].map((q) => ({ line, fits, text: q[2].replace(/\$\{[^}]*\}/g, "") }));
  });
}

/** What the browser draws for one `phx-tiles-*`, worked out from the stylesheet's own words. */
function tileRow(rule: string): (roomPx: number, minPx: number, gapPx: number) => { across: number; tilePx: number } {
  const track = /flex: 1 1 (max\([\s\S]*\));/.exec(rule);
  assert.ok(track, "a tile starts at max(…) and grows to share the row, so a short last row leaves no blank");
  assert.doesNotMatch(track[1], /\dvar\(/, "a number run into var() is not CSS: the browser would drop the whole rule");
  const script = track[1]
    .replace(/var\(--tile-min, [\d.]+rem\)/g, "minPx")
    .replace(/var\(--tile-gap, [\d.]+rem\)/g, "gapPx")
    .replace(/100%/g, "roomPx")
    .replace(/(\d+)px/g, "$1");
  assert.doesNotMatch(script, /var\(|%|rem/, "every part of the track is understood");
  const trackPx = new Function("max", "clamp", "roomPx", "minPx", "gapPx", `return ${script}`) as (...args: unknown[]) => number;
  const clamp = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));
  return (roomPx, minPx, gapPx) => {
    const across = Math.max(1, Math.floor((roomPx + gapPx) / (trackPx(Math.max, clamp, roomPx, minPx, gapPx) + gapPx)));
    return { across, tilePx: (roomPx - (across - 1) * gapPx) / across };
  };
}

export function runWordsAreNeverCutTests() {
  // ── 1. The tile row itself, at every width from a small phone to a wide screen ──────────────────────────────
  const sheet = readFileSync(SHEET, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(readFileSync("app/globals.css", "utf8"), /@import "\.\.\/src\/styles\/whole-words\.css";/, "the app loads the tile rows");
  const rules = [...sheet.matchAll(/@utility phx-tiles-(\d+)(up)? \{([\s\S]*?)\n\}/g)];
  assert.deepEqual(rules.map((m) => m[1] + (m[2] ?? "")), ["3", "3up", "4", "5", "6", "7", "8", "9", "10", "12"], "every tile row is read");
  for (const [, name, up, body] of rules) {
    // Ten go two rows of five; the rest fill one row when they can.
    const most = name === "10" ? 5 : Number(name);
    const drawn = tileRow(body);
    for (const minPx of [6 * REM, 8.5 * REM, 11 * REM]) {
      for (const gapPx of [8, 12, 16]) {
        let widest = 0;
        for (let roomPx = 240; roomPx <= 2400; roomPx += 1) {
          const { across, tilePx } = drawn(roomPx, minPx, gapPx);
          if ((across === 1 || tilePx >= minPx - 0.01) && across <= most && across >= widest) {
            widest = across;
            continue;
          }
          assert.fail(`phx-tiles-${name}${up ?? ""} in ${roomPx}px draws ${across} tiles of ${Math.floor(tilePx)}px: never under its ${minPx}px, over ${most} across, or fewer than a narrower row drew`);
        }
        assert.equal(widest, most, `phx-tiles-${name} reaches ${most} across once there is room`);
      }
    }
  }
  const twelve = tileRow(rules.find((m) => m[1] === "12")![3]);
  assert.deepEqual([311, 480, 700, 1000, 1330, 1900].map((room) => twelve(room, 144, 8).across), [2, 3, 4, 6, 6, 12], "his calendar's twelve: a phone, a tablet, a laptop, a wide screen");

  // The words in a row that wraps, and the browser's own dropdown (both were cut on a phone, 25 Dec 2026).
  assert.match(sheet, /\.flex-wrap > \.flex-1\.min-w-0:not\(\[class\*="basis-"\]\) \{\s*flex-basis: min\(100%, 10rem\);/, "words beside buttons keep 10rem, so the button wraps and not the year");
  assert.match(sheet, /\.flex-wrap > \.flex-1\.whitespace-nowrap:not\(\[class\*="basis-"\]\) \{\s*flex-basis: auto;/, "buttons that share a row start from their own words, so the last ones wrap");
  const dropdown = sheet.slice(sheet.indexOf("select:is("), sheet.indexOf("@media screen and (width < 80rem)"));
  const block = (query: string) => dropdown.split(`\n${query} {\n`)[1]?.split("\n}\n")[0] ?? "";
  const everyAge = dropdown.slice(0, dropdown.indexOf("\n@supports"));
  const givenWidth = "select:is(.w-full, .max-w-full, .w-16, .w-24, .w-32, .w-44, .w-56):not([multiple], [size], .opacity-0) {";
  assert.match(everyAge.split(givenWidth)[1] ?? "", /^[^}]*overflow-wrap: break-word;[^}]*white-space: normal;/, "a dropdown given a width draws its whole choice, in a browser of any age");
  assert.ok(block("@supports (appearance: base-select)").includes(`${givenWidth}\n    appearance: base-select;`), "a new browser lets the page draw it");
  // An iPhone before iOS 27 resets the box's height and padding while it draws the box itself, so two lines were cut.
  const older = block("@supports not (appearance: base-select)");
  assert.ok(older.includes(`${givenWidth}\n    appearance: none;`), "an older one hands the box over, so its height grows with the words");
  assert.match(older, /:not\(\[multiple\], \[size\], \.opacity-0, \.appearance-none\) \{[^}]*padding-inline-end: [^}]*background-image: linear-gradient/, "and the page draws the arrow it lost, unless the control has its own");
  const heights = /:is\((\.h-8[^)]*)\):not/.exec(everyAge)?.[1].split(", ") ?? [];
  assert.ok(heights.length >= 7, "a dropdown's height becomes its least height");
  for (const height of heights) assert.ok(everyAge.includes(`select${height} {\n  min-height: `), `a ${height} dropdown keeps that height for one line`);

  // An admin row lets every child shrink to nothing; a status label beside a long name read "Connecte / d" (25 Dec 2026).
  assert.match(sheet, /\n\.admin-shell :where\(\.flex, \.grid\) > :is\(span, button\):not\(\[class\*="min-w-"\], \.flex-1\.whitespace-nowrap\) \{\s*min-width: auto;/, "a label or a button in an admin row keeps its longest word");
  assert.match(sheet, /:where\(\[class\*="ml-"\][^{]*::before,\n:where\([^{]*::after \{\s*content: "\\200B";/, "a small label set beside a name by a margin alone gives the line a place to turn");
  for (const [side, end] of [["before", "first"], ["after", "last"]]) {
    assert.ok(
      sheet.includes(`[class*="${side}:"], [class*="absolute"], [class*="fixed"], :empty, :has(> :is(svg, img):${end}-child)))::${side}`),
      `::${side}: a box with no line to turn is left alone, or the "new page" dot falls under its word (26 Dec 2026)`,
    );
  }
  assert.match(readFileSync("src/components/ui/sortable-table.tsx", "utf8"), /size=\{Math\.max\(20, placeholder\.length\)\}/, "a table's search box opens as wide as its own hint");

  // ── 2. No new row of tiles chooses its columns from the window ───────────────────────────────────────────────
  assert.deepEqual(tooManyAcross("grid grid-cols-2 gap-2 lg:grid-cols-6 xl:grid-cols-12"), ["lg:grid-cols-6", "xl:grid-cols-12"], "the row that cut ATTENDANCE is refused");
  assert.deepEqual(tooManyAcross("grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6"), [], "a row with room is not");
  assert.deepEqual(tooManyAcross("phx-tiles-12 gap-2"), [], "nor is a tile row");
  assert.deepEqual(hints('<label><input onChange={() => a} placeholder="Name" /></label>\n<textarea placeholder="Why" />'), [{ line: 1, text: "Name", fits: HINT_LETTERS }], "a one-line box's hint is read, a multi-line box's is not");
  assert.deepEqual(hints('<input className={cn(box, "w-56")} placeholder="distributor\'s item code or name" />'), [{ line: 1, text: "distributor's item code or name", fits: 23 }], "a box given a width shows only the letters of that width");
  assert.deepEqual(hints('<input placeholder={mine ? "Doctor" : "Rep or doctor"} />').map((hint) => hint.text), ["Doctor", "Rep or doctor"], "a hint chosen by a condition is read both ways");

  const files = [...screens("src/components"), ...screens("app")];
  assert.ok(files.length > 900, `the screens were read (${files.length})`);
  const faults: string[] = [];
  let tileRows = 0;
  for (const file of files) {
    const source = cachedReadFile(file);
    if (!/grid-cols-|phx-tiles-|break-all|wrapValue|whitespace-nowrap|placeholder=/.test(source)) continue;
    // ── 5. A hint fits its box on a phone: nothing can wrap it ───────────────────────────────────────────────────
    for (const { line, text, fits } of hints(source)) {
      if (text.length > fits) faults.push(`${file}:${line} "${text}" is ${text.length} letters: its box shows ${fits}, the rest goes in the label`);
    }
    const strings = classStrings(source);
    const byTheWindow = strings.filter(({ text }) => tooManyAcross(text).length > 0);
    const allowed = BY_THE_WINDOW[file]?.count ?? 0;
    if (byTheWindow.length > allowed) {
      for (const { line, text } of byTheWindow) {
        const step = tooManyAcross(text);
        faults.push(`${file}:${line} ${step.join(" ")}: use phx-tiles-${step[step.length - 1].split("-").pop()} (src/styles/whole-words.css)`);
      }
    }
    for (const { line, text } of strings) {
      if (/\bphx-tiles-\w+/.test(text)) {
        tileRows += 1;
        if (/(?:^|[\s:])grid-cols-/.test(text)) faults.push(`${file}:${line} phx-tiles beside grid-cols: the row has two answers`);
        if (/(?:^|\s)grid(?=\s|$)/.test(text)) faults.push(`${file}:${line} phx-tiles lays the row out itself: take grid off`);
        if (/(?:^|[\s:])gap-(?:x-)?[3-9]\b/.test(text) && !text.includes("[--tile-gap:")) faults.push(`${file}:${line} a gap over gap-2 is named to the row: [--tile-gap:0.75rem] for gap-3`);
      }
      // One line, and whatever does not fit is gone, without even a "…" to say so.
      if (/(?:^|\s)whitespace-nowrap(?=\s|$)/.test(text) && /(?:^|\s)overflow-(?:hidden|clip|x-hidden)(?=\s|$)/.test(text)) faults.push(`${file}:${line} overflow-hidden whitespace-nowrap cuts the end off in silence: min-w-0 break-words`);
      // ── 3. Nothing breaks at any letter while the word would have fitted on the next line ──────────────────
      if (/(?:^|[\s:])break-all(?=\s|$)/.test(text)) faults.push(`${file}:${line} break-all cuts a word that fits: <BreakableCode> for a code, an email or a file's name, break-words for words`);
    }
    // ── 4. A closed dropdown shows its whole value ─────────────────────────────────────────────────────────────
    if (/wrapValue=\{false\}/.test(source)) faults.push(`${file} switches wrapValue off: a long choice is cut on one line`);
  }
  assert.ok(tileRows >= 60, `the tile rows are read (${tileRows})`);
  assert.deepEqual(faults, [], `a word can be cut here:\n${faults.join("\n")}`);
  assert.match(readFileSync("src/components/ui/searchable-select.tsx", "utf8"), /\n {2}wrapValue = true,\n/, "every dropdown draws its whole value unless told otherwise, and nothing may tell it");

  // ── 6. A tablet's window is past `md`, and its page is not a desk's (25 Dec 2026, "check the tablet pages") ──────
  const crmUi = stripComments(cachedReadFile("src/components/phoenix-crm/ui.tsx"));
  assert.match(crmUi, /"920": "hidden @min-\[920px\]:block"/, "a seven-column table waits for its own box to be 920px");
  assert.match(crmUi, /"920": "@min-\[920px\]:hidden"/, "and its cards stay until then, or the rows are drawn twice or not at all");
  const board = stripComments(cachedReadFile("src/components/phoenix-crm/customer-list-board.tsx"));
  assert.match(board, /@container[^"]*"[\s\S]*<CrmCardsOnPhone until="920">[\s\S]*<CrmTable columns=\{EQUAL_COLUMNS\} from="920">/, "the rep's List reads the width of its own box: at 700px seven equal columns split Ophthalmologist");
  for (const file of files.filter((name) => name.startsWith("src/components/phoenix-crm/"))) {
    const source = cachedReadFile(file);
    assert.doesNotMatch(source, /<CrmStatGrid[^>]*grid-cols-/, `${file}: CrmStatGrid takes \`across\`, never a column count of its own`);
    assert.equal(/<CrmTable[^>]*from="920"/.test(source), /<CrmCardsOnPhone until="920"/.test(source), `${file}: a table and its cards change over at the same width`);
  }
  assert.match(crmUi, /STAT_ROWS = \{ 3: "phx-tiles-3up", 4: "phx-tiles-4", 5: "phx-tiles-5" \}/, "Phoenix CRM's figures choose their row from its own width");
  assert.match(cachedReadFile("src/components/phoenix-crm/customer-list-board.tsx"), /function cardMetaText\([^)]*\): string \{\s*return \[customer\.speciality\?\.trim\(\),/, "the List's card, which a tablet shows too, names the doctor's speciality as the table does");
  assert.match(crmUi, /<div className="min-w-0 sm:grow sm:basis-2\/5">\s*\{eyebrow \?/, "a panel's buttons keep their width beside a long description");
  assert.match(cachedReadFile("src/components/sales/make-it-happen/make-it-happen-planner.tsx"), /const FOCUS_RING =\s*"focus-visible:/, "Make It Happen's buttons take an outline, never a field's whole look");
  const younis = stripComments(cachedReadFile("src/components/younis/younis-screen.tsx"));
  assert.doesNotMatch(younis, /\blg:(?:block|inline|hidden)\b/, "Younis: the month's table, its cards and the links into them never ask the window");
  assert.equal(younis.match(/hidden @min-\[960px\]:(?:block|inline)/g)?.length, 2, "the table and its links come in together, at 960px of the sheet's own box");
  assert.equal(younis.match(/[" ]@min-\[960px\]:hidden/g)?.length, 2, "and the cards and theirs go out at the same width");
  // ── 7. A month or a day is written whole: cut in code it still fits its box, so no measuring finds it (26 Dec 2026) ──
  // Four letters of a month key are its year, and a slice that is mapped is a list cut short, not a name.
  const cutInCode = /(?:month|weekday|period|cycle)\w*(?:\([^()]*\)|\[[^[\]]*\]|\.\w+)*\s*\??\.(?:slice|substring|substr)\(0, ?[1235]\)(?!\]?\.map)/i;
  for (const cut of ["`${monthNames[Number(m) - 1]?.slice(0, 3)} ${y}`", "{day.weekday.slice(0, 2)}", "name: monthName(row.period).slice(0, 3),"]) assert.match(cut, cutInCode);
  for (const fine of ["Number(month.slice(0, 4))", "comparisonPeriods.slice(0, 5).map((period) => ({", "row.month_key.slice(0, 7)"]) assert.doesNotMatch(fine, cutInCode);
  const cutNames = files.flatMap((file) =>
    stripComments(cachedReadFile(file))
      .split("\n")
      .flatMap((line, index) => (cutInCode.test(line) ? [`${file}:${index + 1} ${line.trim().slice(0, 120)}`] : [])),
  );
  assert.deepEqual(cutNames, [], `a month or a day is cut to its first letters:\n${cutNames.join("\n")}`);
  // Where a column is narrower than the word, the name stands up it; the sheets' own box, not the table's, shows the second head.
  for (const file of ["src/components/younis/younis-screen.tsx", "src/components/sales/monthly-upload-checklist.tsx", "src/components/employee-portal/team-calendar-view.tsx"]) assert.match(cachedReadFile(file), /import \{ UPRIGHT_NAME \} from "@\/components\/ui\/upright-name";/, `${file}: a name in a narrow column stands up it`);
  const checklist = cachedReadFile("src/components/sales/monthly-upload-checklist.tsx");
  assert.match(checklist, /"hidden @\[48rem\]\/halves:table-header-group"[\s\S]*className="@container\/halves"/, "the second half's head reads the box both halves stand in");
  assert.match(checklist, /@container\/table[\s\S]*@\[42rem\]\/table:rotate-0 @\[42rem\]\/table:\[writing-mode:horizontal-tb\]/, "and a month lies flat only where its column is wider than September");

  const pager = cachedReadFile("src/components/ui/pagination-controls.tsx");
  assert.equal(pager.match(/h-10 w-10[^"]*md:pointer-fine:h-7 md:pointer-fine:w-7/g)?.length, 2, "the page arrows shrink for a mouse only, never under a finger");
}
