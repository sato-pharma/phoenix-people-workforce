// Recruitment / ATS — what ONE applicant's screening form is filled with, and how it reads back. Pure.
//
// The published form (whatsapp-form-definition.ts) is a set of empty places. This file puts this
// applicant's questions in them, in the owner's own wording and order, and turns the answers that come
// back into the same values the chat stores.
//
// A QUESTION THE FORM CANNOT CARRY IS NEVER LOST: it is left off, and the chat asks it after the form
// comes back, because "what is still missing" is decided from the answers held and never from what the
// form showed.

import {
  EXPECTED_SALARY_MAX,
  AREA_OTHER_MAX,
  BACKGROUND_OTHER_MAX,
  cleanTypedAnswer,
  isOfferedBackground,
  isOfferedExperience,
  isOfferedRegion,
  parseClassifyRowId,
  REGION_OTHER_MAX,
  type ClassifyMenu,
} from "@/lib/recruitment/inbound/whatsapp-classify-menus";
import {
  FORM_OPTION_DESCRIPTION_MAX,
  FORM_OPTION_TITLE_MAX,
  FORM_OTHER_ID,
  FORM_SLOT_COUNT,
  FORM_SLOTS_PER_PAGE,
  gateEffect,
  slotNames,
} from "@/lib/recruitment/inbound/whatsapp-form-definition";
import type { ScreeningFormWords } from "@/lib/recruitment/inbound/whatsapp-form-words";
import { prefilledBuiltInKeys, type ResumePrefill } from "@/lib/recruitment/inbound/whatsapp-classify-resume-plan";
import {
  builtInQuestionAppliesToRole,
  builtInQuestionKeys,
  type BuiltInQuestionKey,
  type SavedAudiences,
} from "@/lib/recruitment/inbound/whatsapp-question-audience";
import {
  cleanExtraAnswerText,
  questionAppliesToRole,
  questionIsVisible,
  type ScreeningQuestion,
} from "@/lib/recruitment/inbound/whatsapp-screening-questions";

/** Shown nowhere: what an unused place holds, because WhatsApp accepts no empty text. */
const UNUSED = "-";
const UNUSED_OPTIONS = [{ id: UNUSED, title: UNUSED }];

type FormOption = { id: string; title: string; description?: string };

/** WhatsApp puts at most this many answers in one list of the form. */
const FORM_OPTIONS_MAX = 20;

// ── Wording ──────────────────────────────────────────────────────────────────────────────────────

/** "Send it as a normal message, in EGP" at the start of a line or a sentence, with its punctuation. */
const CHAT_INSTRUCTION = /(^|[\n.?!؟]\s*)(?:please,?\s+)?send it as a normal message\b\s*[,.:;—–-]?\s*(\S?)/gi;

/**
 * A question as it reads on the form. The stored wording is written for the chat, so two things that
 * are only true there are dropped: "Send it as a normal message" (the form has a box) and an opening
 * "Last question —" / "Almost done —" (the form shows every question at once). Every other word is his,
 * exactly as he wrote it.
 */
