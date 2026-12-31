import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";

import { loginLockoutMinutes, loginThrottleMaxFailures } from "../src/lib/auth/login-throttle-policy.ts";
import { passwordResetCodeExpiryMs, passwordResetCodeLength, passwordResetCodeMaxAttempts } from "../src/lib/auth/password-reset-code.ts";
import { passwordWeakness } from "../src/lib/auth/password-strength.ts";
import { OWN_GUIDES } from "../src/lib/fino/own-guides.ts";
import { TURBIFY_IMAP, TURBIFY_SMTP } from "../src/lib/personal-mailbox/rules.ts";
import { PHOENIX_CRM_PORTAL_BASE, phoenixCrmModuleForSlug } from "../src/lib/phoenix-crm/modules.ts";
import { SHARED_PLACE_TITLE } from "../src/lib/phoenix-crm/shared-place-cap.ts";
import {
  SUPPORT_GUIDES,
  SUPPORT_GUIDE_BODY_MAX,
  SUPPORT_GUIDE_KEY_PATTERN,
  SUPPORT_GUIDE_TITLE_MAX,
  findSupportGuide,
  liveSupportGuides,
  renderSupportGuide,
  supportGuideEditProblems,
  supportGuideFingerprint,
  supportGuideState,
  type SupportGuide,
  type SupportGuideApproval,
  type SupportGuideApprovals,
} from "../src/lib/support-bot/guides.ts";
import { decodeSupportTap, encodeSupportTap } from "../src/lib/support-bot/rules.ts";
import { SUPPORT_SELF_SERVICE_PATHS } from "../src/lib/support-bot/self-service.ts";
import { TELEGRAM_CALLBACK_DATA_LIMIT, TELEGRAM_TEXT_LIMIT } from "../src/lib/support-bot/telegram-api.ts";
import { SUPPORT_PAGE_QUESTIONS_MAX_CHARS, supportUnderstandingPrompt } from "../src/lib/support-bot/understanding.ts";
import { SUPPORT_ARABIC_METRES, SUPPORT_CHECKED_ARABIC, SUPPORT_CHECKED_ENGLISH, isSupportWordingKey, supportWordingDefault } from "../src/lib/support-bot/wording.ts";
import { stripComments } from "./support/comment-strip.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — the guide pages (src/lib/support-bot/guides.ts and the area files beside it).
//
// A guide page is one fixed text, in English and in Arabic, written from a screen's own code. The header
// of guides.ts makes two promises, and this is the file both of them name:
//   🔒 a page reaches nobody until the owner approved that exact text;
//   🔒 a screen change must not leave its page behind.
//
// Pinned here. It reads repository files and calls pure functions, and nothing else:
//   A. 🔴 Every on-screen name a page quotes is still printed by one of the files the page was written
//      from. Renaming a button turns this test red and names the page and the label, so the page is
//      rewritten in the pull request that renamed the button — and then waits for his approval again.
//   B. A page's key is what its button carries, and it comes back from Telegram as itself.
//   C. Both languages are there, inside the ceilings, with the one blank the bot can fill; the address a
//      page gives is one the app really serves.
//   D. 🔴 What a page never says: nothing that lets a rep feel checked (golden rule #1), no currency and
//      no amount of money, and never a request to send a password or a code in the chat.
//   E. 🔴 Waiting, approved, changed: a page nobody approved, or changed since, is sent to nobody.
//   F. The owner's own edit of a page is sent only while it still passes its checks, and only in the
//      language he edited.
//   G. The two sign-in texts in wording.ts quote the reset page's button by the label it really has.
//
// Every person, HR ID and address below is made up.
// ─────────────────────────────────────────────────────────────────────────────

const LANGUAGES = ["en", "ar"] as const;
type Language = (typeof LANGUAGES)[number];
const LANGUAGE_NAME: Readonly<Record<Language, string>> = { ar: "Arabic", en: "English" };

const NO_APPROVALS: SupportGuideApprovals = new Map();
const ARABIC = /[؀-ۿ]/;
const BRACES = /[{}]/;
/** A made-up address for Phoenix. The real one is put in front of a page's `path` by the desk. */
const PHOENIX = "https://phoenix.example.test";

const named = (guide: Pick<SupportGuide, "key">): string => `the guide page "${guide.key}"`;
const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];
const pageText = (guide: SupportGuide, language: Language): string => `${guide.title[language]}\n${guide.body[language]}`;

// ── Reading a screen ─────────────────────────────────────────────────────────

const screenCode = new Map<string, string>();

/** A repository file with its comments blanked: a label that survives only in a comment is not printed. */
function codeOf(file: string): string {
  let code = screenCode.get(file);
  if (code === undefined) {
    code = stripComments(readFileSync(file, "utf8"));
    screenCode.set(file, code);
  }
  return code;
}

const isFile = (file: string): boolean => existsSync(file) && statSync(file).isFile();

/** How a page names a file: from the repository root, under src/ or app/, a .ts or .tsx file. */
const SCREEN_FILE = /^(?:src|app)\/[A-Za-z0-9_./()[\]-]+\.tsx?$/;

const escapeForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A label as a pattern: any white space where it has a space (JSX wraps its lines), and "&" as JSX writes it. */
function labelAsPattern(label: string): string {
  return label.split(" ").map(escapeForPattern).join(String.raw`\s+`).split("&").join("(?:&amp;|&)");
}

const QUOTE = "[\"'`]";
const WHITE_SPACE = String.raw`\s*`;
/** What may stand between a label and the value printed after it: "Visit saved · 14:35", "Select all (3)". */
const BEFORE_A_VALUE = String.raw`\s*(?:[·:(—–-]\s*)?`;
const END_OF_A_STRING = "(?:\\1|\\$\\{)";
const START_OF_SCREEN_TEXT = "(?<!=)[>}]";
const END_OF_SCREEN_TEXT = "[<{]";

/**
 * Does this code print `label` on the screen? The label has to be the WHOLE of what is printed there, or
 * its beginning with a value after it:
 *   - a whole string — "Label", 'Label', `Label` — which covers a constant, a prop and a list of options;
 *   - a string that starts with it and goes on with a value — `Label · ${time}`;
 *   - a whole piece of screen text between two tags — >Label< — or one that goes on with a value —
 *     >Label ({count})<.
 * The same words inside a longer sentence ("Open the location on the map" for “Open”) do not count, and
 * neither does a name in the code (`type Day`, `<Search />`): those survive a renamed button, which is the
 * one thing this must not do. It errs toward "not printed": a label a screen builds from two halves fails
 * here, and the fix is to name the file that holds the whole label, or to write it whole.
 */
function printsLabel(code: string, label: string): boolean {
  const words = labelAsPattern(label);
  const asAString = new RegExp("(" + QUOTE + ")" + words + BEFORE_A_VALUE + END_OF_A_STRING);
  const asScreenText = new RegExp(START_OF_SCREEN_TEXT + WHITE_SPACE + words + BEFORE_A_VALUE + END_OF_SCREEN_TEXT);
  return asAString.test(code) || asScreenText.test(code);
}

/** The on-screen names a text quotes: “…” as the English pages write them, «…» as the Arabic ones do. */
function quotedNames(text: string): string[] {
  return [...text.matchAll(/“([^“”]*)”|«([^«»]*)»/g)].map((match) => match[1] ?? match[2] ?? "");
}

const count = (text: string, mark: string): number => text.split(mark).length - 1;

/** Fino's own guides are written in the same shape, so a renamed button leaves none of them behind either. */
const QUOTING = [...SUPPORT_GUIDES, ...OWN_GUIDES];
/** The one label a screen builds from a constant: read as the code writes it, with the constant's own words. */
const BUILT_LABEL = { code: "`In a ${SHARED_PLACE_TITLE.toLowerCase()}`", label: `In a ${SHARED_PLACE_TITLE.toLowerCase()}` };
const isPrinted = (file: string, label: string): boolean => printsLabel(codeOf(file), label) || (label === BUILT_LABEL.label && codeOf(file).includes(BUILT_LABEL.code));

