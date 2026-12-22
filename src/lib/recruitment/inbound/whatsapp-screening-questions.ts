// Recruitment / ATS — Super-Admin-defined extra screening questions, asked after the fixed six.
//
// The fixed six (role, background, region, area, experience, salary — whatsapp-classify-menus.ts)
// stay hardcoded on purpose: their vocabularies are read far beyond this bot. This module is the
// SEPARATE, generic path for whatever the owner wants to ask next, defined entirely through the
// admin screen at /admin/screening-questions — no code change, no deploy, ever again.
//
// PURE — no I/O — same split as whatsapp-classify-menus.ts vs whatsapp-classify-session.ts, so the
// admin UI can call `screeningQuestionViolations` for live feedback without a network round trip,
// and so the step-transition logic (`decideNextExtraStep`) is unit-testable without a database.

import { candidateRoleFamilies } from "@/lib/recruitment/candidate-role-family";
import type { ClassifyMenu } from "@/lib/recruitment/inbound/whatsapp-classify-menus";
import {
  cleanTypedAnswer,
  menuViolations,
  WHATSAPP_BODY_MAX,
} from "@/lib/recruitment/inbound/whatsapp-classify-menus";

export type ScreeningQuestionKind = "tappable" | "free_text";

export type ScreeningQuestionOption = {
  /** Row-id namespace safety: must never contain ":" — checked by screeningQuestionViolations. */
  value: string;
  title: string;
  description: string | null;
};

/** The fields that decide what gets asked and how — shared by a persisted row and a draft being
 *  validated before it is saved. */
export type ScreeningQuestionContent = {
  questionKey: string;
  bodyText: string;
  kind: ScreeningQuestionKind;
  /** Non-null (1-10 elements) iff kind is "tappable". Null for "free_text". */
  options: ScreeningQuestionOption[] | null;
  /**
   * Which role families are asked this question. NULL means EVERYONE — the behaviour every question
   * had before scoping existed, and the meaning a question saved without thinking about scope keeps.
   * A non-empty array narrows it to those families.
   */
  appliesToRoleFamilies: string[] | null;
  /**
   * The words WhatsApp draws AROUND a tappable question's list — the button that opens it and the
   * heading above the answers. Absent or null means the generic defaults below.
   *
   * Optional rather than required because absent and null mean the same thing here, and because a
   * question saved before these existed must keep reading correctly. Meaningless on a free_text
   * question, which is sent as a plain message: `screeningQuestionViolations` refuses one there, and
   * so does the table's own CHECK.
   */
  buttonLabel?: string | null;
  sectionTitle?: string | null;
  /**
   * CONDITIONAL QUESTIONS. Absent or null means asked whenever the role matches, which is how every
   * question behaved before this existed. When set, the question is asked ONLY if the applicant's
   * answer to `questionKey` was one of `values` (option codes, never titles — a retitled answer must
   * not break the rule). An applicant who never reached the controlling question is not asked it.
   */
  showIf?: ScreeningQuestionShowIf | null;
  /**
   * END THE CONVERSATION ON AN ANSWER. Absent or null means no answer ends it. When set, tapping one
   * of `values` stops the questions there and sends `message` in place of the usual closing summary.
   * The answers given so far are still recorded and the owner is still told, exactly as for a finished
   * conversation. The message is the owner's wording — editable on the Screening Questions screen.
   */
  endOn?: ScreeningQuestionEndOn | null;
};

export type ScreeningQuestionShowIf = { questionKey: string; values: string[] };
export type ScreeningQuestionEndOn = { values: string[]; message: string };

/**
 * The `show_if` column as the database stores it: `{"question_key": "...", "values": [...]}`. Every
 * reader goes through `showIfFromRow` - a row used raw has no `questionKey`, so the rule never matches
 * and the follow-up is never asked (it shipped that way on 2026-10-06: the three HR Section Head
 * follow-ups were invisible on WhatsApp and the careers form while every unit test, written in the
 * camelCase shape, stayed green).
 */
export type ScreeningQuestionShowIfRow = { question_key: string; values: string[] };

/** A stored `show_if` as the rule the bot and the form run. Reads either spelling of the key, and a
 *  malformed value reads as "no rule" rather than as a rule that can never match. */
export function showIfFromRow(raw: unknown): ScreeningQuestionShowIf | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { question_key?: unknown; questionKey?: unknown; values?: unknown };
  const questionKey = typeof row.question_key === "string" ? row.question_key : row.questionKey;
  if (typeof questionKey !== "string" || questionKey.length === 0) return null;
  if (!Array.isArray(row.values) || !row.values.every((value) => typeof value === "string")) return null;
  return { questionKey, values: row.values as string[] };
}