export function formQuestionText(bodyText: string): string {
  const text = bodyText
    .replace(/^\s*(?:last question|almost done)\s*[—–-]\s*(\S?)/i, (_, first: string) => first.toUpperCase())
    .replace(CHAT_INSTRUCTION, (_, before: string, next: string) => `${before}${next.toUpperCase()}`)
    .split(/\n\s*/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
  return text || bodyText;
}

// ── What is left to ask ──────────────────────────────────────────────────────────────────────────

/**
 * The built-in questions this conversation has not answered, for this role. The area counts when they
 * have a region or are being asked for one on the same form: its list follows the region they pick.
 */
export function openBuiltInQuestions(
  session: Omit<ResumePrefill, "extra_answers">,
  audiences: SavedAudiences,
): Set<BuiltInQuestionKey> {
  const answered = prefilledBuiltInKeys(session);
  const open = new Set(
    builtInQuestionKeys.filter(
      (key) =>
        key !== "job_title"
        && !answered.has(key)
        && builtInQuestionAppliesToRole(key, audiences.get(key), session.job_title_family),
    ),
  );
  if (!answered.has("region") && !open.has("region")) open.delete("area");
  return open;
}

/**
 * His goodbye, when one of these answers ended the application. The stored answer is its title. Pass the
 * questions this role is asked NOW: a rule he has taken away ends nobody's application any more.
 */
export function endingMessage(
  questions: readonly ScreeningQuestion[],
  held: Readonly<Record<string, string>>,
): string | null {
  for (const question of questions) {
    const chosen = (question.options ?? []).find((option) => option.title === held[question.questionKey]);
    if (chosen && question.endOn?.values.includes(chosen.value) && question.endOn.message.trim()) return question.endOn.message;
  }
  return null;
}

// ── Building ─────────────────────────────────────────────────────────────────────────────────────

const optionFits = (option: { title: string; description?: string | null }) =>
  option.title.trim().length > 0
  && option.title.length <= FORM_OPTION_TITLE_MAX
  && (option.description ?? "").length <= FORM_OPTION_DESCRIPTION_MAX;

function toOption(id: string, title: string, description?: string | null): FormOption {
  return description?.trim() ? { description: description.trim(), id, title } : { id, title };
}

/** A chat menu's rows as form answers. The answer's code is kept, exactly as in the chat. */
function menuOptions(menu: ClassifyMenu): FormOption[] {
  return menu.rows.map((row) => toOption(parseClassifyRowId(row.id)?.value ?? row.id, row.title, row.description));
}

export type ScreeningFormInput = {
  /** The built-in questions still to ask, `area` included when it applies once a region is known. */
  builtIns: ReadonlySet<BuiltInQuestionKey>;
  /** Worded menus, exactly as the chat would send them. */
  menus: { background: ClassifyMenu; region: ClassifyMenu; experience: ClassifyMenu };
  /** The worded area menu of each region that has areas, by region code. */
  areaMenus: ReadonlyMap<string, ClassifyMenu>;
  /** Asked when their region has no list of areas. */
  areaTypedText: string;
  salaryText: string;
  /** A region already on record (a conversation picked up again), so its areas show at once. */
  regionCode: string | null;
  hasRegion: boolean;
  /** This role's active questions, in his order. */
  questions: readonly ScreeningQuestion[];
  /** Answers already held, by question key. */
  heldAnswers: Readonly<Record<string, string>>;
  words: ScreeningFormWords;
};

/**
 * The question that closes page 1: the first one still to ask whose answer can end the application.
 * With no built-in question left page 1 would be EMPTY, so then it is the first question they can tap,
 * whether or not it ends anything.
 */
function gateOf(questions: readonly ScreeningQuestion[], input: ScreeningFormInput): ScreeningQuestion | null {
  const tappable = questions.filter(
    (question) => question.kind === "tappable" && questionIsVisible(question, input.heldAnswers, input.questions),
  );
  return tappable.find((question) => question.endOn) ?? (input.builtIns.size === 0 ? tappable[0] : undefined) ?? null;
}

/**
 * Whether a conditional question can be shown up front. The form cannot hide one question on another's
 * answer, with one exception that covers the live case: a question that depends on the GATE. Whoever
 * passes the gate has given one of its other answers, so when every one of those shows the question, it
 * is simply shown. Any other conditional question is left for the chat.
 */
function shownUpFront(question: ScreeningQuestion, gate: ScreeningQuestion | null, input: ScreeningFormInput): boolean {
  if (questionIsVisible(question, input.heldAnswers, input.questions)) return true;
  if (!gate || question.showIf?.questionKey !== gate.questionKey) return false;
  const passing = (gate.options ?? []).map((option) => option.value).filter((value) => !gate.endOn?.values.includes(value));
  return passing.length > 0 && passing.every((value) => question.showIf!.values.includes(value));
}

function carriable(question: ScreeningQuestion): boolean {
  if (question.kind === "free_text") return true;
  const options = question.options ?? [];
  return options.length > 0 && options.length <= FORM_OPTIONS_MAX && options.every(optionFits);
}

/** The questions this applicant's form carries: the gate, then the rest in his order. */
export function questionsOnForm(input: ScreeningFormInput): { gate: ScreeningQuestion | null; rest: ScreeningQuestion[] } {
  const open = input.questions.filter((question) => !(question.questionKey in input.heldAnswers) && carriable(question));
  const gate = gateOf(open, input);
  const rest = open.filter((question) => question !== gate && shownUpFront(question, gate, input));
  return { gate, rest: rest.slice(0, FORM_SLOT_COUNT) };
}

/** How many questions the form would ask: none when only typed ones are left, as page 1 cannot hold one. */
export function formQuestionCount(input: ScreeningFormInput): number {
  const { gate, rest } = questionsOnForm(input);
  if (input.builtIns.size === 0 && !gate) return 0;
  return input.builtIns.size + rest.length + (gate ? 1 : 0);
}

/** What choosing a region does to the area question: its list, a box to type in, or nothing. */
function areaState(input: ScreeningFormInput, regionCode: string | null) {
  const asked = input.builtIns.has("area");
  const areas = regionCode ? input.areaMenus.get(regionCode) : undefined;
  // One name too long for the form and WhatsApp refuses the whole message: that region types its area.
  const menu = areas && menuOptions(areas).every(optionFits) ? areas : undefined;
  return {
    area_list_show: asked && Boolean(menu),
    area_options: asked && menu ? menuOptions(menu) : UNUSED_OPTIONS,
    area_show: asked,
    area_title: menu ? formQuestionText(menu.body) : formQuestionText(input.areaTypedText),
    area_typed_show: asked && !menu,
  };
}

/** The data one message carries to the published form. Every place is filled, used or not. */
export function buildScreeningFormData(input: ScreeningFormInput): Record<string, unknown> {
  const { gate, rest } = questionsOnForm(input);
  const shows = (key: BuiltInQuestionKey) => input.builtIns.has(key);
  // Nothing about the area until a region is chosen, unless the region is already on record.
  const area = input.hasRegion
    ? areaState(input, input.regionCode)
    : { ...areaState(input, null), area_show: false, area_typed_show: false };

  const data: Record<string, unknown> = {
    ...area,
    background_options: menuOptions(input.menus.background),
    background_show: shows("background"),
    background_title: formQuestionText(input.menus.background.body),
    experience_options: menuOptions(input.menus.experience),
    experience_show: shows("experience"),
    experience_title: formQuestionText(input.menus.experience.body),
    gate_key: gate?.questionKey ?? UNUSED,
    gate_options: gate
      ? (gate.options ?? []).map((option) => ({
          ...toOption(option.value, option.title, option.description),
          "on-select-action": gateEffect(Boolean(gate.endOn?.values.includes(option.value))),
        }))
      : [{ ...UNUSED_OPTIONS[0], "on-select-action": gateEffect(false) }],
    gate_show: Boolean(gate),
    gate_stops: false,
    gate_title: gate ? formQuestionText(gate.bodyText) : UNUSED,
    page_one_is_last: rest.length === 0,
    page_two_is_last: rest.length <= FORM_SLOTS_PER_PAGE,
    region_options: menuOptions(input.menus.region).map((option) => ({
      ...option,
      "on-select-action": {
        name: "update_data",
        payload: areaState(input, option.id === FORM_OTHER_ID ? null : option.id),
      },
    })),
    region_show: shows("region"),
    region_title: formQuestionText(input.menus.region.body),
    salary_show: shows("salary"),
    salary_title: formQuestionText(input.salaryText),
    word_answer: input.words.answer,
    word_choose: input.words.choose,
    word_continue: input.words.continue,
    word_send: input.words.send,
    word_title: input.words.title,
  };

  for (let slot = 1; slot <= FORM_SLOT_COUNT; slot += 1) {
    const names = slotNames(slot);
    const question = rest[slot - 1];
    const tappable = question?.kind === "tappable";
    data[names.key] = question?.questionKey ?? UNUSED;
    data[names.title] = question ? formQuestionText(question.bodyText) : UNUSED;
    data[names.options] = tappable
      ? (question.options ?? []).map((option) => toOption(option.value, option.title, option.description))
      : UNUSED_OPTIONS;
    data[names.show] = Boolean(question);
    data[names.showChoice] = tappable;
    data[names.showText] = Boolean(question) && !tappable;
  }
  return data;
}

// ── Reading back ─────────────────────────────────────────────────────────────────────────────────

const TOKEN_PREFIX = "phx-screening:";

/** Which conversation a form belongs to. Checked against the sender's own number on arrival. */
export function screeningFormToken(sessionId: string): string {
  return `${TOKEN_PREFIX}${sessionId}`;
}

export type SubmittedForm = { sessionId: string; values: Record<string, string> };

/** Reads what WhatsApp sent back, or null when it is no screening form of ours. Never throws. */
export function parseSubmittedForm(responseJson: string | null | undefined): SubmittedForm | null {
  let raw: unknown;
  try {
    raw = JSON.parse(String(responseJson ?? ""));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const token = typeof record.flow_token === "string" ? record.flow_token : "";
  if (!token.startsWith(TOKEN_PREFIX) || token.length === TOKEN_PREFIX.length) return null;

  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    const single = Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (typeof single !== "string") continue;
    const trimmed = single.trim();
    // A place nobody filled comes back empty, or as the form's own reference to it. A "-" is kept: it is
    // how somebody with no salary answers, and an unused place names no question and no answer of ours.
    if (!trimmed || trimmed.startsWith("${")) continue;
    values[key] = trimmed;
  }
  return { sessionId: token.slice(TOKEN_PREFIX.length), values };
}

export type FormAnswers = {
  /** The conversation columns to write. Null clears the other way a question can be answered. */
  patch: Record<string, string | null>;
  answeredBuiltIns: BuiltInQuestionKey[];
  /** Answers to his own questions, stored as the chat stores them: the answer's title. */
  extras: Record<string, string>;
  /** His ending message, when an answer ended the application. */
  endedWith: string | null;
};

/**
 * The answers in a submitted form, checked one by one against what is really offered. A form arrives
 * from the applicant's phone, so nothing in it is taken on trust: an answer that is not one of ours is
 * dropped and the chat asks that question instead.
 *
 * WHAT THE FORM SAYS REPLACES WHAT THE CHAT HOLDS. The chat may have asked some of these while the form
 * was open; the form is what they filled in, checked and sent, so it is the one that counts.
 */
export function readFormAnswers(input: {
  values: Readonly<Record<string, string>>;
  /** The region on record, for a form that did not ask it. */
  regionCode: string | null;
  areasByRegion: ReadonlyMap<string, readonly string[]>;
  /** Every question, retired ones included: it may have been retired while they typed. */
  questions: readonly ScreeningQuestion[];
  /** The role they apply for: only a question it is asked today can end the application. */
  roleFamily: string | null;
}): FormAnswers {
  const { values } = input;
  const patch: Record<string, string | null> = {};
  const answeredBuiltIns: BuiltInQuestionKey[] = [];
  const take = (key: BuiltInQuestionKey, column: string, answer: string | null, others: Record<string, string | null> = {}) => {
    if (!answer) return;
    Object.assign(patch, others, { [column]: answer });
    answeredBuiltIns.push(key);
  };

  if (values.background === FORM_OTHER_ID) {
    const typed = cleanTypedAnswer(values.background_other, BACKGROUND_OTHER_MAX);
    take("background", "background_other_text", typed, { background: FORM_OTHER_ID });
  } else if (values.background && isOfferedBackground(values.background)) {
    take("background", "background", values.background, { background_other_text: null });
  }

  if (values.region === FORM_OTHER_ID) {
    take("region", "region_other_text", cleanTypedAnswer(values.region_other, REGION_OTHER_MAX), { region_code: null });
  } else if (values.region && isOfferedRegion(values.region)) {
    take("region", "region_code", values.region, { region_other_text: null });
  }

  // Judged against the region they ended on: a list belongs to one region, and an area left over from a
  // region they changed their mind about is no answer.
  const regionCode = "region_code" in patch ? patch.region_code : input.regionCode;
  if (values.area && (input.areasByRegion.get(regionCode ?? "") ?? []).includes(values.area)) {
    take("area", "area_name", values.area, { area_other_text: null });
  } else {
    take("area", "area_other_text", cleanTypedAnswer(values.area_other, AREA_OTHER_MAX), { area_name: null });
  }
  if (!("area_name" in patch) && answeredBuiltIns.includes("region") && regionCode !== input.regionCode) {
    Object.assign(patch, { area_name: null, area_other_text: null });
  }

  if (values.experience && isOfferedExperience(values.experience)) take("experience", "experience", values.experience);
  take("salary", "expected_salary", cleanTypedAnswer(values.salary, EXPECTED_SALARY_MAX));

  const extras: Record<string, string> = {};
  let endedWith: string | null = null;
  for (const place of ["gate" as const, ...Array.from({ length: FORM_SLOT_COUNT }, (_, index) => index + 1)]) {
    const names = slotNames(place);
    const question = input.questions.find((candidate) => candidate.questionKey === values[names.key]);
    if (!question || question.questionKey in extras) continue;
    if (question.kind === "free_text") {
      const typed = cleanExtraAnswerText(values[names.text]);
      if (typed) extras[question.questionKey] = typed;
      continue;
    }
    const option = (question.options ?? []).find((candidate) => candidate.value === values[names.choice]);
    if (!option) continue;
    extras[question.questionKey] = option.title;
    // The first one says goodbye; the answers after it are still read, because they gave them.
    const endsIt = question.isActive && questionAppliesToRole(question, input.roleFamily) && question.endOn?.values.includes(option.value);
    if (endsIt) endedWith ??= question.endOn?.message.trim() ? question.endOn.message : null;
  }

  return { answeredBuiltIns, endedWith, extras, patch };
}
