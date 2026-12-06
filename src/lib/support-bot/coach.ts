// Phoenix Support — the coach: given where a chat stands and what just happened, which fixed texts to send
// and whether the chat is solved or the owner's. Pure: no I/O, no clock, no model. Every branch is testable.
//
// THE ORDER OF THE VALIDATION MENU IS MEASURED, NOT GUESSED. Of the 745 validation refusals in the 30 days
// to 5 Dec 2026 on production: the timetable 41% (303), the customer's name 34% (253), the photo itself 13%
// (95), no signboard 12% (93), the location under 1% (1). "Validate again" is first because a rep holding a
// notice wants its own reason explained; the rest follow those shares.
//
// TWO GUIDES CAME FROM A REP'S OWN MESSAGES (owner, 6 Dec 2026: "how the support will answer on this
// question", then "fix the support bot's three gaps"). Her screenshot of the Google Maps notice was answered
// with the general location guide, which never says what that notice means; her "I validated and it still
// says Not validated yet" had no guide at all. Both now have their own, right after "The location". The
// second hands the chat to the owner in one tap, because only a look at the customer can say which of the
// three things the label means (not saved, being checked, refused) when the rep says she finished.
// Her third message, a list of 18 customers ("I need the validation request for … all of this is stuck"), was
// read as unsure and shown a menu. In her own list most of them had come back with "Validate again", nearly
// all for the timetable photo, and none waited on anybody. So a list of stuck customers gets one guide: there
// is no request to send, each row under To validate says what it needs, then the timetable, the other
// reasons, or the owner — whom she reaches without retyping the list.
//
// IT NEVER LOOPS. A person's own words are placed once by the understanding; twice unplaced, or once after
// "Still not working", and the chat is the owner's with everything said (owner: "keeps asking until he
// identifies the issue… if he cannot, he loop it to me").

import { LOCATION_NOT_CONFIRMED_TEXT } from "@/lib/phoenix-crm/google-place-rules";
import { VALIDATION_REFUSAL_REASON_KEYS, validationRefusalRepText, type ValidationRefusalReason } from "@/lib/phoenix-crm/validation-feedback";
import {
  SUPPORT_UNCLEAR_LIMIT,
  handoverLeavesCustomerWithOwner,
  type SupportHandoverReason,
  type SupportHelpContext,
  type SupportTap,
  type ValidationStepKey,
} from "@/lib/support-bot/rules";
import type { SupportWordingKey } from "@/lib/support-bot/wording";

// ── What the understanding hands the coach ──

export const SUPPORT_INTENTS = [
  "greeting",
  "talk_to_owner",
  "validation_again",
  "validation_timetable",
  "validation_name",
  "validation_nosign",
  "validation_photo",
  "validation_location",
  "validation_google_place",
  "validation_not_showing",
  "validation_many",
  "validation_steps",
  "validation_other",
  "other",
] as const;
export type SupportIntent = (typeof SUPPORT_INTENTS)[number];

export type SupportUnderstanding = {
  /** False when the model itself was not sure. The coach then asks with buttons instead of acting. */
  confident: boolean;
  intent: SupportIntent;
  /** Which of the nine notices the person described, when they described one. */
  reason: ValidationRefusalReason | null;
};

// ── Where a chat stands ──

export type CoachState = {
  customerId: string | null;
  customerName: string | null;
  /** True once the person has said something in their own words (typed, spoken or a photo). */
  heard: boolean;
  /** The last guide sent, for the owner's thread. */
  lastGuide: SupportWordingKey | null;
  listType: "AM" | "PM" | null;
  /** What the awaited details are for. Only meaningful while `stage` is `await_details`. */
  pendingReason: SupportHandoverReason | null;
  reason: ValidationRefusalReason | null;
  /** `await_details`: the next thing the person says goes to the owner, unread by any model. */
  stage: "chatting" | "await_details";
  step: ValidationStepKey | null;
  topic: "validation" | "other" | null;
  unclearCount: number;
};

