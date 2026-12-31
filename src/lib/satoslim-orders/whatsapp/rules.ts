/**
 * THE SATOSLIM ORDER-CONFIRMATION BOT — its rules, with no database, no network and no clock of its own.
 *
 * The owner (6 Dec 2026): "once a customer submits an order, he receives an automated WhatsApp message confirming his
 * order with the quantity he ordered, exactly like the screening WhatsApp. It confirms the order and keeps asking him
 * questions. I want to be in control of what it can reply on a separate page."
 *
 *   1. A buyer orders on the agency's Easy Orders store; the order sync copies the order into Phoenix.
 *   2. If the switch on /admin/satoslim/whatsapp is ON (it starts OFF: the agency may already confirm through
 *      EasyConfirm), Phoenix sends the approved Meta template from the Recruitment line: first name, units, total,
 *      and three quick-reply buttons — confirm, change, cancel.
 *   3. Confirm → the order is confirmed and the chat ends with ONE message and two buttons, العروض والأسعار and سؤال طبي
 *      (owner, 8 Dec 2026: no language question, no questions after confirm). Change → "what should change?", the typed
 *      answer is kept, then the two buttons. Cancel → the cancellation is acknowledged. Phoenix passes the decision and a
 *      picked offer to Easy Orders (easy-orders-writes.ts). Every message is Arabic.
 *
 * 🔴 EVERY WORD THE BUYER READS IS THE OWNER'S, EDITED ON THAT PAGE. The defaults below are only what is sent while no
 * row says otherwise — an ABSENT row or a NULL column means the code default, reset is a DELETE, and no default text is
 * ever copied into the database (the same rule as the recruitment bot's screening questions).
 *
 * 🔴 ONE TEMPLATE PER ORDER, NEVER TWO. The conversation row is the claim (unique on the order), so a second run that
 * loses the insert race sends nothing. A buyer gets at most three templates a Cairo day, whatever they order.
 *
 * Pure so tests/satoslim-whatsapp.test.ts can load it.
 */

import { buildTemplateMessage, type InboxTemplate } from "@/lib/whatsapp-inbox/graph";
import { SATOSLIM_HEALTH_ANSWERS, type SatoslimHealthKey } from "../health-answers";
import { addressFormMessage, addressFormTokenIn, asksForAddressChange, heldAddressForm, type SatoslimAddressFormOffer } from "./address-form";
import { SATOSLIM_REMINDER_UNDELIVERED_PREFIX, SATOSLIM_UNDELIVERED_PREFIX } from "./delivery-shape";
import { healthAnswersFor, healthConditionsIn, withoutAPress } from "./health-conditions";

// ── Limits (Meta's own, so a message is refused here with a sentence rather than by Meta with a code) ──

/** Interactive body and template body. */
export const SATOSLIM_BODY_MAX = 1024;
/** A reply button's title (Meta: 20). The template's quick replies allow 25; 20 keeps both shapes valid. */
export const SATOSLIM_BUTTON_MAX = 20;
/** A list row's title (Meta: 24). */
export const SATOSLIM_LIST_ROW_MAX = 24;
export const SATOSLIM_LIST_ROWS_MAX = 10;
/** A typed answer is kept up to this many characters. */
export const SATOSLIM_ANSWER_MAX = 1000;

/** Two hours: an order older than this when the bot first sees it is never greeted — a late "please confirm" confuses. */
export const SATOSLIM_GREET_WITHIN_MS = 2 * 60 * 60 * 1000;
/** At most this many templates to one WhatsApp number in one Cairo day. */
export const SATOSLIM_TEMPLATES_PER_DAY = 3;
/** A reply is routed to the bot only while the template it answers is at most this old. */
export const SATOSLIM_ROUTE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export const SATOSLIM_TEMPLATE_EVENT = "satoslim_order_confirmation_template";
export const SATOSLIM_REPLY_EVENT = "satoslim_order_bot_reply";

// ── The template ──

export const SATOSLIM_DEFAULT_TEMPLATE_NAME = "satoslim_order_confirmation";
export const SATOSLIM_DEFAULT_TEMPLATE_LANGUAGE = "ar";

/** {{1}} first name, {{2}} units, {{3}} total in EGP (shipping included). */
export const SATOSLIM_DEFAULT_TEMPLATE_BODY =
  "أهلاً {{1}} 👋\nاستلمنا طلبك من ساتوسليم: {{2}} علبة، والإجمالي {{3}} جنيه شامل الشحن.\nتحب نأكد الطلب؟";

export type SatoslimDecision = "confirmed" | "change" | "cancel";

export type SatoslimButtonLabels = { confirm: string; change: string; cancel: string };

export const SATOSLIM_DEFAULT_BUTTONS: SatoslimButtonLabels = {
  cancel: "إلغاء الطلب",
  change: "تعديل الطلب",
  confirm: "تأكيد الطلب",
};

/**
 * The payload each button carries back. Set at SEND time on the template (and as the id on the in-chat copy of the
 * three buttons), so a reworded button still reads as the same decision.
 */
export const SATOSLIM_DECISION_PAYLOADS: Record<SatoslimDecision, string> = {
  cancel: "SATOSLIM_CANCEL",
  change: "SATOSLIM_CHANGE",
  confirmed: "SATOSLIM_CONFIRM",
};

/** The example Meta reviews the template with. */
export const SATOSLIM_TEMPLATE_EXAMPLE = ["أحمد", "2", "1,250"] as const;

// ── The reminder and the team alert (owner, 7 Dec 2026) ──

/**
 * The Satoslim team's line. The owner (7 Dec 2026): a buyer who needs a person is told to call or WhatsApp this
 * number, and the bot alerts it; OF-0001 is the one responsible for those buyers.
 */
export const SATOSLIM_TEAM_PHONE = "01050277042";
export const SATOSLIM_TEAM_WA_ID = "201050277042";

export const SATOSLIM_REMINDER_EVENT = "satoslim_order_reminder_template";
export const SATOSLIM_ALERT_EVENT = "satoslim_team_alert_template";

/**
 * One reminder to a buyer who never answered the first message: the same three blanks and the same three buttons, so
 * a tap on it is read exactly like a tap on the first message. Meta keeps one template per name: a reworded one goes
 * in under a new name (_v2).
 */
export const SATOSLIM_REMINDER_TEMPLATE = {
  body: "أهلاً {{1}} 🌿\nلسه مستنيين ردك على طلب ساتوسليم: {{2}} علبة، والإجمالي {{3}} جنيه شامل الشحن.\nتحب نأكد الطلب؟",
  language: "ar",
  name: "satoslim_order_reminder",
} as const;

/** {{1}} the order number, {{2}} the buyer's own words. Never the buyer's name, phone or address. */
export const SATOSLIM_ALERT_TEMPLATE = {
  body: "تنبيه من بوت ساتوسليم: عميل محتاج حد من الفريق يكلمه.\nرقم الطلب: {{1}}\nرسالة العميل: {{2}}\nبيانات العميل في ملف الطلبات على فينيكس. الرسالة دي آلية، والرد عليها هنا مش بيوصل للعميل.",
  language: "ar",
  name: "satoslim_team_alert",
} as const;
export const SATOSLIM_ALERT_EXAMPLE = ["25412", "الاوردر اتأخر ومحدش بيرد عليا"] as const;

/** A silent buyer is reminded once, this long after the first message at the earliest ... */
export const SATOSLIM_REMIND_AFTER_MS = 3 * 60 * 60 * 1000;
/** ... and never later than this: a "please confirm" a day late confuses. */
export const SATOSLIM_REMIND_BEFORE_MS = 20 * 60 * 60 * 1000;
/** Reminders go out from 10:00 up to 21:00 Cairo, never at night. */
export const SATOSLIM_REMIND_HOURS = { from: 10, until: 21 } as const;
/** The team is alerted about one chat at most once in this long. */
export const SATOSLIM_ALERT_EVERY_MS = 6 * 60 * 60 * 1000;

export type SatoslimSettingsRow = {
  enabled?: boolean | null;
  smart_replies?: boolean | null;
  reminder_enabled?: boolean | null;
  team_alerts?: boolean | null;
  address_form_enabled?: boolean | null;
  address_form_id?: string | null;
  address_form_name?: string | null;
  reorder_enabled?: boolean | null;
  reorder_daily_cap?: number | null;
  template_name?: string | null;
  template_language?: string | null;
  template_body?: string | null;
  button_confirm?: string | null;
  button_change?: string | null;
  button_cancel?: string | null;
  updated_by_hr_id?: string | null;
  updated_at?: string | null;
};

export type SatoslimSettings = {
  enabled: boolean;
  /** The AI reading of what the rules cannot read, and its replies. On unless the owner switched it off. */
  smartReplies: boolean;
  /** One reminder to a buyer who never answered the first message. OFF until the owner switches it on. */
  reminderEnabled: boolean;
  /** A WhatsApp alert to the Satoslim team's line when a buyer needs a person. On unless he switched it off. */
  teamAlerts: boolean;
  /** The small address form inside the chat. OFF until the owner switches it on, and silent until he publishes it. */
  addressFormEnabled: boolean;
  /** The published form's id on Meta, and the design it was published from; null = never published. */
  addressFormId: string | null;
  addressFormName: string | null;
  /** One paid message before the boxes run out (reorder.ts). OFF until the owner switches it on. */
  reorderEnabled: boolean;
  /** The most of those messages in one Cairo day. */
  reorderDailyCap: number;
  templateName: string;
  templateLanguage: string;
  /** What goes to Meta: the owner's wording, else the default. */
  templateBody: string;
  buttons: SatoslimButtonLabels;
  /** True where the owner saved his own wording. */
  customised: { body: boolean; confirm: boolean; change: boolean; cancel: boolean };
  updatedByHrId: string | null;
  updatedAt: string | null;
};

function clean(value: string | null | undefined): string | null {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed : null;
}

/** The reorder reminder's daily cap: what it starts at, and the most the owner may set. */
export const SATOSLIM_REORDER_CAP_DEFAULT = 20;
export const SATOSLIM_REORDER_CAP_MAX = 100;

/** A missing or unreadable row is the defaults — and the switch OFF. */
export function settingsFromRow(row: SatoslimSettingsRow | null | undefined): SatoslimSettings {
  const body = clean(row?.template_body);
  const confirm = clean(row?.button_confirm);
  const change = clean(row?.button_change);
  const cancel = clean(row?.button_cancel);
  const cap = row?.reorder_daily_cap;
  return {
    addressFormEnabled: row?.address_form_enabled === true,
    addressFormId: clean(row?.address_form_id),
    addressFormName: clean(row?.address_form_name),
    buttons: {
      cancel: cancel ?? SATOSLIM_DEFAULT_BUTTONS.cancel,
      change: change ?? SATOSLIM_DEFAULT_BUTTONS.change,
      confirm: confirm ?? SATOSLIM_DEFAULT_BUTTONS.confirm,
    },
    customised: { body: Boolean(body), cancel: Boolean(cancel), change: Boolean(change), confirm: Boolean(confirm) },
    enabled: row?.enabled === true,
    reminderEnabled: row?.reminder_enabled === true,
    reorderDailyCap: typeof cap === "number" && Number.isInteger(cap) && cap >= 1 && cap <= SATOSLIM_REORDER_CAP_MAX ? cap : SATOSLIM_REORDER_CAP_DEFAULT,
    reorderEnabled: row?.reorder_enabled === true,
    smartReplies: row?.smart_replies !== false,
    teamAlerts: row?.team_alerts !== false,
    templateBody: body ?? SATOSLIM_DEFAULT_TEMPLATE_BODY,
    templateLanguage: clean(row?.template_language) ?? SATOSLIM_DEFAULT_TEMPLATE_LANGUAGE,
    templateName: clean(row?.template_name) ?? SATOSLIM_DEFAULT_TEMPLATE_NAME,
    updatedAt: row?.updated_at ?? null,
    updatedByHrId: row?.updated_by_hr_id ?? null,
  };
}

