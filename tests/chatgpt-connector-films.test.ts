/**
 * The ChatGPT connector's films (src/lib/chatgpt-connector/films/, tools/films.ts).
 *
 * Owner, 20 Nov 2026: ChatGPT makes narrated branding films of Phoenix up to twenty minutes, on masked
 * data, with a voice-over and captions; Phoenix renders them on the worker service and hands back a
 * private link. Nothing here opens a browser, runs ffmpeg or reads a database: the pieces that decide
 * what a film may be, what it shows and where it is rendered are pure and are tested directly.
 *
 *   1. The script check: twenty minutes at most, a page scene must name its page, and the capture
 *      fence's own refusal is passed through word for word.
 *   2. The captions: no cue longer than two lines, the last one ends exactly with the voice, and the strip
 *      they are drawn on may use the screen's width.
 *   3. The masker, evaluated from the SAME string the page runs: names swapped the same way every time,
 *      emails swapped, runs of three digits or more changed, dates, times and years kept. Its list holds the
 *      short names the screens print, and every picture but a logo is blurred (the first film, 15 Dec 2026,
 *      showed staff under their real names and three of their photos). A short amount, a percentage, an HR id and
 *      the letters in a person's box are changed too, the sign beside a number read across pieces of the screen
 *      (the second film showed the company's real net payroll, written short).
 *   4. The ffmpeg helpers: each frame held until the next, and the duration read from ffmpeg's report; and a page
 *      is filmed once nothing on it is still loading, or the answer names it.
 *   5. Where films render: only a production build, on Railway, on a process that runs background jobs.
 *   6. The download route hands a big file over by a signed address (a 303) only above the threshold.
 *   7. The voice (owner, 15 Dec 2026: "use voice 5 for the Phoenix films"): Charon on every film and no other
 *      to choose, each take checked against its script, one voice from start to end or captions alone.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import {
  GEMINI_SPEECH_MODELS,
  GeminiSpeechError,
  geminiSpeechCodeForClose,
  geminiSpeechInstruction,
  listenWithGemini,
  speakWithGemini,
  wavFromPcm16,
  type GeminiSpeechRequest,
  type SpeechSocket,
} from "@/lib/ai/gemini-speech";
import { CONNECTOR_STREAM_DIRECT_BYTES, connectorFileGoesBySignedAddress } from "@/lib/chatgpt-connector/files";
import { buildFilmPageScript, FILM_BLUR_CSS, LOADING_CORE, MASK_CORE } from "@/lib/chatgpt-connector/films/page-script";
import { englishNamesIn, NARRATION_TAKES, narrationSlips, recordNarration, type NarrationTools } from "@/lib/chatgpt-connector/films/narration";
import { frameConcatList, PAGE_READY_BUDGET_MS, pageAnswers, pageIsReady, parseFfmpegDurationMs, segmentArgs } from "@/lib/chatgpt-connector/films/render";
import {
  CAPTION_MAX_CHARS,
  checkFilmScript,
  FILM_MAX_SECONDS,
  filmScriptShape,
  SCENE_MAX_SECONDS,
  splitCaptionCues,
  type FilmScene,
} from "@/lib/chatgpt-connector/films/script";
import { filmWorkerRefusal } from "@/lib/chatgpt-connector/films/worker";
import { filmFaults } from "@/lib/chatgpt-connector/tools/films";

import { stripComments } from "./support/comment-strip";

const anyPath = (p: string) => ({ ok: true as const, path: p });

function titleScene(seconds: number): FilmScene {
  return { kind: "title", heading: "Phoenix", narration: "", seconds };
}

function scriptCheck() {
  // The cap: whole scenes at the longest a scene may run, one scene past twenty minutes is refused.
  const fit = Math.floor(FILM_MAX_SECONDS / SCENE_MAX_SECONDS);
  const ok = checkFilmScript({ title: "Phoenix at a glance", scenes: Array.from({ length: fit }, () => titleScene(SCENE_MAX_SECONDS)) }, anyPath);
  assert.equal(ok.ok, true, "a film inside twenty minutes is accepted");
  if (ok.ok) {
    assert.equal(ok.estimatedSeconds, fit * SCENE_MAX_SECONDS);
    assert.equal(ok.script.language, "en");
    assert.equal(ok.script.viewport, "desktop");
  }
  const long = checkFilmScript({ title: "Too long", scenes: Array.from({ length: fit + 1 }, () => titleScene(SCENE_MAX_SECONDS)) }, anyPath);
  assert.equal(long.ok, false, "a film over twenty minutes is refused");
  if (!long.ok) assert.match(long.reason, /twenty minutes at most/);

  // A page scene with no page address is refused, and says which scene.
  const noPath = checkFilmScript({ title: "T", scenes: [titleScene(5), { kind: "page", heading: "Employees", narration: "The people." }] }, anyPath);
  assert.equal(noPath.ok, false, "a page scene with no path is refused");
  if (!noPath.ok) assert.match(noPath.reason, /^Scene 2 \("Employees"\) is a page scene with no page address/);

  // The capture fence's refusal reaches ChatGPT word for word, with the scene and the path.
  const fenced = checkFilmScript(
    { title: "T", scenes: [{ kind: "page", heading: "API", narration: "", path: "/api/secret" }] },
    () => ({ ok: false, reason: "That address is not a Phoenix page." }),
  );
  assert.equal(fenced.ok, false, "a path the fence refuses is refused");
  if (!fenced.ok) assert.equal(fenced.reason, 'Scene 1 ("API"), /api/secret: That address is not a Phoenix page.');

  // The fence's own normalised path is the one the film opens.
  const normalised = checkFilmScript(
    { title: "T", scenes: [{ kind: "page", heading: "People", narration: " Hello. ", path: "employees" }] },
    () => ({ ok: true, path: "/employees" }),
  );
  assert.equal(normalised.ok, true);
  if (normalised.ok) {
    assert.equal(normalised.script.scenes[0].path, "/employees");
    assert.equal(normalised.script.scenes[0].narration, "Hello.");
  }
}

function captions() {
  const narration =
    "Phoenix runs payroll, attendance and sales for the whole company. " +
    "Every month the closing engine reads every invoice line from every distributor and every pharmacy in every brick of every area of every region without a single comma to break on " +
    "and then, once the figures are agreed, publishes them, so every manager reads the same number, the same day, everywhere. Short.";
  const spokenMs = 41_237;
  const cues = splitCaptionCues(narration, spokenMs);
  assert.ok(cues.length >= 4, `the narration is cut into several captions (got ${cues.length})`);
  for (const cue of cues) {
    assert.ok(cue.text.length <= CAPTION_MAX_CHARS, `no caption is over ${CAPTION_MAX_CHARS} characters: "${cue.text}" is ${cue.text.length}`);
    assert.ok(cue.endMs >= cue.startMs, "a caption never ends before it starts");
  }
  assert.equal(cues[0].startMs, 0, "the first caption starts with the voice");
  assert.equal(cues[cues.length - 1].endMs, spokenMs, "the last caption ends exactly when the voice does");
  for (let i = 1; i < cues.length; i += 1) assert.equal(cues[i].startMs, cues[i - 1].endMs, "captions follow one another with no gap");
  assert.equal(cues.map((c) => c.text).join(" ").replace(/\s+/g, " "), narration.replace(/\s+/g, " ").trim(), "no word is lost or added");
  assert.deepEqual(splitCaptionCues("", 5_000), [], "a silent scene has no captions");
  assert.deepEqual(splitCaptionCues("Hello.", 0), [], "no voice, no captions");

  // Centred by `left: 50%`, the strip could never be wider than half the screen and dropped its last word onto a
  // second line (the first film, 15 Dec 2026).
  const page = buildFilmPageScript({ names: [], lockupDataUri: null, rtl: true });
  const strip = /\.film-cap \{[^}]*\}/.exec(page)?.[0] ?? "";
  assert.match(strip, /left: 0; right: 0;.*margin: 0 auto;/, "the caption strip is centred by its margins");
  assert.doesNotMatch(strip, /left: 50%/, "never by half the screen");
  assert.match(page, /\.film-cap\[dir=\\"rtl\\"\] \.label \{ font-size: 18px; letter-spacing: 0; \}/, "an Arabic label is large enough to read");
}

type Swap = { from: string; to: string };
/** As much of a page as the masking reads: pieces of text (3), comments (8) and the boxes that hold them (1). */
type Piece = {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  textContent: string;
  parentNode: Piece | null;
  firstChild: Piece | null;
  nextSibling: Piece | null;
  previousSibling: Piece | null;
};
type MaskCore = {
  buildNameIndex: (names: string[]) => unknown;
  makeMasker: (index: unknown, seed?: string) => (text: string, before?: string, after?: string, swaps?: Swap[]) => string;
  initialsFor: (letters: string, from: string, to: string) => string | null;
  textBeside: (node: Piece, forward: boolean) => string;
  swapInitials: (node: Piece, seen: Map<Piece, { swaps: Swap[] }>) => string | null;
};