function testEveryQuotedNameIsStillOnItsScreen() {
  // The reading itself, on made-up lines: what counts as printed, and what must not.
  const printed = (source: string, label: string): boolean => printsLabel(stripComments(source), label);
  assert.equal(printed('<button type="submit">Email me a code</button>', "Email me a code"), true, "a button's own words are printed");
  assert.equal(printed('{isSubmitting ? "Sending" : "Email me a code"}', "Email me a code"), true, "a string the screen chooses between is printed");
  assert.equal(printed('<CrmField hint="Required" label="Vacation type">', "Vacation type"), true, "a label handed to a field is printed");
  assert.equal(printed("<button>\n        Save the customer\n      </button>", "Save the customer"), true, "a button written over three lines is printed");
  assert.equal(printed("<a>Documents &amp; timeline</a>", "Documents & timeline"), true, "an ampersand is read as JSX writes it");
  assert.equal(printed("<CrmNote title={`Visit saved · $" + "{clock}`} />", "Visit saved"), true, "a label with a time after it is printed");
  assert.equal(printed('<label><input type="checkbox" /> Select all ({cards.length})</label>', "Select all"), true, "a label with a count after it is printed");
  assert.equal(printed("<p>Sent back for editing{comment}</p>", "Sent back for editing"), true, "a label with a note after it is printed");
  assert.equal(printed('// The button reads Email me a code\nconst label = "Send the code";', "Email me a code"), false, "a label that survives only in a comment is not printed");
  assert.equal(printed("{/* <button>Email me a code</button> */}\n<button>Send the code</button>", "Email me a code"), false, "nor one in a piece of the screen that was commented out");
  assert.equal(printed("<button>Email me the code</button>", "Email me a code"), false, "a renamed button no longer prints the old label");
  assert.equal(printed("<p>Open the location on the map</p>", "Open"), false, "the same word inside a longer sentence is not the button");
  assert.equal(printed('const hint = "Sign in to Phoenix first";', "Sign in"), false, "nor inside a longer string");
  assert.equal(printed('import type { Day } from "./plan";\nconst days: Day[] = [];\nexport const first = <Search />;', "Day"), false, "a name in the code is not a word on the screen");
  assert.equal(printed('import type { Day } from "./plan";\nconst days: Day[] = [];\nexport const first = <Search />;', "Search"), false, "and neither is an icon's name");

  assert.ok(SUPPORT_GUIDES.length > 0, "there are guide pages to check");

  // First the list: `labels` is exactly the on-screen names the page quotes, in both languages. A name
  // quoted in the text and missing from the list would be a name nothing checks against the screen.
  const listProblems: string[] = [];
  for (const guide of QUOTING) {
    assert.ok(guide.labels.length > 0, `${named(guide)} lists the on-screen names it quotes`);
    assert.equal(new Set(guide.labels).size, guide.labels.length, `${named(guide)} lists each on-screen name once`);
    for (const label of guide.labels) {
      assert.ok(label.length > 0 && label === label.trim() && !/\s{2,}|\n/.test(label), `${named(guide)}: “${label}” is one name on one line, with no stray spaces`);
    }
    for (const language of LANGUAGES) {
      const body = guide.body[language];
      const quoted = quotedNames(body);
      assert.ok(
        count(body, "“") === count(body, "”") && count(body, "«") === count(body, "»") && quoted.length === count(body, "“") + count(body, "«"),
        `${named(guide)} (${LANGUAGE_NAME[language]}): every quotation mark that opens is closed, or a name falls out of this check`,
      );
      assert.ok(!body.includes('"'), `${named(guide)} (${LANGUAGE_NAME[language]}): an on-screen name is quoted in “curly quotes” (« » in Arabic), never in straight ones — this check cannot see those`);
      for (const name of unique(quoted)) {
        if (!guide.labels.includes(name)) listProblems.push(`${named(guide)} quotes “${name}” in its ${LANGUAGE_NAME[language]} text, and that name is not in its labels`);
      }
      for (const label of guide.labels) {
        if (!quoted.includes(label)) listProblems.push(`${named(guide)} lists “${label}” in its labels, and its ${LANGUAGE_NAME[language]} text never quotes it`);
      }
    }
  }
  assert.deepEqual(
    listProblems,
    [],
    `🔴 a guide page's labels must be exactly the on-screen names its text quotes, in English and in Arabic — a quoted name outside the list is a name nobody checks against the screen:\n${listProblems.join("\n")}`,
  );

  // Then the screen: every one of those names is still printed by a file the page was written from.
  const screenProblems: string[] = [];
  for (const guide of QUOTING) {
    assert.ok(guide.screens.length > 0, `${named(guide)} names the files it was written from`);
    assert.equal(new Set(guide.screens).size, guide.screens.length, `${named(guide)} names each file once`);
    for (const file of guide.screens) {
      assert.ok(SCREEN_FILE.test(file) && !file.includes(".."), `${named(guide)}: "${file}" is a .ts or .tsx file under src/ or app/, written from the repository root`);
      if (!isFile(file)) screenProblems.push(`${named(guide)} was written from ${file}, and that file is not there any more`);
    }
    const screens = guide.screens.filter(isFile);
    for (const label of guide.labels) {
      if (!screens.some((file) => isPrinted(file, label))) {
        screenProblems.push(`${named(guide)} quotes “${label}”, and none of its screens prints that any more (${guide.screens.join(", ")})`);
      }
    }
  }
  assert.deepEqual(
    screenProblems,
    [],
    `🔴 HEADLINE A: a screen changed and left its guide page behind. Rewrite the page in this pull request — its labels, its English and its Arabic — and it then waits for the owner's approval again:\n${screenProblems.join("\n")}`,
  );
}

// ── Keys and buttons ─────────────────────────────────────────────────────────

function testKeysAndTheButtonsThatCarryThem() {
  const keys = SUPPORT_GUIDES.map((guide) => guide.key);
  assert.deepEqual(keys.filter((key, index) => keys.indexOf(key) !== index), [], "every guide page has a key of its own — two pages with one key would be one button");

  for (const guide of SUPPORT_GUIDES) {
    assert.match(guide.key, SUPPORT_GUIDE_KEY_PATTERN, `${named(guide)}: a key is lower-case letters, digits and underscores, starting with a letter`);
    const tap = { key: guide.key, kind: "guide" } as const;
    const data = encodeSupportTap(tap);
    assert.equal(data, `g:${guide.key}`, `${named(guide)}: its button carries g: and the key`);
    assert.ok(Buffer.byteLength(data, "utf8") <= TELEGRAM_CALLBACK_DATA_LIMIT, `${named(guide)}: "${data}" fits Telegram's ${TELEGRAM_CALLBACK_DATA_LIMIT} bytes`);
    assert.deepEqual(decodeSupportTap(data), tap, `🔴 HEADLINE B: ${named(guide)} comes back from its own button as itself`);
    assert.equal(findSupportGuide(guide.key), guide, `${named(guide)} is found by its key`);
    // A page that was sent is recorded on the message as guide_<key>. A fixed text of the bot with that very
    // name (guide_google_place is one) would make the two indistinguishable in the chat's record.
    assert.ok(!isSupportWordingKey(`guide_${guide.key}`), `${named(guide)}: guide_${guide.key} is already the name of one of the bot's fixed texts — give the page another key`);
    if (guide.alsoSee !== undefined) {
      assert.ok(findSupportGuide(guide.alsoSee), `${named(guide)}: its alsoSee "${guide.alsoSee}" is a page that exists — a button to nowhere is never offered`);
      assert.notEqual(guide.alsoSee, guide.key, `${named(guide)}: its alsoSee is another page, not itself`);
    }
  }
  // The owner, 8 Dec 2026, on "where are my sales this month": "MONTHLY CLOSING & SALES VS TARGET".
  assert.equal(findSupportGuide("sales_vs_target")?.alsoSee, "monthly_closing", "Sales vs Target offers the Monthly Closing under it");
  assert.equal(findSupportGuide("monthly_closing")?.alsoSee, "sales_vs_target", "and the Monthly Closing offers Sales vs Target");

  // The edges of the pattern: the longest key it allows still fits a button and still comes back.
  const longest = `a${"b".repeat(30)}`;
  assert.match(longest, SUPPORT_GUIDE_KEY_PATTERN);
  assert.ok(Buffer.byteLength(`g:${longest}`, "utf8") <= TELEGRAM_CALLBACK_DATA_LIMIT, "the longest key the pattern allows fits a button");
  assert.deepEqual(decodeSupportTap(encodeSupportTap({ key: longest, kind: "guide" })), { key: longest, kind: "guide" }, "and still comes back from one");
  for (const refused of ["", "a", `${longest}b`, "Sign_in", "1st_page", "sign-in", "sign in", "sign_in ", "صفحة"]) {
    assert.doesNotMatch(refused, SUPPORT_GUIDE_KEY_PATTERN, `"${refused}" is not a key a page may have`);
  }
  for (const nothing of [null, undefined, "", "page_long_gone"]) {
    assert.equal(findSupportGuide(nothing), null, `no page is found for ${JSON.stringify(nothing)}`);
  }
}

