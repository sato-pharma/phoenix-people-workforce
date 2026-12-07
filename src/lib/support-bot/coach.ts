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
//
// AND IT HANDS OVER AS LITTLE AS IT CAN (owner, 6 Dec 2026: "when I was testing every question, it was looping
// it to Omar Gawish… I want at the narrowest scale that it loops it to me"). What a person writes after
// "Something else" or after "Still not working" is their question in their own words, the same kind of message
// as the first one, so it is labelled like the first one (`SUPPORT_LABELLED_DETAILS`) and answered when the
// label is sure and leads to an answer — never the answer that was just sent and did not work. A question the
// bot has no page for shows the menu once before it is handed over. What stays unread is what was asked FOR
// the owner: a customer's details for a place the bot cannot place, and "I want Omar Gawish".
//
// PHASE 2 — EVERYTHING ELSE EMPLOYEES ASK. "Something else" opens a menu of what the bot answers by itself
// (signing in, leave, a request's status, the payslip page, a guide page) and of the two questions that are
// not this desk's (a patient's reaction → Report It; a product or medical question → the line's Product
// Manager). An answer that needs a fact is a LOOKUP: the coach names what to read, the desk reads it
// (self-service-live.ts), and `coachResolve` turns the fact into a fixed text. The coach still never reads
// anything itself, so every branch below is testable with a made-up fact.
//
// PHASE 4 — A DETAIL ON THE PERSON'S OWN RECORD. "My mobile number or address" asks which of the two, then
// for the detail itself: one answer for a number, three short ones for an address. While `stage` is
// `await_fix` the desk reads what is typed by its own shape (fix-rules.ts) and hands the coach the result —
// no model sees it, and the coach still never reads a word. A complete answer is an effect (`fix`): the desk
// saves it for the owner and asks `coachFixResolve` what to say. Nothing is changed here, or by the bot.

import { LOCATION_NOT_CONFIRMED_TEXT } from "@/lib/phoenix-crm/google-place-rules";
import { VALIDATION_REFUSAL_REASON_KEYS, validationRefusalRepText, type ValidationRefusalReason } from "@/lib/phoenix-crm/validation-feedback";
import { SUPPORT_FIX_STEPS, type SupportFixStep, type SupportFixValue } from "@/lib/support-bot/fix-rules";
import { findSupportGuide } from "@/lib/support-bot/guides";
import {
  SUPPORT_FIX_FIELDS,
  SUPPORT_FIX_TRIES,
  SUPPORT_UNCLEAR_LIMIT,
  handoverLeavesCustomerWithOwner,
  type SupportFixField,
  type SupportHandoverReason,
  type SupportHelpContext,
  type SupportHelpItem,
  type SupportTap,
  type ValidationStepKey,
} from "@/lib/support-bot/rules";
import {
  SUPPORT_SELF_SERVICE_PATHS,
  supportCairoClock,
  supportLeaveDaysLabel,
  supportManagerLines,
  supportRequestLines,
  supportSignInLocked,
  type SupportRequestsReading,
  type SupportSignInState,
} from "@/lib/support-bot/self-service";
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
  "sign_in",
  "leave_balance",
  "request_status",
  "payslip",
  "adverse_reaction",
  "product_question",
  "record_detail",
  "how_to",
  "other",
] as const;
export type SupportIntent = (typeof SUPPORT_INTENTS)[number];

/** A page the label step may name: a guide page the owner approved, or an answer the owner saved. */
export type SupportPageRef = { key: string; kind: "guide" } | { id: string; kind: "answer" };

export type SupportUnderstanding = {
  /** False when the model itself was not sure. The coach then asks with buttons instead of acting. */
  confident: boolean;
  intent: SupportIntent;
  /** The one page, of those it was offered, that answers the message. Absent or null when none does. */
  page?: SupportPageRef | null;
  /** Which of the nine notices the person described, when they described one. */
  reason: ValidationRefusalReason | null;
};

// ── What the bot answers by itself, and what it must look up to do so ──

/** The last thing the bot answered by itself — what "Still not working" is then about. */
export const SUPPORT_SERVICES = ["signin", "leave", "requests", "payslip", "guide", "answer", "reaction", "product"] as const;
export type SupportService = (typeof SUPPORT_SERVICES)[number];