function loadMaskCore(): MaskCore {
  // The very string the film's page script runs, evaluated as the browser would.
  return new Function(
    `${MASK_CORE}\nreturn { buildNameIndex: buildNameIndex, makeMasker: makeMasker, initialsFor: initialsFor, textBeside: textBeside, swapInitials: swapInitials };`,
  )() as MaskCore;
}

function box(nodeName: string, ...children: (Piece | string)[]): Piece {
  const el: Piece = { nodeType: 1, nodeName, nodeValue: null, textContent: "", parentNode: null, firstChild: null, nextSibling: null, previousSibling: null };
  const pieces = children.map((child): Piece =>
    typeof child !== "string"
      ? child
      : { ...el, nodeType: child === "<!-- -->" ? 8 : 3, nodeName: child === "<!-- -->" ? "#comment" : "#text", nodeValue: child, textContent: child },
  );
  pieces.forEach((piece, i) => {
    piece.parentNode = el;
    piece.previousSibling = pieces[i - 1] ?? null;
    piece.nextSibling = pieces[i + 1] ?? null;
  });
  el.firstChild = pieces[0] ?? null;
  el.textContent = pieces.filter((piece) => piece.nodeType !== 8).map((piece) => piece.textContent).join("");
  return el;
}

/** A made-up number says as little as before and still makes sense beside the others (15 Dec 2026). */
function madeUpNumbersKeepTheirOrder(core: MaskCore) {
  const figure = (text: string) => Number(text.replace(/[^\d.]/g, ""));
  for (const seed of ["one film", "another", "a third", "4", "5"]) {
    const mask = core.makeMasker(core.buildNameIndex([]), seed);
    const amount = (n: number) => figure(mask(`EGP ${n.toLocaleString("en-US")}`));
    let before = 99;
    for (let n = 100; n < 90_000_000; n = Math.ceil(n * 1.13)) {
      if (n === 100) continue;
      const shown = amount(n);
      assert.ok(shown > before, `EGP ${n} is still above the one before it (${seed})`);
      assert.ok(shown >= n * 1.13 && shown <= n * 1.67, `EGP ${n} is moved well away from the truth, and not out of sight (${seed})`);
      before = shown;
    }
    const scores = ["98.4", "91.5", "72.0", "40.4"].map((score) => figure(mask(score)));
    assert.deepEqual([...scores].sort((a, b) => b - a), scores, `a ranking still runs from the top down (${seed})`);
    for (const percent of ["81.8%", "45.6%", "99.0%"]) assert.ok(figure(mask(percent)) < 100, "a target not met is not shown as met");
    assert.ok(figure(mask("328.9%")) > 100, "a target beaten is shown as beaten");
    assert.notEqual(mask("81.8%"), "81.8%");
    const short = figure(mask("EGP 60.60M"));
    assert.ok(Math.abs(short - amount(60_600_000) / 1e6) < 0.01, "the same amount written short or in full reads the same");
  }
  const films = ["a", "b", "c", "d", "e", "f"].map((seed) => core.makeMasker(core.buildNameIndex([]), seed)("EGP 60,600,000"));
  assert.ok(new Set(films).size > 3, "each film moves the numbers by its own amount");
  const script = (): string => buildFilmPageScript({ names: [], lockupDataUri: null, rtl: false });
  assert.notEqual(script(), script(), "and that amount is drawn anew for every film");
}