// ── The texts ────────────────────────────────────────────────────────────────

/** How a page writes an address: a path inside Phoenix — no site name, no question mark, no slash at the end. */
const ADDRESS = /^(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/;
/** A folder Next.js leaves out of the address: (admin). Not (.) or (..), which are something else. */
const ROUTE_GROUP = /^\([^.()][^()]*\)$/;
/** A folder that answers any one word of an address: [module]. Not [...rest]. */
const DYNAMIC_FOLDER = /^\[[^.[\]]+\]$/;

type ServingPage = { dynamic: { file: string; value: string }[]; file: string };

/** Every page.tsx under app/ that answers this address, and the words a [dynamic] folder stood in for. */
function pagesServing(address: string): ServingPage[] {
  const found: ServingPage[] = [];
  const visit = (directory: string, rest: string[], dynamic: ServingPage["dynamic"]): void => {
    const file = `${directory}/page.tsx`;
    if (rest.length === 0 && isFile(file)) found.push({ dynamic, file });
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const next = `${directory}/${entry.name}`;
      if (ROUTE_GROUP.test(entry.name)) visit(next, rest, dynamic);
      else if (rest.length > 0 && entry.name === rest[0]) visit(next, rest.slice(1), dynamic);
      else if (rest.length > 0 && DYNAMIC_FOLDER.test(entry.name)) visit(next, rest.slice(1), [...dynamic, { file: `${next}/page.tsx`, value: rest[0]! }]);
    }
  };
  visit("app", address.split("/").filter(Boolean), []);
  return found;
}

/**
 * A [dynamic] folder answers ANY word, so finding its page.tsx proves nothing about the word. Each such
 * page a guide points into is listed here with the rule its own code uses to tell a real word from a 404.
 */
const PHOENIX_CRM_MODULE_PAGE = `app${PHOENIX_CRM_PORTAL_BASE}/[module]/page.tsx`;
const DYNAMIC_PAGE_RULES: Readonly<Record<string, (value: string) => boolean>> = {
  [PHOENIX_CRM_MODULE_PAGE]: (slug) => phoenixCrmModuleForSlug(slug) !== null,
};

/** What is wrong with an address a text gives, in plain words; null when the app really serves it. */
function addressProblem(address: string): string | null {
  if (!ADDRESS.test(address)) return "is not a plain address inside Phoenix (a path, with no site name, no question mark and no slash at the end)";
  const pages = pagesServing(address);
  if (pages.length === 0) return "is not served by the app: no page.tsx under app/ answers it";
  if (pages.some((page) => page.dynamic.length === 0)) return null;
  for (const page of pages) {
    const [only] = page.dynamic;
    const accepts = only && page.dynamic.length === 1 && only.file === page.file ? DYNAMIC_PAGE_RULES[page.file] : undefined;
    if (accepts && only && accepts(only.value)) return null;
  }
  const known = pages.some((page) => DYNAMIC_PAGE_RULES[page.file] !== undefined);
  return known
    ? `ends in a word its page answers with "not found" (${pages.map((page) => page.file).join(", ")})`
    : `is answered only by a page that takes any word (${pages.map((page) => page.file).join(", ")}) — teach DYNAMIC_PAGE_RULES in this test how that page tells a real word from a 404`;
}

function testTheTextsOfEveryPage() {
  // The address check itself, so that it cannot pass everything.
  assert.equal(addressProblem("/login"), null, "the sign-in page is served");
  assert.notEqual(addressProblem("/no-such-page-anywhere"), null, "an address no page answers is refused");
  assert.notEqual(addressProblem(`${PHOENIX_CRM_PORTAL_BASE}/no-such-module`), null, "a word a [dynamic] folder would swallow is asked of the page's own rule");
  for (const shape of ["login", "/login/", "/login?next=1", `${PHOENIX}/login`, "/Login", ""]) {
    assert.notEqual(addressProblem(shape), null, `"${shape}" is not how a page writes an address`);
  }
  const modulePage = codeOf(PHOENIX_CRM_MODULE_PAGE);
  assert.ok(
    modulePage.includes("phoenixCrmModuleForSlug(slug)") && modulePage.includes("notFound()"),
    "the Phoenix CRM module page still decides a real module from a 404 by phoenixCrmModuleForSlug — the rule this test asks about an address under it",
  );
  assert.ok(
    SUPPORT_GUIDE_TITLE_MAX + 2 + SUPPORT_GUIDE_BODY_MAX + 300 <= TELEGRAM_TEXT_LIMIT,
    "the two ceilings leave room for a long address: a page is one Telegram message, even when his own edit is as long as a page may be",
  );

  // The window the loop below measures is the one the label step is really shown, never a second number.
  const shown = JSON.parse(supportUnderstandingPrompt("x", null, [{ questions: "q".repeat(SUPPORT_PAGE_QUESTIONS_MAX_CHARS + 50), ref: { key: "sign_in", kind: "guide" } }])) as { pages: Array<{ answers: string }> };
  assert.equal(shown.pages[0]!.answers.length, SUPPORT_PAGE_QUESTIONS_MAX_CHARS, "the label step is shown exactly the first SUPPORT_PAGE_QUESTIONS_MAX_CHARS of a page's questions line");

  for (const guide of SUPPORT_GUIDES) {
    assert.ok(guide.audience.trim().length > 0 && guide.audience === guide.audience.trim() && !guide.audience.includes("\n"), `${named(guide)} says who it is for, in one line`);
    assert.ok(
      guide.questions.trim().length > 0 && guide.questions === guide.questions.trim() && !/[\r\n]/.test(guide.questions),
      `${named(guide)}: the questions it answers are one line that is not empty`,
    );
    assert.ok(!ARABIC.test(guide.questions), `${named(guide)}: the questions line is in English — it is what the label step reads`);
    // The label step is shown only the first SUPPORT_PAGE_QUESTIONS_MAX_CHARS of the line (understanding.ts),
    // so a question written past it is never read: tuning a line by adding words must stay inside the window.
    assert.ok(
      guide.questions.length <= SUPPORT_PAGE_QUESTIONS_MAX_CHARS,
      `${named(guide)}: its questions line is ${guide.questions.length} characters, and the label step reads only the first ${SUPPORT_PAGE_QUESTIONS_MAX_CHARS} — the words past that are never seen`,
    );

    if (guide.path !== null) {
      const problem = addressProblem(guide.path);
      assert.equal(problem, null, `${named(guide)} sends people to ${guide.path}, which ${problem}`);
    }

    for (const language of LANGUAGES) {
      const where = `${named(guide)} (${LANGUAGE_NAME[language]})`;
      const title = guide.title[language];
      const body = guide.body[language];

      assert.ok(title.trim().length > 0 && title === title.trim(), `${where} has a title`);
      assert.ok(!/[\r\n]/.test(title), `${where}: a title is one line — it is also a button`);
      assert.ok(title.length <= SUPPORT_GUIDE_TITLE_MAX, `${where}: a title is at most ${SUPPORT_GUIDE_TITLE_MAX} characters (${title.length})`);
      assert.ok(!BRACES.test(title), `${where}: a title carries no blank`);
      assert.ok(body.trim().length > 0, `${where} has a text`);
      assert.ok(body.length <= SUPPORT_GUIDE_BODY_MAX, `${where}: a page is at most ${SUPPORT_GUIDE_BODY_MAX} characters (${body.length})`);
      for (const text of [title, body]) {
        assert.ok(!text.includes("…") && !text.includes("..."), `${where}: never an ellipsis`);
      }

      // The one blank: {link}, at most once, and only on a page that has an address to put there.
      const blanks = body.match(/\{[^{}]*\}/g) ?? [];
      assert.deepEqual(blanks.filter((blank) => blank !== "{link}"), [], `${where}: {link} is the only blank the bot can fill on a guide page`);
      assert.ok(blanks.length <= 1, `${where}: {link} is written once at most (${blanks.length})`);
      assert.ok(!BRACES.test(body.split("{link}").join("")), `${where}: no stray brace — it would be sent as it is`);
      if (guide.path === null) assert.equal(blanks.length, 0, `${where}: a page with no address has no {link} to fill`);

      // What is really sent.
      const link = guide.path === null ? null : `${PHOENIX}${guide.path}`;
      const sent = renderSupportGuide(guide, language, NO_APPROVALS, link);
      assert.ok(sent.startsWith(`${title}\n\n`), `${where}: the page opens with its own title`);
      assert.ok(sent.length <= TELEGRAM_TEXT_LIMIT, `${where}: fits one Telegram message (${sent.length})`);
      assert.ok(!BRACES.test(sent), `${where}: nothing is sent as {braces}`);
      if (link !== null) assert.equal(count(sent, link), blanks.length, `${where}: the address is put where {link} was, and nowhere else`);
      assert.ok(!BRACES.test(renderSupportGuide(guide, language, NO_APPROVALS, null)), `🔴 HEADLINE C: ${where}: with no address to give, the blank is left empty — never sent as braces`);
      assert.deepEqual(supportGuideEditProblems(guide, language, body), [], `${where}: the page as written passes the checks his own edit of it must pass`);
    }

    assert.ok(ARABIC.test(guide.title.ar) && ARABIC.test(guide.body.ar), `🔴 HEADLINE C: ${named(guide)} is really in Arabic`);
    assert.ok(!ARABIC.test(pageText(guide, "en")), `${named(guide)}: the English is in English`);
    assert.equal(guide.body.en.includes("{link}"), guide.body.ar.includes("{link}"), `🔴 HEADLINE C: ${named(guide)} carries its address in both languages or in neither`);
  }
}