/**
 * What a tappable extra question's list says when the admin has not worded it. Named rather than
 * inlined so the admin screen can show them as the placeholder an empty box falls back to, instead
 * of a second copy that drifts.
 */
export const EXTRA_QUESTION_BUTTON_DEFAULT = "Choose an option";
export const EXTRA_QUESTION_SECTION_DEFAULT = "Options";

/** A persisted question, as read from the database. */
export type ScreeningQuestion = ScreeningQuestionContent & {
  id: string;
  sortOrder: number;
  isActive: boolean;
};

/** An answer typed to a free-text question. Generous relative to EXPECTED_SALARY_MAX (60) because
 *  an admin-defined question is not guaranteed to be asking for a short figure. */
export const EXTRA_FREE_TEXT_ANSWER_MAX = 200;

export function cleanExtraAnswerText(raw: string | null | undefined): string | null {
  return cleanTypedAnswer(raw, EXTRA_FREE_TEXT_ANSWER_MAX);
}

/** Same shape as salaryTooLongText/jobTitleOtherTooLongText: names the limit, quotes nothing back. */
export function extraAnswerTooLongText(): string {
  return [
    "That looks a little long for an answer.",
    "",
    `Please send something shorter — up to ${EXTRA_FREE_TEXT_ANSWER_MAX} characters.`,
  ].join("\n");
}

// ── Row ids ──────────────────────────────────────────────────────────────────────────────────────
// `phx:extra:<questionKey>:<value>` — four parts, so parseClassifyRowId (which requires exactly
// three) always returns null on one of these, and this parser always returns null on one of the
// fixed six's three-part ids. The two namespaces cannot collide; pinned in
// whatsapp-screening-questions-menu.test.ts.
const EXTRA_ID_PREFIX = "phx";
const EXTRA_ID_SEGMENT = "extra";

export function extraQuestionRowId(questionKey: string, optionValue: string): string {
  return `${EXTRA_ID_PREFIX}:${EXTRA_ID_SEGMENT}:${questionKey}:${optionValue}`;
}

export type ParsedExtraQuestionRowId = { questionKey: string; value: string };

/** Reads one of our row ids back, or null for anything we did not send. Never throws. */
export function parseExtraQuestionRowId(raw: string | null | undefined): ParsedExtraQuestionRowId | null {
  const parts = String(raw ?? "").split(":");
  if (parts.length !== 4) return null;
  const [prefix, segment, questionKey, value] = parts;
  if (prefix !== EXTRA_ID_PREFIX || segment !== EXTRA_ID_SEGMENT) return null;
  if (!questionKey.trim() || !value.trim()) return null;
  return { questionKey, value };
}

const QUESTION_KEY_FORMAT = /^[a-z][a-z0-9_]{1,62}$/;

export function isValidQuestionKey(key: string): boolean {
  return QUESTION_KEY_FORMAT.test(key);
}

// -- Who gets asked ------------------------------------------------------------------------------

/**
 * Whether this applicant is asked this question.
 *
 * TWO NULLS, TWO DIFFERENT MEANINGS, and conflating them is the whole trap here. A question with no
 * scope is asked to everyone. An APPLICANT with no known role — an old session, or one that somehow
 * reached the loop without a tapped role — is asked only the unscoped questions, never a scoped one.
 * The safe direction is not symmetrical: asking a general question to an unknown applicant costs
 * nothing, while asking a Sheraton-commute question to somebody whose job we cannot name is exactly
 * the failure scoping was added to prevent.
 */
export function questionAppliesToRole(
  question: Pick<ScreeningQuestionContent, "appliesToRoleFamilies">,
  roleFamily: string | null | undefined,
): boolean {
  const scope = question.appliesToRoleFamilies;
  if (!scope || scope.length === 0) return true;
  if (!roleFamily) return false;
  return scope.includes(roleFamily);
}

/**
 * The questions this applicant is asked, in the live list order.
 *
 * Applied inside `listActiveScreeningQuestions` rather than left to each caller. There are three
 * call sites — the hand-off from the salary question, a tapped reply and a typed reply — and a
 * filter one of them forgets is a question leaking to every applicant with nothing to see in the
 * diff. Making it part of the read means the narrow list is the only list a caller can obtain.
 */