const POSITIONAL = /\{\{\s*([^}]*?)\s*\}\}/g;

/** Every reason Meta would refuse this wording, in plain words. Empty = submittable. */
export function templateViolations(input: { name: string; language: string; body: string; buttons: SatoslimButtonLabels }): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9_]{1,512}$/.test(input.name.trim())) {
    problems.push("The template name may use only small English letters, numbers and _ (for example satoslim_order_confirmation_v2).");
  }
  // The chat is Arabic only (owner, 8 Dec 2026: "no English at all"), so the template is too.
  if (input.language.trim() !== "ar") problems.push("The template is Arabic (ar): the chat has no English since 8 Dec 2026.");
  const body = input.body.trim();
  if (!body) problems.push("Write the message.");
  if (body.length > SATOSLIM_BODY_MAX) problems.push(`The message can be at most ${SATOSLIM_BODY_MAX} characters.`);
  const seen = new Set<string>();
  for (const match of body.matchAll(POSITIONAL)) {
    const name = match[1] ?? "";
    if (!["1", "2", "3"].includes(name)) problems.push(`{{${name}}} is not one of the three blanks: {{1}} first name, {{2}} units, {{3}} total.`);
    else seen.add(name);
  }
  for (const needed of ["1", "2", "3"]) {
    if (!seen.has(needed)) problems.push(`Keep {{${needed}}} in the message (${needed === "1" ? "the first name" : needed === "2" ? "the units" : "the total"}).`);
  }
  if (/^\{\{|\}\}$/.test(body)) problems.push("The message may not start or end with a blank — Meta refuses it.");
  const labels = [input.buttons.confirm, input.buttons.change, input.buttons.cancel].map((label) => label.trim());
  labels.forEach((label, index) => {
    const which = ["confirm", "change", "cancel"][index];
    if (!label) problems.push(`Write the ${which} button.`);
    if (label.length > SATOSLIM_BUTTON_MAX) problems.push(`The ${which} button can be at most ${SATOSLIM_BUTTON_MAX} characters.`);
  });
  if (new Set(labels.map(normaliseArabic)).size !== labels.length) problems.push("The three buttons must read differently.");
  return problems;
}

/** The request body for POST /{business-account}/message_templates. */
export function templateSubmissionRequest(settings: Pick<SatoslimSettings, "templateName" | "templateLanguage" | "templateBody" | "buttons">): Record<string, unknown> {
  return {
    category: "UTILITY",
    components: [
      { example: { body_text: [[...SATOSLIM_TEMPLATE_EXAMPLE]] }, text: settings.templateBody.trim(), type: "BODY" },
      {
        buttons: [settings.buttons.confirm, settings.buttons.change, settings.buttons.cancel].map((text) => ({ text: text.trim(), type: "QUICK_REPLY" })),
        type: "BUTTONS",
      },
    ],
    language: settings.templateLanguage,
    name: settings.templateName,
  };
}

/** The request body that submits the reminder for Meta's review: the first message's own three buttons. */
export function reminderSubmissionRequest(buttons: SatoslimButtonLabels): Record<string, unknown> {
  return templateSubmissionRequest({ buttons, templateBody: SATOSLIM_REMINDER_TEMPLATE.body, templateLanguage: SATOSLIM_REMINDER_TEMPLATE.language, templateName: SATOSLIM_REMINDER_TEMPLATE.name });
}

/** The request body that submits the team alert for Meta's review. No buttons. */
export function alertSubmissionRequest(): Record<string, unknown> {
  return {
    category: "UTILITY",
    components: [{ example: { body_text: [[...SATOSLIM_ALERT_EXAMPLE]] }, text: SATOSLIM_ALERT_TEMPLATE.body, type: "BODY" }],
    language: SATOSLIM_ALERT_TEMPLATE.language,
    name: SATOSLIM_ALERT_TEMPLATE.name,
  };
}

/** What the order puts into the three blanks. */
export type SatoslimOrderForMessage = {
  easy_orders_id: string;
  order_number: number;
  ordered_at: string;
  units: number;
  total_value: number;
  customer_first_name: string | null;
  customer_phone: string | null;
  governorate?: string | null;
};

const MONEY = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

export function formatEgp(value: number): string {
  return MONEY.format(Number.isFinite(value) ? value : 0);
}

/** A buyer with no first name on the order is greeted as a customer, never as a blank (Meta refuses an empty blank). */
export const SATOSLIM_NAME_FALLBACK = "عميلنا";

export function templateValues(order: SatoslimOrderForMessage): Record<string, string> {
  return {
    "body:1": clean(order.customer_first_name) ?? SATOSLIM_NAME_FALLBACK,
    "body:2": String(Math.max(0, Math.trunc(order.units || 0))),
    "body:3": formatEgp(order.total_value),
  };
}

/** The Cloud API message: the approved template by name and language, the three blanks, and the buttons' payloads. */
export function satoslimTemplateMessage(
  settings: Pick<SatoslimSettings, "templateName" | "templateLanguage" | "templateBody">,
  order: SatoslimOrderForMessage,
): Record<string, unknown> & { type: string } {
  const template: InboxTemplate = {
    bodyFields: ["1", "2", "3"].map((name) => ({ example: null, key: `body:${name}`, label: `Message blank ${name}`, name })),
    bodyText: settings.templateBody,
    category: "UTILITY",
    footerText: null,
    headerFields: [],
    headerText: null,
    language: settings.templateLanguage,
    name: settings.templateName,
    parameterFormat: "positional",
    unsupportedReason: null,
  };
  const message = buildTemplateMessage(template, templateValues(order));
  const inner = message.template as { components?: Array<Record<string, unknown>> };
  const decisions: SatoslimDecision[] = ["confirmed", "change", "cancel"];
  inner.components = [
    ...(inner.components ?? []),
    ...decisions.map((decision, index) => ({
      index: String(index),
      parameters: [{ payload: SATOSLIM_DECISION_PAYLOADS[decision], type: "payload" }],
      sub_type: "quick_reply",
      type: "button",
    })),
  ];
  return message;
}

// ── The reminder and the team alert, as sent ──

/** The reminder as the Cloud API sends it: the approved reminder, the order's three blanks, the buttons' payloads. */
export function satoslimReminderMessage(order: SatoslimOrderForMessage): Record<string, unknown> & { type: string } {
  return satoslimTemplateMessage({ templateBody: SATOSLIM_REMINDER_TEMPLATE.body, templateLanguage: SATOSLIM_REMINDER_TEMPLATE.language, templateName: SATOSLIM_REMINDER_TEMPLATE.name }, order);
}

/** The team alert: the order number and the buyer's words on one line (Meta refuses a line break inside a blank). */
export function satoslimAlertMessage(orderNumber: number | null, words: string): Record<string, unknown> & { type: string } {
  const template: InboxTemplate = {
    bodyFields: ["1", "2"].map((name) => ({ example: null, key: `body:${name}`, label: `Message blank ${name}`, name })),
    bodyText: SATOSLIM_ALERT_TEMPLATE.body,
    category: "UTILITY",
    footerText: null,
    headerFields: [],
    headerText: null,
    language: SATOSLIM_ALERT_TEMPLATE.language,
    name: SATOSLIM_ALERT_TEMPLATE.name,
    parameterFormat: "positional",
    unsupportedReason: null,
  };
  return buildTemplateMessage(template, { "body:1": orderNumber === null ? "—" : String(orderNumber), "body:2": words.replace(/\s+/g, " ").trim().slice(0, 300) || "—" });
}

/** True for a chat whose buyer never answered the first message and is due the one reminder. Pure. */
export function reminderDue(
  row: { status: string; template_sent_at: string | null; last_inbound_at: string | null; reminder_sent_at?: string | null },
  now: Date,
): boolean {
  if (row.status !== "sent" || row.last_inbound_at || row.reminder_sent_at || !row.template_sent_at) return false;
  const age = now.getTime() - Date.parse(row.template_sent_at);
  return Number.isFinite(age) && age >= SATOSLIM_REMIND_AFTER_MS && age <= SATOSLIM_REMIND_BEFORE_MS;
}

const CAIRO_HOUR = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Africa/Cairo" });

/** True from 10:00 up to 21:00 Cairo. */
export function reminderHour(now: Date): boolean {
  const hour = Number(CAIRO_HOUR.format(now));
  return hour >= SATOSLIM_REMIND_HOURS.from && hour < SATOSLIM_REMIND_HOURS.until;
}

/** True when the team has not been alerted about this chat in the last six hours. */
export function alertDue(answers: SatoslimAnswers, now: Date): boolean {
  const last = typeof answers.alerted_at === "string" ? Date.parse(answers.alerted_at) : Number.NaN;
  return !Number.isFinite(last) || now.getTime() - last >= SATOSLIM_ALERT_EVERY_MS;
}

// ── What the bot could not answer ──

/** `at` is the buyer's last message in that chat: what "Answered" is pressed through. */
export type SatoslimUnanswered = { chatId: string | null; orderNumber: number | null; at: string | null; text: string };

const WAITING_LISTS = ["needs_human", "unanswered"] as const;

/**
 * Stamps the words this turn passed to the team with the turn's own time (`answers.asked_at`), so a question asked after
 * the team pressed "Answered" waits again. `at` is the same value the turn saves as last_inbound_at. Pure.
 */
export function withAskedAt(before: SatoslimAnswers, after: SatoslimAnswers, at: string): SatoslimAnswers {
  const passedOn = WAITING_LISTS.flatMap((key) => {
    const list: unknown = after[key];
    return list !== before[key] && Array.isArray(list) && typeof list.at(-1) === "string" ? [list.at(-1) as string] : [];
  });
  if (passedOn.length === 0) return after;
  const held = Array.isArray(after.asked_at) ? (after.asked_at as unknown[]) : [];
  const kept = held.filter((entry) => !passedOn.includes(String((entry as { text?: unknown } | null)?.text ?? "")));
  return { ...after, asked_at: [...kept, ...[...new Set(passedOn)].map((text) => ({ at, text }))].slice(-ASKED_AT_KEPT) };
}

/** More than the two lists hold together, so a waiting question never loses its time. */
const ASKED_AT_KEPT = 40;

/**
 * The words of one list that still wait for the team: all of them until somebody presses "Answered", then only those
 * asked after the message it was pressed through. A question with no time was asked before times were kept, so any press
 * answers it. Pure.
 */