// ── What a page never says ───────────────────────────────────────────────────

// The expressions every text of the bot is held to (golden rule #1: the rep's app never lets a rep feel
// checked). They live in wording.ts since Phase 3, where an edit the owner types is held to them too.
const CHECKED_ENGLISH = SUPPORT_CHECKED_ENGLISH;
const CHECKED_ARABIC = SUPPORT_CHECKED_ARABIC;
const ARABIC_METRES = SUPPORT_ARABIC_METRES;

// No figure of anybody's pay. A guide page says how to do a thing; it never needs a currency or an amount.
// The shapes are the ones src/lib/support-bot/self-service-live.ts holds a request line to.
const CURRENCY = /\b(?:EGP|USD|EUR|GBP|SAR|AED|pounds?)\b|[$€£]|ج\.\s?م|جنيه/i;
/** "LE", "L.E" and "L.E." in capitals only: in lower case it is an ordinary syllable. */
const CURRENCY_LETTERS = /\bL\.?E\b/;
/** 1,250 and ١٢٬٥٠٠: a number grouped in thousands is an amount. A step number and "15 minutes" are not. */
const AMOUNT = /[0-9٠-٩]{1,3}(?:[,٬][0-9٠-٩]{3})+/;

/**
 * The one place a real page carries a currency word: the NAME OF A BOX.
 *
 * The page "expense_submit" quotes the field “Invoice amount (EGP)” exactly as the medical rep's expense
 * form prints it (src/components/employee-portal/medical-rep-expenses.tsx), in its English and its Arabic
 * text. That is the name of a box the rep types his own claim into, not a figure of anybody's pay, and a
 * page that named the box differently would send him looking for something the screen does not show. So
 * this ONE label on this ONE page is taken out before the currency rule is read; every other word of that
 * page, and every other page, is still held to it. A label that is no longer on the page fails below, so
 * this cannot outlive its reason. It is named to the owner in docs/phoenix-support.md.
 */
const CURRENCY_IN_A_FIELD_NAME: Readonly<Record<string, string>> = { expense_submit: "Invoice amount (EGP)" };

// The bot never asks for a secret in the chat. The rule the other texts obey, with "code" added: a guide
// page is where the six-digit code is explained, and the code must be typed on Phoenix's page only.
const NAMES_A_SECRET = /\b(password|passcode|pin code|national id|id number|otp|code)\b/i;
const NAMES_A_SECRET_ARABIC = /كلمة\s+(?:ال)?(?:مرور|سر)|رمز|كود|(?:ال)?رقم\s+(?:ال)?سري/;
const ASKS_FOR_IT_HERE = /\b(send|tell|give|write|type)\b[^.]*\b(here|me|chat)\b/i;
const ASKS_FOR_IT_HERE_ARABIC = /(?:[أإا]رسل|[إا]بعث|[أا]كتب|[أا]عط|قل)[^.]*(?:هنا|المحادثة|الشات)/;
const SAYS_NEVER_HERE = /\bnever\b[^.]*\b(send|share|tell|give|write|type)\b[^.]*\b(chat|here)\b/i;
const SAYS_NEVER_HERE_ARABIC = /لا\s+ت(?:رسل|كتب|عط|شارك|بعث)\S*\s+أبد\S*[^.]*(?:المحادثة|هنا|الشات)/;

/** A line without the screen's own names: “Email me a code” is a button, not the page asking for anything. */
const withoutQuotedNames = (line: string): string => line.replace(/“[^“”]*”|«[^«»]*»/g, " ");