/** The film of 15 Dec 2026, 13:30: 93 seconds, every name masked, and the company's real net payroll on screen. */
function shortFiguresAreMasked(core: MaskCore) {
  for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
    const mask = core.makeMasker(core.buildNameIndex([]), seed);
    for (const real of [
      "EGP 3.4M", "EGP 1M", "3.4M", "41K", "EGP 27", "27 EGP", "EGP -27", "$5", "٢٧ ج.م", "27 جنيه", "3 million", "EGP 2026", "EGP 100M",
      "81%", "4%", "81 %", "+12%", "-12%", "٨١٪",
      "B-10", "B-76", "AI-0014", "(B-154)", "PD-0010 · B-12",
      "450-500", "Total:450", "450/500", "REQ-4821", "010-1234-5678", "010-2015-5678", "+20 100 123 4567", "٠١٠١٢٣٤٥٦٧٨",
    ]) {
      const out = mask(real);
      const shown: string[] = out.match(/[\d٠-٩](?:[\d٠-٩,.]*[\d٠-٩])?/g) ?? [];
      for (const figure of real.match(/[\d٠-٩](?:[\d٠-٩,.]*[\d٠-٩])?/g) ?? []) {
        // A piece of a phone number may land on the same digits by chance; the number as a whole may not.
        if (/^\+?0?\d+[ -]\d+[ -]/.test(real)) continue;
        assert.ok(!shown.includes(figure), `"${real}" still shows ${figure}: "${out}" (${seed})`);
      }
      assert.notEqual(out, real, `"${real}" is changed (${seed})`);
      assert.equal(out.replace(/[\d٠-٩,.]/g, ""), real.replace(/[\d٠-٩,.]/g, ""), `only the digits of "${real}" change`);
    }
    assert.doesNotMatch(mask("010-2015-5678"), /2015/, "a year inside a phone number is no year");
    for (let n = 1; n < 160; n += 1) assert.notEqual(mask(`B-${n}`), `B-${n}`, `the random digits of B-${n} are never its own (${seed})`);
    assert.match(mask("٠١٠١٢٣٤٥٦٧٨"), /^[٠-٩]{11}$/, "Arabic digits come back as Arabic digits");
    const [low, high] = mask("450-500").split("-").map(Number);
    assert.ok(low > 450 && high > low, "a range is still a range");

    // What a person reads as no figure at all stays as it is.
    for (const kept of ["Room 12 and 7", "12 of 14", "2h 15m", "Day 30/60/75", "15.12.2026", "15-12-2026", "09-12-2026", "2026-12", "B-10".replace("10", "x"), "UE-Delta", "100%", "0%", "Table 12", "Rated 4.5"]) {
      assert.equal(mask(kept), kept, `"${kept}" is kept (${seed})`);
    }

    // The leave report of 15 Dec 2026: 17.5 days used of 21 was filmed as 30.9 used, beside "3.5 days left".
    for (const days of ["17.5 used", "21 total / 17.5 used", "12.5 total / 9 used", "OF 8.75", "USED 17.5 OF 21", "13.75 days remaining"]) {
      assert.equal(mask(days), days, `"${days}" still adds up (${seed})`);
    }
    assert.equal(mask("17.5", "total /", "used"), "17.5", "also when the screen prints it in pieces");
    for (const other of ["17.5", "17.5% used", "EGP 17.5 total", "17.6 used", "87.5 used", "17.50 used", "117.5 used", "Total 17.5"]) {
      assert.notEqual(mask(other), other, `"${other}" is no leave balance (${seed})`);
    }

    // React prints "{n}%" as two pieces of text with a comment between them, and a tile its currency in a box of its own.
    const two = box("SPAN", "81", "<!-- -->", "%");
    const number = two.firstChild as Piece;
    assert.equal(core.textBeside(number, true), "%");
    assert.notEqual(mask("81", core.textBeside(number, false), core.textBeside(number, true)), "81", "a percentage in two pieces is changed");
    const tile = box("DIV", box("SPAN", "EGP"), box("B", "27"));
    const value = (tile.firstChild?.nextSibling as Piece).firstChild as Piece;
    assert.equal(core.textBeside(value, false), "EGP");
    assert.notEqual(mask("27", core.textBeside(value, false), ""), "27", "so is an amount beside its currency");
    const row = box("TR", box("TD", "12"), box("TD", "% of target"));
    assert.equal(core.textBeside((row.firstChild as Piece).firstChild as Piece, true), "", "the next cell of a table is another figure");
    assert.equal(mask("12", "", ""), "12");
  }
}

function initialsFollowTheName(core: MaskCore) {
  assert.equal(core.initialsFor("SH", "Sara Hassan", "Nora Wells"), "NW");
  assert.equal(core.initialsFor("S", "Sara Hassan", "Nora Wells"), "N");
  assert.equal(core.initialsFor("SA", "Sara Hassan", "Nora Wells"), "NO", "some boxes hold the first two letters of the first name");
  assert.equal(core.initialsFor("SM", "Sara Mohamed Hassan", "Nora Adam Wells"), "NW", "some hold the first two names'");
  assert.equal(core.initialsFor("PM", "Sara Hassan", "Nora Wells"), null, "letters that are not the person's stay");

  const mask = core.makeMasker(core.buildNameIndex(["Sara Hassan", "Omar Fathy"]), "x");
  const person = (letters: string, name: string) => box("DIV", box("SPAN", letters), box("DIV", box("B", name), box("P", "Finance")));
  const list = box("DIV", person("OF", "Omar Fathy"), person("SH", "Sara Hassan"), person("PM", "Sara Hassan"));
  const seen = new Map<Piece, { swaps: Swap[] }>();
  const visit = (el: Piece, each: (text: Piece) => void) => {
    for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) visit(c, each); else each(c);
  };
  visit(list, (text) => {
    const swaps: Swap[] = [];
    mask(text.nodeValue ?? "", "", "", swaps);
    seen.set(text, { swaps });
  });
  const shown: (string | null)[] = [];
  visit(list, (text) => {
    if (/^[A-Z]{2}$/.test(text.nodeValue ?? "")) shown.push(core.swapInitials(text, seen));
  });
  const letters = (name: string) => mask(name).split(" ").map((word) => word[0]).join("");
  assert.deepEqual(shown, [letters("Omar Fathy"), letters("Sara Hassan"), null], "each box takes the letters of the name beside it");

  const page = buildFilmPageScript({ names: [], lockupDataUri: null, rtl: true });
  assert.match(page, /remask: function \(\) \{ maskTree\(document\.documentElement\); maskInitials\(\);/, "and every scene is checked again before it is filmed");
  // The mark's picture is 7% empty on the left and 15% on the right, so in Arabic it stood 40 pixels in from the heading.
  assert.match(page, /\.film-title\[dir=\\"rtl\\"\] img \{ margin-inline-start: calc\(-0\.152 \* min\(260px, 34vw\)\); \}/, "the mark lines up with the heading in Arabic");
  new Function("window", "document", page);
}