export function questionsForRole<T extends Pick<ScreeningQuestionContent, "appliesToRoleFamilies">>(
  questions: readonly T[],
  roleFamily: string | null | undefined,
): T[] {
  return questions.filter((question) => questionAppliesToRole(question, roleFamily));
}

/**
 * Whether a conditional question is shown given what this applicant has answered so far.
 *
 * `answers` holds the option TITLE the applicant tapped, keyed by question key (that is what is stored
 * for history), so the controlling answer is mapped back to its option code through the controlling
 * question's own options before it is compared — the rule is written in codes and survives a retitle.
 * A controlling question that is not in `questions`, was never answered, or was answered with a title
 * that matches no option all read as "not shown": the safe direction, because a follow-up asked of
 * someone who never gave the answer it depends on is the exact failure this exists to prevent.
 */
export function questionIsVisible(
  question: Pick<ScreeningQuestionContent, "showIf">,
  answers: Readonly<Record<string, string>>,
  questions: readonly Pick<ScreeningQuestionContent, "questionKey" | "options">[],
): boolean {
  const rule = question.showIf;
  if (!rule) return true;
  const givenTitle = answers[rule.questionKey];
  if (givenTitle === undefined) return false;
  const controlling = questions.find((candidate) => candidate.questionKey === rule.questionKey);
  const option = (controlling?.options ?? []).find((candidate) => candidate.title === givenTitle);
  return option ? rule.values.includes(option.value) : false;
}

/** One answer as the admin screen holds it. `value` is null for an option nobody has saved yet. */
export type DraftScreeningQuestionOption = {
  title: string;
  description: string;
  /** The code this answer sends back, once it has one. NEVER re-derived — see below. */
  value: string | null;
};

/**
 * The code of an answer whose title holds no Latin letter. Made from the title and never from its place
 * in the list: an answer added where another was taken away must not be given that one's code, or a tap
 * on a menu or a form still on somebody's phone would be saved as the new answer.
 */
function titleCode(title: string): string {
  let hash = 7;
  for (const character of title) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 2_147_483_647;
  return hash.toString(36);
}

/**
 * Resolve a draft question's answers to their real codes: a SAVED answer keeps the code it already
 * has, whatever its title now says, and only a NEW answer gets one derived from its title.
 *
 * THE STICKINESS IS THE POINT, and it is why this lives here rather than in the admin component it
 * was extracted from. The code used to be re-derived from the title on every save, so retitling
 * "Yes, I have one" to "Yes" rewrote `yes_i_have_one` to `yes`. That was harmless only because an
 * answered question was frozen; the owner asked on 2026-09-05 to be able to edit the wording of a
 * question people have already answered, and a re-derived code turns that edit into a menu already
 * sitting on somebody's phone that no longer works — their tap carries the OLD code,
 * `decideNextExtraStep` finds no option matching it, and the reply is dropped as `unknown_value`
 * with nothing logged and no visible failure. This is the same guarantee the six built-in questions
 * have always had, where the code under an answer is displayed and never editable.
 *
 * TWO PASSES, AND THE ORDER MATTERS. Every saved code is reserved before a single new one is
 * derived, so a fresh answer titled the same as a saved one cannot be handed a code that answer is
 * already using. Deriving in one pass would let the new answer win the base name and push the saved
 * one to `_2` — the same silent rewrite, arriving by the other door.
 */