export function stillWaiting(answers: SatoslimAnswers | null | undefined, key: (typeof WAITING_LISTS)[number], answeredThrough: string | null | undefined): string[] {
  const stored: unknown = answers?.[key];
  const words = (Array.isArray(stored) ? (stored as unknown[]) : []).filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
  if (!answeredThrough) return words;
  const times = Array.isArray(answers?.asked_at) ? (answers.asked_at as Array<{ at?: unknown; text?: unknown } | null>) : [];
  const through = Date.parse(answeredThrough);
  return [...new Set(words)].filter((word) => times.some((entry) => entry?.text === word && typeof entry.at === "string" && Date.parse(entry.at) > through));
}

/**
 * The questions the bot passed to the team and nobody marked answered, newest chat first, each once — what OF-0001
 * answers, and what the owner reads to decide which facts to type into "What the bot knows". Pure.
 */
export function collectUnanswered(
  rows: ReadonlyArray<{ id?: string; answers: SatoslimAnswers | null; order_number: number | null; last_inbound_at: string | null; team_answered_through?: string | null }>,
  limit = 30,
): SatoslimUnanswered[] {
  const seen = new Set<string>();
  const out: SatoslimUnanswered[] = [];
  const newestFirst = [...rows].sort((a, b) => String(b.last_inbound_at ?? "").localeCompare(String(a.last_inbound_at ?? "")));
  for (const row of newestFirst) {
    for (const entry of stillWaiting(row.answers, "unanswered", row.team_answered_through).reverse()) {
      const text = entry.trim();
      const key = normaliseArabic(text);
      if (!text || seen.has(key)) continue;
      seen.add(key);
      out.push({ at: row.last_inbound_at, chatId: row.id ?? null, orderNumber: row.order_number, text });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// ── Starting a conversation ──

/** Why the whole run sends nothing, in words; null = the run may send. */
export function startGateRefusal(input: { enabled: boolean; production: boolean; hasToken: boolean; hasLine: boolean }): string | null {
  if (!input.enabled) return "The switch on the Satoslim WhatsApp page is off.";
  if (!input.production) return "Only production sends to buyers.";
  if (!input.hasToken) return "WhatsApp is not connected on this server (no access token).";
  if (!input.hasLine) return "The Recruitment line's phone number id is not set.";
  return null;
}

/** "+201001234567" → "201001234567". Null when it cannot be a WhatsApp number. */
export function waIdFromPhone(phone: string | null | undefined): string | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return /^\d{10,15}$/.test(digits) ? digits : null;
}

export type SatoslimSkipReason = "no_phone" | "too_old" | "daily_cap" | "replacement";

export const SATOSLIM_SKIP_WORDS: Record<SatoslimSkipReason, string> = {
  daily_cap: `This number already had ${SATOSLIM_TEMPLATES_PER_DAY} confirmations today (Cairo).`,
  no_phone: "The order has no usable phone number.",
  too_old: "The order was placed more than 2 hours before Phoenix saw it.",
  replacement: "Phoenix made this order in place of an earlier one, with the offer its buyer picked on WhatsApp; the buyer already answered there.",
};

/** One order's verdict once the run is allowed to send. */
export function orderSkipReason(order: Pick<SatoslimOrderForMessage, "customer_phone" | "ordered_at">, input: { now: Date; sentTodayToNumber: number }): SatoslimSkipReason | null {
  if (!waIdFromPhone(order.customer_phone)) return "no_phone";
  const placed = Date.parse(order.ordered_at);
  if (!Number.isFinite(placed) || input.now.getTime() - placed > SATOSLIM_GREET_WITHIN_MS) return "too_old";
  if (input.sentTodayToNumber >= SATOSLIM_TEMPLATES_PER_DAY) return "daily_cap";
  return null;
}

const CAIRO_DAY = new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "Africa/Cairo", year: "numeric" });

export function cairoDay(date: Date): string {
  return CAIRO_DAY.format(date);
}

/** Statuses that mean a template was sent or is being sent — the ones the daily cap counts. */
const COUNTED_STATUSES = new Set(["claimed", "sent", "open", "done"]);

export function sendsTodayToNumber(rows: Array<{ status: string; created_at: string }>, now: Date): number {
  const today = cairoDay(now);
  return rows.filter((row) => COUNTED_STATUSES.has(row.status) && cairoDay(new Date(row.created_at)) === today).length;
}

/**
 * 🔴 THE DAILY CAP HOLDS UNDER OVERLAPPING RUNS (19 Dec 2026 audit: the cap was read before the claim, so two runs
 * could each greet the same number past 3). Asked AFTER this run's claim, on a fresh read of the number's chats:
 * today's counted chats are ranked by when they were made (then id), the same order for every run, and a claim
 * ranked past SATOSLIM_TEMPLATES_PER_DAY sends nothing. A claim the read does not show (no id) is never refused. Pure.
 */
export function claimOverDailyCap(rows: ReadonlyArray<{ id?: string; status: string; created_at: string }>, claimId: string, now: Date): boolean {
  const today = cairoDay(now);
  const ranked = rows
    .filter((row) => row.id && COUNTED_STATUSES.has(row.status) && cairoDay(new Date(row.created_at)) === today)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || String(a.id).localeCompare(String(b.id)));
  const rank = ranked.findIndex((row) => row.id === claimId);
  return rank >= SATOSLIM_TEMPLATES_PER_DAY;
}

// ── Routing a reply to the bot ──

export type SatoslimConversationStatus = "claimed" | "sent" | "open" | "done" | "failed" | "skipped";

/**
 * Sent and open chats are routed so the answers reach the bot; a DONE chat too, so a buyer's "thank you" after the
 * closing reply is answered once by the bot rather than by the recruitment pipeline (which would ask a buyer for a CV).
 */
const ROUTED_STATUSES = new Set<string>(["sent", "open", "done"]);

export function isRoutableConversation(conversation: { status: string; template_sent_at: string | null }, now: Date): boolean {
  if (!ROUTED_STATUSES.has(conversation.status) || !conversation.template_sent_at) return false;
  const sent = Date.parse(conversation.template_sent_at);
  return Number.isFinite(sent) && now.getTime() - sent <= SATOSLIM_ROUTE_WINDOW_MS && sent <= now.getTime() + 60_000;
}

/** The newest routable chat for one number, if any — a buyer with two orders answers the newer one. */
export function pickConversation<T extends { status: string; template_sent_at: string | null }>(rows: T[], now: Date): T | null {
  return (
    rows
      .filter((row) => isRoutableConversation(row, now))
      .sort((a, b) => Date.parse(b.template_sent_at ?? "") - Date.parse(a.template_sent_at ?? ""))[0] ?? null
  );
}