function testWhatAPageNeverSays() {
  // The rules themselves, on made-up lines, so that a rule that cannot fire is seen here and not in production.
  assert.ok(CHECKED_ENGLISH.test("Stand within 50 metres of the clinic.") && CHECKED_ARABIC.test("المسافة بينك وبين العيادة"), "the checked-words rule fires on a line that names a distance");
  assert.ok(ARABIC_METRES.test("على بعد ١٠٠ متر من العيادة") && ARABIC_METRES.test("بالمتر") && !ARABIC_METRES.test("محطة المترو") && !ARABIC_METRES.test("مترجم"), "a metre is caught in Arabic as a whole word");
  assert.ok(CURRENCY.test("It is 500 EGP a night.") && CURRENCY.test("٥٠٠ جنيه") && CURRENCY_LETTERS.test("300 LE") && !CURRENCY_LETTERS.test("the file"), "a currency is caught in every spelling the app prints one");
  assert.ok(AMOUNT.test("Basic 12,500") && AMOUNT.test("١٢٬٥٠٠") && !AMOUNT.test("Valid for 15 minutes; after 10 wrong passwords, 30 minutes."), "an amount is caught; a count of minutes is not");
  assert.ok(ASKS_FOR_IT_HERE.test("Send your password here.") && ASKS_FOR_IT_HERE_ARABIC.test("أرسل كلمة المرور هنا"), "a line that asks for a secret in the chat is caught");
  assert.ok(!ASKS_FOR_IT_HERE.test(withoutQuotedNames("Type your HR ID and press “Email me a code”.")), "a button's own name is not the page asking");

  const secretPages: string[] = [];
  for (const guide of SUPPORT_GUIDES) {
    const awaiting = CURRENCY_IN_A_FIELD_NAME[guide.key];
    if (awaiting !== undefined) {
      assert.ok(guide.labels.includes(awaiting), `${named(guide)} no longer quotes “${awaiting}”, so no box is named there any more — delete its entry from CURRENCY_IN_A_FIELD_NAME`);
    }

    for (const language of LANGUAGES) {
      const where = `${named(guide)} (${LANGUAGE_NAME[language]})`;
      const text = pageText(guide, language);
      const lines = text.split("\n");

      for (const line of lines) {
        // Both expressions over both texts: the Arabic page quotes the screen's English names too.
        for (const rule of [CHECKED_ENGLISH, CHECKED_ARABIC, ARABIC_METRES]) {
          assert.ok(!rule.test(line), `🔴 HEADLINE D: ${where} must not let a rep feel checked — found "${rule.exec(line)?.[0]}" in: ${line}`);
        }

        const money = awaiting === undefined ? line : line.split(awaiting).join(" ");
        const currency = CURRENCY.exec(money)?.[0] ?? CURRENCY_LETTERS.exec(money)?.[0];
        assert.equal(currency, undefined, `🔴 HEADLINE D: ${where} must carry no figure of anybody's pay — found the currency "${currency}" in: ${line}`);
        assert.ok(!AMOUNT.test(line), `🔴 HEADLINE D: ${where} must carry no figure of anybody's pay — found the amount "${AMOUNT.exec(line)?.[0]}" in: ${line}`);

        const said = withoutQuotedNames(line);
        const asksEnglish = NAMES_A_SECRET.test(said) && ASKS_FOR_IT_HERE.test(said) && !/\bnever\b/i.test(said);
        const asksArabic = NAMES_A_SECRET_ARABIC.test(said) && ASKS_FOR_IT_HERE_ARABIC.test(said) && !SAYS_NEVER_HERE_ARABIC.test(said);
        assert.ok(!asksEnglish && !asksArabic, `🔴 HEADLINE D: ${where} must never ask for a password or a code in the chat — "${line}"`);
      }

      // A page that names a secret at all must say, in that language, never to send one here.
      if (NAMES_A_SECRET.test(text) || NAMES_A_SECRET_ARABIC.test(text)) {
        secretPages.push(`${guide.key}/${language}`);
        const saysNever = language === "ar" ? SAYS_NEVER_HERE_ARABIC : SAYS_NEVER_HERE;
        assert.ok(lines.some((line) => saysNever.test(line)), `🔴 HEADLINE D: ${where} names a password or a code, so it must say never to send one in this chat`);
      }
    }
  }
  // A page names a secret in both languages or in neither: the warning is never in one language only.
  for (const guide of SUPPORT_GUIDES) {
    assert.equal(secretPages.includes(`${guide.key}/en`), secretPages.includes(`${guide.key}/ar`), `${named(guide)} names a password or a code in one language only`);
  }
}

// ── Approval ─────────────────────────────────────────────────────────────────

const approvalOf = (guide: SupportGuide, edits: Partial<SupportGuideApproval> = {}): SupportGuideApproval => ({
  bodyAr: null,
  bodyEn: null,
  fingerprint: supportGuideFingerprint(guide),
  ...edits,
});
const approvedFor = (...guides: SupportGuide[]): SupportGuideApprovals => new Map(guides.map((guide) => [guide.key, approvalOf(guide)]));

/** Every word an employee could read on a page, each changed by one character. */
const READ_BY_AN_EMPLOYEE: ReadonlyArray<readonly [string, (guide: SupportGuide) => SupportGuide]> = [
  ["its English title", (guide) => ({ ...guide, title: { ...guide.title, en: `${guide.title.en}!` } })],
  ["its Arabic title", (guide) => ({ ...guide, title: { ...guide.title, ar: `${guide.title.ar}!` } })],
  ["its English text", (guide) => ({ ...guide, body: { ...guide.body, en: `${guide.body.en}!` } })],
  ["its Arabic text", (guide) => ({ ...guide, body: { ...guide.body, ar: `${guide.body.ar}!` } })],
  ["one space at the end of its English text", (guide) => ({ ...guide, body: { ...guide.body, en: `${guide.body.en} ` } })],
  ["the address it sends people to", (guide) => ({ ...guide, path: `${guide.path ?? ""}/elsewhere` })],
];

/** The developer's proof, and what only the owner or the label step sees: none of it is the employee's text. */
const NOT_READ_BY_AN_EMPLOYEE: ReadonlyArray<readonly [string, (guide: SupportGuide) => SupportGuide]> = [
  ["the files it was written from", (guide) => ({ ...guide, screens: [...guide.screens, "src/components/test/another-screen.tsx"] })],
  ["its labels", (guide) => ({ ...guide, labels: [...guide.labels, "Another label"] })],
  ["the questions it answers", (guide) => ({ ...guide, questions: `${guide.questions} And one more question.` })],
  ["who it is for", (guide) => ({ ...guide, audience: "Test readers" })],
];

function testApproval() {
  const fingerprints = SUPPORT_GUIDES.map((guide) => supportGuideFingerprint(guide));
  assert.equal(new Set(fingerprints).size, SUPPORT_GUIDES.length, "no two pages share a digest");

  for (const guide of SUPPORT_GUIDES) {
    const digest = supportGuideFingerprint(guide);
    assert.match(digest, /^[0-9a-f]{64}$/, `${named(guide)}: the digest is a sha-256 in hex`);
    assert.equal(supportGuideFingerprint({ ...guide }), digest, "the same text always has the same digest");

    assert.equal(supportGuideState(guide, NO_APPROVALS), "waiting", `🔴 HEADLINE E: ${named(guide)} with no approval is waiting — never approved by default`);
    assert.equal(supportGuideState(guide, approvedFor(guide)), "approved", `${named(guide)} is approved when the digest he approved is the digest of today's text`);
    assert.equal(supportGuideState(guide, new Map([[guide.key, approvalOf(guide, { fingerprint: "0".repeat(64) })]])), "changed", `🔴 HEADLINE E: ${named(guide)} approved for another text reads as changed`);
    assert.equal(supportGuideState(guide, new Map([[guide.key, approvalOf(guide, { fingerprint: digest.toUpperCase() })]])), "changed", "an approval is for the exact digest, letter for letter");
    assert.equal(supportGuideState(guide, new Map([[guide.key, approvalOf(guide, { fingerprint: "" })]])), "changed", "an empty digest approves nothing");
    // His own edit is stored beside the digest and is no part of it.
    assert.equal(supportGuideState(guide, new Map([[guide.key, approvalOf(guide, { bodyAr: "نص تجريبي", bodyEn: "A test text." })]])), "approved");

    for (const [what, change] of READ_BY_AN_EMPLOYEE) {
      const changed = change(guide);
      assert.notEqual(supportGuideFingerprint(changed), digest, `🔴 HEADLINE E: changing ${what} changes the digest of ${named(guide)} — it asks for the owner's eyes again`);
      assert.equal(supportGuideState(changed, approvedFor(guide)), "changed", `${named(guide)} is no longer approved once ${what} changed`);
    }
    if (guide.path !== null) {
      assert.notEqual(supportGuideFingerprint({ ...guide, path: null }), digest, `taking the address away from ${named(guide)} changes its digest`);
    }
    const renamed = { ...guide, key: `${guide.key}_x` };
    assert.notEqual(supportGuideFingerprint(renamed), digest, `🔴 HEADLINE E: changing its key changes the digest of ${named(guide)}`);
    assert.equal(supportGuideState(renamed, approvedFor(guide)), "waiting", "an approval is filed under the key it was given for: a renamed page has none");
    assert.equal(supportGuideState(renamed, new Map([[renamed.key, approvalOf(guide)]])), "changed", "and an old approval carried over to the new key approves nothing");

    for (const [what, change] of NOT_READ_BY_AN_EMPLOYEE) {
      const changed = change(guide);
      assert.equal(supportGuideFingerprint(changed), digest, `changing ${what} leaves the digest of ${named(guide)} alone: an employee never reads it`);
      assert.equal(supportGuideState(changed, approvedFor(guide)), "approved", `${named(guide)} stays approved when only ${what} changed`);
    }
  }

  // The same letters cut differently between two fields are a different page.
  const first = SUPPORT_GUIDES[0]!;
  assert.notEqual(
    supportGuideFingerprint({ ...first, title: { ar: "ب ج", en: "A" } }),
    supportGuideFingerprint({ ...first, title: { ar: " ج", en: "Aب" } }),
    "a word moved from one field into the next changes the digest",
  );

  // ── What may be sent today ──
  assert.deepEqual(liveSupportGuides(NO_APPROVALS), [], "🔴 HEADLINE E: with nothing approved, no page is sent to anybody");
  assert.deepEqual(liveSupportGuides(approvedFor(...SUPPORT_GUIDES)), [...SUPPORT_GUIDES], "every page he approved as it reads today is live, in the pages' own order");
  const stale = new Map(SUPPORT_GUIDES.map((guide) => [guide.key, approvalOf({ ...guide, body: { ...guide.body, en: `${guide.body.en} An earlier wording.` } })]));
  assert.deepEqual(liveSupportGuides(stale), [], "🔴 HEADLINE E: a page changed since he approved it is sent to nobody");
  for (const guide of SUPPORT_GUIDES) {
    assert.deepEqual(liveSupportGuides(approvedFor(guide)), [guide], `approving ${named(guide)} makes that page live and no other`);
    const others = SUPPORT_GUIDES.filter((other) => other !== guide);
    const allButThis = new Map([...approvedFor(...others), [guide.key, approvalOf(guide, { fingerprint: "0".repeat(64) })]]);
    assert.deepEqual(liveSupportGuides(allButThis), others, `${named(guide)}, changed since its approval, is the one page left out`);
  }
  assert.deepEqual(liveSupportGuides(new Map([["page_long_gone", approvalOf(first)]])), [], "an approval filed under a key no page has makes nothing live");
  if (SUPPORT_GUIDES.length > 1) {
    const second = SUPPORT_GUIDES[1]!;
    assert.deepEqual(liveSupportGuides(new Map([[second.key, approvalOf(first)]])), [], "one page's approval never approves another page");
  }
}