export function withStableOptionValues(
  options: readonly DraftScreeningQuestionOption[],
): ScreeningQuestionOption[] {
  const used = new Set<string>(
    options.map((option) => option.value).filter((value): value is string => Boolean(value)),
  );
  return options.map((option) => {
    const title = option.title.trim();
    const description = option.description.trim() || null;
    if (option.value) return { description, title, value: option.value };

    const base =
      option.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")
      || `option_${titleCode(title)}`;
    let value = base;
    let suffix = 2;
    while (used.has(value)) {
      value = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(value);
    return { description, title, value };
  });
}

/** Builds the interactive-list menu for a tappable question. Callers must not call this for a
 *  free_text question — there is nothing to tap, so it is sent as plain text instead
 *  (see whatsapp-screening-questions-session.ts). */
export function buildExtraQuestionMenu(question: ScreeningQuestionContent): ClassifyMenu {
  const options = question.options ?? [];
  // Blank falls back to the generic default rather than through: WhatsApp refuses a list whose
  // button has no words on it, so a half-finished edit must not be able to send one.
  const buttonLabel = (question.buttonLabel ?? "").trim();
  const sectionTitle = (question.sectionTitle ?? "").trim();
  return {
    body: question.bodyText,
    buttonLabel: buttonLabel || EXTRA_QUESTION_BUTTON_DEFAULT,
    rows: options.map((option) => ({
      description: option.description ?? undefined,
      id: extraQuestionRowId(question.questionKey, option.value),
      title: option.title,
    })),
    sectionTitle: sectionTitle || EXTRA_QUESTION_SECTION_DEFAULT,
    // Widened on ClassifyMenu.step so this real menu can reuse menuViolations and sendClassifyMenu
    // verbatim — the same send-time defense the fixed six get, with no new send-side code.
    step: "extra",
  };
}

/**
 * The Meta-limit + shape validator, run at admin save time. For a tappable question this builds the
 * real menu and calls the SAME menuViolations() the fixed six are checked against and every send
 * goes through — literal reuse, not a second implementation that could drift from what actually gets
 * sent. Everything else here is a check menuViolations cannot make on its own (the key format, and
 * option-value uniqueness/row-id safety).
 */
export function screeningQuestionViolations(question: ScreeningQuestionContent): string[] {
  const problems: string[] = [];
  const label = question.questionKey || "(new question)";

  if (!isValidQuestionKey(question.questionKey)) {
    problems.push(`${label}: question key must be lowercase letters, digits and underscores, starting with a letter`);
  }
  if (!question.bodyText.trim()) problems.push(`${label}: the question text is empty`);

  // The vocabulary check the database deliberately does NOT make — see the migration note. An
  // unknown family here is not a harmless typo: it matches no applicant, so the question is asked to
  // NOBODY while the screen still shows it as active, which reads as the bot being broken rather
  // than as a mis-typed scope.
  const scope = question.appliesToRoleFamilies;
  if (scope) {
    if (scope.length === 0) {
      problems.push(`${label}: leave the roles empty to ask everyone, rather than selecting none`);
    }
    for (const family of scope) {
      if (!(candidateRoleFamilies as readonly string[]).includes(family)) {
        problems.push(`${label}: "${family}" is not a role we recognise`);
      }
    }
  }
  if (question.bodyText.length > WHATSAPP_BODY_MAX) {
    problems.push(`${label}: the question text is ${question.bodyText.length} characters, over the ${WHATSAPP_BODY_MAX} limit`);
  }

  const showIf = question.showIf;
  if (showIf) {
    if (!isValidQuestionKey(showIf.questionKey)) {
      problems.push(`${label}: the question it depends on has no valid key`);
    } else if (showIf.questionKey === question.questionKey) {
      problems.push(`${label}: a question cannot depend on its own answer`);
    }
    if (showIf.values.length === 0) problems.push(`${label}: say which answers show this question`);
  }

  const endOn = question.endOn;
  if (endOn) {
    if (question.kind !== "tappable") {
      problems.push(`${label}: only a tappable question can end the conversation on an answer`);
    } else {
      const optionValues = new Set((question.options ?? []).map((option) => option.value));
      if (endOn.values.length === 0) problems.push(`${label}: say which answers end the conversation`);
      for (const value of endOn.values) {
        if (!optionValues.has(value)) problems.push(`${label}: "${value}" is not one of this question's answers`);
      }
    }
    if (!endOn.message.trim()) problems.push(`${label}: the message sent when the conversation ends is empty`);
    if (endOn.message.length > WHATSAPP_BODY_MAX) {
      problems.push(`${label}: the ending message is ${endOn.message.length} characters, over the ${WHATSAPP_BODY_MAX} limit`);
    }
  }

  if (question.kind === "free_text") {
    if (question.options && question.options.length > 0) {
      problems.push(`${label}: a free-text question must not carry tappable options`);
    }
    // Saved, read back, and shown to nobody: a free-text question is sent as a plain message, so it
    // has no list to put a button or a heading on. Refused rather than ignored, because a box that
    // accepts words and then never uses them is the kind of thing somebody later "fixes" by
    // sending a list.
    if ((question.buttonLabel ?? "").trim() || (question.sectionTitle ?? "").trim()) {
      problems.push(`${label}: a free-text question has no list, so it has no button or heading to word`);
    }
    return problems;
  }

  const options = question.options ?? [];
  if (options.length === 0) {
    problems.push(`${label}: a tappable question needs at least one option`);
    return problems;
  }
  if (options.length > 10) {
    problems.push(`${label}: ${options.length} options exceeds WhatsApp's 10-row limit`);
  }

  const seenValues = new Set<string>();
  for (const option of options) {
    if (!option.value.trim()) problems.push(`${label}: an option has no value`);
    if (option.value.includes(":")) problems.push(`${label}: option value "${option.value}" cannot contain ":"`);
    if (seenValues.has(option.value)) problems.push(`${label}: duplicate option value "${option.value}"`);
    seenValues.add(option.value);
  }

  // Reuse the real send-time validator via the real menu builder — see the function comment above.
  problems.push(...menuViolations(buildExtraQuestionMenu(question)));

  return problems;
}

// ── The pure step-transition decision ───────────────────────────────────────────────────────────

export type ExtraAnswerOutcome =
  | { outcome: "unknown_value" }
  | { outcome: "unusable_text" }
  | { outcome: "advance"; answerValue: string; nextQuestion: ScreeningQuestion }
  | { outcome: "finished"; answerValue: string }
  /** The answer ends the conversation: record it, send `message`, ask nothing more. */
  | { outcome: "ended"; answerValue: string; message: string };

/**
 * The next active question the applicant has not already answered, in the live list's own order.
 *
 * Deliberately keyed on "have I collected an answer for this key" rather than a stored position
 * index — a question inserted, reordered or deactivated between two of this applicant's replies is
 * therefore picked up (or skipped) correctly on the very next step, with nothing to migrate and
 * nothing that can strand a conversation on a question that no longer exists.
 *
 * A conditional question (`showIf`) is skipped unless the answers so far call for it. Callers that
 * hold no answers yet pass none, which correctly hides every conditional question.
 */
export function nextActiveQuestion(
  activeQuestions: readonly ScreeningQuestion[],
  answeredKeys: ReadonlySet<string>,
  answers: Readonly<Record<string, string>> = {},
): ScreeningQuestion | null {
  return questionsStillToAsk(activeQuestions, answeredKeys, answers)[0] ?? null;
}

/** Every question they would be asked from here, as things stand: the next one first. */
export function questionsStillToAsk(
  activeQuestions: readonly ScreeningQuestion[],
  answeredKeys: ReadonlySet<string>,
  answers: Readonly<Record<string, string>>,
): ScreeningQuestion[] {
  return activeQuestions.filter(
    (question) => !answeredKeys.has(question.questionKey) && questionIsVisible(question, answers, activeQuestions),
  );
}

/**
 * Validates one reply against the question the applicant was just asked, and decides what happens
 * next: advance to another active question, or finish the loop. `answeredKeysBeforeThis` must NOT
 * include `currentQuestion.questionKey` — this function adds it before computing what comes next.
 */
export function decideNextExtraStep(input: {
  currentQuestion: ScreeningQuestion;
  activeQuestions: readonly ScreeningQuestion[];
  answeredKeysBeforeThis: ReadonlySet<string>;
  /** The answers collected before this one, by question key — what conditional questions read. */
  answersBeforeThis?: Readonly<Record<string, string>>;
  answer: { kind: "tapped"; value: string } | { kind: "typed"; text: string };
}): ExtraAnswerOutcome {
  const { currentQuestion, activeQuestions, answeredKeysBeforeThis, answer } = input;

  let answerValue: string;
  if (currentQuestion.kind === "tappable") {
    if (answer.kind !== "tapped") return { outcome: "unknown_value" };
    const option = (currentQuestion.options ?? []).find((candidate) => candidate.value === answer.value);
    if (!option) return { outcome: "unknown_value" };
    answerValue = option.title;
    // The question may have been retired, or taken off this role, while it was on their phone. Their
    // answer is still kept, but a rule the owner took away turns nobody away.
    const stillAsked = activeQuestions.some((question) => question.questionKey === currentQuestion.questionKey);
    const endOn = stillAsked ? currentQuestion.endOn : null;
    if (endOn && endOn.values.includes(option.value) && endOn.message.trim()) {
      return { answerValue, message: endOn.message, outcome: "ended" };
    }
  } else {
    if (answer.kind !== "typed") return { outcome: "unknown_value" };
    const cleaned = cleanExtraAnswerText(answer.text);
    if (!cleaned) return { outcome: "unusable_text" };
    answerValue = cleaned;
  }

  const answeredKeys = new Set(answeredKeysBeforeThis);
  answeredKeys.add(currentQuestion.questionKey);
  const next = nextActiveQuestion(activeQuestions, answeredKeys, {
    ...(input.answersBeforeThis ?? {}),
    [currentQuestion.questionKey]: answerValue,
  });
  if (next) return { answerValue, nextQuestion: next, outcome: "advance" };
  return { answerValue, outcome: "finished" };
}