/** One inbound message on the Recruitment line, in the only terms the bot needs. */
export type SatoslimInbound = {
  wamid: string;
  waId: string;
  /** A quick-reply payload, or the id of a tapped button or list row. */
  replyId: string | null;
  /** What the buyer typed, or the words on what they tapped. */
  text: string | null;
  messageType: string;
  phoneNumberId: string;
  /** A voice note's (or audio file's) media id and type, for the smart layer to listen to. */
  mediaId?: string | null;
  mediaMime?: string | null;
  /** What a filled-in form carried back (`nfm_reply.response_json`), unread. 🔴 It holds an address: never logged. */
  formResponse?: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function readSatoslimInbound(raw: unknown, phoneNumberId: string): SatoslimInbound | null {
  const message = asRecord(raw);
  const wamid = asText(message?.id);
  const waId = asText(message?.from);
  if (!message || !wamid || !waId) return null;
  const messageType = asText(message.type) ?? "unknown";
  let replyId: string | null = null;
  let text: string | null = null;
  if (messageType === "text") {
    text = asText(asRecord(message.text)?.body);
  } else if (messageType === "button") {
    // A tap on the TEMPLATE's quick reply: Meta sends type "button" with the send-time payload and the label.
    const button = asRecord(message.button);
    replyId = asText(button?.payload);
    text = asText(button?.text);
  } else if (messageType === "interactive") {
    const interactive = asRecord(message.interactive);
    const reply = asRecord(interactive?.button_reply) ?? asRecord(interactive?.list_reply);
    replyId = asText(reply?.id);
    text = asText(reply?.title);
    const formResponse = asText(asRecord(interactive?.nfm_reply)?.response_json);
    if (formResponse) return { formResponse, messageType, phoneNumberId, replyId: null, text: null, waId, wamid };
  } else if (messageType === "audio") {
    const audio = asRecord(message.audio);
    return { mediaId: asText(audio?.id), mediaMime: asText(audio?.mime_type), messageType, phoneNumberId, replyId, text, waId, wamid };
  }
  return { messageType, phoneNumberId, replyId, text, waId, wamid };
}

/** The senders of every message on `lineId` in a delivery (or of the `wanted` ones) — the numbers worth looking up. */
export function satoslimCandidateSenders(payload: unknown, lineId: string | null, wanted?: (inbound: SatoslimInbound) => boolean): string[] {
  const id = lineId?.trim();
  const root = asRecord(payload);
  if (!id || !root || !Array.isArray(root.entry)) return [];
  const senders = new Set<string>();
  for (const entry of root.entry) {
    for (const change of Array.isArray(asRecord(entry)?.changes) ? (asRecord(entry)!.changes as unknown[]) : []) {
      const value = asRecord(asRecord(change)?.value);
      if (String(asRecord(value?.metadata)?.phone_number_id ?? "").trim() !== id) continue;
      for (const message of Array.isArray(value?.messages) ? value.messages : []) {
        const from = asText(asRecord(message)?.from);
        const inbound = from && wanted ? readSatoslimInbound(message, id) : null;
        if (from && (!wanted || (inbound && wanted(inbound)))) senders.add(from);
      }
    }
  }
  return [...senders];
}

export type SatoslimSplit = { payload: unknown; taken: SatoslimInbound[] };

/**
 * Takes the messages on `lineId` whose sender is in `buyerWaIds` out of the delivery, modelled on the approvals line's
 * split — but per MESSAGE, not per change, because an applicant's CV and a buyer's answer can share one change.
 * Statuses (ticks) stay where they are. The very same object comes back when nothing was taken; the input is never
 * mutated.
 */
export function splitSatoslimDelivery(payload: unknown, lineId: string | null, buyerWaIds: ReadonlySet<string>): SatoslimSplit {
  const id = lineId?.trim();
  const root = asRecord(payload);
  if (!id || !root || !Array.isArray(root.entry) || buyerWaIds.size === 0) return { payload, taken: [] };
  const taken: SatoslimInbound[] = [];
  const entry = root.entry.map((rawEntry) => {
    const entryRecord = asRecord(rawEntry);
    if (!entryRecord || !Array.isArray(entryRecord.changes)) return rawEntry;
    let changed = false;
    const changes = entryRecord.changes.map((rawChange) => {
      const change = asRecord(rawChange);
      const value = asRecord(change?.value);
      if (!change || !value || !Array.isArray(value.messages)) return rawChange;
      if (String(asRecord(value.metadata)?.phone_number_id ?? "").trim() !== id) return rawChange;
      const kept = value.messages.filter((rawMessage) => {
        const from = asText(asRecord(rawMessage)?.from);
        if (!from || !buyerWaIds.has(from)) return true;
        const inbound = readSatoslimInbound(rawMessage, id);
        if (!inbound) return true;
        // A form is taken only when it is Satoslim's own: a job applicant's screening form can come from a buyer too.
        if (inbound.formResponse && !addressFormTokenIn(inbound.formResponse)) return true;
        taken.push(inbound);
        return false;
      });
      if (kept.length === value.messages.length) return rawChange;
      changed = true;
      const nextValue: Record<string, unknown> = { ...value };
      if (kept.length > 0) nextValue.messages = kept;
      else delete nextValue.messages;
      return { ...change, value: nextValue };
    });
    return changed ? { ...entryRecord, changes } : rawEntry;
  });
  if (taken.length === 0) return { payload, taken: [] };
  return { payload: { ...root, entry }, taken };
}

// ── The chat after the template (owner, 8 Dec 2026) ──

/**
 * 🔴 THE CHAT IS ARABIC, AND A TAP ON CONFIRM IS THE CONFIRMATION (owner, 8 Dec 2026: "Arabic by default, no English at
 * all", "once he taps confirm, it is confirmed"). The language question and the two questions after confirm (the
 * delivery time and "is the address correct") are gone: confirm closes the chat at once with ONE message and two
 * buttons, العروض والأسعار and سؤال طبي. A buyer who writes English is still understood ("ok", "cancel") and is
 * answered in Arabic.
 *
 * 🔴 NO DELIVERY TIME IS EVER STATED. A buyer who asks when the order arrives is given the specialist's number.
 */
export const SATOSLIM_DECISION_STEP = "__decision";
export const SATOSLIM_CHANGE_STEP = "__change";
const DECISION_STEP = SATOSLIM_DECISION_STEP;
const CHANGE_STEP = SATOSLIM_CHANGE_STEP;

// ── The automatic replies ──

export type SatoslimAutoReplyKey =
  | "confirmed_ack"
  | "closing"
  | "change_ask"
  | "address_form_ask"
  | "cancel_ack"
  | "unrecognised"
  | "decision_again"
  | "not_text"
  | "handoff"
  | "team_contact"
  | "smart_facts"
  | "after_done"
  | "faq_menu"
  | "faq_offers"
  | "offer_chosen"
  | "faq_doctor"
  | "reorder_link"
  | "reorder_chosen"
  | "reorder_stopped"
  | "medical_menu"
  | `health_${SatoslimHealthKey}`;

export type SatoslimAutoReply = {
  key: SatoslimAutoReplyKey;
  label: string;
  note: string;
  defaultBody: string;
  /** The page groups the two choices' answers apart from the chat's own replies. */
  group: "chat" | "questions" | "health" | "smart";
};

/**
 * The doctor's page (owner, 8 Dec 2026). Since 31 Dec 2026 ("Send the six answers") it no longer stands alone: a buyer who
 * names a condition gets the approved answer first, and a tap on سؤال طبي opens the list of the six.
 */
export const SATOSLIM_DOCTOR_PAGE = "https://www.facebook.com/share/1GTaJyMMQ9/";

export const SATOSLIM_AUTO_REPLIES: readonly SatoslimAutoReply[] = [
  {
    defaultBody: "تمام ✅ طلبك اتأكد يا {name} 🌿 فريق ساتوسليم هيتواصل معاك قريب لتأكيد الشحن.\nعندك سؤال؟ اختار من هنا 👇",
    group: "chat",
    key: "confirmed_ack",
    label: "When the buyer presses Confirm",
    note: "The order is confirmed and the chat ends here, with no more questions. Sent as one message with two buttons: العروض والأسعار and سؤال طبي. Phoenix marks the order confirmed on Easy Orders while it still reads pending.",
  },
  {
    defaultBody: "تمام 👍 اكتب لنا التعديل اللي محتاجه في الطلب (الكمية، العنوان، أو أي حاجة تانية) في رسالة واحدة.",
    group: "chat",
    key: "change_ask",
    label: "When the buyer presses Change",
    note: "The buyer's next message is kept as what to change, then the message below goes with the two buttons.",
  },
  {
    defaultBody: "لو التعديل في العنوان، العنوان الجديد يتكتب من الزرار ده 👇 أو هنا في رسالة واحدة.",
    group: "chat",
    key: "address_form_ask",
    label: "With the address form",
    note: "Sent with a button, تعديل العنوان, that opens the small address form inside the chat: right after the message above, or alone when the buyer writes that the address is wrong. Only while the address form is switched on and published; otherwise the buyer is asked to type, as above.",
  },
  {
    defaultBody: "شكراً يا {name} 🌿 سجلنا طلبك، وفريق ساتوسليم هيتواصل معاك قريب.",
    group: "chat",
    key: "closing",
    label: "After the buyer writes what to change",
    note: "Sent with the two buttons once the buyer has written what to change, or has sent the address form. Phoenix adds the change to the order on Easy Orders as a private note, which the buyer never sees.",
  },
  {
    defaultBody: "تمام، وصلنا طلب إلغاء الطلب رقم {order} وهنبلغ الفريق فوراً. لو غيرت رأيك ابعتلنا في أي وقت 🌿",
    group: "chat",
    key: "cancel_ack",
    label: "When the buyer presses Cancel",
    note: "The chat ends here. Phoenix marks the order canceled on Easy Orders while it still reads pending or confirmed; once the agency has moved it on, a private note tells them instead.",
  },
  {
    defaultBody: "معلش مش قادرين نفهم الرد 🙏 من فضلك اختار من الاختيارات.",
    group: "chat",
    key: "unrecognised",
    label: "When the reply is not understood",
    note: "Sent when a buyer types something that is not one of the choices; the three choices are shown again under it.",
  },
  {
    defaultBody: "تحب نكمل في طلبك رقم {order}؟ اختار من الاختيارات 👇",
    group: "chat",
    key: "decision_again",
    label: "Asking again after a question",
    note: "When a buyer asks something (the offers, a medical question) before choosing Confirm, Change or Cancel, the bot answers it, then sends this with the three choices again.",
  },
  {
    defaultBody: "شكراً لرسالتك 🌿 طلبك متسجل عندنا، وفريق ساتوسليم هيرد عليك قريب.",
    group: "chat",
    key: "after_done",
    label: "A message after the chat has ended",
    note: "Sent once per order, with the two buttons under it. Later messages are kept on the conversation without a reply, unless they ask about the offers, a medical question or the specialist.",
  },
  {
    defaultBody: "معلش مش بنقدر نسمع الرسائل الصوتية أو نفتح الصور والملفات هنا 🙏 ممكن تكتب لنا رسالتك؟",
    group: "chat",
    key: "not_text",
    label: "A voice note, picture or file",
    note: "Sent when a buyer sends anything that is not typed words or a tap. The choice the chat was on is asked again under it.",
  },
  {
    defaultBody: "وصلتنا رسالتك يا {name} 🌿 هنبلغ فريق ساتوسليم، وحد من الفريق هيتواصل معاك في أقرب وقت.",
    group: "chat",
    key: "handoff",
    label: "Passing the buyer to the team",
    note: "Sent when the buyer needs a person (a problem, a complaint, something the bot does not know) and the bot has no words of its own for it. The chat is marked \"Needs a person\" on the chats page.",
  },
  {
    defaultBody: `للتواصل مع المختص: اتصل أو ابعت واتساب على ${SATOSLIM_TEAM_PHONE} 📞`,
    group: "chat",
    key: "team_contact",
    label: "The specialist's number",
    note: "Sent when the buyer picks التواصل مع مختص from the offers list, when they ask when the order arrives (the bot never states a delivery time), and under every reply to a buyer who needs a person. Picking the specialist marks the chat \"Needs a person\" and alerts the team's line.",
  },
  {
    defaultBody: "عندك سؤال؟ اختار من هنا 👇",
    group: "questions",
    key: "faq_menu",
    label: "The two choices",
    note: "Sent with two buttons, العروض والأسعار and سؤال طبي, under the message after a change.",
  },
  {
    defaultBody:
      "🎁 عروض ساتوسليم:\n• علبة واحدة: 330 جنيه\n• علبتين: 495 جنيه بدل 660 (خصم 25%)\n• 3 علب: 660 جنيه بدل 990 (خصم 33%)\n• 5 علب: 990 جنيه بدل 1650 (خصم 40%)",
    group: "questions",
    key: "faq_offers",
    label: "العروض والأسعار",
    note: "Answers العروض والأسعار, and a buyer who asks about the price or an offer. Sent with a list of five rows: the four offers (1, 2, 3 or 5 boxes) and التواصل مع مختص.",
  },
  {
    defaultBody: "تمام 👍 سجلنا إنك عايز عرض {offer} بـ {price} جنيه. فريق ساتوسليم هيكلمك يأكد التعديل على طلبك رقم {order} 🌿",
    group: "questions",
    key: "offer_chosen",
    label: "When the buyer picks an offer",
    note: "Sent when the buyer picks an offer from the list, or writes one (\"علبتين\", \"3 علب\"). {offer} and {price} become the offer and its price. Phoenix adds the offer to the order on Easy Orders as a private note; the agency changes the boxes, and the next read brings them into Phoenix.",
  },
  {
    defaultBody: `لأي سؤال طبي، كلم دكتور ساتوسليم على صفحتنا على فيسبوك:\n${SATOSLIM_DOCTOR_PAGE} 🩺`,
    group: "questions",
    key: "faq_doctor",
    label: "The doctor's page",
    note: "Sent under a tap on سؤال طبي, under the health answer of a buyer who typed their condition, and alone when the question is not about one of the six (a dose, a result, an age).",
  },
  {
    defaultBody: "وممكن كمان الطلب يتعمل من صفحتنا هنا 👇",
    group: "chat",
    key: "reorder_link",
    label: "Under the offers, after أطلب تاني",
    note: "Sent right after the offers list when a buyer presses أطلب تاني under the reorder reminder. Phoenix adds the store's link under it, opened at the boxes of the last order.",
  },
  {
    defaultBody: "تمام 👍 سجلنا اختيارك في طلب جديد: {offer} بـ {price} جنيه. فريق ساتوسليم هيكلمك يأكد الطلب معاك 🌿",
    group: "chat",
    key: "reorder_chosen",
    label: "An offer picked after the reorder reminder",
    note: "Sent when a buyer who got the reorder reminder picks an offer. {offer} and {price} become the offer and its price. The old order is not touched: the chat is marked \"Needs a person\", the team's line is told, and the team makes the new order.",
  },
  {
    defaultBody: "تمام 🌿 وقفنا رسايل التذكير، ومش هنبعتها تاني.",
    group: "chat",
    key: "reorder_stopped",
    label: "When a buyer stops the reminders",
    note: "Sent when a buyer presses وقف الرسايل under the reorder reminder, or writes وقف or بلاش رسايل. That number gets no reminder ever again; a new order is still confirmed.",
  },
  {
    defaultBody: "سؤالك عن حاجة من دي؟ اختار من القائمة 👇",
    group: "health",
    key: "medical_menu",
    label: "سؤال طبي: the list",
    note: "Sent when the buyer taps سؤال طبي, with the doctor's page under it and a list of the six questions below. A tap on one sends its answer.",
  },
  ...SATOSLIM_HEALTH_ANSWERS.map(
    (answer): SatoslimAutoReply => ({
      defaultBody: answer.whatsapp ?? answer.text,
      group: "health",
      key: `health_${answer.key}`,
      label: answer.label,
      note: "Sent when the buyer picks this from the list, or types it. The words are the ones you approved. A change here changes WhatsApp only, never the comments page.",
    }),
  ),
  {
    defaultBody: "",
    group: "smart",
    key: "smart_facts",
    label: "What the bot knows",
    note: "Never sent to anyone. Write the facts the bot may use when a buyer asks something the replies above do not answer: how to pay, returns, how to take it, where you ship. The bot answers only from these lines and the replies on this page; anything else goes to the team. Leave out anything you would not want quoted to a buyer, and never a delivery time.",
  },
];

export function isSatoslimAutoReplyKey(key: string): key is SatoslimAutoReplyKey {
  return SATOSLIM_AUTO_REPLIES.some((reply) => reply.key === key);
}

/**
 * A saved row's key as one of the bot's replies, or null. The "<key>.en" rows of the English wording (retired with the
 * language question, 8 Dec 2026) and the rows of retired replies are never read.
 */
export function readStoredReplyKey(stored: string): SatoslimAutoReplyKey | null {
  return isSatoslimAutoReplyKey(stored) ? stored : null;
}

export function autoReplyViolations(body: string): string[] {
  const text = body.trim();
  if (text.length > SATOSLIM_BODY_MAX) return [`A reply can be at most ${SATOSLIM_BODY_MAX} characters.`];
  return [];
}

/** The replies in force: the saved wording, else the code default. */
export function effectiveAutoReplies(overrides: ReadonlyMap<string, string>): Record<SatoslimAutoReplyKey, string> {
  const replies = {} as Record<SatoslimAutoReplyKey, string>;
  for (const reply of SATOSLIM_AUTO_REPLIES) replies[reply.key] = clean(overrides.get(reply.key) ?? null) ?? reply.defaultBody;
  return replies;
}

export type SatoslimReplyVars = { name: string; units: string; total: string; order: string };

export function replyVars(order: Pick<SatoslimOrderForMessage, "customer_first_name" | "units" | "total_value" | "order_number"> | null): SatoslimReplyVars {
  return {
    name: clean(order?.customer_first_name ?? null) ?? SATOSLIM_NAME_FALLBACK,
    order: order ? String(order.order_number) : "",
    total: order ? formatEgp(order.total_value) : "",
    units: order ? String(order.units) : "",
  };
}

/** {name} {units} {total} {order} in a reply become the order's own values. */
export function fillReply(body: string, vars: SatoslimReplyVars): string {
  return body.replace(/\{(name|units|total|order)\}/g, (_whole, key: keyof SatoslimReplyVars) => vars[key]);
}

// ── Reading a decision ──

/** Arabic letters folded so "إلغاء", "الغاء" and "الغاء ." read alike. */
export function normaliseArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Typed words for each choice, after normaliseArabic. The owner (7 Dec 2026, "check the previous questions and train
 * yourself on similar situations"): the first buyer typed "تمام" instead of tapping and was told she was not
 * understood — the everyday ways to say yes, change or no are read too.
 */
const DECISION_WORDS: Record<SatoslimDecision, string[]> = {
  cancel: ["الغاء", "الغي", "الغيه", "لغي", "الغوه", "الغيلي", "cancel"],
  change: ["تعديل", "عدل", "اعدل", "نعدل", "تغيير", "اغير", "نغير", "change", "edit", "modify"],
  confirmed: ["تاكيد", "اكد", "اكده", "مؤكد", "موافق", "موافقه", "نعم", "ايوه", "ايوا", "اه", "تمام", "تمم", "ماشي", "اكيد", "اوكي", "اوك", "حاضر", "confirm", "confirmed", "yes", "ok", "okay", "sure"],
};

/** "مش عايز" (I don't want it) is a cancel, read as a phrase because each word alone is not. */
const CANCEL_PHRASES = ["مش عايز", "مش عاوز", "مش عايزه", "مش عاوزه", "مش محتاج", "مش محتاجه", "don t want", "dont want"];

/** The buyer's choice from a tap or typed words, or null when it is not clearly one of the three. */
export function parseBuyerDecision(inbound: Pick<SatoslimInbound, "replyId" | "text">, labels: SatoslimButtonLabels): SatoslimDecision | null {
  const byPayload = (Object.keys(SATOSLIM_DECISION_PAYLOADS) as SatoslimDecision[]).find((decision) => SATOSLIM_DECISION_PAYLOADS[decision] === inbound.replyId);
  if (byPayload) return byPayload;
  const text = normaliseArabic(inbound.text ?? "");
  if (!text) return null;
  const byLabel: Record<SatoslimDecision, string> = { cancel: labels.cancel, change: labels.change, confirmed: labels.confirm };
  const exact = (Object.keys(byLabel) as SatoslimDecision[]).find((decision) => normaliseArabic(byLabel[decision]) === text);
  if (exact) return exact;
  const words = new Set(text.split(" "));
  const padded = ` ${text} `;
  const hits = (Object.keys(DECISION_WORDS) as SatoslimDecision[]).filter(
    (decision) => DECISION_WORDS[decision].some((word) => words.has(word)) || (decision === "cancel" && CANCEL_PHRASES.some((phrase) => padded.includes(` ${phrase} `))),
  );
  return hits.length === 1 ? hits[0]! : null;
}

/**
 * A cancel sent after the chat ended: the template's cancel tap, its label typed, or a cancel WORD (الغاء…) with no
 * other choice beside it. "مش عايز" alone is not enough here — after a confirm it is usually "مش عايز حاجة تانية".
 */
export function isLateCancel(inbound: Pick<SatoslimInbound, "replyId" | "text">, labels: SatoslimButtonLabels): boolean {
  if (inbound.replyId) return inbound.replyId === SATOSLIM_DECISION_PAYLOADS.cancel;
  const text = normaliseArabic(inbound.text ?? "");
  if (!text) return false;
  if (text === normaliseArabic(labels.cancel)) return true;
  const words = new Set(text.split(" "));
  const says = (decision: SatoslimDecision) => DECISION_WORDS[decision].some((word) => words.has(word));
  return says("cancel") && !says("confirmed") && !says("change");
}

/** The confirm words that ask for the order itself; "تمام", "ok" and the like only acknowledge a cancel. */
const RECONFIRM_WORDS = ["تاكيد", "اكد", "اكده", "اكدو", "اكدوه", "مؤكد", "confirm", "confirmed"];

/**
 * A confirm sent after the buyer cancelled: the template's confirm tap, its label typed, or an explicit confirm word
 * (أكد / تأكيد / confirm) with no cancel beside it. Pure.
 */
export function isReconfirm(inbound: Pick<SatoslimInbound, "replyId" | "text">, labels: SatoslimButtonLabels): boolean {
  if (inbound.replyId) return inbound.replyId === SATOSLIM_DECISION_PAYLOADS.confirmed;
  const text = normaliseArabic(inbound.text ?? "");
  if (!text) return false;
  if (text === normaliseArabic(labels.confirm)) return true;
  const words = new Set(text.split(" "));
  // A cancel word anywhere, "ال" before it included ("اكد الالغاء" confirms the cancel), is never a re-confirm.
  return RECONFIRM_WORDS.some((word) => words.has(word)) && !DECISION_WORDS.cancel.some((word) => text.includes(word));
}

/** What the "Needs a person" list shows for a buyer who wants a cancelled order back. */
export const SATOSLIM_RECONFIRM_NOTE = "طلب تأكيد الطلب بعد ما اتلغى";

/**
 * 🔴 A RE-CONFIRM AFTER A CANCEL GOES TO A PERSON (owner, 19 Dec 2026, his pick "Pass to the team"). The order stays
 * cancelled at Easy Orders — a status never moves backwards — so the bot never says "confirmed" again: it passes the
 * buyer to the team with the team's number, the chat is marked "Needs a person", the team's line is alerted
 * (inbound.ts, on `handed_over`), and the agency gets a private note (`wants_again`, easy-orders-plan.ts).
 */
export function reconfirmAfterCancel(answers: SatoslimAnswers, said: string | null, ctx: SatoslimStepContext): SatoslimStep {
  return {
    outcome: "handed_over",
    patch: { answers: { ...answers, needs_human: keepLast(answers.needs_human, said ?? SATOSLIM_RECONFIRM_NOTE, 5), wants_again: true } },
    send: [{ kind: "text", text: `${replyIn(ctx, "handoff")}\n\n${replyIn(ctx, "team_contact")}` }],
  };
}

// ── The two choices: the offers, and a medical question (owner, 8 Dec 2026) ──

/** The two buttons after confirm. */
export type SatoslimFaqTopic = "offers" | "medical";

/** What a buyer can ask: the two choices, when the order arrives (→ the specialist's number), or a person. */
export type SatoslimAsk = SatoslimFaqTopic | "specialist" | "contact";

/** The six questions under سؤال طبي, as the buyer reads them on the list (Meta: at most 24 characters). */
export const SATOSLIM_HEALTH_TITLES: Record<SatoslimHealthKey, string> = {
  breastfeeding: "الرضاعة",
  diabetes: "السكر أو الضغط",
  kidney: "مشاكل الكلى",
  liver: "مشاكل الكبد",
  other: "حالة تانية أو أدوية",
  pregnancy: "الحمل",
};
const HEALTH_PREFIX = "HEALTH";

export function healthReplyId(key: SatoslimHealthKey): string {
  return `${HEALTH_PREFIX}|${key}`;
}

/** The row of the health list a tap names, or null. */
function healthFromReplyId(replyId: string | null): SatoslimHealthKey | null {
  return SATOSLIM_HEALTH_ANSWERS.find((answer) => healthReplyId(answer.key) === replyId)?.key ?? null;
}

/** Button words live in code (Meta: at most 20 characters); the replies they open are the owner's. */
export const SATOSLIM_FAQ_BUTTONS: Record<SatoslimFaqTopic, string> = { medical: "سؤال طبي", offers: "العروض والأسعار" };
export const SATOSLIM_FAQ_MAIN: readonly SatoslimFaqTopic[] = ["offers", "medical"];

/** The fifth row of the offers list: the specialist's number (owner, 8 Dec 2026). */
export const SATOSLIM_CONTACT_TITLE = "التواصل مع مختص";

const ASK_REPLY_IDS: Record<SatoslimAsk, string> = { contact: "TEAM|contact", medical: "FAQ|medical", offers: "FAQ|offers", specialist: "FAQ|specialist" };

/** A button of the menus sent before 8 Dec 2026 still answers when tapped: delivery → the specialist, medical → the doctor. */
const LEGACY_ASK_IDS: ReadonlyMap<string, SatoslimAsk> = new Map([
  ["FAQ|delivery", "specialist"],
  ["FAQ|med_chronic", "medical"],
  ["FAQ|med_other", "medical"],
  ["FAQ|med_pregnancy", "medical"],
]);

export function askReplyId(ask: SatoslimAsk): string {
  return ASK_REPLY_IDS[ask];
}

function askFromReplyId(replyId: string | null): SatoslimAsk | null {
  if (!replyId) return null;
  if (healthFromReplyId(replyId)) return "medical";
  return (Object.keys(ASK_REPLY_IDS) as SatoslimAsk[]).find((ask) => ASK_REPLY_IDS[ask] === replyId) ?? LEGACY_ASK_IDS.get(replyId) ?? null;
}

/** Words a buyer writes when asking, after normaliseArabic. A medical worry wins; a delivery word goes to the specialist. */
const ASK_WORDS: Array<[SatoslimAsk, string[]]> = [
  [
    "medical",
    ["طبي", "حامل", "حمل", "الحمل", "رضاعه", "الرضاعه", "مرضعه", "برضع", "ارضع", "سكر", "السكر", "سكري", "ضغط", "الضغط", "medical", "pregnant", "pregnancy", "breastfeeding", "breastfeed", "nursing", "diabetes", "diabetic", "pressure", "hypertension"],
  ],
  ["contact", ["مختص", "المختص", "specialist"]],
  ["offers", ["سعر", "السعر", "بكام", "عرض", "العرض", "عروض", "العروض", "خصم", "price", "prices", "offer", "offers", "discount", "cost"]],
  ["specialist", ["توصيل", "التوصيل", "شحن", "الشحن", "يوصل", "هيوصل", "امتي", "delivery", "deliver", "shipping", "arrive", "when"]],
];

/** What a tap or typed words ask, or null. */
export function parseAsk(inbound: Pick<SatoslimInbound, "replyId" | "text">): SatoslimAsk | null {
  const tapped = askFromReplyId(inbound.replyId);
  if (tapped) return tapped;
  const text = normaliseArabic(inbound.text ?? "");
  if (!text) return null;
  if (text === normaliseArabic(SATOSLIM_CONTACT_TITLE)) return "contact";
  // A named condition is a medical question, kidney and liver included. "Any other condition" is left to the AI reading,
  // which tells a question from a complaint — unless the message would be answered with the prices alone.
  const conditions = healthConditionsIn(text);
  if (conditions.some((key) => key !== "other")) return "medical";
  // "ضغط علي الطلب بالخطا" is a press by mistake, never blood pressure.
  const words = new Set(withoutAPress(text).split(" "));
  const ask = ASK_WORDS.find(([, list]) => list.some((word) => words.has(word)))?.[0] ?? null;
  return ask && conditions.length > 0 ? "medical" : ask;
}

/** Words that make a message a question, after normaliseArabic. */
const QUESTION_WORDS = ["ايه", "امتي", "كام", "بكام", "هل", "ازاي", "فين", "ليه", "ينفع", "اعرف", "متاح", "متاحه", "what", "when", "how", "where", "which", "can"];
const TOPIC_WORDS = new Set(ASK_WORDS.flatMap(([, list]) => list));

/**
 * What a buyer asks in the MIDDLE of the chat, where a typed message would otherwise be taken as their decision or their
 * change: a tap, or a typed message that is a question ("ايه العروض المتاحة", "الشحن هيوصل امتي؟") or nothing but the
 * topic ("العروض"). The owner (7 Dec 2026): he pressed Change, asked "ايه العروض المتاحة", and the bot kept the
 * question as his change and closed the chat. A change that only mentions a topic ("عايز اغير العنوان والتوصيل بعد
 * الضهر") is still the change.
 */
export function parseMidChatQuestion(inbound: Pick<SatoslimInbound, "replyId" | "text">): SatoslimAsk | null {
  const tapped = askFromReplyId(inbound.replyId);
  if (tapped) return tapped;
  const ask = parseAsk({ replyId: null, text: inbound.text });
  if (!ask) return null;
  const raw = String(inbound.text ?? "");
  const words = normaliseArabic(raw).split(" ");
  if (/[?؟]/.test(raw) || words.some((word) => QUESTION_WORDS.includes(word))) return ask;
  return words.every((word) => TOPIC_WORDS.has(word)) ? ask : null;
}

// ── The offers ──

/**
 * The four offers the buyer can pick from the offers list (owner, 6 Dec 2026, from the agency's price list — the same
 * figures as the "العروض والأسعار" reply). A change of price is a change HERE and in that reply.
 */
export type SatoslimOffer = { boxes: 1 | 2 | 3 | 5; price: number; was: number };

export const SATOSLIM_OFFERS: readonly SatoslimOffer[] = [
  { boxes: 1, price: 330, was: 330 },
  { boxes: 2, price: 495, was: 660 },
  { boxes: 3, price: 660, was: 990 },
  { boxes: 5, price: 990, was: 1650 },
];

const OFFER_PREFIX = "OFFER";

export function offerReplyId(boxes: number): string {
  return `${OFFER_PREFIX}|${boxes}`;
}

/** "علبتين": the offer's name as the buyer reads it. */
export function offerName(offer: SatoslimOffer): string {
  if (offer.boxes === 1) return "علبة واحدة";
  if (offer.boxes === 2) return "علبتين";
  return `${offer.boxes} علب`;
}

/** Words for a count, after normaliseArabic and with Arabic-Indic digits read as digits. */
const COUNT_WORDS: Record<SatoslimOffer["boxes"], string[]> = {
  1: ["1", "واحده", "واحد", "one"],
  2: ["2", "اتنين", "اثنين", "two"],
  3: ["3", "تلات", "تلاته", "ثلاث", "ثلاثه", "three"],
  5: ["5", "خمس", "خمسه", "five"],
};
const BOX_WORDS = ["علبه", "علب", "عبوه", "عبوات", "box", "boxes"];
const PRICE_QUESTION_WORDS = ["بكام", "كام", "سعر", "سعرها", "سعره", "price", "how", "much", "cost"];

/**
 * The offer a buyer picked: the list's tap, or a typed choice that names a count of boxes ("علبتين", "3 علب",
 * "عرض الخمسة علب", "2 boxes"). A bare count ("2") counts only right after the offers list was sent, so a stray number
 * in another message is never read as an order change, and a price question is never a choice. Null when it names no
 * offer.
 */
export function parseOfferChoice(inbound: Pick<SatoslimInbound, "replyId" | "text">, input: { offersShown: boolean }): SatoslimOffer | null {
  if (inbound.replyId) {
    const [prefix, boxes] = inbound.replyId.split("|");
    if (prefix === OFFER_PREFIX) return SATOSLIM_OFFERS.find((offer) => String(offer.boxes) === boxes) ?? null;
  }
  const text = normaliseArabic(String(inbound.text ?? "").replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))));
  if (!text) return null;
  // "العلبتين", "الخمسة": the article is dropped so the word reads alike.
  const words = text.split(" ").map((word) => (word.length > 3 && word.startsWith("ال") ? word.slice(2) : word));
  // A question about the price ("العلبتين بكام؟") is answered with the offers list, never taken as a choice.
  if (/[?؟]/.test(String(inbound.text)) || words.some((word) => PRICE_QUESTION_WORDS.includes(word))) return null;
  if (words.includes("علبتين") || words.includes("عبوتين")) return SATOSLIM_OFFERS.find((offer) => offer.boxes === 2)!;
  const counts = SATOSLIM_OFFERS.filter((offer) => COUNT_WORDS[offer.boxes].some((word) => words.includes(word)));
  if (counts.length !== 1) {
    // "علبة" alone is one box; two different counts in one message are not a choice.
    return counts.length === 0 && words.length <= 3 && words.includes("علبه") ? SATOSLIM_OFFERS[0]! : null;
  }
  if (words.some((word) => BOX_WORDS.includes(word)) || words.includes("عرض") || words.includes("offer")) return counts[0]!;
  return input.offersShown && words.length === 1 ? counts[0]! : null;
}