/** What the desk is asked to read before the coach can answer. */
export type SupportLookup =
  | { service: "signin" }
  | { service: "leave" }
  | { service: "requests" }
  | { service: "product" }
  /** The guide pages that may be sent today, for the "How do I…" menu. */
  | { service: "guides" }
  | { key: string; service: "guide" }
  | { id: string; service: "answer" };

/** What the desk read. `null` inside a fact always means "could not be read", never "nothing". */
export type SupportFacts =
  | { service: "signin"; signIn: SupportSignInState | null }
  | { days: number | null; service: "leave" }
  | { reading: SupportRequestsReading | null; service: "requests" }
  | { managers: string[] | null; service: "product" }
  | { guides: { key: string; title: { ar: string; en: string } }[]; service: "guides" }
  /** `live` is false when the page is not approved, was changed since, or does not exist. */
  | { key: string; live: boolean; service: "guide" }
  /** `text` is null when the answer was removed or switched off since it was offered. */
  | { id: string; service: "answer"; text: string | null };

// ── Where a chat stands ──

/** Where a correction to the person's own record stands: which detail, what is asked next, what was answered. */
export type CoachFix = { area: string | null; city: string | null; field: SupportFixField; step: SupportFixStep; tries: number };

export type CoachState = {
  customerId: string | null;
  customerName: string | null;
  /** Only while `stage` is `await_fix`; null at every other moment (`settle`). */
  fix: CoachFix | null;
  /** True once the person has said something in their own words (typed, spoken or a photo). */
  heard: boolean;
  /** The last guide sent, for the owner's thread. */
  lastGuide: SupportWordingKey | null;
  /**
   * The last guide page or saved answer sent (`guide:<key>`, `answer:<id>`), so the words written after
   * "Still not working" are never answered with the very page that did not work.
   */
  lastPage: string | null;
  listType: "AM" | "PM" | null;
  /** What the awaited details are for. Only meaningful while `stage` is `await_details`. */
  pendingReason: SupportHandoverReason | null;
  reason: ValidationRefusalReason | null;
  /**
   * `await_details`: the next thing the person says goes to the owner — read by the label step first only when
   * `pendingReason` is one of `SUPPORT_LABELLED_DETAILS`, and answered only when that reading is sure.
   * `await_fix`: the next thing they type is the detail the bot asked for, read by its shape alone.
   */
  stage: "chatting" | "await_details" | "await_fix";
  /** The last thing the bot answered by itself, so "Still not working" says what did not work. */
  service: SupportService | null;
  step: ValidationStepKey | null;
  topic: "validation" | "other" | null;
  unclearCount: number;
};

export function initialCoachState(context: SupportHelpContext | null = null): CoachState {
  return {
    customerId: context?.customerId ?? null,
    customerName: context?.customerName ?? null,
    fix: null,
    heard: false,
    lastGuide: null,
    lastPage: null,
    listType: context?.listType ?? null,
    pendingReason: null,
    reason: context?.reason ?? null,
    service: null,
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
  const fix = parseCoachFix(record.fix);
  return {
    customerId: typeof record.customerId === "string" ? record.customerId : null,
    customerName: typeof record.customerName === "string" ? record.customerName : null,
    fix: record.stage === "await_fix" ? fix : null,
    heard: record.heard === true,
    lastGuide: typeof record.lastGuide === "string" ? (record.lastGuide as SupportWordingKey) : null,
    lastPage: typeof record.lastPage === "string" && /^(?:guide|answer):[A-Za-z0-9_-]{1,64}$/.test(record.lastPage) ? record.lastPage : null,
    listType: record.listType === "AM" || record.listType === "PM" ? record.listType : null,
    pendingReason: typeof record.pendingReason === "string" ? (record.pendingReason as SupportHandoverReason) : null,
    reason: VALIDATION_REFUSAL_REASON_KEYS.find((key) => key === record.reason) ?? null,
    service: SUPPORT_SERVICES.find((service) => service === record.service) ?? null,
    // A chat said to be waiting for a detail with nothing saying which is just a chat.
    stage: record.stage === "await_details" ? "await_details" : record.stage === "await_fix" && fix ? "await_fix" : "chatting",
    step: typeof record.step === "string" ? (record.step as ValidationStepKey) : null,
    topic: record.topic === "validation" || record.topic === "other" ? record.topic : null,
    unclearCount: typeof record.unclearCount === "number" && record.unclearCount > 0 ? Math.trunc(record.unclearCount) : 0,
  };
}

function parseCoachFix(raw: unknown): CoachFix | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const field = SUPPORT_FIX_FIELDS.find((candidate) => candidate === record.field);
  const step = SUPPORT_FIX_STEPS.find((candidate) => candidate === record.step);
  // A number is one step and an address three: a pair that does not belong together is no state at all.
  if (!field || !step || (field === "mobile_number") !== (step === "mobile")) return null;
  const part = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : null);
  return { area: part(record.area), city: part(record.city), field, step, tries: typeof record.tries === "number" && record.tries > 0 ? Math.trunc(record.tries) : 0 };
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
  /**
   * Something sent while the bot waits for a detail. `typed` is false for a voice note or a picture;
   * `value` is what was typed, read as the detail asked for, or null when it is not one (fix-rules.ts).
   */
  | { kind: "fix_answer"; typed: boolean; value: string | null }
  | { kind: "ask_owner" };