export function initialCoachState(context: SupportHelpContext | null = null): CoachState {
  return {
    customerId: context?.customerId ?? null,
    customerName: context?.customerName ?? null,
    heard: false,
    lastGuide: null,
    listType: context?.listType ?? null,
    pendingReason: null,
    reason: context?.reason ?? null,
    stage: "chatting",
    step: context?.step ?? null,
    topic: context ? "validation" : null,
    unclearCount: 0,
  };
}

/** A state out of the database: trusted for its shape only, and repaired field by field. */
export function parseCoachState(raw: unknown): CoachState {
  const base = initialCoachState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const record = raw as Partial<Record<keyof CoachState, unknown>>;
  return {
    customerId: typeof record.customerId === "string" ? record.customerId : null,
    customerName: typeof record.customerName === "string" ? record.customerName : null,
    heard: record.heard === true,
    lastGuide: typeof record.lastGuide === "string" ? (record.lastGuide as SupportWordingKey) : null,
    listType: record.listType === "AM" || record.listType === "PM" ? record.listType : null,
    pendingReason: typeof record.pendingReason === "string" ? (record.pendingReason as SupportHandoverReason) : null,
    reason: VALIDATION_REFUSAL_REASON_KEYS.find((key) => key === record.reason) ?? null,
    stage: record.stage === "await_details" ? "await_details" : "chatting",
    step: typeof record.step === "string" ? (record.step as ValidationStepKey) : null,
    topic: record.topic === "validation" || record.topic === "other" ? record.topic : null,
    unclearCount: typeof record.unclearCount === "number" && record.unclearCount > 0 ? Math.trunc(record.unclearCount) : 0,
  };
}

// ── What happened, and what the coach decides ──

export type CoachEvent =
  /** The chat starts: from Get help (with a context) or from a first message (without one). */
  | { context: SupportHelpContext | null; kind: "open" }
  | { kind: "tap"; tap: SupportTap }
  /** Words of the person's own. `understanding` is null when no model could be asked. */
  | { kind: "said"; understanding: SupportUnderstanding | null }
  /** A photo with no words that states no problem by itself: a street photo, or one that could not be read. */
  | { kind: "photo" }
  | { kind: "ask_owner" };

export type CoachButton = { label: SupportWordingKey; tap: SupportTap };
export type CoachReply = { buttons?: CoachButton[]; key: SupportWordingKey; tokens?: Record<string, string> };
export type CoachEffect = { reason: SupportHandoverReason; type: "handover" } | { solved: true; type: "close" } | null;
export type CoachOutcome = { effect: CoachEffect; replies: CoachReply[]; state: CoachState };

const button = (label: SupportWordingKey, tap: SupportTap): CoachButton => ({ label, tap });

/** The first menu. Exported for the desk, which shows it where no ticket exists yet. */
export const SUPPORT_MAIN_MENU: readonly CoachButton[] = [
  button("btn_validation", { item: "validation", kind: "menu" }),
  button("btn_other", { item: "other", kind: "menu" }),
  button("btn_owner", { item: "owner", kind: "menu" }),
];
const MAIN_MENU: CoachButton[] = [...SUPPORT_MAIN_MENU];

const VALIDATION_MENU: CoachButton[] = [
  button("btn_val_again", { item: "again", kind: "validation" }),
  button("btn_val_timetable", { item: "timetable", kind: "validation" }),
  button("btn_val_name", { item: "name", kind: "validation" }),
  button("btn_val_nosign", { item: "nosign", kind: "validation" }),
  button("btn_val_photo", { item: "photo", kind: "validation" }),
  button("btn_val_location", { item: "location", kind: "validation" }),
  button("btn_val_google", { item: "google", kind: "validation" }),
  button("btn_val_pending", { item: "pending", kind: "validation" }),
  button("btn_val_steps", { item: "steps", kind: "validation" }),
  button("btn_val_else", { item: "else", kind: "validation" }),
];