/** The offer kept on a chat, or null. */
export function satoslimOfferChoice(answers: SatoslimAnswers | null | undefined): SatoslimOffer | null {
  const choice = answers?.offer_choice as { boxes?: unknown } | undefined;
  return SATOSLIM_OFFERS.find((offer) => offer.boxes === choice?.boxes) ?? null;
}

/** "3 boxes · 660 EGP" for the export and the chats page; empty when no offer was picked. */
export function offerPickedLabel(answers: SatoslimAnswers | null | undefined): string {
  const offer = satoslimOfferChoice(answers);
  return offer ? `${offer.boxes === 1 ? "1 box" : `${offer.boxes} boxes`} · ${formatEgp(offer.price)} EGP` : "";
}

// ── One step of the chat ──

export type SatoslimAnswers = Record<string, unknown>;

export type SatoslimConversationState = {
  status: SatoslimConversationStatus;
  currentQuestionKey: string | null;
  answers: SatoslimAnswers;
  buyerDecision: SatoslimDecision | null;
  doneReplySent: boolean;
};

export type SatoslimOutgoing =
  | { kind: "text"; text: string }
  | { kind: "decision_buttons"; body: string }
  | { kind: "faq_menu"; body: string }
  | { kind: "medical_list"; body: string }
  | { kind: "offer_list"; body: string }
  /** The address form; `fallback` is what goes as words when Meta refuses the form, null where they already went. */
  | { kind: "address_form"; body: string; flowId: string; token: string; fallback: string | null };