/** A button says a catalogue text, or — for a guide page — that page's own title in both languages. */
export type CoachButton = { label: SupportWordingKey; tap: SupportTap } | { tap: SupportTap; title: { ar: string; en: string } };
export type CoachReply =
  /** A fixed text. `linkPath` is a Phoenix address the desk turns into the `{link}` blank. */
  | { buttons?: CoachButton[]; key: SupportWordingKey; linkPath?: string; tokens?: Record<string, string> }
  /** A guide page the owner approved, by its key. The desk sends the approved text itself (guides.ts). */
  | { buttons?: CoachButton[]; guide: string };
export type CoachEffect =
  /** `detail` is one line of fact for the owner's ticket only (which request is stuck, on whom). */
  | { detail?: string; reason: SupportHandoverReason; type: "handover" }
  | { solved: true; type: "close" }
  /** Nothing is sent yet: the desk reads this, then asks `coachResolve` what to say. */
  | { lookup: SupportLookup; type: "lookup" }
  /** Nothing is sent yet: the desk saves the change for the owner, then asks `coachFixResolve` what to say. */
  | { field: SupportFixField; type: "fix"; value: SupportFixValue }
  | null;

/** How saving a change for the owner went. `same` = the record already holds it; `waiting` = one is already with him. */
export type SupportFixResult = "failed" | "same" | "sent" | "waiting";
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

/** What "Something else" opens, in the order people need it. The last line is the way to the owner. */
const HELP_ITEM_ORDER: readonly SupportHelpItem[] = ["signin", "leave", "requests", "payslip", "details", "guides", "reaction", "product", "else"];
const HELP_MENU: CoachButton[] = HELP_ITEM_ORDER.map((item) => button(`btn_help_${item}`, { item, kind: "help" }));

/**
 * THE TOPICS WITH AN ANSWER OF THEIR OWN, AND THE PAGES THAT AGREE WITH EACH (owner, 8 Dec 2026, on question 22:
 * "Two buttons"). The label step names a topic and, beside it, the page it would send; the desk follows the
 * topic. On 7 Dec "مبيعاتي الشهر ده فين" (where are my sales this month) was read as the leave balance with
 * "Read your Sales vs Target" named beside it, sure of both, 0 runs of 4 right — the topic won, so the person was
 * sent their leave balance. When a sure topic below names a page that is NOT one of its own, the bot now asks
 * which of the two the person needs, with one button each (`topicOrPage`), and never picks one itself. A page
 * that agrees with the topic changes nothing: the topic's own answer is the person's live fact, which no page
 * can give. Every other topic — the validation helper, Report It, the Product Manager, a hello — is untouched,
 * and so is a saved answer named beside a topic (no button can carry one).
 */
export const SUPPORT_TOPIC_ANSWERS = {
  leave_balance: { item: "leave", ownPages: ["leave_report", "leave_request", "joiner_leave"] },
  payslip: { item: "payslip", ownPages: [] },
  record_detail: { item: "details", ownPages: ["my_record"] },
  request_status: { item: "requests", ownPages: ["leave_report", "other_approvals", "joiner_leave"] },
  sign_in: { item: "signin", ownPages: ["sign_in", "joiner_help"] },
} as const satisfies Partial<Record<SupportIntent, { item: SupportHelpItem; ownPages: readonly string[] }>>;
type SupportTopicWithAnswer = keyof typeof SUPPORT_TOPIC_ANSWERS;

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
    state: { ...state, lastGuide: key, pendingReason: null, service: null, stage: "chatting", topic: "validation", unclearCount: 0 },
  };
}

