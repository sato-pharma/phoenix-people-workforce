// Phoenix Support — the guide pages: how to do an everyday thing in Phoenix, step by step. Pure: no I/O.
//
// WHAT A GUIDE PAGE IS. One fixed text in English and in Arabic, written FROM THE SCREEN'S OWN CODE, that
// the bot sends when a person asks how to do that thing. The bot still never writes an answer of its own:
// the label step only says which page fits, and a page it is not sure of is offered as a button.
//
// 🔒 A PAGE REACHES NOBODY UNTIL THE OWNER APPROVED THAT EXACT TEXT (plan: "written from the code and
// approved by the owner in batches"). `supportGuideFingerprint` is the text's own digest; an approval names
// the digest it was given for (`support_bot_guide_approvals`), so a page rewritten here after a screen
// changed stops being sent until he has read the new one. `liveSupportGuides` is the whole rule.
//
// 🔒 A SCREEN CHANGE MUST NOT LEAVE ITS PAGE BEHIND. Every page names the files it was written from
// (`screens`) and the exact on-screen labels it quotes (`labels`). `tests/support-bot-guides.test.ts` reads
// those files: a label the screen no longer prints turns the required checks red and names the page, so
// the page is rewritten in the pull request that renamed the button — and then waits for his approval.
//
// The pages themselves live beside this file, one file per area, so two areas can be written at once.

import { createHash } from "node:crypto";

import { SUPPORT_GUIDES_ACCOUNT } from "@/lib/support-bot/guides-account";
import { SUPPORT_GUIDES_EVERYDAY } from "@/lib/support-bot/guides-everyday";
import { SUPPORT_GUIDES_FIELD } from "@/lib/support-bot/guides-field";
import { SUPPORT_GUIDES_FIELDWORK } from "@/lib/support-bot/guides-fieldwork";
import { SUPPORT_GUIDES_JOINER } from "@/lib/support-bot/guides-joiner";
import { SUPPORT_GUIDES_MANAGER } from "@/lib/support-bot/guides-manager";
import { SUPPORT_GUIDES_PERFORMANCE } from "@/lib/support-bot/guides-performance";
import { SUPPORT_GUIDES_REP_PORTAL } from "@/lib/support-bot/guides-rep-portal";
import type { SupportBotLanguage } from "@/lib/support-bot/rules";
import { supportForbiddenTextProblems } from "@/lib/support-bot/wording";

export type SupportGuide = {
  /**
   * The key of one other page offered as a button under this one, while that page is live too (owner, 8 Dec
   * 2026: a rep asking where her sales are gets "MONTHLY CLOSING & SALES VS TARGET"). It is not part of the
   * approval's fingerprint: the button shows the other page's own approved title, and that page's text is
   * checked again the moment the button is pressed.
   */
  alsoSee?: string;
  /** Who the page is for, in the owner's words, shown on his Guides tab ("Medical reps", "Every employee"). */
  audience: string;
  /**
   * The page itself. Numbered steps, in the screen's own names. May carry `{link}` once: the bot fills it
   * with the page's address in Phoenix. Never a figure of anybody's pay, never a request for a secret.
   */
  body: { ar: string; en: string };
  /** Lower-case letters, digits and underscores; it is also what a pressed button carries (`g:<key>`). */
  key: string;
  /** The exact labels the body quotes from the screen. Each must still be printed by one of `screens`. */
  labels: readonly string[];
  /** The address in Phoenix the page is about, as the portal's own menu links it. Null when there is none. */
  path: string | null;
  /** One English line the label step reads: the questions this page answers. Never shown to an employee. */
  questions: string;
  /** The files the page was written from, relative to the repository root. */
  screens: readonly string[];
  /** The button's words and the page's first line. */
  title: { ar: string; en: string };
};

/** A guide's key, as stored and as tapped. */
export const SUPPORT_GUIDE_KEY_PATTERN = /^[a-z][a-z0-9_]{1,30}$/;
/** A page is one Telegram message with room left for its link and its buttons. */
export const SUPPORT_GUIDE_BODY_MAX = 2800;
/** A button is one line on a phone (the same ceiling as every other button the bot shows). */
export const SUPPORT_GUIDE_TITLE_MAX = 48;

export const SUPPORT_GUIDES: readonly SupportGuide[] = [
  ...SUPPORT_GUIDES_FIELD,
  ...SUPPORT_GUIDES_ACCOUNT,
  ...SUPPORT_GUIDES_JOINER,
  ...SUPPORT_GUIDES_EVERYDAY,
  ...SUPPORT_GUIDES_MANAGER,
  ...SUPPORT_GUIDES_FIELDWORK,
  ...SUPPORT_GUIDES_PERFORMANCE,
  ...SUPPORT_GUIDES_REP_PORTAL,
];