export type SatoslimStep = {
  outcome:
    | "confirmed"
    | "change_requested"
    | "cancelled"
    | "completed"
    | "unrecognised"
    | "faq_answered"
    | "offer_chosen"
    | "after_done"
    | "kept_after_done"
    | "not_text"
    | "smart_reply"
    | "handed_over"
    | "opted_out"
    | "ignored";
  patch: {
    status?: SatoslimConversationStatus;
    current_question_key?: string | null;
    answers?: SatoslimAnswers;
    buyer_decision?: SatoslimDecision;
    done_reply_sent?: true;
  };
  send: SatoslimOutgoing[];
};

export type SatoslimStepContext = {
  replies: Record<SatoslimAutoReplyKey, string>;
  buttons: SatoslimButtonLabels;
  vars: SatoslimReplyVars;
  /** The address form this turn may send, or nothing: then the buyer is asked to type, as before (./address-form.ts). */
  addressForm?: SatoslimAddressFormOffer | null;
};

export function replyIn(ctx: SatoslimStepContext, key: SatoslimAutoReplyKey, extra: { offer?: string; price?: string } = {}): string {
  const filled = fillReply(ctx.replies[key], ctx.vars);
  // {offer} and {price} exist only in the offer-chosen reply; elsewhere they are left as written.
  return filled.replace(/\{(offer|price)\}/g, (whole, name: "offer" | "price") => extra[name] ?? whole);
}

export function typedAnswer(inbound: Pick<SatoslimInbound, "text">): string | null {
  const text = clean(inbound.text ?? null);
  return text ? text.slice(0, SATOSLIM_ANSWER_MAX) : null;
}

export function keepLast(list: unknown, item: string, max: number): string[] {
  const before = Array.isArray(list) ? (list as unknown[]).filter((entry): entry is string => typeof entry === "string") : [];
  return [...before.slice(-(max - 1)), item];
}

/** A message with the two buttons under it. */
function menu(body: string): SatoslimOutgoing {
  return { body, kind: "faq_menu" };
}

/**
 * What a medical question is answered with (owner, 31 Dec 2026: "Send the six answers"). 🔒 Only his approved answers and
 * the doctor's page, never a word of the bot's own:
 *  - a row of the list → its answer (the doctor's page stands on the list just above it);
 *  - a condition the buyer typed → its answer, with the doctor's page under it;
 *  - سؤال طبي with nothing named → the list of the six, with the doctor's page in it;
 *  - anything else (a dose, a result, an age, a side effect) → the doctor's page, as before.
 */