/** A fixed answer to an everyday question, with "That solved it / Still not working / Talk to Omar Gawish". */
function answer(state: CoachState, service: SupportService, reply: CoachReply, buttons: CoachButton[] = AFTER, lastPage: string | null = null): CoachOutcome {
  return {
    effect: null,
    replies: [{ ...reply, buttons }],
    state: { ...state, lastPage, pendingReason: null, service, stage: "chatting", topic: "other", unclearCount: 0 },
  };
}

function lookUp(state: CoachState, lookup: SupportLookup): CoachOutcome {
  return { effect: { lookup, type: "lookup" }, replies: [], state: { ...state, pendingReason: null, stage: "chatting", topic: "other" } };
}

function helpMenu(state: CoachState, key: SupportWordingKey = "help_menu"): CoachOutcome {
  return { effect: null, replies: [{ buttons: [...HELP_MENU, OWNER], key }], state: { ...state, pendingReason: null, service: null, stage: "chatting", topic: "other" } };
}

function helpItem(state: CoachState, item: SupportHelpItem): CoachOutcome {
  switch (item) {
    case "signin":
      return lookUp(state, { service: "signin" });
    case "leave":
      return lookUp(state, { service: "leave" });
    case "requests":
      return lookUp(state, { service: "requests" });
    case "payslip":
      // A link and nothing else: no figure of anybody's pay is ever sent in a chat.
      return answer(state, "payslip", { key: "payslip_link", linkPath: SUPPORT_SELF_SERVICE_PATHS.payslips });
    case "details":
      return fixMenu(state);
    case "guides":
      return lookUp(state, { service: "guides" });
    case "reaction":
      // Never discussed here and never handed over: Report It is where a reaction is recorded.
      return answer(state, "reaction", { key: "redirect_report_it", linkPath: SUPPORT_SELF_SERVICE_PATHS.reportIt }, [SOLVED, OWNER]);
    case "product":
      return lookUp(state, { service: "product" });
    case "else":
      return askForDetails(state, "other_ask", "other_topic", "other");
  }
}

// ── A detail on the person's own record ──

const FIX_MENU: CoachButton[] = SUPPORT_FIX_FIELDS.map((field) => button(`btn_fix_${field}`, { field, kind: "fix" }));

const FIX_ASK: Record<SupportFixStep, SupportWordingKey> = { area: "fix_address_area_ask", city: "fix_address_city_ask", mobile: "fix_mobile_ask", street: "fix_address_street_ask" };

function fixMenu(state: CoachState): CoachOutcome {
  return { effect: null, replies: [{ buttons: [...FIX_MENU, OWNER], key: "fix_menu" }], state: { ...state, pendingReason: null, service: null, stage: "chatting", topic: "other", unclearCount: 0 } };
}

function fixAsk(state: CoachState, fix: CoachFix, key: SupportWordingKey = FIX_ASK[fix.step]): CoachOutcome {
  return { effect: null, replies: [{ key }], state: { ...state, fix, pendingReason: null, service: null, stage: "await_fix", topic: "other", unclearCount: 0 } };
}

function fixStart(state: CoachState, field: SupportFixField): CoachOutcome {
  return fixAsk(state, { area: null, city: null, field, step: field === "mobile_number" ? "mobile" : "city", tries: 0 });
}

function fixAnswer(state: CoachState, event: Extract<CoachEvent, { kind: "fix_answer" }>): CoachOutcome {
  const fix = state.stage === "await_fix" ? state.fix : null;
  // Not waiting for a detail after all (a state saved before this build, a button pressed in between).
  if (!fix) return helpMenu(state, "menu_unclear");
  // A voice note or a picture: asked to type it, and not counted against them.
  if (!event.typed) return fixAsk(state, fix, "fix_type_it");
  if (event.value === null) {
    const tries = fix.tries + 1;
    // Twice not what was asked: the owner reads what they wrote, which the desk kept on the ticket.
    if (tries >= SUPPORT_FIX_TRIES) return handover({ ...state, heard: true, topic: "other" }, "record_detail");
    return fixAsk(state, { ...fix, tries }, fix.field === "mobile_number" ? "fix_mobile_invalid" : "fix_address_invalid");
  }
  const done = (value: SupportFixValue): CoachOutcome => ({ effect: { field: fix.field, type: "fix", value }, replies: [], state: { ...state, pendingReason: null, stage: "chatting", topic: "other" } });
  switch (fix.step) {
    case "mobile":
      return done({ mobile: event.value });
    case "city":
      return fixAsk(state, { ...fix, city: event.value, step: "area", tries: 0 });
    case "area":
      return fixAsk(state, { ...fix, area: event.value, step: "street", tries: 0 });
    case "street":
      return done({ address: event.value, area: fix.area, city: fix.city });
  }
}