/** The nine notices, most refused first (the same 30 days), then "it did not say". */
const REASON_ORDER: readonly ValidationRefusalReason[] = [
  "schedule_missing",
  "short_name",
  "schedule_other_name",
  "wrong_name",
  "no_signboard",
  "photo_of_paper",
  "too_dark",
  "not_at_door",
  "point_off",
];

const REASON_MENU: CoachButton[] = [
  ...REASON_ORDER.map((reason) => button(`btn_reason_${reason}`, { kind: "reason", reason })),
  button("btn_reason_unknown", { kind: "reason", reason: "unknown" }),
];

const STEP_MENU: CoachButton[] = (["customer", "where", "signboard", "location", "building", "timetable", "hours", "save"] as const).map((step) =>
  button(`btn_step_${step}`, { kind: "step", step }),
);

const SOLVED = button("btn_solved", { answer: "solved", kind: "after" });
const STUCK = button("btn_stuck", { answer: "stuck", kind: "after" });
const OWNER = button("btn_owner", { answer: "owner", kind: "after" });
const AFTER: CoachButton[] = [SOLVED, STUCK, OWNER];
/** Under the Not validated yet guide: she says she finished, so the owner looks — one tap, no second question. */
const STILL_PENDING = button("btn_still_pending", { answer: "still_pending", kind: "after" });
/** Under the several-customers guide: the reason most of hers came back with, every other reason, or the owner. */
const MANY_WAITING: CoachButton[] = [
  button("btn_reason_schedule_missing", { kind: "reason", reason: "schedule_missing" }),
  button("btn_val_again", { item: "again", kind: "validation" }),
  OWNER,
];

const NO_TIMETABLE = button("btn_no_timetable", { answer: "no_timetable", kind: "nosign" });
const NAME_NOT_ON_BOARD = button("btn_name_not_on_board", { answer: "name_not_on_board", kind: "nosign" });
const BUILDING_NO_SIGN = button("btn_building_no_sign", { answer: "building_no_sign", kind: "nosign" });
const SHARED_QUESTION: CoachButton[] = [
  button("btn_shared_yes", { answer: "shared_yes", kind: "nosign" }),
  button("btn_shared_no", { answer: "shared_no", kind: "nosign" }),
];

function guide(state: CoachState, key: SupportWordingKey, buttons: CoachButton[], tokens?: Record<string, string>): CoachOutcome {
  return {
    effect: null,
    replies: [{ buttons, key, ...(tokens ? { tokens } : {}) }],
    state: { ...state, lastGuide: key, pendingReason: null, stage: "chatting", topic: "validation", unclearCount: 0 },
  };
}

function askForDetails(state: CoachState, key: SupportWordingKey, reason: SupportHandoverReason, topic: CoachState["topic"] = state.topic): CoachOutcome {
  return { effect: null, replies: [{ key }], state: { ...state, pendingReason: reason, stage: "await_details", topic } };
}

function handover(state: CoachState, reason: SupportHandoverReason): CoachOutcome {
  return {
    effect: { reason, type: "handover" },
    // `{ticket}` is filled by the desk, which is the one that knows the number.
    replies: [{ key: handoverLeavesCustomerWithOwner(reason) ? "handover_done_customer" : "handover_done" }],
    state: { ...state, pendingReason: null, stage: "chatting" },
  };
}