function answerMedical(inbound: Pick<SatoslimInbound, "replyId" | "text">, ctx: SatoslimStepContext): SatoslimOutgoing[] {
  const doctor = replyIn(ctx, "faq_doctor");
  const picked = healthFromReplyId(inbound.replyId);
  if (picked) return [{ kind: "text", text: replyIn(ctx, `health_${picked}`) }];
  const said = normaliseArabic(inbound.text ?? "");
  const answers = healthAnswersFor(healthConditionsIn(said)).map((key) => replyIn(ctx, `health_${key}`));
  if (answers.length > 0) return [...answers.slice(0, -1), `${answers.at(-1)}\n\n${doctor}`].map((text) => ({ kind: "text", text }));
  if (!said || said.split(" ").includes("طبي")) return [{ body: `${replyIn(ctx, "medical_menu")}\n\n${doctor}`, kind: "medical_list" }];
  return [{ kind: "text", text: doctor }];
}

/** What an ask is answered with: the offers and the health questions as lists to pick from, the rest as words. */
export function answerAsk(ask: SatoslimAsk, inbound: Pick<SatoslimInbound, "replyId" | "text">, ctx: SatoslimStepContext): SatoslimOutgoing[] {
  if (ask === "offers") return [{ body: replyIn(ctx, "faq_offers"), kind: "offer_list" }];
  if (ask === "medical") return answerMedical(inbound, ctx);
  return [{ kind: "text", text: replyIn(ctx, "team_contact") }];
}

/**
 * The chat's answers after an ask, or undefined when nothing changes: the offers list is remembered, so a bare "2"
 * next is read as an offer; a buyer who asked for the specialist is marked "Needs a person" with their words.
 */
export function answersAfterAsk(ask: SatoslimAsk, answers: SatoslimAnswers, said: string | null): SatoslimAnswers | undefined {
  if (ask === "offers") return { ...answers, offers_shown: true };
  if (ask === "contact") return { ...answers, needs_human: keepLast(answers.needs_human, said ?? SATOSLIM_CONTACT_TITLE, 5) };
  return undefined;
}

/** Picking the specialist is handed over: the team's line is alerted (inbound.ts), at most once in six hours. */
export function askOutcome(ask: SatoslimAsk): SatoslimStep["outcome"] {
  return ask === "contact" ? "handed_over" : "faq_answered";
}

function offerChosenText(offer: SatoslimOffer, ctx: SatoslimStepContext): string {
  return replyIn(ctx, "offer_chosen", { offer: offerName(offer), price: formatEgp(offer.price) });
}

function withOffer(answers: SatoslimAnswers, offer: SatoslimOffer): SatoslimAnswers {
  return { ...answers, offer_choice: { boxes: offer.boxes, price: offer.price } };
}

/** An offer picked while deciding or changing: the choice is the change, and the chat ends on the offer's reply. */
function closeWithOffer(answers: SatoslimAnswers, offer: SatoslimOffer, ctx: SatoslimStepContext, decision?: SatoslimDecision): SatoslimStep {
  return {
    outcome: "offer_chosen",
    patch: { answers, current_question_key: null, status: "done", ...(decision ? { buyer_decision: decision } : {}) },
    send: [menu(offerChosenText(offer, ctx))],
  };
}

/** The address form for this chat, once a chat, with the chat's answers as they are kept beside it. Null = none to send. */
function addressFormOnce(answers: SatoslimAnswers, ctx: SatoslimStepContext, fallback: string | null): { answers: SatoslimAnswers; outgoing: SatoslimOutgoing } | null {
  const form = ctx.addressForm;
  if (!form || heldAddressForm(answers)) return null;
  return {
    answers: { ...answers, address_form: { sent_at: form.at, token: form.token } },
    outgoing: { body: replyIn(ctx, "address_form_ask"), fallback, flowId: form.flowId, kind: "address_form", token: form.token },
  };
}

/**
 * "العنوان غلط", "عايز اغير العنوان" with no address in it: the form goes at once, wherever the chat stands, and the words
 * are kept as the change so the team knows even if the form never comes back. The chat waits on the change step, where a
 * typed address is still taken. Null with no form to send, an offer or a health matter in the same message, or a
 * cancelled order: the rules below then answer as they always did.
 */
function askWithAddressForm(state: SatoslimConversationState, answers: SatoslimAnswers, inbound: Pick<SatoslimInbound, "replyId" | "text">, ctx: SatoslimStepContext): SatoslimStep | null {
  const said = typedAnswer(inbound);
  if (!ctx.addressForm || inbound.replyId || !said || state.buyerDecision === "cancel") return null;
  if (!asksForAddressChange(normaliseArabic(said), state.status !== "done" && state.currentQuestionKey === CHANGE_STEP)) return null;
  if (parseOfferChoice(inbound, { offersShown: false }) || parseAsk(inbound) === "medical") return null;
  const form = addressFormOnce(answers, ctx, replyIn(ctx, "change_ask"));
  if (!form) return null;
  return {
    outcome: "change_requested",
    patch: { answers: { ...form.answers, change_request: said }, buyer_decision: "change", current_question_key: CHANGE_STEP, status: "open" },
    send: [form.outgoing],
  };
}

/** The buyer's decision, carried out: confirm closes the chat at once (owner, 8 Dec 2026), change asks what to change. */
function decide(decision: SatoslimDecision, answers: SatoslimAnswers, ctx: SatoslimStepContext): SatoslimStep {
  if (decision === "cancel") {
    return { outcome: "cancelled", patch: { answers, buyer_decision: "cancel", current_question_key: null, status: "done" }, send: [{ kind: "text", text: replyIn(ctx, "cancel_ack") }] };
  }
  if (decision === "change") {
    const offer = satoslimOfferChoice(answers);
    if (offer) return closeWithOffer({ ...answers, change_request: answers.change_request ?? offerName(offer) }, offer, ctx, "change");
    // The question goes as words first, so a phone that cannot open the form still shows it; then the form, if there is one.
    const form = addressFormOnce(answers, ctx, null);
    return {
      outcome: "change_requested",
      patch: { answers: form?.answers ?? answers, buyer_decision: "change", current_question_key: CHANGE_STEP, status: "open" },
      send: [{ kind: "text", text: replyIn(ctx, "change_ask") }, ...(form ? [form.outgoing] : [])],
    };
  }
  return { outcome: "confirmed", patch: { answers, buyer_decision: "confirmed", current_question_key: null, status: "done" }, send: [menu(replyIn(ctx, "confirmed_ack"))] };
}

/** The change is kept; the closing message goes with the two buttons. */
export function closeAfterChange(answers: SatoslimAnswers, ctx: SatoslimStepContext): SatoslimStep {
  return { outcome: "completed", patch: { answers, current_question_key: null, status: "done" }, send: [menu(`${replyIn(ctx, "closing")}\n\n${replyIn(ctx, "faq_menu")}`)] };
}

/**
 * The chat's own next message, asked again: the three choices, or the change. Nothing once the chat has ended, and
 * nothing for a chat left on a step that no longer exists (its next message moves it on).
 */
export function reaskOutgoing(state: Pick<SatoslimConversationState, "answers" | "currentQuestionKey" | "status">, ctx: SatoslimStepContext): SatoslimOutgoing[] {
  if (state.status !== "sent" && state.status !== "open") return [];
  const current = state.currentQuestionKey ?? DECISION_STEP;
  if (current === DECISION_STEP) return [{ body: replyIn(ctx, "decision_again"), kind: "decision_buttons" }];
  if (current === CHANGE_STEP) return [{ kind: "text", text: replyIn(ctx, "change_ask") }];
  return [];
}

/** True for a voice note, picture, sticker, location or file: nothing typed and nothing tapped. */
export function isWordlessMessage(inbound: Pick<SatoslimInbound, "replyId" | "text">): boolean {
  return !inbound.replyId && !clean(inbound.text ?? null);
}

/**
 * 🔴 A CHAT LEFT ON A STEP THAT NO LONGER EXISTS — the language question, or the delivery-time and address questions
 * removed on 8 Dec 2026 (two chats were parked on the language question that day) — is never told "not understood".
 * The decision it already has stands, and this message moves it on: a confirmed chat closes with the confirmation and
 * the two buttons, a change is asked for, and a chat with no decision yet is asked for one.
 */
function resumeParked(state: SatoslimConversationState, inbound: Pick<SatoslimInbound, "replyId" | "text">, ctx: SatoslimStepContext): SatoslimStep {
  const answers = state.answers;
  if (!state.buyerDecision) {
    const step = decideInboundStep({ ...state, currentQuestionKey: DECISION_STEP }, inbound, ctx);
    return { ...step, patch: { current_question_key: null, ...step.patch } };
  }
  const typed = typedAnswer(inbound);
  const offer = parseOfferChoice(inbound, { offersShown: answers.offers_shown === true });
  if (offer) return closeWithOffer(withOffer(state.buyerDecision === "change" ? { ...answers, change_request: typed ?? offerName(offer) } : answers, offer), offer, ctx);
  if (state.buyerDecision !== "confirmed") return decide(state.buyerDecision, answers, ctx);
  const ask = parseAsk(inbound);
  if (ask) return { outcome: askOutcome(ask), patch: { answers: answersAfterAsk(ask, answers, typed) ?? answers, current_question_key: null, status: "done" }, send: answerAsk(ask, inbound, ctx) };
  return { outcome: "completed", patch: { answers, current_question_key: null, status: "done" }, send: [menu(replyIn(ctx, "confirmed_ack"))] };
}

/**
 * What one inbound message does to a chat: the patch to save (the answer is saved BEFORE anything is sent) and the
 * messages to send. Pure — the handler does the reading, writing and sending.
 *
 * The order: the template's three buttons → confirm closes the chat with the two buttons (العروض والأسعار, سؤال طبي);
 * change asks what to change, keeps it, then the two buttons; cancel is acknowledged. After the chat ends, a tap or a
 * typed question about the offers, a medical question or the delivery is answered every time; anything else gets the
 * after-chat reply once.
 */