/**
 * What to say once the desk tried to save the change for the owner. "Passed for approval" is said only when
 * it was saved; a save that failed becomes his ticket, so nothing the person asked for is lost.
 */
export function coachFixResolve(state: CoachState, result: SupportFixResult): CoachOutcome {
  const next: CoachState = { ...state, fix: null, pendingReason: null, service: null, stage: "chatting", topic: "other", unclearCount: 0 };
  switch (result) {
    case "sent":
      return { effect: null, replies: [{ buttons: [OWNER], key: "fix_sent" }], state: next };
    case "same":
      return { effect: null, replies: [{ buttons: [...FIX_MENU, OWNER], key: "fix_same" }], state: next };
    case "waiting":
      return { effect: null, replies: [{ buttons: [OWNER], key: "fix_waiting" }], state: next };
    case "failed":
      return handover({ ...next, heard: true }, "record_detail");
  }
}

/** What "Still not working" is about, by what the bot last answered. */
function stuckReason(state: CoachState): SupportHandoverReason {
  if (state.service === "signin") return "cannot_sign_in";
  if (state.service === "answer") return "saved_answer_not_enough";
  return "still_stuck";
}

/**
 * The asks whose answer is READ like any other message: "Something else" (`other_topic`, and
 * `validation_other` under the validation menu) and "Still not working" after a guide, a sign-in answer or a
 * saved answer. Each is the person's own question in their own words, so the label step reads it and the bot
 * answers it when it can (owner, 6 Dec 2026). Every other ask stays the owner's, unread: the customer's details
 * for a place the bot cannot place (the no-sign, no-timetable, name-not-on-board and no-sign-building asks),
 * and "I want Omar Gawish" — which says who, not what.
 */
export const SUPPORT_LABELLED_DETAILS: readonly SupportHandoverReason[] = ["other_topic", "validation_other", "still_stuck", "saved_answer_not_enough", "cannot_sign_in"];

/** True while the chat waits for details the label step may read (`SUPPORT_LABELLED_DETAILS`). */
export function supportDetailsAreLabelled(state: Pick<CoachState, "pendingReason" | "stage">): boolean {
  return state.stage === "await_details" && state.pendingReason !== null && SUPPORT_LABELLED_DETAILS.includes(state.pendingReason);
}

/** The labels whose answer is something the bot sends. Wanting the owner, a hello and a menu are not answers. */
const ANSWERED_INTENTS: ReadonlySet<SupportIntent> = new Set(SUPPORT_INTENTS.filter((intent) => intent !== "greeting" && intent !== "talk_to_owner" && intent !== "validation_other"));

/** Whether `outcome` would send again what the bot last answered — the answer "Still not working" was about. */
function repeatsTheLastAnswer(before: CoachState, outcome: CoachOutcome): boolean {
  const effect = outcome.effect;
  if (effect?.type === "lookup") {
    const lookup = effect.lookup;
    if (lookup.service === "guide") return before.service === "guide" && before.lastPage === `guide:${lookup.key}`;
    if (lookup.service === "answer") return before.service === "answer" && before.lastPage === `answer:${lookup.id}`;
    return lookup.service !== "guides" && before.service === lookup.service;
  }
  if (effect !== null) return false;
  // A fixed answer that needs no lookup (the payslip page, Report It), or a validation guide.
  if (outcome.state.service !== null && outcome.state.service === before.service) return true;
  const first = outcome.replies[0];
  const key = first && "key" in first ? first.key : null;
  return outcome.state.topic === "validation" && key !== null && key === before.lastGuide;
}