function reasonGuide(state: CoachState, reason: ValidationRefusalReason | "unknown"): CoachOutcome {
  if (reason === "unknown") {
    return guide({ ...state, reason: null }, "val_again_unknown", AFTER, { appSays: LOCATION_NOT_CONFIRMED_TEXT });
  }
  const next = { ...state, reason };
  const appSays = validationRefusalRepText(reason) ?? LOCATION_NOT_CONFIRMED_TEXT;
  switch (reason) {
    // "No signboard" is a question before it is an answer: a customer inside a polyclinic needs none.
    case "no_signboard":
      return guide(next, "reason_no_signboard", SHARED_QUESTION, { appSays });
    case "schedule_missing":
      return guide(next, "reason_schedule_missing", [NO_TIMETABLE, ...AFTER], { appSays });
    case "schedule_other_name":
      return guide(next, "reason_schedule_other_name", [NAME_NOT_ON_BOARD, ...AFTER], { appSays });
    default:
      return guide(next, `reason_${reason}`, AFTER, { appSays });
  }
}

function validationItem(state: CoachState, item: Extract<SupportTap, { kind: "validation" }>["item"]): CoachOutcome {
  switch (item) {
    case "again":
      return guide(state, "val_again_menu", REASON_MENU);
    case "timetable":
      return guide(state, "guide_timetable", [NAME_NOT_ON_BOARD, NO_TIMETABLE, ...AFTER]);
    case "name":
      return guide(state, "guide_name", AFTER);
    case "nosign":
      return guide(state, "nosign_q1", SHARED_QUESTION);
    case "photo":
      return guide(state, "guide_photo", AFTER);
    case "location":
      return guide(state, "guide_location", AFTER);
    case "google":
      return guide(state, "guide_google_place", AFTER);
    case "pending":
      return guide(state, "guide_not_showing", [STILL_PENDING, SOLVED, OWNER]);
    case "steps":
      return guide(state, "val_steps", [...STEP_MENU, OWNER]);
    case "else":
      return askForDetails(state, "ask_details", "validation_other", "validation");
  }
}

function noSign(state: CoachState, answer: Extract<SupportTap, { kind: "nosign" }>["answer"]): CoachOutcome {
  switch (answer) {
    case "shared_yes":
      return guide(state, "nosign_shared", [BUILDING_NO_SIGN, NO_TIMETABLE, ...AFTER]);
    case "shared_no":
      return guide(state, "nosign_q2", [
        button("btn_plate_yes", { answer: "plate_yes", kind: "nosign" }),
        button("btn_plate_no", { answer: "plate_no", kind: "nosign" }),
      ]);
    case "plate_yes":
      return guide(state, "nosign_plate", AFTER);
    case "plate_no":
      return askForDetails(state, "nosign_handover_ask", "no_sign_no_name", "validation");
    case "no_timetable":
      return askForDetails(state, "notimetable_handover_ask", "no_timetable", "validation");
    case "name_not_on_board":
      return askForDetails(state, "name_not_on_board_ask", "name_not_on_timetable", "validation");
    case "building_no_sign":
      return askForDetails(state, "building_no_sign_ask", "building_no_sign", "validation");
  }
}

function mainMenu(state: CoachState, key: SupportWordingKey): CoachOutcome {
  return { effect: null, replies: [{ buttons: MAIN_MENU, key }], state: { ...state, pendingReason: null, stage: "chatting" } };
}

function askOwner(state: CoachState): CoachOutcome {
  // Somebody who has already said what is wrong is not asked to say it again.
  return state.heard ? handover(state, "asked_for_owner") : askForDetails(state, "owner_ask", "asked_for_owner");
}

function open(context: SupportHelpContext | null): CoachOutcome {
  const state = initialCoachState(context);
  if (!context) return mainMenu(state, "welcome");
  // The greeting names the customer only when the person's own screen named one.
  const hello: CoachReply = context.customerName ? { key: "hello_customer", tokens: { customer: context.customerName } } : { key: "welcome" };
  const next = context.reason ? reasonGuide(state, context.reason) : context.step ? guide(state, `step_${context.step}`, AFTER) : guide(state, "val_menu", VALIDATION_MENU);
  return { ...next, replies: [hello, ...next.replies] };
}