// ── The owner's own edit ─────────────────────────────────────────────────────

/** Two made-up pages, so these rules do not lean on what a real page happens to say today. */
const PAGE_WITH_NO_ADDRESS: SupportGuide = {
  audience: "Test readers",
  body: { ar: "١. اكتب اسمك.\n٢. اضغط «Save».", en: "1. Type your name.\n2. Press “Save”." },
  key: "test_page",
  labels: ["Save"],
  path: null,
  questions: "How do I save my name on the made-up test page?",
  screens: ["src/components/test/test-screen.tsx"],
  title: { ar: "صفحة تجريبية", en: "A test page" },
};
const PAGE_WITH_AN_ADDRESS: SupportGuide = {
  ...PAGE_WITH_NO_ADDRESS,
  body: { ar: `${PAGE_WITH_NO_ADDRESS.body.ar}\nافتحها من هنا: {link}`, en: `${PAGE_WITH_NO_ADDRESS.body.en}\nOpen it here: {link}` },
  key: "test_link_page",
  path: "/test-page",
};
const TEST_ADDRESS = `${PHOENIX}/test-page`;

const EMPTY_EDIT = "Write the page, or put the page as written back.";
const LOST_ADDRESS = "Keep {link} in the text — the bot puts the page's address there.";
const tooLong = (length: number): string => `This is ${length} characters; a guide page holds ${SUPPORT_GUIDE_BODY_MAX} at most.`;
const cannotFill = (blank: string): string => `${blank} is not something the bot can fill in here.`;
const LINK_TWICE = "Write {link} once. The bot puts the page's address there, and twice would send it twice.";
const LONE_BRACKET = "A curly bracket is left without its pair. The bot would send it as it is.";