/**
 * Details the label step was allowed to read (`SUPPORT_LABELLED_DETAILS`). Answered only when the reading is
 * sure, leads to an answer, and is not the answer that was just sent; anything else is the owner's, with what
 * they wrote — never a second menu, because they have just come from one.
 */
function readDetails(state: CoachState, reason: SupportHandoverReason, understanding: SupportUnderstanding | null): CoachOutcome {
  if (!understanding || !understanding.confident || !ANSWERED_INTENTS.has(understanding.intent)) return handover(state, reason);
  if ((understanding.intent === "other" || understanding.intent === "how_to") && !understanding.page) return handover(state, reason);
  const asked = { ...state, pendingReason: null, stage: "chatting" as const, unclearCount: 0 };
  // A choice that would offer again the answer that did not work is not offered: the message reads as it did before.
  const offered = said(asked, understanding);
  const answered = choiceRepeatsTheLastAnswer(state, offered) ? said(asked, understanding, false) : offered;
  if (answered.effect?.type === "handover" || repeatsTheLastAnswer(state, answered)) return handover(state, reason);
  return answered;
}

function askForDetails(state: CoachState, key: SupportWordingKey, reason: SupportHandoverReason, topic: CoachState["topic"] = state.topic): CoachOutcome {
  return { effect: null, replies: [{ key }], state: { ...state, pendingReason: reason, stage: "await_details", topic } };
}