const BY_KEY = new Map<string, SupportGuide>(SUPPORT_GUIDES.map((guide) => [guide.key, guide]));

export function findSupportGuide(key: string | null | undefined): SupportGuide | null {
  return (key && BY_KEY.get(key)) || null;
}

/**
 * The digest of everything an employee could read on a page. An approval is given for one digest, so any
 * change to a title or a body — in either language — asks for the owner's eyes again. The files and labels
 * are not part of it: they are the developer's proof, not the employee's text.
 */
export function supportGuideFingerprint(guide: Pick<SupportGuide, "body" | "key" | "path" | "title">): string {
  const parts = [guide.key, guide.path ?? "", guide.title.en, guide.title.ar, guide.body.en, guide.body.ar];
  return createHash("sha256").update(parts.join("\u0000")).digest("hex");
}

/** What the owner has approved: the digest he approved per page, and his own edit of a text when he made one. */
export type SupportGuideApproval = { bodyAr: string | null; bodyEn: string | null; fingerprint: string };
export type SupportGuideApprovals = ReadonlyMap<string, SupportGuideApproval>;

export type SupportGuideState = "approved" | "changed" | "waiting";

/** Where one page stands: never shown to him, changed since he approved it, or live. */
export function supportGuideState(guide: SupportGuide, approvals: SupportGuideApprovals): SupportGuideState {
  const approval = approvals.get(guide.key);
  if (!approval) return "waiting";
  return approval.fingerprint === supportGuideFingerprint(guide) ? "approved" : "changed";
}

/** The pages the bot may send today: approved, and still the text he approved. */
export function liveSupportGuides(approvals: SupportGuideApprovals): SupportGuide[] {
  return SUPPORT_GUIDES.filter((guide) => supportGuideState(guide, approvals) === "approved");
}

/** Anything written between a pair of curly brackets on one line. `{link}` is the only one the bot fills. */
const SUPPORT_GUIDE_BLANK = /\{[^{}\n]*\}/g;

/** What is wrong with a text the owner typed over a page, in his words; empty when it may be saved. */
export function supportGuideEditProblems(guide: SupportGuide, language: SupportBotLanguage, bodyText: string): string[] {
  const body = bodyText.trim();
  if (!body) return ["Write the page, or put the page as written back."];
  const problems: string[] = [];
  if (body.length > SUPPORT_GUIDE_BODY_MAX) problems.push(`This is ${body.length} characters; a guide page holds ${SUPPORT_GUIDE_BODY_MAX} at most.`);
  const original = language === "ar" ? guide.body.ar : guide.body.en;
  const links = body.split("{link}").length - 1;
  if (original.includes("{link}") && links === 0) problems.push("Keep {link} in the text — the bot puts the page's address there.");
  if (links > 1) problems.push("Write {link} once. The bot puts the page's address there, and twice would send it twice.");
  // Whatever else sits between curly brackets is a blank the bot cannot fill — a word, a number, a space
  // inside the brackets — and a bracket left without its pair would be sent to people as it is.
  const rest = body.split("{link}").join("");
  const blanks = [...new Set(rest.match(SUPPORT_GUIDE_BLANK) ?? [])];
  for (const blank of blanks) problems.push(`${blank} is not something the bot can fill in here.`);
  if (/[{}]/.test(rest.replace(SUPPORT_GUIDE_BLANK, ""))) problems.push("A curly bracket is left without its pair. The bot would send it as it is.");
  // The same two rules every other text of the bot is held to (wording.ts): his own words over a page are
  // read by every employee who is sent it.
  problems.push(...supportForbiddenTextProblems(body, { codeToo: true }));
  return problems;
}

/**
 * The page as it is sent: its title, then the owner's own edit of the body when he made one, else the
 * original, with the address filled in. A page with no address simply carries none.
 *
 * His edit counts only while his approval is for the text as it stands today. An edit he made over an
 * older text is not sent: the page waits for him again (`liveSupportGuides`), and this function would give
 * the page as written to any caller that forgot to ask.
 */
export function renderSupportGuide(guide: SupportGuide, language: SupportBotLanguage, approvals: SupportGuideApprovals, link: string | null): string {
  const approval = supportGuideState(guide, approvals) === "approved" ? approvals.get(guide.key) : undefined;
  const edited = (language === "ar" ? approval?.bodyAr : approval?.bodyEn)?.trim();
  const original = language === "ar" ? guide.body.ar : guide.body.en;
  const body = edited && supportGuideEditProblems(guide, language, edited).length === 0 ? edited : original;
  const title = language === "ar" ? guide.title.ar : guide.title.en;
  return `${title}\n\n${body.replace(/\{link\}/g, link ?? "").replace(SUPPORT_GUIDE_BLANK, "")}`.trim();
}