function testTheOwnersOwnEdit() {
  // ── What is wrong with an edit, in his words ──
  for (const language of LANGUAGES) {
    for (const empty of ["", "   ", " \n\t "]) {
      assert.deepEqual(supportGuideEditProblems(PAGE_WITH_AN_ADDRESS, language, empty), [EMPTY_EDIT], "an empty edit is refused with one sentence, and nothing else is said about it");
    }
    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_AN_ADDRESS, language, "Step one.\nThe page: {link}"), [], "an edit that keeps the address is accepted");
    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_AN_ADDRESS, language, "Step one."), [LOST_ADDRESS], "🔴 HEADLINE F: an edit that loses {link} is refused — the page would reach people without its address");
    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_NO_ADDRESS, language, "Step one."), [], "a page that never had an address is not asked for one");
    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_NO_ADDRESS, language, "Step one: {link}"), [], "{link} is the one blank the bot can always fill");

    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_NO_ADDRESS, language, "x".repeat(SUPPORT_GUIDE_BODY_MAX)), [], "an edit exactly as long as a page may be is accepted");
    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_NO_ADDRESS, language, `  ${"x".repeat(SUPPORT_GUIDE_BODY_MAX)}\n `), [], "the spaces around an edit are not counted");
    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_NO_ADDRESS, language, "x".repeat(SUPPORT_GUIDE_BODY_MAX + 1)), [tooLong(SUPPORT_GUIDE_BODY_MAX + 1)], "one character over is refused, and he is told the two numbers");

    assert.deepEqual(
      supportGuideEditProblems(PAGE_WITH_AN_ADDRESS, language, "Dear {name}, your pay is {Salary}. Open {link}, {name}."),
      [cannotFill("{name}"), cannotFill("{Salary}")],
      "🔴 HEADLINE F: a blank the bot cannot fill is refused — each named once, in the order he wrote them",
    );
    assert.deepEqual(
      supportGuideEditProblems(PAGE_WITH_AN_ADDRESS, language, `${"x".repeat(SUPPORT_GUIDE_BODY_MAX)} {name}`),
      [tooLong(SUPPORT_GUIDE_BODY_MAX + 7), LOST_ADDRESS, cannotFill("{name}")],
      "everything wrong with an edit is said at once",
    );

    // A blank is whatever sits between curly brackets, not only a word of letters: each of these was
    // accepted, and sent to people with the brackets in it, until 6 Dec 2026.
    for (const [edit, blank] of [
      ["Hello {first_name}, open {link}", "{first_name}"],
      ["Step {0}: open {link}", "{0}"],
      ["Open { link } and {link}", "{ link }"],
      ["Open {} and {link}", "{}"],
      ["Open {الرابط} ثم {link}", "{الرابط}"],
    ] as const) {
      assert.deepEqual(supportGuideEditProblems(PAGE_WITH_AN_ADDRESS, language, edit), [cannotFill(blank)], `🔴 HEADLINE F: ${blank} is a blank the bot cannot fill, and is refused by name`);
    }
    for (const edit of ["Open {link} and press {Save", "Open {link} and press Save}", "Open {link} {\nSave}"]) {
      assert.deepEqual(supportGuideEditProblems(PAGE_WITH_AN_ADDRESS, language, edit), [LONE_BRACKET], `🔴 HEADLINE F: a curly bracket without its pair is refused (${JSON.stringify(edit)})`);
    }
    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_AN_ADDRESS, language, "Open {link}. Again: {link}"), [LINK_TWICE], "🔴 HEADLINE F: {link} written twice is refused — the address would be sent twice");
    assert.deepEqual(supportGuideEditProblems(PAGE_WITH_NO_ADDRESS, language, "Open {link}. Again: {link}"), [LINK_TWICE], "and the same on a page with no address");
  }

  // ── What is sent ──
  const asWritten = {
    ar: `صفحة تجريبية\n\n١. اكتب اسمك.\n٢. اضغط «Save».\nافتحها من هنا: ${TEST_ADDRESS}`,
    en: `A test page\n\n1. Type your name.\n2. Press “Save”.\nOpen it here: ${TEST_ADDRESS}`,
  };
  const withEdits = (edits: Partial<SupportGuideApproval>): SupportGuideApprovals => new Map([[PAGE_WITH_AN_ADDRESS.key, approvalOf(PAGE_WITH_AN_ADDRESS, edits)]]);
  const sent = (language: Language, approvals: SupportGuideApprovals, link: string | null = TEST_ADDRESS): string => renderSupportGuide(PAGE_WITH_AN_ADDRESS, language, approvals, link);

  for (const language of LANGUAGES) {
    assert.equal(sent(language, NO_APPROVALS), asWritten[language], "the page as written: its title, an empty line, its text with the address filled in");
    assert.equal(sent(language, withEdits({})), asWritten[language], "approving a page without editing it changes nothing of what is sent");
  }

  const english = withEdits({ bodyEn: "  Press “Save”, then open {link}  " });
  const arabic = withEdits({ bodyAr: "اضغط «Save» ثم افتح {link}" });
  assert.equal(sent("en", english), `A test page\n\nPress “Save”, then open ${TEST_ADDRESS}`, "his own edit is what is sent, under the page's title, with the address filled in");
  assert.equal(sent("ar", arabic), `صفحة تجريبية\n\nاضغط «Save» ثم افتح ${TEST_ADDRESS}`, "and the same for his edit of the Arabic");
  for (const [edited, other, approvals] of [["en", "ar", english], ["ar", "en", arabic]] as const) {
    assert.equal(sent(other, approvals), asWritten[other], `🔴 HEADLINE F: an edit of the ${LANGUAGE_NAME[edited]} leaves the ${LANGUAGE_NAME[other]} exactly as written`);
  }

  const refused: Array<[string, string]> = [
    ["that lost {link}", "Press “Save”."],
    ["with a blank the bot cannot fill", "Dear {name}, press “Save” and open {link}"],
    ["with a blank that is not a word", "Step {0}: press “Save” and open {link}"],
    ["with a curly bracket left open", "Press {“Save” and open {link}"],
    ["that writes {link} twice", "Open {link}, press “Save”, open {link}"],
    ["longer than a page may be", `${"x".repeat(SUPPORT_GUIDE_BODY_MAX)} {link}`],
    ["that is empty", "   "],
  ];
  for (const [why, edit] of refused) {
    for (const language of LANGUAGES) {
      const approvals = withEdits(language === "ar" ? { bodyAr: edit } : { bodyEn: edit });
      assert.equal(sent(language, approvals), asWritten[language], `🔴 HEADLINE F: an edit ${why} is ignored — the page as written is sent (${LANGUAGE_NAME[language]})`);
    }
  }

  // His edit belongs to the text he approved. Once the page as written has changed, the edit is not sent
  // either — by this function itself, whoever calls it.
  const rewritten: SupportGuide = { ...PAGE_WITH_AN_ADDRESS, body: { ar: `${PAGE_WITH_AN_ADDRESS.body.ar}\n٣. انتهى.`, en: `${PAGE_WITH_AN_ADDRESS.body.en}\n3. Done.` } };
  for (const [language, approvals] of [["en", english], ["ar", arabic]] as const) {
    assert.equal(supportGuideState(rewritten, approvals), "changed", "the made-up page was rewritten after he approved it");
    const given = renderSupportGuide(rewritten, language, approvals, TEST_ADDRESS);
    assert.ok(given.includes(language === "ar" ? "٣. انتهى." : "3. Done.") && !given.includes(language === "ar" ? "اضغط «Save» ثم افتح" : "then open"), `🔴 HEADLINE F: an edit made over an older text is not sent — the page as written today is (${LANGUAGE_NAME[language]})`);
  }

  // No address to give: the blank is left empty, whoever wrote it.
  assert.equal(sent("en", NO_APPROVALS, null), "A test page\n\n1. Type your name.\n2. Press “Save”.\nOpen it here:", "with no address the blank is left empty — never sent as {link}");
  assert.equal(sent("en", english, null), "A test page\n\nPress “Save”, then open", "and the same in his own edit");
  const noAddress = new Map([[PAGE_WITH_NO_ADDRESS.key, approvalOf(PAGE_WITH_NO_ADDRESS, { bodyEn: "Press “Save”. {link}" })]]);
  assert.equal(renderSupportGuide(PAGE_WITH_NO_ADDRESS, "en", noAddress, null), "A test page\n\nPress “Save”.", "an edit that writes {link} on a page with no address sends nothing in its place");
  assert.equal(renderSupportGuide(PAGE_WITH_NO_ADDRESS, "en", NO_APPROVALS, TEST_ADDRESS), "A test page\n\n1. Type your name.\n2. Press “Save”.", "an address is put only where {link} is written");
}

// ── The sign-in texts and the button they quote ──────────────────────────────

const RESET_BUTTON = "Email me a code";
const RESET_SCREEN = "src/components/auth/password-reset-request-page.tsx";
const RESET_SCREEN_IMPORT = '"@/components/auth/password-reset-request-page"';
const SIGN_IN_TEXTS = ["signin_help"] as const;

function testTheSignInTextsQuoteTheResetPagesOwnButton() {
  // The text is sent with the reset page's address in {link} (tests/support-bot-rules.test.ts pins
  // which address the coach hands it). Here: that address is a page, and the page is that screen.
  const address = SUPPORT_SELF_SERVICE_PATHS.passwordReset;
  const problem = addressProblem(address);
  assert.equal(problem, null, `🔴 HEADLINE G: the sign-in texts send people to ${address}, which ${problem}`);
  const [page] = pagesServing(address).filter((candidate) => candidate.dynamic.length === 0);
  assert.ok(page !== undefined && codeOf(page.file).includes(RESET_SCREEN_IMPORT), `the page at ${address} still shows ${RESET_SCREEN} — the file this test reads the button from`);

  assert.ok(
    isFile(RESET_SCREEN) && printsLabel(codeOf(RESET_SCREEN), RESET_BUTTON),
    `🔴 HEADLINE G: the reset page no longer prints the button “${RESET_BUTTON}”, and the bot's sign-in text tells people to press it. Rewrite signin_help in wording.ts (English and Arabic) in this pull request, then the name here`,
  );

  for (const key of SIGN_IN_TEXTS) {
    for (const language of LANGUAGES) {
      const text = supportWordingDefault(key, language);
      const quoted = quotedNames(text);
      assert.ok(text.includes("{link}"), `${key} (${LANGUAGE_NAME[language]}) carries the reset page's address`);
      assert.ok(quoted.includes(RESET_BUTTON), `🔴 HEADLINE G: ${key} (${LANGUAGE_NAME[language]}) tells people to press “${RESET_BUTTON}”, by the button's exact label`);
      for (const name of quoted) {
        assert.ok(printsLabel(codeOf(RESET_SCREEN), name), `🔴 HEADLINE G: ${key} (${LANGUAGE_NAME[language]}) quotes “${name}”, and the reset page does not print that`);
      }
    }
  }
}

// ── H. The numbers a page states, and every address the bot hands out ───────────────────────────────

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const inArabicDigits = (value: number): string => String(value).replace(/[0-9]/g, (digit) => ARABIC_DIGITS[Number(digit)]!);