function handover(state: CoachState, reason: SupportHandoverReason, detail?: string, said: SupportWordingKey | null = null): CoachOutcome {
  return {
    effect: { reason, type: "handover", ...(detail ? { detail } : {}) },
    // `{ticket}` is filled by the desk, which is the one that knows the number.
    replies: [{ key: said ?? (handoverLeavesCustomerWithOwner(reason) ? "handover_done_customer" : "handover_done") }],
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

/**
 * A sure topic with an answer of its own, and a page beside it that is not one of the topic's own: one button
 * for each, and the person chooses (`SUPPORT_TOPIC_ANSWERS`). Null in every other case, which then reads as it
 * always did. Each button is the very tap the menus already carry — "My leave balance" is "Something else" →
 * "My leave balance", the page is the page — so what follows a press is exactly what follows it there.
 */
function topicOrPage(state: CoachState, understanding: SupportUnderstanding): CoachOutcome | null {
  if (!understanding.confident || !Object.hasOwn(SUPPORT_TOPIC_ANSWERS, understanding.intent)) return null;
  const topic = SUPPORT_TOPIC_ANSWERS[understanding.intent as SupportTopicWithAnswer];
  const page = understanding.page;
  if (page?.kind !== "guide" || (topic.ownPages as readonly string[]).includes(page.key)) return null;
  const guidePage = findSupportGuide(page.key);
  if (!guidePage) return null;
  const buttons: CoachButton[] = [button(`btn_help_${topic.item}`, { item: topic.item, kind: "help" }), { tap: { key: guidePage.key, kind: "guide" }, title: guidePage.title }];
  return { effect: null, replies: [{ buttons, key: "topic_or_page" }], state: { ...state, pendingReason: null, service: null, stage: "chatting", topic: "other" } };
}

/**
 * Whether one of a two-button choice's buttons is the answer that was just sent and did not work. Only after
 * "Still not working" does that matter, and there the message reads exactly as it did before the choice existed.
 */
function choiceRepeatsTheLastAnswer(before: CoachState, outcome: CoachOutcome): boolean {
  const reply = outcome.replies[0];
  if (!reply || !("key" in reply) || reply.key !== "topic_or_page") return false;
  return (reply.buttons ?? []).some(({ tap }) => {
    if (tap.kind === "guide") return before.service === "guide" && before.lastPage === `guide:${tap.key}`;
    if (tap.kind !== "help") return false;
    const service: SupportService | null = tap.item === "signin" || tap.item === "leave" || tap.item === "requests" || tap.item === "payslip" ? tap.item : null;
    return service !== null && before.service === service;
  });
}

function said(state: CoachState, understanding: SupportUnderstanding | null, offerChoice = true): CoachOutcome {
  const heard = { ...state, heard: true };
  // Details asked FOR the owner are his to read, and no model was consulted about them. The person's own
  // question after "Something else" or "Still not working" was read, and is answered when it can be.
  if (heard.stage === "await_details") {
    const reason = heard.pendingReason ?? "unclear";
    return supportDetailsAreLabelled(heard) ? readDetails(heard, reason, understanding) : handover(heard, reason);
  }

  if (!understanding || !understanding.confident) {
    const unclearCount = heard.unclearCount + 1;
    if (unclearCount >= SUPPORT_UNCLEAR_LIMIT) return handover({ ...heard, unclearCount }, "unclear");
    const buttons = heard.topic === "validation" ? [...VALIDATION_MENU, OWNER] : heard.topic === "other" ? [...HELP_MENU, OWNER] : MAIN_MENU;
    return { effect: null, replies: [{ buttons, key: "menu_unclear" }], state: { ...heard, unclearCount } };
  }

  const choice = offerChoice ? topicOrPage(heard, understanding) : null;
  if (choice) return choice;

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
    case "sign_in":
      return helpItem(heard, "signin");
    case "leave_balance":
      return helpItem(heard, "leave");
    case "request_status":
      return helpItem(heard, "requests");
    case "payslip":
      return helpItem(heard, "payslip");
    case "adverse_reaction":
      return helpItem(heard, "reaction");
    case "product_question":
      return helpItem(heard, "product");
    case "record_detail":
      return fixMenu(heard);
    case "how_to":
      // The one page the label step was sure of; with none, the pages there are, as buttons.
      return understanding.page ? pageLookup(heard, understanding.page) : helpItem(heard, "guides");
    // A question the owner answered before is sent again. Anything else shows what the bot can answer, once,
    // with the way to the owner; asked again with no page, it is his, in the person's own words.
    case "other": {
      if (understanding.page) return pageLookup(heard, understanding.page);
      const unclearCount = heard.unclearCount + 1;
      if (unclearCount >= SUPPORT_UNCLEAR_LIMIT) return handover({ ...heard, topic: "other", unclearCount }, "other_topic");
      return { effect: null, replies: [{ buttons: [...HELP_MENU, OWNER], key: "other_no_page" }], state: { ...heard, service: null, topic: "other", unclearCount } };
    }
  }
}

function pageLookup(state: CoachState, page: SupportPageRef): CoachOutcome {
  return lookUp(state, page.kind === "guide" ? { key: page.key, service: "guide" } : { id: page.id, service: "answer" });
}

/**
 * What to say once the desk has read what `lookup` asked for. `now` is only compared with a lock's end.
 * A fact that could not be read is said to be unreadable with the page that shows it — never a zero, never
 * a guess — and the two facts nobody but the owner can act on become his ticket, with the fact on it.
 */
export function coachResolve(state: CoachState, facts: SupportFacts, now: Date): CoachOutcome {
  return settle(resolveFacts(state, facts, now));
}

function resolveFacts(state: CoachState, facts: SupportFacts, now: Date): CoachOutcome {
  switch (facts.service) {
    case "signin": {
      const signIn = facts.signIn;
      const link = SUPPORT_SELF_SERVICE_PATHS.passwordReset;
      if (!signIn) return answer(state, "signin", { key: "signin_help", linkPath: link });
      // Checked first, and answered by the bot itself: the reset page asks only that the login is active and
      // has a work address, and choosing a password there clears the run-out temporary one
      // (`requestPasswordResetCode`, `completePasswordSetup`). The sign-in page still says "Ask HR" for this
      // case; this answer is what saves the person that wait, and the owner that message.
      if (signIn.temporaryPasswordExpired) return answer(state, "signin", { key: "signin_temp_expired", linkPath: link });
      if (supportSignInLocked(signIn, now)) return answer(state, "signin", { key: "signin_locked", linkPath: link, tokens: { time: supportCairoClock(signIn.lockedUntil) } });
      if (signIn.mustChoosePassword) return answer(state, "signin", { key: "signin_must_choose" });
      return answer(state, "signin", { key: "signin_help", linkPath: link });
    }
    case "leave": {
      const link = SUPPORT_SELF_SERVICE_PATHS.leaveReport;
      if (facts.days === null) return answer(state, "leave", { key: "leave_unreadable", linkPath: link });
      return answer(state, "leave", { key: "leave_balance", linkPath: link, tokens: { days: supportLeaveDaysLabel(facts.days) } });
    }
    case "requests": {
      const link = SUPPORT_SELF_SERVICE_PATHS.requests;
      const reading = facts.reading;
      if (!reading) return answer(state, "requests", { key: "requests_unreadable", linkPath: link });
      if (reading.stuck) {
        // Nothing the person can do moves it: the owner is told which request, and on whom it waits.
        const detail = `Request waiting on someone who has left: ${reading.stuck.title}${reading.stuck.waitingOn ? ` — waiting on ${reading.stuck.waitingOn}` : ""}`;
        return handover({ ...state, service: "requests", topic: "other" }, "request_stuck_on_leaver", detail, "requests_stuck_handed");
      }
      if (reading.requests.length === 0) return answer(state, "requests", { key: "requests_none", linkPath: link });
      return answer(state, "requests", { key: "requests_list", linkPath: link, tokens: { requests: supportRequestLines(reading.requests) } });
    }
    case "product": {
      const managers = facts.managers ? supportManagerLines(facts.managers) : "";
      // Named, never forwarded (owner, 6 Dec 2026): the question is the Product Manager's to answer.
      return answer(state, "product", managers ? { key: "redirect_product_manager", tokens: { managers } } : { key: "redirect_product_manager_unnamed" }, [SOLVED, OWNER]);
    }
    case "guides": {
      if (facts.guides.length === 0) return askForDetails({ ...state, service: null }, "guides_none", "other_topic", "other");
      const pages: CoachButton[] = facts.guides.map((page) => ({ tap: { key: page.key, kind: "guide" }, title: page.title }));
      return { effect: null, replies: [{ buttons: [...pages, OWNER], key: "guides_menu" }], state: { ...state, pendingReason: null, service: null, stage: "chatting", topic: "other" } };
    }
    case "guide":
      // A page pressed on an old message after the owner withdrew or changed it is not sent: ask instead.
      if (!facts.live) return askForDetails({ ...state, service: null }, "guides_none", "other_topic", "other");
      return answer(state, "guide", { guide: facts.key }, AFTER, `guide:${facts.key}`);
    case "answer":
      if (facts.text === null) return handover({ ...state, topic: "other" }, "other_topic");
      return answer(state, "answer", { key: "saved_answer", tokens: { text: facts.text } }, AFTER, `answer:${facts.id}`);
  }
}

/** The answers typed so far for a detail are kept only while the bot is still asking for it. */
function settle(outcome: CoachOutcome): CoachOutcome {
  return outcome.state.stage === "await_fix" || outcome.state.fix === null ? outcome : { ...outcome, state: { ...outcome.state, fix: null } };
}

export function coachStep(state: CoachState, event: CoachEvent): CoachOutcome {
  return settle(stepEvent(state, event));
}

function stepEvent(state: CoachState, event: CoachEvent): CoachOutcome {
  switch (event.kind) {
    case "open":
      return open(event.context);
    case "ask_owner":
      return askOwner(state);
    case "photo": {
      const heard = { ...state, heard: true };
      if (heard.stage === "await_details") return handover(heard, heard.pendingReason ?? "unclear");
      return { effect: null, replies: [{ buttons: heard.topic === "validation" ? [...VALIDATION_MENU, OWNER] : heard.topic === "other" ? [...HELP_MENU, OWNER] : MAIN_MENU, key: "photo_received" }], state: heard };
    }
    case "said":
      return said(state, event.understanding);
    case "fix_answer":
      return fixAnswer(state, event);
    case "tap": {
      const tap = event.tap;
      switch (tap.kind) {
        case "menu":
          if (tap.item === "validation") return guide(state, "val_menu", VALIDATION_MENU);
          if (tap.item === "other") return helpMenu(state);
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
        case "help":
          return helpItem(state, tap.item);
        case "guide":
          return lookUp(state, { key: tap.key, service: "guide" });
        case "fix":
          return fixStart(state, tap.field);
        case "after":
          if (tap.answer === "solved") return { effect: { solved: true, type: "close" }, replies: [{ key: "solved_thanks" }], state: { ...state, pendingReason: null, stage: "chatting" } };
          if (tap.answer === "stuck") return askForDetails(state, "ask_details", stuckReason(state));
          // She says she pressed "Validate the customer": what she already said goes to the owner as it is.
          if (tap.answer === "still_pending") return handover({ ...state, heard: true, topic: "validation" }, "validation_not_showing");
          return askOwner(state);
      }
    }
  }
}