/** The boxes above, answering like a real page: a text that is written tells whoever watches, even when nothing changed. */
function live(piece: Piece, told: (piece: Piece) => void): Piece[] {
  const texts: Piece[] = [];
  const inside: Piece[] = [];
  for (let child = piece.firstChild; child; child = child.nextSibling) {
    inside.push(child);
    texts.push(...live(child, told));
  }
  let value = piece.nodeValue;
  Object.defineProperty(piece, "isConnected", { value: true });
  Object.defineProperty(piece, "textContent", { get: () => (piece.nodeType === 1 ? inside.map((one) => (one.nodeType === 8 ? "" : one.textContent)).join("") : value ?? "") });
  if (piece.nodeType !== 3) return texts;
  Object.defineProperty(piece, "nodeValue", { get: () => value, set: (next: string) => { value = next; told(piece); } });
  return [piece];
}

/** The film of 15 Dec 2026, 14:50, never came back from /employees: a made-up name had the real one's initials. */
function thePageScriptComesToRest(core: MaskCore) {
  const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  const names = ["ara", "ina", "omar"].flatMap((end) => letters.flatMap((a) => letters.map((b) => `${a}${end} ${b}essan`)));
  const initials = (name: string) => name.split(" ").map((word) => word[0]).join("");
  const swapped = core.makeMasker(core.buildNameIndex(names), "x");
  const alike = names.filter((name) => initials(swapped(name)) === initials(name));
  assert.ok(alike.length > 0, "some made-up names share the real one's initials, or this proves nothing");

  const people = names.map((name) => box("DIV", box("SPAN", initials(name)), box("DIV", box("B", name), box("P", "PD-0010 · EGP 27"))));
  const page = box("BODY", ...people);
  let written: Piece[] = [];
  const texts = live(page, (piece) => written.push(piece));
  let watcher: (records: unknown[]) => void = () => undefined;
  const bare: Record<string, unknown> = { isConnected: true, style: {}, classList: { add() {}, remove() {} }, appendChild() {}, attachShadow: () => bare, querySelector: () => bare };
  const film = new Function(
    "window", "document", "NodeFilter", "MutationObserver", "CSSStyleSheet",
    `${buildFilmPageScript({ names, lockupDataUri: null, rtl: true, seed: "x" })}\nreturn window.__phoenixFilm;`,
  )(
    {},
    {
      readyState: "complete",
      documentElement: Object.assign(page, { appendChild() {}, querySelectorAll: () => [] }),
      adoptedStyleSheets: [],
      addEventListener() {},
      createElement: () => bare,
      createTreeWalker: () => { const left = [...texts]; return { nextNode: () => left.shift() ?? null }; },
    },
    { SHOW_TEXT: 4 },
    class { constructor(tell: typeof watcher) { watcher = tell; } observe() {} },
    class { replaceSync() {} },
  ) as { remask: () => boolean };
  const settle = (when: string) => {
    let rounds = 0;
    while (written.length) {
      const records = written.map((target) => ({ type: "characterData", target }));
      written = [];
      watcher(records);
      rounds += 1;
      assert.ok(rounds < 10, `${when}, the script stops answering its own changes`);
    }
  };
  settle("after the page is drawn");
  film.remask();
  settle("after it is masked again");
  for (const [i, name] of names.entries()) {
    const [box1, shown] = [texts[i * 3].nodeValue, texts[i * 3 + 1].nodeValue];
    assert.equal(shown, swapped(name));
    assert.equal(box1, initials(swapped(name)), "every box holds the made-up name's letters");
  }
}

function masker() {
  const core = loadMaskCore();
  shortFiguresAreMasked(core);
  initialsFollowTheName(core);
  thePageScriptComesToRest(core);
  const mask = core.makeMasker(core.buildNameIndex(["Sara Hassan", "Ahmed Mohamed Ali", "محمد جمال عبد الرحمن", "Madonna"]));

  // A two-word name is replaced, by the same made-up name every time.
  const once = mask("Patient Sara Hassan was visited.");
  assert.doesNotMatch(once, /Sara|Hassan/, "a known two-word name is swapped");
  assert.match(once, /^Patient [A-Z][a-z]+ [A-Z][a-z]+ was visited\.$/, "for a made-up two-word name");
  assert.equal(mask("Patient Sara Hassan was visited."), once, "the same real name always gets the same made-up one");
  assert.equal(mask("SARA   HASSAN").split(/\s+/).length, 2, "case and spacing do not hide a name");
  assert.doesNotMatch(mask("SARA HASSAN"), /SARA|HASSAN/);
  assert.equal(mask("Doctor: Ahmed Mohamed Ali").split(" ").length, 4, "a three-word name gets a three-word made-up name");
  assert.doesNotMatch(mask("Doctor: Ahmed Mohamed Ali"), /Ahmed|Mohamed|Ali/);
  const arabic = mask("الطبيب محمد جمال عبد الرحمن");
  assert.doesNotMatch(arabic, /جمال/, "an Arabic name is swapped");
  assert.match(arabic, /^الطبيب [\u0600-\u06ff ]+$/u, "for an Arabic made-up name");
  assert.equal(mask("Madonna sings"), "Madonna sings", "a one-word name is never on the list");
  assert.equal(mask("Sara went home"), "Sara went home", "one word of a name alone is not the name");

  // Emails.
  const mailed = mask("Write to sara.hassan@satopharma.com today");
  assert.match(mailed, /^Write to person\d{4}@example\.com today$/, "an email is swapped for an example.com address");
  assert.equal(mask("Write to sara.hassan@satopharma.com today"), mailed);

  // Numbers of three digits or more change, the same way every time.
  for (const value of ["12,500", "01012345678", "450", "29801011234567"]) {
    const out = mask(`Value ${value} EGP`);
    assert.notEqual(out, `Value ${value} EGP`, `${value} is changed`);
    assert.equal(mask(`Value ${value} EGP`), out, `${value} is changed the same way every time`);
  }
  for (const code of ["01012345678", "29801011234567", "DOP984"]) assert.equal(mask(code).length, code.length, `${code} is a code, so it keeps its length`);
  assert.match(mask("12,500.75 EGP"), /^\d{2},\d{3}\.\d{2} EGP$/, "an amount keeps its comma and its piastres");
  madeUpNumbersKeepTheirOrder(core);
  assert.equal(mask("Room 12 and 7"), "Room 12 and 7", "a one- or two-digit number is kept");

  // Dates, times and years are kept.
  for (const kept of ["On 2026-11-20 at 10:30", "Paid 20/11/2026", "Since 2019", "Shift 08:00:15", "Year 1999 to 2099", "Hijri 1447-05-29", "At 10:30:45.250"]) {
    assert.equal(mask(kept), kept, `"${kept}" is kept`);
  }
  // Not anybody's figure: the top of a scale, and the two modules called 360.
  for (const kept of ["100%", "40 of 100", "100.0%", "Employee 360", "Loading Customer 360", "Tablets 500 mg", "Vial 1000ml"]) assert.equal(mask(kept), kept, `"${kept}" is kept`);
  // The customer list really holds these three (15 Dec 2026): a film would have renamed the company on its own screens.
  const company = core.makeMasker(core.buildNameIndex(["Sato Pharma", "ساتو فارما", "Unnamed Customer", "WhatsApp Business", "Sara Hassan"]));
  for (const kept of ["Sato Pharma business cards", "ساتو فارما", "Unnamed customer", "WhatsApp Business"]) assert.equal(company(kept), kept, `"${kept}" is no person and is kept`);
  assert.notEqual(company("Sara Hassan"), "Sara Hassan", "a person beside them is still masked");
  for (const hidden of ["360 visits", "EGP 360", "100,000", "1000", "100.5%"]) assert.notEqual(mask(hidden), hidden, `"${hidden}" is changed`);
}