function testTheNumbersAPageStatesAndEveryAddress() {
  // The sign-in page tells people how long a code lasts, how many tries it takes and when signing in
  // locks. Each number is the sign-in code's own: when one of them moves, this names the sentence to
  // rewrite, in both languages, instead of leaving the bot telling people yesterday's number.
  const page = SUPPORT_GUIDES.find((guide) => guide.key === "sign_in");
  assert.ok(page, 'the guide page "sign_in" is one of the pages');
  const shortest = [...Array(64).keys()].find((length) => passwordWeakness("x".repeat(length)) === null);
  assert.ok(shortest !== undefined && shortest > 1, "the shortest password Phoenix accepts can be read from the password rule itself");
  const minutes = passwordResetCodeExpiryMs / 60_000;
  const stated: Array<{ ar: string; en: string; what: string }> = [
    { ar: `رمزاً من ${inArabicDigits(passwordResetCodeLength)} أرقام`, en: `a ${passwordResetCodeLength}-digit code`, what: "how many digits the code has" },
    { ar: `صالح لمدة ${inArabicDigits(minutes)} دقيقة`, en: `valid for ${minutes} minutes`, what: "how long the code lasts" },
    { ar: `بعد ${inArabicDigits(passwordResetCodeMaxAttempts)} محاولات خاطئة`, en: `After ${passwordResetCodeMaxAttempts} wrong tries`, what: "how many wrong tries a code takes" },
    { ar: `ألا تقل عن ${inArabicDigits(shortest)} أحرف`, en: `at least ${shortest} characters`, what: "how short a password may be" },
    { ar: `بعد ${inArabicDigits(loginThrottleMaxFailures)} مرات من كلمة مرور خاطئة`, en: `After ${loginThrottleMaxFailures} wrong passwords`, what: "how many wrong passwords lock signing in" },
    { ar: `لمدة ${inArabicDigits(loginLockoutMinutes)} دقيقة`, en: `locked for ${loginLockoutMinutes} minutes`, what: "how long signing in stays locked" },
  ];
  for (const number of stated) {
    assert.ok(page.body.en.includes(number.en), `🔴 HEADLINE H: ${named(page)} (English) no longer states ${number.what} as Phoenix has it today — it should read "${number.en}"`);
    assert.ok(page.body.ar.includes(number.ar), `🔴 HEADLINE H: ${named(page)} (Arabic) no longer states ${number.what} as Phoenix has it today — it should read "${number.ar}"`);
  }

  // The sign-in text of the bot states the same two numbers, the code's length in a word.
  assert.equal(passwordResetCodeLength, 6, `🔴 HEADLINE H: the bot's sign-in texts say "six-digit code" (ستة أرقام), and the reset code now has ${passwordResetCodeLength} digits — rewrite signin_help in wording.ts, then this line`);
  for (const key of SIGN_IN_TEXTS) {
    assert.ok(supportWordingDefault(key, "en").includes("six-digit code") && supportWordingDefault(key, "ar").includes("ستة أرقام"), `${key} says how many digits the code has, in both languages`);
    assert.ok(supportWordingDefault(key, "en").includes(`It works for ${minutes} minutes`), `🔴 HEADLINE H: ${key} (English) no longer states how long the code lasts as Phoenix has it today — it should read "It works for ${minutes} minutes"`);
    assert.ok(supportWordingDefault(key, "ar").includes(`لمدة ${inArabicDigits(minutes)} دقيقة`), `🔴 HEADLINE H: ${key} (Arabic) no longer states how long the code lasts as Phoenix has it today — it should read "لمدة ${inArabicDigits(minutes)} دقيقة"`);
  }

  // Every address the bot hands out by itself — the leave report, the reset page, the payslips, Report It,
  // the requests — is a page Phoenix serves. A renamed route would otherwise send people to "not found".
  for (const [name, address] of Object.entries(SUPPORT_SELF_SERVICE_PATHS)) {
    const problem = addressProblem(address);
    assert.equal(problem, null, `🔴 HEADLINE H: the bot sends people to ${address} (${name}), which ${problem}`);
  }
}

// A phone is 375 px wide, and the title of a guide page shares its row with "Hide the page" and "Approve this
// page". With no floor under it the title gave all its room to the buttons and was left about 57 px, so
// "Recording a visit to a customer" broke in the middle of its words (seen on 6 Dec 2026). The floor sends
// the buttons to their own row instead.
/**
 * The page on putting Sato email on a phone hands people two servers and two ports to type by hand. They are
 * the ones Phoenix itself signs in to every mailbox with, so a changed server names the lines to rewrite.
 * 🔴 The outgoing one is the trap: Yahoo's consumer server takes the sign-in and then refuses every email sent
 * as @satopharma.com (8 Nov 2026), so a phone set up with it receives and never sends.
 */
function testThePhoneEmailPageGivesTheServersPhoenixUses() {
  const page = findSupportGuide("email_on_phone");
  assert.ok(page, 'the guide page "email_on_phone" is one of the pages');
  const lines: Readonly<Record<Language, readonly [string, string]>> = {
    ar: [`• الوارد: «${TURBIFY_IMAP.host}»، المنفذ ${TURBIFY_IMAP.port}، مع تشغيل SSL.`, `• الصادر: «${TURBIFY_SMTP.host}»، المنفذ ${TURBIFY_SMTP.port}، مع تشغيل SSL.`],
    en: [`• Incoming: “${TURBIFY_IMAP.host}”, port ${TURBIFY_IMAP.port}, SSL on.`, `• Outgoing: “${TURBIFY_SMTP.host}”, port ${TURBIFY_SMTP.port}, SSL on.`],
  };
  assert.ok(TURBIFY_IMAP.secure && TURBIFY_SMTP.secure, "both servers are reached over SSL from the first byte, which is what “SSL on” tells people");
  for (const language of LANGUAGES) {
    const said: string[] = page.body[language].split("\n");
    for (const line of lines[language]) {
      assert.ok(said.includes(line), `🔴 HEADLINE H: ${named(page)} (${LANGUAGE_NAME[language]}) no longer gives the mail server Phoenix itself uses — it should read "${line}"`);
    }
    assert.ok(!page.body[language].includes("smtp.mail.yahoo.com"), `🔴 HEADLINE H: ${named(page)} (${LANGUAGE_NAME[language]}) names Yahoo's consumer server, which refuses every email sent as @satopharma.com`);
    const at = (name: string): number => page.body[language].indexOf(name);
    assert.ok(at("Sign in with Yahoo") > 0 && at("Sign in with Yahoo") < at("Manage App Passwords"), `${named(page)} (${LANGUAGE_NAME[language]}) gives the way with no app password first`);
  }
}

function testAGuideTitleKeepsRoomOnAPhone() {
  const code = codeOf("src/components/support-bot/support-bot-guides.tsx");
  const titleBlock = /<div className="([^"]*)">\s*<p className="[^"]*">\{guide\.title\.en\}<\/p>/.exec(code);
  assert.ok(titleBlock, "the Guides tab still prints each page's title inside its own block");
  const classes = titleBlock[1].split(/\s+/);
  assert.ok(classes.includes("flex-1"), "the title block takes the room the buttons leave on a wide screen");
  assert.ok(!classes.includes("min-w-0"), "🔴 the title block of a guide page may shrink to nothing again (min-w-0): at 375 px the buttons squeeze it and the title breaks inside its words");
  assert.ok(classes.some((name) => /^min-w-\[\d+rem\]$/.test(name)), "🔴 the title block of a guide page has no width floor: at 375 px the buttons squeeze it and the title breaks inside its words");
}

export async function runSupportBotGuidesTests(): Promise<void> {
  testEveryQuotedNameIsStillOnItsScreen();
  testKeysAndTheButtonsThatCarryThem();
  testTheTextsOfEveryPage();
  testWhatAPageNeverSays();
  testApproval();
  testTheOwnersOwnEdit();
  testTheSignInTextsQuoteTheResetPagesOwnButton();
  testTheNumbersAPageStatesAndEveryAddress();
  testThePhoneEmailPageGivesTheServersPhoenixUses();
  testAGuideTitleKeepsRoomOnAPhone();
}