export function decideInboundStep(state: SatoslimConversationState, inbound: Pick<SatoslimInbound, "replyId" | "text">, ctx: SatoslimStepContext): SatoslimStep {
  const unrecognised = replyIn(ctx, "unrecognised");

  // A voice note, a picture or a file: say so kindly, and ask the chat's choice again.
  if (isWordlessMessage(inbound) && (state.status === "done" || state.status === "sent" || state.status === "open")) {
    return { outcome: "not_text", patch: state.status === "sent" ? { status: "open" } : {}, send: [{ kind: "text", text: replyIn(ctx, "not_text") }, ...reaskOutgoing(state, ctx)] };
  }

  if (state.status === "done") {
    const typed = typedAnswer(inbound);
    const later = Array.isArray(state.answers.later_messages) ? (state.answers.later_messages as unknown[]).slice(-19) : [];
    const answers = typed ? { ...state.answers, later_messages: [...later, typed] } : state.answers;
    // 🔴 A cancel after the chat ended still cancels (19 Dec 2026: seven buyers tapped إلغاء الطلب after confirming and
    // their orders stayed "confirmed" on Easy Orders). The status write itself stays never-backwards (easy-orders-plan).
    if (state.buyerDecision !== "cancel" && isLateCancel(inbound, ctx.buttons)) return decide("cancel", answers, ctx);
    if (state.buyerDecision === "cancel" && isReconfirm(inbound, ctx.buttons)) return reconfirmAfterCancel(answers, typed, ctx);
    const offer = parseOfferChoice(inbound, { offersShown: state.answers.offers_shown === true });
    if (offer) return { outcome: "offer_chosen", patch: { answers: withOffer(answers, offer) }, send: [menu(offerChosenText(offer, ctx))] };
    const address = askWithAddressForm(state, answers, inbound, ctx);
    if (address) return address;
    const ask = parseAsk(inbound);
    if (ask) {
      const next = answersAfterAsk(ask, answers, typed) ?? answers;
      return { outcome: askOutcome(ask), patch: next !== state.answers ? { answers: next } : {}, send: answerAsk(ask, inbound, ctx) };
    }
    if (state.doneReplySent) return { outcome: "kept_after_done", patch: typed ? { answers } : {}, send: [] };
    return { outcome: "after_done", patch: { ...(typed ? { answers } : {}), done_reply_sent: true }, send: [menu(replyIn(ctx, "after_done"))] };
  }

  if (state.status !== "sent" && state.status !== "open") return { outcome: "ignored", patch: {}, send: [] };

  const current = state.currentQuestionKey ?? DECISION_STEP;
  const offersShown = state.answers.offers_shown === true;
  const address = current === DECISION_STEP || current === CHANGE_STEP ? askWithAddressForm(state, state.answers, inbound, ctx) : null;
  if (address) return address;

  if (current === DECISION_STEP) {
    // A question before the choice is answered, and the three choices come again (owner, 7 Dec 2026).
    const again = (ask: SatoslimAsk): SatoslimStep => {
      const answers = answersAfterAsk(ask, state.answers, typedAnswer(inbound));
      return {
        outcome: askOutcome(ask),
        patch: { ...(answers ? { answers } : {}), status: "open" },
        send: [...answerAsk(ask, inbound, ctx), { body: replyIn(ctx, "decision_again"), kind: "decision_buttons" }],
      };
    };
    const asked = parseMidChatQuestion(inbound);
    if (asked) return again(asked);
    const decision = parseBuyerDecision(inbound, ctx.buttons);
    if (decision) return decide(decision, state.answers, ctx);
    // "عايز علبتين" instead of a button is a change to that offer.
    const offer = parseOfferChoice(inbound, { offersShown });
    if (offer) return closeWithOffer({ ...withOffer(state.answers, offer), change_request: offerName(offer) }, offer, ctx, "change");
    const ask = parseAsk(inbound);
    if (ask) return again(ask);
    return { outcome: "unrecognised", patch: { status: "open" }, send: [{ body: unrecognised, kind: "decision_buttons" }] };
  }

  if (current === CHANGE_STEP) {
    // A question is answered and the change is asked for again — never kept as the change (owner, 7 Dec 2026).
    const asked = parseMidChatQuestion(inbound);
    if (asked) {
      const answers = answersAfterAsk(asked, state.answers, typedAnswer(inbound));
      return { outcome: askOutcome(asked), patch: answers ? { answers } : {}, send: [...answerAsk(asked, inbound, ctx), { kind: "text", text: replyIn(ctx, "change_ask") }] };
    }
    const typed = typedAnswer(inbound);
    const offer = parseOfferChoice(inbound, { offersShown });
    if (offer) return closeWithOffer(withOffer({ ...state.answers, change_request: typed ?? offerName(offer) }, offer), offer, ctx);
    if (!typed) return { outcome: "unrecognised", patch: {}, send: [{ kind: "text", text: replyIn(ctx, "change_ask") }] };
    return closeAfterChange({ ...state.answers, change_request: typed }, ctx);
  }

  return resumeParked(state, inbound, ctx);
}

// ── What the chat came to, in one phrase (the orders export and the chats page) ──

export type SatoslimWhatsAppStateRow = { status: string; buyer_decision: string | null; last_inbound_at: string | null; failure: string | null };

/** "Confirmed", "Cancelled", "Change requested", "No reply", "Replied, no decision", "Not sent: …" or "No WhatsApp sent". */
export function whatsAppStateLabel(row: SatoslimWhatsAppStateRow | null | undefined): string {
  if (!row) return "No WhatsApp sent";
  if (row.buyer_decision === "confirmed") return "Confirmed";
  if (row.buyer_decision === "cancel") return "Cancelled";
  if (row.buyer_decision === "change") return "Change requested";
  if (row.status === "skipped" || row.status === "failed" || row.status === "claimed") {
    const reason = clean(row.failure);
    // Meta accepted the send and refused it seconds later (whatsapp/delivery.ts): the buyer never saw it.
    if (row.status === "failed" && reason?.startsWith(SATOSLIM_UNDELIVERED_PREFIX)) return reason;
    return reason ? `Not sent: ${reason}` : "Not sent";
  }
  if (row.last_inbound_at) return "Replied, no decision";
  // The first message reached the buyer; the reminder did not (whatsapp/delivery.ts).
  const reminder = clean(row.failure);
  if (reminder?.startsWith(SATOSLIM_REMINDER_UNDELIVERED_PREFIX)) return `No reply (${reminder.charAt(0).toLowerCase()}${reminder.slice(1)})`;
  return "No reply";
}

// ── What goes on the wire for each outgoing message ──

/** Meta: at most three reply buttons on one message. */
export const SATOSLIM_REPLY_BUTTONS_MAX = 3;

function replyButtons(body: string, buttons: Array<[string, string]>): Record<string, unknown> & { type: string } {
  return {
    interactive: {
      action: { buttons: buttons.slice(0, SATOSLIM_REPLY_BUTTONS_MAX).map(([id, title]) => ({ reply: { id, title: title.slice(0, SATOSLIM_BUTTON_MAX) }, type: "reply" })) },
      body: { text: body.slice(0, SATOSLIM_BODY_MAX) },
      type: "button",
    },
    type: "interactive",
  };
}

/** The three decision buttons again, inside the chat (free while the buyer's window is open). */
export function decisionButtonsMessage(body: string, labels: SatoslimButtonLabels): Record<string, unknown> & { type: string } {
  return replyButtons(body, [
    [SATOSLIM_DECISION_PAYLOADS.confirmed, labels.confirm],
    [SATOSLIM_DECISION_PAYLOADS.change, labels.change],
    [SATOSLIM_DECISION_PAYLOADS.cancel, labels.cancel],
  ]);
}

/** A message with the two buttons: العروض والأسعار and سؤال طبي. */
export function faqMenuMessage(body: string): Record<string, unknown> & { type: string } {
  return replyButtons(body, SATOSLIM_FAQ_MAIN.map((topic) => [ASK_REPLY_IDS[topic], SATOSLIM_FAQ_BUTTONS[topic]]));
}

/** The offers answer: the four offers and the specialist, as a list of five rows the buyer taps. */
export function offerListMessage(body: string): Record<string, unknown> & { type: string } {
  const rows: Array<Record<string, string>> = [
    ...SATOSLIM_OFFERS.map((offer) => ({
      id: offerReplyId(offer.boxes),
      title: `${offerName(offer)} - ${formatEgp(offer.price)} جنيه`.slice(0, SATOSLIM_LIST_ROW_MAX),
      ...(offer.was > offer.price ? { description: `بدل ${formatEgp(offer.was)} (خصم ${Math.round((1 - offer.price / offer.was) * 100)}%)` } : {}),
    })),
    { id: ASK_REPLY_IDS.contact, title: SATOSLIM_CONTACT_TITLE.slice(0, SATOSLIM_LIST_ROW_MAX) },
  ];
  return {
    interactive: {
      action: { button: "اختار العرض", sections: [{ rows: rows.slice(0, SATOSLIM_LIST_ROWS_MAX), title: "العروض" }] },
      body: { text: body.slice(0, SATOSLIM_BODY_MAX) },
      type: "list",
    },
    type: "interactive",
  };
}

/** سؤال طبي: the six health questions, as a list the buyer taps. */
export function medicalListMessage(body: string): Record<string, unknown> & { type: string } {
  const rows = SATOSLIM_HEALTH_ANSWERS.map(({ key }) => ({ id: healthReplyId(key), title: SATOSLIM_HEALTH_TITLES[key].slice(0, SATOSLIM_LIST_ROW_MAX) }));
  return {
    interactive: {
      action: { button: "اختار سؤالك", sections: [{ rows: rows.slice(0, SATOSLIM_LIST_ROWS_MAX), title: SATOSLIM_FAQ_BUTTONS.medical }] },
      body: { text: body.slice(0, SATOSLIM_BODY_MAX) },
      type: "list",
    },
    type: "interactive",
  };
}

export function outgoingMessage(outgoing: SatoslimOutgoing, labels: SatoslimButtonLabels): Record<string, unknown> & { type: string } {
  if (outgoing.kind === "text") return { text: { body: outgoing.text, preview_url: false }, type: "text" };
  if (outgoing.kind === "faq_menu") return faqMenuMessage(outgoing.body);
  if (outgoing.kind === "offer_list") return offerListMessage(outgoing.body);
  if (outgoing.kind === "medical_list") return medicalListMessage(outgoing.body);
  if (outgoing.kind === "address_form") return addressFormMessage({ body: outgoing.body.slice(0, SATOSLIM_BODY_MAX), flowId: outgoing.flowId, token: outgoing.token });
  return decisionButtonsMessage(outgoing.body, labels);
}

// ── A delivery Meta sends twice ──

const HANDLED_KEPT = 20;

/** Voice notes kept per chat, written out, for the chats page: the newest ten, by message id. */
const VOICE_NOTES_KEPT = 10;

/** Keeps what the bot heard in a voice note, so the chats page can show it in place of the recording. Pure. */
export function withVoiceNote(answers: SatoslimAnswers, wamid: string, heard: string): SatoslimAnswers {
  const text = heard.trim().slice(0, SATOSLIM_ANSWER_MAX);
  if (!wamid || !text) return answers;
  const held = answers.voice_notes && typeof answers.voice_notes === "object" && !Array.isArray(answers.voice_notes) ? (answers.voice_notes as Record<string, unknown>) : {};
  const entries = [...Object.entries(held).filter(([key]) => key !== wamid), [wamid, text] as [string, unknown]].slice(-VOICE_NOTES_KEPT);
  return { ...answers, voice_notes: Object.fromEntries(entries) };
}

/** True when this message was already answered: Meta redelivers a webhook it did not get a quick 200 for. */
export function wasHandled(answers: SatoslimAnswers, wamid: string): boolean {
  return Array.isArray(answers.handled) && (answers.handled as unknown[]).includes(wamid);
}

/** The chat's answers with this message marked as answered (the latest 20 are kept). */
export function withHandled(answers: SatoslimAnswers, wamid: string): SatoslimAnswers {
  const before = Array.isArray(answers.handled) ? (answers.handled as unknown[]).filter((entry): entry is string => typeof entry === "string") : [];
  return { ...answers, handled: [...before.slice(-(HANDLED_KEPT - 1)), wamid] };
}