/** The newest migration that defines the name list: what production runs. */
function maskListHoldsShortNames() {
  const folder = path.join(process.cwd(), "supabase/migrations");
  const files = readdirSync(folder).filter((file) => file.endsWith(".sql")).sort().reverse();
  const defines = /create or replace function public\.connector_film_mask_names\(\)[\s\S]*?as \$\$([\s\S]*?)\$\$;/;
  const body = files.map((file) => defines.exec(readFileSync(path.join(folder, file), "utf8"))?.[1]).find(Boolean) ?? "";
  for (const source of ["nickname from public.employees", "full_name as v from public.employees", "name from public.app_auth_users", "contact_name from public.whatsapp_inbox_conversations", "customer_name from public.satoslim_online_orders"]) {
    assert.ok(body.includes(source), `the masking list reads ${source}`);
  }
}

function picturesAreBlurred() {
  // The rule names what is safe; anything else a page draws is blurred, whatever address it comes from.
  const [images, rest] = [FILM_BLUR_CSS.slice(0, FILM_BLUR_CSS.indexOf(",")), FILM_BLUR_CSS.slice(FILM_BLUR_CSS.indexOf(","))];
  const safe = [...images.matchAll(/:not\(\[src\^="([^"]+)"\]\)/g)].map((match) => match[1]);
  const blurred = (src: string) => !safe.some((prefix) => src.startsWith(prefix));
  assert.equal(images.replace(/:not\(\[src\^="[^"]+"\]\)/g, ""), "img", "every picture, less the safe addresses");
  for (const src of ["/api/employees/AB-1/photo", "/images/hr/AB-1.jpg", "/people/someone.png", "https://x.supabase.co/storage/v1/a.jpg", "blob:https://x/1", "data:image/jpeg;base64,AA", "/_next/image?url=%2Fpeople%2Fa.png&w=64"]) {
    assert.ok(blurred(src), `${src} is blurred`);
  }
  for (const src of ["/brand/phoenix-bird-icon.png", "/_next/image?url=%2Fbrand%2Fphoenix-sidebar-lockup.png&w=640"]) assert.ok(!blurred(src), `${src} is a logo`);
  for (const element of ["video", "iframe", "embed", "object"]) assert.match(rest, new RegExp(`, ${element}\\b`), `a ${element} is blurred`);
  // A <style> in the head is thrown out when React draws the page again; the document's own sheets are not.
  const page = buildFilmPageScript({ names: [], lockupDataUri: null, rtl: false });
  assert.match(page, /document\.adoptedStyleSheets = document\.adoptedStyleSheets\.concat\(blurSheet\)/);
  assert.doesNotMatch(page, /document\.head/, "nothing the film relies on is put in the head");
}

async function pagesAreReady() {
  type Box = { selector: string; width: number; height: number; top?: number; text?: string };
  const stillLoading = new Function(`${LOADING_CORE}\nreturn stillLoading;`)() as (doc: unknown, view: unknown) => boolean;
  const look = (...boxes: Box[]) =>
    stillLoading(
      {
        querySelectorAll: (selector: string) =>
          boxes
            .filter((box) => box.selector === selector)
            .map((box) => ({
              textContent: box.text ?? "",
              getBoundingClientRect: () => ({ width: box.width, height: box.height, top: box.top ?? 100, bottom: (box.top ?? 100) + box.height, left: 100, right: 100 + box.width }),
            })),
      },
      { innerHeight: 900, innerWidth: 1440 },
    );
  assert.equal(look(), false, "a page with nothing waiting is ready");
  assert.equal(look({ selector: ".animate-pulse", width: 176, height: 20 }), true, "a grey bar is a page still loading");
  assert.equal(look({ selector: ".animate-spin", width: 24, height: 24 }), true, "so is a spinner");
  assert.equal(look({ selector: '[aria-busy="true"]', width: 600, height: 300, text: "Working" }), true, "so is a part that says it is busy");
  assert.equal(look({ selector: ".animate-pulse", width: 8, height: 8 }), false, "a small live dot is not");
  assert.equal(look({ selector: ".animate-pulse", width: 120, height: 24, text: "Live" }), false, "nor a pulsing word");
  assert.equal(look({ selector: ".animate-pulse", width: 176, height: 20, top: 2_000 }), false, "nor a bar far below the screen");

  const visit = async (answers: (look: number) => unknown) => {
    let clock = 0;
    let looks = 0;
    const ready = await pageIsReady(
      { evaluate: async () => answers((looks += 1)) },
      PAGE_READY_BUDGET_MS,
      { now: () => clock, wait: async (ms) => void (clock += ms) },
    );
    return { ready, seconds: clock / 1000 };
  };
  const slow = await visit((n) => n <= 85);
  assert.equal(slow.ready, true, "the home page, 34 seconds to fill, is waited for");
  assert.ok(slow.seconds >= 34 && slow.seconds < 36);
  assert.equal((await visit((n) => n === 2)).seconds, 1.6, "parts arrive one by one, so one calm look is not enough");
  assert.deepEqual(await visit(() => true), { ready: false, seconds: PAGE_READY_BUDGET_MS / 1000 }, "a page that never finishes is given up");
  assert.equal((await visit(() => { throw new Error("between two documents"); })).ready, false, "a page that cannot answer is not ready");

  // A page that froze never answers at all, and the browser itself waits three minutes before it says so.
  const frozen = { evaluate: () => new Promise<never>(() => undefined) };
  assert.equal(await pageAnswers(frozen, 5), false, "a frozen page is told apart");
  assert.equal(await pageAnswers({ evaluate: async () => 1 }, 1_000), true);
  assert.equal(await pageAnswers({ evaluate: async () => { throw new Error("between two documents"); } }, 1_000), true, "an error is an answer");
  assert.equal(await pageIsReady(frozen, 10, { now: Date.now, wait: async () => undefined }, 5), false, "and no look at it waits for ever");

  const silent = { script: { title: "T", language: "ar" as const, viewport: "desktop" as const, scenes: [titleScene(5)] }, voice_used: false, progress: {} };
  assert.equal(filmFaults(silent), "", "a film with nothing to say lost no voice");
  const spoken = { ...silent, script: { ...silent.script, scenes: [{ ...titleScene(5), narration: "Hello." }] } };
  assert.match(filmFaults(spoken), /voice-over could not be recorded/);
  assert.match(filmFaults({ ...silent, progress: { unfinished_pages: ["/admin"] } }), /still loading when they were filmed.*: \/admin\./, "the answer names the page");
}

function ffmpegHelpers() {
  assert.equal(
    frameConcatList([{ file: "a.png", atMs: 0 }, { file: "b.png", atMs: 500 }], 2_000),
    "ffconcat version 1.0\nfile 'a.png'\nduration 0.500\nfile 'b.png'\nduration 1.500\nfile 'b.png'\n",
    "each frame is held until the next, the last until the scene ends, and the last file is listed twice",
  );
  assert.equal(
    frameConcatList([{ file: "it's.png", atMs: 0 }], 100),
    "ffconcat version 1.0\nfile 'it'\\''s.png'\nduration 0.100\nfile 'it'\\''s.png'\n",
    "a quote in a file name is escaped",
  );
  assert.equal(frameConcatList([{ file: "late.png", atMs: 990 }], 1_000).split("\n")[2], "duration 0.040", "a frame at the scene's end still shows for one frame");
  assert.equal(frameConcatList([], 1_000), "ffconcat version 1.0\n");

  assert.equal(parseFfmpegDurationMs("  Duration: 00:01:02.50, start: 0.000000, bitrate: 128 kb/s"), 62_500);
  assert.equal(parseFfmpegDurationMs("Duration: 01:00:00.00"), 3_600_000);
  assert.equal(parseFfmpegDurationMs("Duration: 00:00:07"), 7_000);
  assert.equal(parseFfmpegDurationMs("Input #0, mp3, from 'voice.mp3':"), null, "no duration line reads as unknown, never zero");
}

function workerPlace() {
  const railway = { NODE_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "production" };
  assert.equal(filmWorkerRefusal({ ...railway, PHOENIX_PROCESS_ROLE: "worker" }), null, "the worker service renders films");
  assert.equal(filmWorkerRefusal({ ...railway }), null, "the single all-in-one process renders films");
  assert.match(String(filmWorkerRefusal({ ...railway, PHOENIX_PROCESS_ROLE: "web" })), /'web'/, "the page server never renders a film");
  assert.match(String(filmWorkerRefusal({ ...railway, PHOENIX_PROCESS_ROLE: "robot" })), /'robot'/, "the mailbox robots' service never renders a film");
  assert.equal(
    filmWorkerRefusal({ PHOENIX_PROCESS_ROLE: "worker", NODE_ENV: "development", RAILWAY_ENVIRONMENT_NAME: "production" }),
    "not a production build",
    "a laptop's next dev, whose .env.local points at production, never picks up a film",
  );
  assert.equal(filmWorkerRefusal({ PHOENIX_PROCESS_ROLE: "worker", NODE_ENV: "production" }), "not running on Railway");
  assert.equal(filmWorkerRefusal({ PHOENIX_PROCESS_ROLE: "worker", NODE_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "  " }), "not running on Railway");
}

function signedAddressThreshold() {
  assert.equal(CONNECTOR_STREAM_DIRECT_BYTES, 24 * 1024 * 1024);
  assert.equal(connectorFileGoesBySignedAddress(CONNECTOR_STREAM_DIRECT_BYTES), false, "a file of exactly the threshold streams");
  assert.equal(connectorFileGoesBySignedAddress(CONNECTOR_STREAM_DIRECT_BYTES + 1), true, "one byte over goes by a signed address");
  assert.equal(connectorFileGoesBySignedAddress(String(CONNECTOR_STREAM_DIRECT_BYTES + 1)), true, "a size read back as text counts");
  assert.equal(connectorFileGoesBySignedAddress(null), false, "an unknown size streams");
  assert.equal(connectorFileGoesBySignedAddress("not a number"), false);
  assert.equal(connectorFileGoesBySignedAddress(4096), false, "a sheet or a screenshot streams");

  // The route asks that one function, after the owner and expiry checks, and answers it with a 303.
  const route = stripComments(readFileSync(path.join(process.cwd(), "app/api/connector/files/[id]/route.ts"), "utf8"));
  const ask = route.indexOf("connectorFileGoesBySignedAddress(row.size_bytes)");
  assert.ok(ask > 0, "the download route decides by connectorFileGoesBySignedAddress");
  assert.ok(ask > route.indexOf("row.login_id") && ask > route.indexOf("row.expires_at"), "only after the owner and expiry checks");
  assert.match(route.slice(ask, route.indexOf("db.storage.from(JOB_EXPORTS_BUCKET).download")), /status: 303, headers: \{ Location: signed\.signedUrl/);
  assert.doesNotMatch(route, /CONNECTOR_STREAM_DIRECT_BYTES/, "the threshold is one constant, never a second literal in the route");
}

/** Stands in for Google's live line: answers each message Phoenix sends with whatever the test says. */
function fakeLine(answer: (sent: Record<string, unknown>, line: SpeechSocket) => void) {
  const opened: { url: string; headers: Record<string, string>; sent: Record<string, unknown>[] }[] = [];
  const open = (url: string, headers: Record<string, string>): SpeechSocket => {
    const entry = { url, headers, sent: [] as Record<string, unknown>[] };
    opened.push(entry);
    const line: SpeechSocket = {
      binaryType: "",
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      close: () => undefined,
      send: (data) => {
        const message = JSON.parse(data) as Record<string, unknown>;
        entry.sent.push(message);
        queueMicrotask(() => answer(message, line));
      },
    };
    queueMicrotask(() => line.onopen?.());
    return line;
  };
  return { opened, open };
}

const SPEECH_REQUEST: GeminiSpeechRequest = {
  text: "دي صفحة الموظفين.",
  language: "ar",
  model: GEMINI_SPEECH_MODELS[0],
  component: "chatgpt_connector_film_voice",
  purpose: "test",
};

async function charonReadsTheScript() {
  const kept = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-key";
  try {
    const pcm = [Buffer.alloc(24_000, 1), Buffer.alloc(24_000, 2)];
    const google = fakeLine((sent, line) => {
      if (sent.setup) return line.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });
      for (const chunk of pcm) {
        const part = { inlineData: { data: chunk.toString("base64"), mimeType: "audio/pcm;rate=24000" } };
        line.onmessage?.({ data: new TextEncoder().encode(JSON.stringify({ serverContent: { modelTurn: { parts: [part] } } })).buffer });
      }
      // The end of the sound. The first model's "turnComplete" follows only once the speech would have been
      // played, up to a minute later, so a reader that waits for it takes a long scene for a dead line.
      line.onmessage?.({ data: JSON.stringify({ serverContent: { generationComplete: true } }) });
    });
    const speech = await speakWithGemini(SPEECH_REQUEST, google.open);
    assert.equal(speech.seconds, 1, "48,000 bytes of 16-bit sound at 24,000 a second last one second");
    assert.equal(speech.audio.toString("latin1", 0, 4), "RIFF", "the sound comes back as a WAV file");
    assert.equal(speech.audio.readUInt32LE(24), 24_000);
    assert.deepEqual(speech.audio.subarray(44), Buffer.concat(pcm), "every piece of sound, in order");

    const [line] = google.opened;
    assert.doesNotMatch(line.url, /key/i, "the key is never in the address");
    assert.equal(line.headers["x-goog-api-key"], "test-key");
    const setup = line.sent[0].setup as { model: string; generationConfig: { speechConfig: unknown } };
    assert.equal(setup.model, `models/${GEMINI_SPEECH_MODELS[0]}`);
    assert.deepEqual(
      setup.generationConfig.speechConfig,
      { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Charon" } } },
      "the voice the owner picked",
    );
    assert.deepEqual(
      line.sent[1].clientContent,
      { turns: [{ role: "user", parts: [{ text: SPEECH_REQUEST.text }] }], turnComplete: true },
      "the message is the narration and nothing else, or the voice would read the extra words out",
    );

    // The check: the recording is played to a second line, whole, and its note of the words comes back.
    const ear = fakeLine((sent, l) => {
      if (sent.setup) return l.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });
      if (!(sent.realtimeInput as { activityEnd?: unknown }).activityEnd) return;
      for (const text of [" دي صفحه", " الموظفين. "]) l.onmessage?.({ data: JSON.stringify({ serverContent: { inputTranscription: { text } } }) });
      l.onmessage?.({ data: JSON.stringify({ serverContent: { generationComplete: true } }) });
    });
    const sound = Buffer.from(Array.from({ length: 70_000 }, (_, index) => index % 251));
    const { component, model, purpose } = SPEECH_REQUEST;
    const heard = await listenWithGemini({ component, model, purpose, names: ["Monthly Closing"], audio: wavFromPcm16(sound, 24_000) }, ear.open);
    assert.equal(heard, "دي صفحه الموظفين.");
    const [first, start, ...played] = ear.opened[0].sent as Record<string, Record<string, unknown>>[];
    assert.deepEqual(first.setup.inputAudioTranscription, { adaptationPhrases: ["Monthly Closing"] }, "the listener is told the script's English names");
    assert.ok(start.realtimeInput.activityStart);
    const pieces = played.slice(0, -1).map((sent) => sent.realtimeInput.audio as { data: string; mimeType: string });
    assert.ok(pieces.every((piece) => piece.mimeType === "audio/pcm;rate=24000"));
    assert.deepEqual(Buffer.concat(pieces.map((piece) => Buffer.from(piece.data, "base64"))), sound, "the whole recording is played, without its file header");

    // A line that closes before the voice finished is a failure, never a half-read scene.
    const cut = fakeLine((sent, l) => (sent.setup ? l.onmessage?.({ data: '{"setupComplete":{}}' }) : l.onclose?.({ reason: "You exceeded your current quota" })));
    await assert.rejects(speakWithGemini(SPEECH_REQUEST, cut.open), (error) => error instanceof GeminiSpeechError && error.code === "rate_limited");
    delete process.env.GEMINI_API_KEY;
    await assert.rejects(speakWithGemini(SPEECH_REQUEST, google.open), (error) => error instanceof GeminiSpeechError && error.code === "not_configured");
  } finally {
    if (kept === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = kept;
  }
  assert.equal(geminiSpeechCodeForClose("API key not valid. Please pass a valid API key."), "auth_failed");
  assert.equal(geminiSpeechCodeForClose(""), "failed");
  assert.match(geminiSpeechInstruction("ar", "هادي"), /ممنوع نطق فصحى[\s\S]*هادي$/u, "Arabic is read as Egyptian, with the mood asked for");
}

function takesAreChecked() {
  const script = "Who is on leave, who has visits, and what needs an approval, all on one screen.";
  // The real slip of 15 Dec 2026: the last phrase said twice.
  assert.equal(narrationSlips(script, `${script} All on one screen.`).longestRun, 4, "a phrase said twice is seen");
  assert.equal(narrationSlips(script, "Who is on leave, all on one screen.").longestRun, 8, "a phrase left out is seen");
  assert.deepEqual(narrationSlips(script, script.toUpperCase().replace(/,/g, "")), { longestRun: 0, wrong: 0 }, "case and commas are not slips");
  assert.deepEqual(narrationSlips("مين في إجازة، وعنده رصيد؟", "مين في أجازه وعنده رصيد"), { longestRun: 0, wrong: 0 }, "the listener's Arabic spelling is not a slip");
  // What the listener really wrote for a take that said every word (15 Dec 2026).
  const closing = "وهنا الـ Monthly Closing. كل المبيعات بتتجمع هنا.";
  assert.ok(narrationSlips(closing, "كل المبيعات بتتجمع هنا").longestRun < 3, "an English name the listener left out is not a slip of the voice");
  assert.deepEqual(englishNamesIn(`${closing} افتح Customer 360 أو Monthly Closing.`), ["Monthly Closing", "Customer 360"]);
  assert.deepEqual(englishNamesIn("All on one screen."), [], "an English film has no names to point out");
  assert.deepEqual(narrationSlips("كلمة", ""), { longestRun: 1, wrong: 1 });
}

async function oneVoiceOrNone() {
  const scenes: FilmScene[] = [
    { kind: "title", heading: "A", narration: "one two three four five six" },
    { kind: "title", heading: "B", narration: "" },
    { kind: "title", heading: "C", narration: "seven eight nine ten eleven twelve" },
  ];
  const script = { language: "en" as const, scenes };
  type Call = { text: string; model: string };
  // A take is its own words, so `listen` can read back exactly what that take "said".
  function studio(said: (call: Call, take: number) => string | GeminiSpeechError) {
    const calls: Call[] = [];
    const waits: number[] = [];
    const tools: NarrationTools = {
      now: () => 0,
      wait: async (ms) => void waits.push(ms),
      speak: async ({ text, model }) => {
        const call = { text, model };
        calls.push(call);
        const answer = said(call, calls.filter((c) => c.text === text && c.model === model).length);
        if (answer instanceof GeminiSpeechError) throw answer;
        return { audio: Buffer.from(answer), seconds: 1 };
      },
      listen: async ({ audio }) => audio.toString(),
    };
    return { calls, tools, waits };
  }
  const words = (film: Awaited<ReturnType<typeof recordNarration>>) => film?.map((scene) => scene?.audio.toString() ?? null);
  const whole = [scenes[0].narration, null, scenes[2].narration];
  const ready: number[] = [];
  const onScene = async (count: number) => void ready.push(count);

  const clean = studio(({ text }) => text);
  assert.deepEqual(words(await recordNarration(script, onScene, clean.tools)), whole, "one recording a scene, none for a silent one");
  assert.equal(clean.calls.length, 2, "a clean take is used at once");
  assert.equal(ready.length, 2);

  const slipped = studio(({ text }, take) => (take === 1 ? `${text} ${text}` : text));
  assert.deepEqual(words(await recordNarration(script, onScene, slipped.tools)), whole, "a take that repeated itself is recorded again");
  assert.equal(slipped.calls.length, 4);

  const doubtful = studio(({ text }, take) => `${text}${" again".repeat(6 - take)}`);
  const kept = words(await recordNarration(script, onScene, doubtful.tools));
  assert.equal(kept?.[0], `${scenes[0].narration}${" again".repeat(3)}`, "three takes in doubt: the closest one is used, never silence");
  assert.equal(doubtful.calls.length, 2 * NARRATION_TAKES);

  // A checker that is down never costs the film its voice, and is not asked again.
  const unheard = studio(({ text }) => `${text} ${text}`);
  let asked = 0;
  unheard.tools.listen = async () => {
    asked += 1;
    throw new GeminiSpeechError("rate_limited", "busy");
  };
  const long = { language: "en" as const, scenes: Array.from({ length: 10 }, () => scenes[0]) };
  assert.equal((await recordNarration(long, onScene, unheard.tools))?.length, 10);
  assert.ok(asked <= 3, `the checker is left alone after it refuses (asked ${asked} times)`);

  // A dropped connection passes: the scene is recorded again after a wait, on the same model.
  const dropped = studio(({ text }, take) => (take === 1 && text === scenes[0].narration ? new GeminiSpeechError("failed", "offline") : text));
  assert.deepEqual(words(await recordNarration(script, onScene, dropped.tools)), whole);
  assert.deepEqual(dropped.waits, [5_000], "a take that failed waits before the next one");
  assert.ok(dropped.calls.every((call) => call.model === GEMINI_SPEECH_MODELS[0]), "one dropped line does not change the model");

  // The first model refuses at the last scene: the second records the WHOLE film, so the sound never changes inside it.
  const [first, second] = GEMINI_SPEECH_MODELS;
  const busy = studio(({ text, model }) =>
    model === first && text === scenes[2].narration ? new GeminiSpeechError("rate_limited", "busy") : `${text}`,
  );
  assert.deepEqual(words(await recordNarration(script, onScene, busy.tools)), whole);
  assert.equal(busy.calls.filter((call) => call.model === second).length, 2, "every scene again on the second model");
  assert.deepEqual(busy.waits, [5_000, 30_000], "a busy minute is given time to pass before the model is given up");

  const refused = studio(() => new GeminiSpeechError("auth_failed", "no"));
  assert.equal(await recordNarration(script, onScene, refused.tools), null);
  assert.equal(refused.waits.length, 0, "a refused key is not waited on");

  const gone = studio(({ text }) => (text === scenes[2].narration ? new GeminiSpeechError("failed", "down") : text));
  assert.equal(await recordNarration(script, onScene, gone.tools), null, "no voice for one scene is no voice for the film");
}

function noOtherVoice() {
  const shape = z.object(filmScriptShape);
  const parsed = shape.parse({ title: "T", voice: "marin", scenes: [titleScene(5)] });
  assert.equal("voice" in parsed, false, "ChatGPT cannot choose another voice for a film");
  const args = { listFile: "l", seconds: 3, outFile: "o", fade: false };
  assert.match(segmentArgs({ ...args, audioFile: "v.wav" }).join(" "), /loudnorm=I=-16/, "every scene's voice is brought to one loudness");
  assert.doesNotMatch(segmentArgs({ ...args, audioFile: null }).join(" "), /loudnorm/, "silence is left as it is");
  assert.match(segmentArgs({ ...args, audioFile: null, seconds: 4, fade: true }).join(" "), /fade=t=in:st=0:d=0\.35,fade=t=out:st=3\.650:d=0\.35,format/, "a title card fades in and out");
  assert.doesNotMatch(segmentArgs({ ...args, audioFile: null }).join(" "), /fade=/, "a page cuts straight in");
  const source = readFileSync(path.join(process.cwd(), "src/lib/chatgpt-connector/films/render.ts"), "utf8");
  assert.match(source, /scene\.kind === "page" && !scene\.still \? 1_800 : Number\.POSITIVE_INFINITY/, "a still scene is never scrolled");
  const held = checkFilmScript({ title: "T", scenes: [{ kind: "page", heading: "H", narration: "", path: "/employees", still: true }] }, (p) => ({ ok: true, path: p }));
  assert.ok(held.ok && held.script.scenes[0].still === true, "and the choice reaches the renderer");
}

export async function runChatgptConnectorFilmsTests() {
  scriptCheck();
  captions();
  masker();
  maskListHoldsShortNames();
  picturesAreBlurred();
  await pagesAreReady();
  ffmpegHelpers();
  workerPlace();
  signedAddressThreshold();
  noOtherVoice();
  takesAreChecked();
  await charonReadsTheScript();
  await oneVoiceOrNone();
}