function said(state: CoachState, understanding: SupportUnderstanding | null): CoachOutcome {
  const heard = { ...state, heard: true };
  // Details the bot asked for are the owner's to read. No model is consulted about them.
  if (heard.stage === "await_details") return handover(heard, heard.pendingReason ?? "unclear");

  if (!understanding || !understanding.confident) {
    const unclearCount = heard.unclearCount + 1;
    if (unclearCount >= SUPPORT_UNCLEAR_LIMIT) return handover({ ...heard, unclearCount }, "unclear");
    const menu = heard.topic === "validation" ? { buttons: [...VALIDATION_MENU, OWNER], key: "menu_unclear" as const } : { buttons: MAIN_MENU, key: "menu_unclear" as const };
    return { effect: null, replies: [menu], state: { ...heard, unclearCount } };
  }

  switch (understanding.intent) {
    case "greeting":
      return mainMenu({ ...heard, heard: state.heard }, "welcome");
    case "talk_to_owner":
      // "I want Omar" says who, not what: ask once what it is about, unless they already said.
      return state.heard ? handover(heard, "asked_for_owner") : askForDetails({ ...heard, heard: false }, "owner_ask", "asked_for_owner");
    case "validation_again":
      return understanding.reason ? reasonGuide(heard, understanding.reason) : validationItem(heard, "again");
    case "validation_timetable":
      return validationItem(heard, "timetable");
    case "validation_name":
      return validationItem(heard, "name");
    case "validation_nosign":
      return validationItem(heard, "nosign");
    case "validation_photo":
      return validationItem(heard, "photo");
    case "validation_location":
      return validationItem(heard, "location");
    case "validation_google_place":
      return validationItem(heard, "google");
    case "validation_not_showing":
      return validationItem(heard, "pending");
    case "validation_many":
      return guide(heard, "guide_many_waiting", MANY_WAITING);
    case "validation_steps":
      return validationItem(heard, "steps");
    case "validation_other":
      return guide(heard, "val_menu", VALIDATION_MENU);
    // Phase 1 guides validation only. Anything else, described in the person's own words, is the owner's.
    case "other":
      return handover({ ...heard, topic: "other" }, "other_topic");
  }
}

export function coachStep(state: CoachState, event: CoachEvent): CoachOutcome {
  switch (event.kind) {
    case "open":
      return open(event.context);
    case "ask_owner":
      return askOwner(state);
    case "photo": {
      const heard = { ...state, heard: true };
      if (heard.stage === "await_details") return handover(heard, heard.pendingReason ?? "unclear");
      return { effect: null, replies: [{ buttons: heard.topic === "validation" ? [...VALIDATION_MENU, OWNER] : MAIN_MENU, key: "photo_received" }], state: heard };
    }
    case "said":
      return said(state, event.understanding);
    case "tap": {
      const tap = event.tap;
      switch (tap.kind) {
        case "menu":
          if (tap.item === "validation") return guide(state, "val_menu", VALIDATION_MENU);
          if (tap.item === "other") return askForDetails(state, "other_ask", "other_topic", "other");
          if (tap.item === "owner") return askOwner(state);
          return mainMenu(initialCoachState(), "new_question");
        case "validation":
          return validationItem(state, tap.item);
        case "reason":
          return reasonGuide(state, tap.reason);
        case "step":
          return guide({ ...state, step: tap.step }, `step_${tap.step}`, AFTER);
        case "nosign":
          return noSign(state, tap.answer);
        case "after":
          if (tap.answer === "solved") return { effect: { solved: true, type: "close" }, replies: [{ key: "solved_thanks" }], state: { ...state, pendingReason: null, stage: "chatting" } };
          if (tap.answer === "stuck") return askForDetails(state, "ask_details", "still_stuck");
          // She says she pressed "Validate the customer": what she already said goes to the owner as it is.
          if (tap.answer === "still_pending") return handover({ ...state, heard: true, topic: "validation" }, "validation_not_showing");
          return askOwner(state);
      }
    }
  }
}
