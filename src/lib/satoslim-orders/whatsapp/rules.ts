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
 *   3. Confirm → the follow-up questions, one at a time, then the closing reply. Change → "what should change?", the
 *      typed answer is kept, then the closing reply. Cancel → the cancellation is acknowledged and passed on.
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
 * number, and the bot alerts it; Ahmed Amin is the one responsible for those buyers.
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

/** A missing or unreadable row is the defaults — and the switch OFF. */
export function settingsFromRow(row: SatoslimSettingsRow | null | undefined): SatoslimSettings {
  const body = clean(row?.template_body);
  const confirm = clean(row?.button_confirm);
  const change = clean(row?.button_change);
  const cancel = clean(row?.button_cancel);
  return {
    buttons: {
      cancel: cancel ?? SATOSLIM_DEFAULT_BUTTONS.cancel,
      change: change ?? SATOSLIM_DEFAULT_BUTTONS.change,
      confirm: confirm ?? SATOSLIM_DEFAULT_BUTTONS.confirm,
    },
    customised: { body: Boolean(body), cancel: Boolean(cancel), change: Boolean(change), confirm: Boolean(confirm) },
    enabled: row?.enabled === true,
    reminderEnabled: row?.reminder_enabled === true,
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
  if (!["ar", "en"].includes(input.language.trim())) problems.push("Choose Arabic (ar) or English (en).");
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

export type SatoslimUnanswered = { orderNumber: number | null; at: string | null; text: string };

/**
 * The questions the bot passed to the team, newest chat first, each once — what the owner reads to decide which
 * facts to type into "What the bot knows". Pure.
 */
export function collectUnanswered(
  rows: ReadonlyArray<{ answers: SatoslimAnswers | null; order_number: number | null; last_inbound_at: string | null }>,
  limit = 30,
): SatoslimUnanswered[] {
  const seen = new Set<string>();
  const out: SatoslimUnanswered[] = [];
  const newestFirst = [...rows].sort((a, b) => String(b.last_inbound_at ?? "").localeCompare(String(a.last_inbound_at ?? "")));
  for (const row of newestFirst) {
    const stored: unknown = row.answers?.unanswered;
    const list = Array.isArray(stored) ? (stored as unknown[]) : [];
    for (const entry of [...list].reverse()) {
      const text = typeof entry === "string" ? entry.trim() : "";
      const key = normaliseArabic(text);
      if (!text || seen.has(key)) continue;
      seen.add(key);
      out.push({ at: row.last_inbound_at, orderNumber: row.order_number, text });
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

export type SatoslimSkipReason = "no_phone" | "too_old" | "daily_cap";

export const SATOSLIM_SKIP_WORDS: Record<SatoslimSkipReason, string> = {
  daily_cap: `This number already had ${SATOSLIM_TEMPLATES_PER_DAY} confirmations today (Cairo).`,
  no_phone: "The order has no usable phone number.",
  too_old: "The order was placed more than 2 hours before Phoenix saw it.",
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
  } else if (messageType === "audio") {
    const audio = asRecord(message.audio);
    return { mediaId: asText(audio?.id), mediaMime: asText(audio?.mime_type), messageType, phoneNumberId, replyId, text, waId, wamid };
  }
  return { messageType, phoneNumberId, replyId, text, waId, wamid };
}

/** The senders of every message on `lineId` in a delivery — the numbers worth looking up. */
export function satoslimCandidateSenders(payload: unknown, lineId: string | null): string[] {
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
        if (from) senders.add(from);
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

// ── The questions ──

// ── The buyer's language ──

/**
 * The buyer picks Arabic or English after their first tap (owner, 6 Dec 2026: "ask the customer, does he want the reply
 * with Arabic or with English? And based on his choice, you answer with the language chosen"). The template itself is
 * Meta-approved Arabic, so the choice is asked right after it; every message after that is in the chosen language.
 */
export type SatoslimLanguage = "ar" | "en";

/** An English text the owner has not written yet falls back to the Arabic one — the buyer is never sent an empty message. */
export function inLanguage(arabic: string, english: string | null | undefined, language: SatoslimLanguage): string {
  return language === "en" ? clean(english) ?? arabic : arabic;
}

/** `title` is the Arabic answer; `titleEn` the English one (blank = the Arabic one is shown). */
export type SatoslimQuestionOption = { id: string; title: string; titleEn?: string };

export type SatoslimQuestion = {
  key: string;
  position: number;
  prompt: string;
  /** The question in English; blank = the Arabic one is sent. */
  promptEn: string;
  kind: "list" | "free_text";
  options: SatoslimQuestionOption[];
  isActive: boolean;
  /** A question that ships with the code: reset brings its default back. A question he added: reset removes it. */
  isDefault: boolean;
  /** True where a saved row changes anything about it. */
  isCustomised: boolean;
};

export type SatoslimQuestionRow = {
  key: string;
  position?: number | null;
  prompt?: string | null;
  prompt_en?: string | null;
  kind?: string | null;
  options?: unknown;
  is_active?: boolean | null;
};

export const SATOSLIM_DEFAULT_QUESTIONS: ReadonlyArray<Omit<SatoslimQuestion, "isDefault" | "isCustomised">> = [
  {
    isActive: true,
    key: "delivery_time",
    kind: "list",
    options: [
      { id: "morning", title: "الصبح", titleEn: "Morning" },
      { id: "afternoon", title: "بعد الضهر", titleEn: "Afternoon" },
      { id: "evening", title: "بالليل", titleEn: "Evening" },
    ],
    position: 10,
    prompt: "تمام ✅ طلبك اتأكد.\nتحب الطلب يوصلك إمتى؟",
    promptEn: "Great ✅ your order is confirmed.\nWhen would you like it delivered?",
  },
  {
    isActive: true,
    key: "address_check",
    kind: "free_text",
    options: [],
    position: 20,
    prompt: "هل العنوان المكتوب في الطلب صحيح؟ لو في تعديل اكتبه هنا، ولو صحيح اكتب «صحيح».",
    promptEn: "Is the address in your order correct? If something needs changing, type it here; if it is correct, type «correct».",
  },
];

/** Answer keys the bot writes itself; no question may take one. */
export const SATOSLIM_RESERVED_ANSWER_KEYS = ["change_request", "later_messages", "language", "questions_asked", "offer_choice", "offers_shown", "needs_human", "smart_reads", "handled", "unanswered", "alerted_at"] as const;
const DECISION_STEP = "__decision";
const CHANGE_STEP = "__change";
const LANGUAGE_STEP = "__language";
export const SATOSLIM_LANGUAGE_STEP = LANGUAGE_STEP;
export const SATOSLIM_DECISION_STEP = DECISION_STEP;
export const SATOSLIM_CHANGE_STEP = CHANGE_STEP;

function optionsFrom(value: unknown): SatoslimQuestionOption[] | null {
  if (!Array.isArray(value)) return null;
  const options: SatoslimQuestionOption[] = [];
  for (const raw of value) {
    const record = asRecord(raw);
    const id = asText(record?.id);
    const title = asText(record?.title);
    const titleEn = asText(record?.titleEn);
    if (id && title) options.push(titleEn ? { id, title, titleEn } : { id, title });
  }
  return options;
}

/** The questions in force: every default with its saved changes, then every question he added, in his order. */
export function mergeQuestions(rows: SatoslimQuestionRow[]): SatoslimQuestion[] {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const merged: SatoslimQuestion[] = SATOSLIM_DEFAULT_QUESTIONS.map((question) => {
    const row = byKey.get(question.key);
    const kind = row?.kind === "list" || row?.kind === "free_text" ? row.kind : question.kind;
    return {
      isActive: typeof row?.is_active === "boolean" ? row.is_active : question.isActive,
      isCustomised: Boolean(row),
      isDefault: true,
      key: question.key,
      kind,
      options: optionsFrom(row?.options) ?? question.options,
      position: typeof row?.position === "number" ? row.position : question.position,
      prompt: clean(row?.prompt ?? null) ?? question.prompt,
      promptEn: clean(row?.prompt_en ?? null) ?? question.promptEn,
    };
  });
  const defaults = new Set(SATOSLIM_DEFAULT_QUESTIONS.map((question) => question.key));
  for (const row of rows) {
    if (defaults.has(row.key)) continue;
    const prompt = clean(row.prompt ?? null);
    const kind = row.kind === "list" || row.kind === "free_text" ? row.kind : null;
    if (!prompt || !kind) continue; // an incomplete added question is never asked
    const options = optionsFrom(row.options) ?? [];
    if (kind === "list" && options.length < 2) continue;
    merged.push({
      isActive: row.is_active !== false,
      isCustomised: true,
      isDefault: false,
      key: row.key,
      kind,
      options: kind === "list" ? options : [],
      position: typeof row.position === "number" ? row.position : 1000,
      prompt,
      promptEn: clean(row.prompt_en ?? null) ?? "",
    });
  }
  return merged.sort((a, b) => a.position - b.position || a.key.localeCompare(b.key));
}

/** Every reason a question cannot be saved. */
export function questionViolations(input: { key: string; prompt: string; promptEn?: string; kind: string; options: SatoslimQuestionOption[] }): string[] {
  const problems: string[] = [];
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(input.key)) problems.push("A question's key uses small English letters, numbers and _.");
  if ((SATOSLIM_RESERVED_ANSWER_KEYS as readonly string[]).includes(input.key) || input.key.startsWith("__")) problems.push("That key is kept for the bot's own use.");
  const prompt = input.prompt.trim();
  if (!prompt) problems.push("Write the question.");
  if (prompt.length > SATOSLIM_BODY_MAX) problems.push(`A question can be at most ${SATOSLIM_BODY_MAX} characters.`);
  if ((input.promptEn ?? "").trim().length > SATOSLIM_BODY_MAX) problems.push(`The English question can be at most ${SATOSLIM_BODY_MAX} characters.`);
  input.options.forEach((option, index) => {
    if ((option.titleEn ?? "").trim().length > SATOSLIM_LIST_ROW_MAX) problems.push(`English answer ${index + 1} can be at most ${SATOSLIM_LIST_ROW_MAX} characters.`);
  });
  if (input.kind !== "list" && input.kind !== "free_text") problems.push("Choose a list of answers or a typed answer.");
  if (input.kind === "list") {
    if (input.options.length < 2) problems.push("A list needs at least two answers.");
    if (input.options.length > SATOSLIM_LIST_ROWS_MAX) problems.push(`A list can have at most ${SATOSLIM_LIST_ROWS_MAX} answers.`);
    const titles = input.options.map((option) => option.title.trim());
    titles.forEach((title, index) => {
      if (!title) problems.push(`Answer ${index + 1} is empty.`);
      if (title.length > SATOSLIM_LIST_ROW_MAX) problems.push(`Answer ${index + 1} can be at most ${SATOSLIM_LIST_ROW_MAX} characters.`);
    });
    if (new Set(titles.map(normaliseArabic)).size !== titles.length) problems.push("Two answers read the same.");
    if (input.options.some((option) => !/^[a-z0-9_]{1,30}$/.test(option.id))) problems.push("An answer's code is invalid.");
  }
  return problems;
}

// ── The automatic replies ──

export type SatoslimAutoReplyKey =
  | "closing"
  | "change_ask"
  | "cancel_ack"
  | "unrecognised"
  | "decision_again"
  | "not_text"
  | "handoff"
  | "team_contact"
  | "smart_facts"
  | "after_done"
  | "language_ask"
  | "faq_menu"
  | "faq_delivery"
  | "faq_offers"
  | "offer_chosen"
  | "faq_medical_menu"
  | "faq_pregnancy"
  | "faq_chronic"
  | "faq_doctor";

export type SatoslimAutoReply = {
  key: SatoslimAutoReplyKey;
  label: string;
  note: string;
  defaultBody: string;
  defaultBodyEn: string;
  /** One message for every buyer, sent before they have chosen a language: no separate English wording. */
  shared?: true;
  /** The page groups the questions-menu answers apart from the chat's own replies. */
  group: "chat" | "questions" | "smart";
};

export const SATOSLIM_AUTO_REPLIES: readonly SatoslimAutoReply[] = [
  {
    defaultBody: "تحب نكمل معاك بالعربي ولا بالإنجليزي؟\nWould you like us to continue in Arabic or English?",
    defaultBodyEn: "",
    group: "chat",
    key: "language_ask",
    label: "Asking the buyer's language",
    note: "Sent right after the buyer's first tap, with two buttons: عربي and English. Every message after it is in the language they pick.",
    shared: true,
  },
  {
    defaultBody: "شكراً يا {name} 🌿 سجلنا ردك، وفريق ساتوسليم هيتواصل معاك قريب لتأكيد الشحن.",
    defaultBodyEn: "Thank you {name} 🌿 we have your reply, and the Satoslim team will contact you soon to confirm the shipping.",
    group: "chat",
    key: "closing",
    label: "Closing message",
    note: "Sent after the last question, and after a buyer has written what to change. The questions menu follows it.",
  },
  {
    defaultBody: "تمام 👍 اكتب لنا التعديل اللي محتاجه في الطلب (الكمية، العنوان، أو أي حاجة تانية) في رسالة واحدة.",
    defaultBodyEn: "Sure 👍 write the change you need in your order (the quantity, the address or anything else) in one message.",
    group: "chat",
    key: "change_ask",
    label: "When the buyer presses Change",
    note: "The buyer's next message is kept as what to change, then the closing message goes.",
  },
  {
    defaultBody: "تمام، وصلنا طلب إلغاء الطلب رقم {order} وهنبلغ الفريق فوراً. لو غيرت رأيك ابعتلنا في أي وقت 🌿",
    defaultBodyEn: "Done, we received your request to cancel order {order} and will tell the team right away. If you change your mind, message us any time 🌿",
    group: "chat",
    key: "cancel_ack",
    label: "When the buyer presses Cancel",
    note: "The chat ends here. Phoenix does not cancel anything on Easy Orders — the agency is told by this page.",
  },
  {
    defaultBody: "معلش مش قادرين نفهم الرد 🙏 من فضلك اختار من الاختيارات.",
    defaultBodyEn: "Sorry, we could not understand the reply 🙏 please pick one of the choices.",
    group: "chat",
    key: "unrecognised",
    label: "When the reply is not understood",
    note: "Sent when a buyer types something that is not one of the choices; the choices are shown again under it.",
  },
  {
    defaultBody: "تحب نكمل في طلبك رقم {order}؟ اختار من الاختيارات 👇",
    defaultBodyEn: "Shall we go on with order {order}? Pick one of the choices 👇",
    group: "chat",
    key: "decision_again",
    label: "Asking again after a question",
    note: "When a buyer asks a question (delivery, offers, a medical question) before choosing Confirm, Change or Cancel, the bot answers it, then sends this with the three choices again.",
  },
  {
    defaultBody: "شكراً لرسالتك 🌿 طلبك متسجل عندنا، وفريق ساتوسليم هيرد عليك قريب.",
    defaultBodyEn: "Thank you for your message 🌿 your order is registered, and the Satoslim team will reply to you soon.",
    group: "chat",
    key: "after_done",
    label: "A message after the chat has ended",
    note: "Sent once per order, with the questions menu under it. Later messages are kept on the conversation without a reply, unless they ask one of the menu's questions.",
  },
  {
    defaultBody: "معلش مش بنقدر نسمع الرسائل الصوتية أو نفتح الصور والملفات هنا 🙏 ممكن تكتب لنا رسالتك؟",
    defaultBodyEn: "Sorry, we cannot listen to voice notes or open pictures and files here 🙏 could you type your message?",
    group: "chat",
    key: "not_text",
    label: "A voice note, picture or file",
    note: "Sent when a buyer sends anything that is not typed words or a tap. The question the chat was on is asked again under it.",
  },
  {
    defaultBody: "وصلتنا رسالتك يا {name} 🌿 هنبلغ فريق ساتوسليم، وحد من الفريق هيتواصل معاك في أقرب وقت.",
    defaultBodyEn: "We have your message {name} 🌿 the Satoslim team has been told, and one of the team will contact you as soon as possible.",
    group: "chat",
    key: "handoff",
    label: "Passing the buyer to the team",
    note: "Sent when the buyer needs a person (a problem, a complaint, something the bot does not know) and the bot has no words of its own for it. The chat is marked \"Needs a person\" on this page.",
  },
  {
    defaultBody: "للتواصل السريع مع فريق ساتوسليم: اتصل أو ابعت واتساب على 01050277042 📞",
    defaultBodyEn: "To reach the Satoslim team quickly: call or WhatsApp 01050277042 📞",
    group: "chat",
    key: "team_contact",
    label: "The team's number",
    note: "Added under every reply to a buyer who needs a person, so they can reach the team themselves. The bot alerts the same line.",
  },
  {
    defaultBody: "عندك سؤال؟ اختار من هنا 👇",
    defaultBodyEn: "Have a question? Pick one below 👇",
    group: "questions",
    key: "faq_menu",
    label: "The questions menu",
    note: "Sent with three buttons — delivery, offers, medical question — after the closing message.",
  },
  {
    defaultBody: "🚚 التوصيل: القاهرة خلال 48 ساعة، وباقي المحافظات من 3 إلى 5 أيام عمل.",
    defaultBodyEn: "🚚 Delivery: Cairo within 48 hours; other governorates in 3 to 5 working days.",
    group: "questions",
    key: "faq_delivery",
    label: "Delivery time",
    note: "Answers the delivery button, and a buyer who writes about delivery or shipping after the chat.",
  },
  {
    defaultBody:
      "🎁 عروض ساتوسليم:\n• علبة واحدة: 330 جنيه\n• علبتين: 495 جنيه بدل 660 (خصم 25%)\n• 3 علب: 660 جنيه بدل 990 (خصم 33%)\n• 5 علب: 990 جنيه بدل 1650 (خصم 40%)",
    defaultBodyEn:
      "🎁 Satoslim offers:\n• 1 box: 330 EGP\n• 2 boxes: 495 EGP instead of 660 (25% off)\n• 3 boxes: 660 EGP instead of 990 (33% off)\n• 5 boxes: 990 EGP instead of 1650 (40% off)",
    group: "questions",
    key: "faq_offers",
    label: "Offers and prices",
    note: "Answers the offers button, and a buyer who asks about the price or an offer after the chat. Sent with a list the buyer picks an offer from (1, 2, 3 or 5 boxes).",
  },
  {
    defaultBody: "تمام 👍 سجلنا إنك عايز عرض {offer} بـ {price} جنيه. فريق ساتوسليم هيكلمك يأكد التعديل على طلبك رقم {order} 🌿",
    defaultBodyEn: "Great 👍 we noted you want the {offer} offer for {price} EGP. The Satoslim team will call you to confirm the change to order {order} 🌿",
    group: "questions",
    key: "offer_chosen",
    label: "When the buyer picks an offer",
    note: "Sent when the buyer picks an offer from the list, or writes one (\"علبتين\", \"3 علب\"). {offer} and {price} become the offer and its price. Phoenix does not change the order on Easy Orders: the choice shows on this page for the agency.",
  },
  {
    defaultBody: "اختار سؤالك الطبي 👇",
    defaultBodyEn: "Choose your medical question 👇",
    group: "questions",
    key: "faq_medical_menu",
    label: "The medical questions menu",
    note: "Sent when the buyer presses Medical question, with three buttons: pregnancy or breastfeeding, diabetes or blood pressure, another question.",
  },
  {
    defaultBody: "ساتوسليم لا يُستخدم أثناء الحمل أو الرضاعة 🙏",
    defaultBodyEn: "Satoslim must not be taken during pregnancy or breastfeeding 🙏",
    group: "questions",
    key: "faq_pregnancy",
    label: "Pregnancy or breastfeeding",
    note: "Answers the pregnancy button, and a buyer who writes about pregnancy or breastfeeding after the chat.",
  },
  {
    // The owner's wording (8 Dec 2026, "Doctor, plus our page"): this answer never tells a buyer the product is safe
    // for them. It is the same text as the saved rows `faq_chronic` and `faq_chronic.en`, so resetting the reply on
    // the page sends the same line. Pinned by tests/satoslim-whatsapp.test.ts.
    defaultBody: "لو عندك سكر أو ضغط، استشير طبيبك الأول، وتقدر كمان تسأل دكتور ساتوسليم على صفحتنا على فيسبوك 🩺",
    defaultBodyEn: "If you have diabetes or high blood pressure, ask your doctor first. You can also message the Satoslim doctor on our Facebook page 🩺",
    group: "questions",
    key: "faq_chronic",
    label: "Diabetes or blood pressure",
    note: "Answers the diabetes button, and a buyer who writes about diabetes or blood pressure after the chat.",
  },
  {
    defaultBody: "لأي سؤال طبي تاني، تقدر تكلم دكتور ساتوسليم على صفحتنا على فيسبوك وهيرد عليك 🩺",
    defaultBodyEn: "For any other medical question, you can message the Satoslim doctor on our Facebook page and they will answer you 🩺",
    group: "questions",
    key: "faq_doctor",
    label: "Any other medical question",
    note: "Put the doctor's Facebook page link in this reply. Sent for Another question.",
  },
  {
    defaultBody: "",
    defaultBodyEn: "",
    group: "smart",
    key: "smart_facts",
    label: "What the bot knows",
    note: "Never sent to anyone. Write the facts the bot may use when a buyer asks something the replies above do not answer: how to pay, returns, how to take it, where you ship. The bot answers only from these lines and the replies on this page; anything else goes to the team. Leave out anything you would not want quoted to a buyer.",
    shared: true,
  },
];

/** English wording is saved under "<key>.en" beside the Arabic "<key>". */
export const SATOSLIM_ENGLISH_SUFFIX = ".en";

export function isSatoslimAutoReplyKey(key: string): key is SatoslimAutoReplyKey {
  return SATOSLIM_AUTO_REPLIES.some((reply) => reply.key === key);
}

/** "closing" → { key: "closing", language: "ar" }; "closing.en" → English. Null for anything else. */
export function readStoredReplyKey(stored: string): { key: SatoslimAutoReplyKey; language: SatoslimLanguage } | null {
  const english = stored.endsWith(SATOSLIM_ENGLISH_SUFFIX);
  const key = english ? stored.slice(0, -SATOSLIM_ENGLISH_SUFFIX.length) : stored;
  if (!isSatoslimAutoReplyKey(key)) return null;
  if (english && SATOSLIM_AUTO_REPLIES.find((reply) => reply.key === key)?.shared) return null;
  return { key, language: english ? "en" : "ar" };
}

export function storedReplyKey(key: SatoslimAutoReplyKey, language: SatoslimLanguage): string {
  return language === "en" ? `${key}${SATOSLIM_ENGLISH_SUFFIX}` : key;
}

export function autoReplyViolations(body: string): string[] {
  const text = body.trim();
  if (text.length > SATOSLIM_BODY_MAX) return [`A reply can be at most ${SATOSLIM_BODY_MAX} characters.`];
  return [];
}

/**
 * The replies in force in one language: the saved wording, else the code default. An English reply with neither falls
 * back to the Arabic one in force, so a buyer who picked English is never sent an empty message.
 */
export function effectiveAutoReplies(overrides: ReadonlyMap<string, string>, language: SatoslimLanguage = "ar"): Record<SatoslimAutoReplyKey, string> {
  const replies = {} as Record<SatoslimAutoReplyKey, string>;
  for (const reply of SATOSLIM_AUTO_REPLIES) {
    const arabic = clean(overrides.get(reply.key) ?? null) ?? reply.defaultBody;
    if (language === "ar" || reply.shared) {
      replies[reply.key] = arabic;
      continue;
    }
    replies[reply.key] = clean(overrides.get(storedReplyKey(reply.key, "en")) ?? null) ?? clean(reply.defaultBodyEn) ?? arabic;
  }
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

// ── Reading the language ──

export const SATOSLIM_LANGUAGE_REPLY_IDS: Record<SatoslimLanguage, string> = { ar: "LANG|ar", en: "LANG|en" };
/** The two language buttons read the same in both languages, each in its own script. */
export const SATOSLIM_LANGUAGE_BUTTONS: Record<SatoslimLanguage, string> = { ar: "عربي", en: "English" };

const LANGUAGE_WORDS: Record<SatoslimLanguage, string[]> = {
  ar: ["عربي", "العربي", "عربيه", "بالعربي", "arabic", "arabi", "araby", "ar", "1", "١"],
  en: ["english", "انجليزي", "الانجليزي", "انجلش", "بالانجليزي", "انكليزي", "en", "eng", "2", "٢"],
};

/** The buyer's language from a tap or a typed word, or null when it is not clearly one of the two. */
export function parseBuyerLanguage(inbound: Pick<SatoslimInbound, "replyId" | "text">): SatoslimLanguage | null {
  if (inbound.replyId === SATOSLIM_LANGUAGE_REPLY_IDS.ar) return "ar";
  if (inbound.replyId === SATOSLIM_LANGUAGE_REPLY_IDS.en) return "en";
  const text = normaliseArabic(inbound.text ?? "");
  if (!text) return null;
  const words = new Set(text.split(" "));
  const hits = (Object.keys(LANGUAGE_WORDS) as SatoslimLanguage[]).filter((language) => LANGUAGE_WORDS[language].some((word) => words.has(word)));
  return hits.length === 1 ? hits[0]! : null;
}

/** The language a chat is in: the buyer's pick, else Arabic (the template's own language). */
export function conversationLanguage(answers: SatoslimAnswers): SatoslimLanguage {
  return answers.language === "en" ? "en" : "ar";
}

// ── The questions menu ──

/**
 * The owner (6 Dec 2026), from the agency's answers: delivery (Cairo 48 hours, elsewhere 3–5 working days), the four
 * offers, and medical questions — the bot answers pregnancy/breastfeeding (not to be taken) and controlled diabetes or
 * blood pressure (safe) itself; anything else goes to the doctor on the Facebook page.
 */
export type SatoslimFaqTopic = "delivery" | "offers" | "medical" | "med_pregnancy" | "med_chronic" | "med_other";

const FAQ_PREFIX = "FAQ";

export function faqReplyId(topic: SatoslimFaqTopic): string {
  return `${FAQ_PREFIX}|${topic}`;
}

/** Button words live in code (Meta: at most 20 characters); the replies they open are the owner's. */
export const SATOSLIM_FAQ_BUTTONS: Record<SatoslimLanguage, Record<SatoslimFaqTopic, string>> = {
  ar: {
    delivery: "مواعيد التوصيل",
    med_chronic: "سكر أو ضغط",
    med_other: "سؤال طبي تاني",
    med_pregnancy: "حامل أو مرضعة",
    medical: "سؤال طبي",
    offers: "العروض والأسعار",
  },
  en: {
    delivery: "Delivery time",
    med_chronic: "Diabetes/pressure",
    med_other: "Other question",
    med_pregnancy: "Pregnant/breastfeed",
    medical: "Medical question",
    offers: "Offers & prices",
  },
};

export const SATOSLIM_FAQ_MAIN: readonly SatoslimFaqTopic[] = ["delivery", "offers", "medical"];

/**
 * The four offers the buyer can pick from the offers list (owner, 6 Dec 2026, from the agency's price list — the same
 * figures as the "Offers and prices" reply). A change of price is a change HERE and in that reply.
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

/** "علبتين" / "2 boxes": the offer's name as the buyer reads it. */
export function offerName(offer: SatoslimOffer, language: SatoslimLanguage): string {
  if (language === "en") return offer.boxes === 1 ? "1 box" : `${offer.boxes} boxes`;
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
export const SATOSLIM_FAQ_MEDICAL: readonly SatoslimFaqTopic[] = ["med_pregnancy", "med_chronic", "med_other"];

const FAQ_ANSWER: Record<Exclude<SatoslimFaqTopic, "medical">, SatoslimAutoReplyKey> = {
  delivery: "faq_delivery",
  med_chronic: "faq_chronic",
  med_other: "faq_doctor",
  med_pregnancy: "faq_pregnancy",
  offers: "faq_offers",
};

/** Words a buyer writes when asking one of the menu's questions, after normaliseArabic. */
const FAQ_WORDS: Array<[SatoslimFaqTopic, string[]]> = [
  ["med_pregnancy", ["حامل", "حمل", "الحمل", "رضاعه", "الرضاعه", "مرضعه", "برضع", "ارضع", "pregnant", "pregnancy", "breastfeeding", "breastfeed", "nursing"]],
  ["med_chronic", ["سكر", "السكر", "سكري", "ضغط", "الضغط", "diabetes", "diabetic", "sugar", "pressure", "hypertension"]],
  ["offers", ["سعر", "السعر", "بكام", "عرض", "العرض", "عروض", "العروض", "خصم", "price", "prices", "offer", "offers", "discount", "cost"]],
  ["delivery", ["توصيل", "التوصيل", "شحن", "الشحن", "يوصل", "هيوصل", "امتي", "delivery", "deliver", "shipping", "arrive", "when"]],
];

/** The menu topic a tap or a typed question asks, or null. A medical worry wins over a price or a delivery word. */
export function parseFaqTopic(inbound: Pick<SatoslimInbound, "replyId" | "text">): SatoslimFaqTopic | null {
  if (inbound.replyId) {
    const [prefix, topic] = inbound.replyId.split("|");
    if (prefix === FAQ_PREFIX && topic && (topic in SATOSLIM_FAQ_BUTTONS.ar)) return topic as SatoslimFaqTopic;
  }
  const text = normaliseArabic(inbound.text ?? "");
  if (!text) return null;
  const words = new Set(text.split(" "));
  for (const [topic, list] of FAQ_WORDS) if (list.some((word) => words.has(word))) return topic;
  return null;
}

/** Words that make a message a question, after normaliseArabic. */
const QUESTION_WORDS = ["ايه", "امتي", "كام", "بكام", "هل", "ازاي", "فين", "ليه", "ينفع", "اعرف", "متاح", "متاحه", "what", "when", "how", "where", "which", "can"];
const TOPIC_WORDS = new Set(FAQ_WORDS.flatMap(([, list]) => list));

/**
 * The menu question a buyer asks in the MIDDLE of the chat, where a typed message would otherwise be taken as their
 * answer: a menu tap, or a typed message that is a question ("ايه العروض المتاحة", "الشحن هيوصل امتي؟") or nothing
 * but the topic ("العروض"). The owner (7 Dec 2026): he pressed Change, asked "ايه العروض المتاحة", and the bot kept
 * the question as his change and closed the chat. A change that only mentions a topic ("عايز اغير العنوان والتوصيل
 * بعد الضهر") is still the change.
 */
export function parseMidChatQuestion(inbound: Pick<SatoslimInbound, "replyId" | "text">): SatoslimFaqTopic | null {
  if (inbound.replyId?.startsWith(`${FAQ_PREFIX}|`)) return parseFaqTopic(inbound);
  const topic = parseFaqTopic({ replyId: null, text: inbound.text });
  if (!topic) return null;
  const raw = String(inbound.text ?? "");
  const words = normaliseArabic(raw).split(" ");
  if (/[?؟]/.test(raw) || words.some((word) => QUESTION_WORDS.includes(word))) return topic;
  return words.every((word) => TOPIC_WORDS.has(word)) ? topic : null;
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
  | { kind: "question"; question: SatoslimQuestion; language?: SatoslimLanguage }
  | { kind: "decision_buttons"; body: string }
  | { kind: "language_buttons"; body: string }
  | { kind: "faq_menu"; body: string; menu: "main" | "medical"; language: SatoslimLanguage }
  | { kind: "offer_list"; body: string; language: SatoslimLanguage };

export type SatoslimStep = {
  outcome:
    | "confirmed"
    | "change_requested"
    | "cancelled"
    | "language_asked"
    | "language_chosen"
    | "answered"
    | "completed"
    | "unrecognised"
    | "faq_answered"
    | "offer_chosen"
    | "after_done"
    | "kept_after_done"
    | "not_text"
    | "smart_reply"
    | "handed_over"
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
  /** Every question, active or not, in order. */
  questions: SatoslimQuestion[];
  /** The replies in Arabic. */
  replies: Record<SatoslimAutoReplyKey, string>;
  /** The replies in English; absent = the English defaults over `replies`. */
  repliesEn?: Record<SatoslimAutoReplyKey, string>;
  buttons: SatoslimButtonLabels;
  vars: SatoslimReplyVars;
};

export function replyIn(ctx: SatoslimStepContext, key: SatoslimAutoReplyKey, language: SatoslimLanguage, extra: { offer?: string; price?: string } = {}): string {
  const english = language === "ar" ? null : ctx.repliesEn?.[key] ?? (SATOSLIM_AUTO_REPLIES.find((reply) => reply.key === key)?.shared ? ctx.replies[key] : clean(SATOSLIM_AUTO_REPLIES.find((reply) => reply.key === key)?.defaultBodyEn ?? null) ?? ctx.replies[key]);
  const filled = fillReply(english ?? ctx.replies[key], ctx.vars);
  // {offer} and {price} exist only in the offer-chosen reply; elsewhere they are left as written.
  return filled.replace(/\{(offer|price)\}/g, (whole, name: "offer" | "price") => extra[name] ?? whole);
}

/** The next active question the buyer has not answered yet, or null when they are all answered. */
export function nextQuestion(questions: SatoslimQuestion[], answers: SatoslimAnswers): SatoslimQuestion | null {
  return questions.find((question) => question.isActive && !(question.key in answers)) ?? null;
}

const LIST_ID_PREFIX = "SQ";

/** A list row's / reply button's id: SQ|<question>|<answer>. */
export function questionOptionReplyId(questionKey: string, optionId: string): string {
  return `${LIST_ID_PREFIX}|${questionKey}|${optionId}`;
}

function optionTitle(option: SatoslimQuestionOption, language: SatoslimLanguage): string {
  return inLanguage(option.title, option.titleEn, language);
}

function matchOption(question: SatoslimQuestion, inbound: Pick<SatoslimInbound, "replyId" | "text">): SatoslimQuestionOption | null {
  if (inbound.replyId) {
    const [prefix, key, optionId] = inbound.replyId.split("|");
    if (prefix === LIST_ID_PREFIX && key === question.key) {
      const tapped = question.options.find((option) => option.id === optionId);
      if (tapped) return tapped;
    }
  }
  const typed = normaliseArabic(inbound.text ?? "");
  if (!typed) return null;
  const byTitle = question.options.find((option) => normaliseArabic(option.title) === typed || (option.titleEn ? normaliseArabic(option.titleEn) === typed : false));
  if (byTitle) return byTitle;
  const number = Number(typed.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))));
  if (Number.isInteger(number) && number >= 1 && number <= question.options.length) return question.options[number - 1]!;
  return null;
}

function typedAnswer(inbound: Pick<SatoslimInbound, "text">): string | null {
  const text = clean(inbound.text ?? null);
  return text ? text.slice(0, SATOSLIM_ANSWER_MAX) : null;
}

function mainMenu(body: string, language: SatoslimLanguage): SatoslimOutgoing {
  return { body, kind: "faq_menu", language, menu: "main" };
}

function closeWith(answers: SatoslimAnswers, ctx: SatoslimStepContext, outcome: SatoslimStep["outcome"]): SatoslimStep {
  const language = conversationLanguage(answers);
  return {
    outcome,
    patch: { answers, current_question_key: null, status: "done" },
    send: [
      { kind: "text", text: replyIn(ctx, "closing", language) },
      mainMenu(replyIn(ctx, "faq_menu", language), language),
    ],
  };
}

function askQuestion(question: SatoslimQuestion, language: SatoslimLanguage): SatoslimOutgoing {
  return language === "en" ? { kind: "question", language, question } : { kind: "question", question };
}

function advance(answers: SatoslimAnswers, ctx: SatoslimStepContext, outcome: SatoslimStep["outcome"]): SatoslimStep {
  const next = nextQuestion(ctx.questions, answers);
  if (!next) return closeWith(answers, ctx, outcome === "answered" ? "completed" : outcome);
  return { outcome, patch: { answers, current_question_key: next.key, status: "open" }, send: [askQuestion(next, conversationLanguage(answers))] };
}

/** What a decision leads to once the language is known. */
function afterLanguage(decision: SatoslimDecision, answers: SatoslimAnswers, ctx: SatoslimStepContext): SatoslimStep {
  const language = conversationLanguage(answers);
  if (decision === "cancel") {
    return {
      outcome: "cancelled",
      patch: { answers, current_question_key: null, status: "done" },
      send: [{ kind: "text", text: replyIn(ctx, "cancel_ack", language) }],
    };
  }
  if (decision === "change") {
    const offer = savedOffer(answers);
    if (offer) return closeWithOffer({ ...answers, change_request: answers.change_request ?? offerName(offer, "ar") }, offer, ctx);
    return {
      outcome: "change_requested",
      patch: { answers, current_question_key: CHANGE_STEP, status: "open" },
      send: [{ kind: "text", text: replyIn(ctx, "change_ask", language) }],
    };
  }
  return advance(answers, ctx, "confirmed");
}

/**
 * A menu question answered; the main menu comes back under the answer so another can be asked. The offers answer
 * comes as a list the buyer picks an offer from instead (owner, 7 Dec 2026: "when i choose the offers it didn't
 * understand").
 */
function answerFaq(topic: SatoslimFaqTopic, language: SatoslimLanguage, ctx: SatoslimStepContext): SatoslimOutgoing[] {
  if (topic === "medical") return [{ body: replyIn(ctx, "faq_medical_menu", language), kind: "faq_menu", language, menu: "medical" }];
  if (topic === "offers") return [{ body: replyIn(ctx, "faq_offers", language), kind: "offer_list", language }];
  return [mainMenu(replyIn(ctx, FAQ_ANSWER[topic], language), language)];
}

/**
 * A menu question asked in the middle of the chat (owner, 7 Dec 2026): answered on its own — the offers as the list to
 * pick from, a medical question as the medical menu, the rest as plain text — and the chat's own question follows.
 */
function answerMidway(topic: SatoslimFaqTopic, language: SatoslimLanguage, ctx: SatoslimStepContext): SatoslimOutgoing[] {
  if (topic === "medical") return [{ body: replyIn(ctx, "faq_medical_menu", language), kind: "faq_menu", language, menu: "medical" }];
  if (topic === "offers") return [{ body: replyIn(ctx, "faq_offers", language), kind: "offer_list", language }];
  return [{ kind: "text", text: replyIn(ctx, FAQ_ANSWER[topic], language) }];
}

/** The offers list remembered on the chat, so a bare "2" next is read as an offer. */
function shownFor(topic: SatoslimFaqTopic, answers: SatoslimAnswers): SatoslimAnswers | undefined {
  return topic === "offers" ? { ...answers, offers_shown: true } : undefined;
}

function offerChosenText(offer: SatoslimOffer, language: SatoslimLanguage, ctx: SatoslimStepContext): string {
  return replyIn(ctx, "offer_chosen", language, { offer: offerName(offer, language), price: formatEgp(offer.price) });
}

function withOffer(answers: SatoslimAnswers, offer: SatoslimOffer): SatoslimAnswers {
  return { ...answers, offer_choice: { boxes: offer.boxes, price: offer.price } };
}

/** An offer picked while changing the order: the choice is the change, and the chat ends on the offer's reply. */
function closeWithOffer(answers: SatoslimAnswers, offer: SatoslimOffer, ctx: SatoslimStepContext): SatoslimStep {
  const language = conversationLanguage(answers);
  return { outcome: "offer_chosen", patch: { answers, current_question_key: null, status: "done" }, send: [mainMenu(offerChosenText(offer, language, ctx), language)] };
}

function savedOffer(answers: SatoslimAnswers): SatoslimOffer | null {
  const choice = answers.offer_choice as { boxes?: unknown } | undefined;
  return SATOSLIM_OFFERS.find((offer) => offer.boxes === choice?.boxes) ?? null;
}

/**
 * The chat's own next message, asked again: the three choices, the language, the change, or the open question.
 * Nothing once the chat has ended.
 */
export function reaskOutgoing(state: Pick<SatoslimConversationState, "answers" | "currentQuestionKey" | "status">, ctx: SatoslimStepContext): SatoslimOutgoing[] {
  if (state.status !== "sent" && state.status !== "open") return [];
  const language = conversationLanguage(state.answers);
  const current = state.currentQuestionKey ?? DECISION_STEP;
  if (current === DECISION_STEP) return [{ body: replyIn(ctx, "decision_again", language), kind: "decision_buttons" }];
  if (current === LANGUAGE_STEP) return [{ body: replyIn(ctx, "language_ask", "ar"), kind: "language_buttons" }];
  if (current === CHANGE_STEP) return [{ kind: "text", text: replyIn(ctx, "change_ask", language) }];
  const question = ctx.questions.find((candidate) => candidate.key === current);
  return question ? [askQuestion(question, language)] : [];
}

/** True for a voice note, picture, sticker, location or file: nothing typed and nothing tapped. */
export function isWordlessMessage(inbound: Pick<SatoslimInbound, "replyId" | "text">): boolean {
  return !inbound.replyId && !clean(inbound.text ?? null);
}

/**
 * What one inbound message does to a chat: the patch to save (the answer is saved BEFORE anything is sent) and the
 * messages to send. Pure — the handler does the reading, writing and sending.
 *
 * The order: the template's three buttons → the language (عربي / English) → cancel, change or the questions, in that
 * language → the closing message and the questions menu. After the chat ends a menu tap, or a typed question about
 * delivery, the offers, pregnancy or diabetes, is answered every time; anything else gets the after-chat reply once.
 */
export function decideInboundStep(state: SatoslimConversationState, inbound: Pick<SatoslimInbound, "replyId" | "text">, ctx: SatoslimStepContext): SatoslimStep {
  const language = conversationLanguage(state.answers);
  const unrecognised = replyIn(ctx, "unrecognised", language);

  // A voice note, a picture or a file: say so kindly, and ask the chat's question again.
  if (isWordlessMessage(inbound) && (state.status === "done" || state.status === "sent" || state.status === "open")) {
    return { outcome: "not_text", patch: state.status === "sent" ? { status: "open" } : {}, send: [{ kind: "text", text: replyIn(ctx, "not_text", language) }, ...reaskOutgoing(state, ctx)] };
  }

  if (state.status === "done") {
    const typed = typedAnswer(inbound);
    const later = Array.isArray(state.answers.later_messages) ? (state.answers.later_messages as unknown[]).slice(-19) : [];
    const answers = typed ? { ...state.answers, later_messages: [...later, typed] } : state.answers;
    const offer = parseOfferChoice(inbound, { offersShown: state.answers.offers_shown === true });
    if (offer) {
      const chosen = { ...answers, offer_choice: { boxes: offer.boxes, price: offer.price } };
      const text = replyIn(ctx, "offer_chosen", language, { offer: offerName(offer, language), price: formatEgp(offer.price) });
      return { outcome: "offer_chosen", patch: { answers: chosen }, send: [mainMenu(text, language)] };
    }
    const topic = parseFaqTopic(inbound);
    if (topic) {
      const shown = topic === "offers" ? { ...answers, offers_shown: true } : answers;
      return { outcome: "faq_answered", patch: shown !== state.answers ? { answers: shown } : {}, send: answerFaq(topic, language, ctx) };
    }
    if (state.doneReplySent) return { outcome: "kept_after_done", patch: typed ? { answers } : {}, send: [] };
    return {
      outcome: "after_done",
      patch: { ...(typed ? { answers } : {}), done_reply_sent: true },
      send: [mainMenu(replyIn(ctx, "after_done", language), language)],
    };
  }

  if (state.status !== "sent" && state.status !== "open") return { outcome: "ignored", patch: {}, send: [] };

  const current = state.currentQuestionKey ?? DECISION_STEP;

  const offersShown = state.answers.offers_shown === true;

  if (current === DECISION_STEP) {
    // A question before the choice is answered, and the three choices come again (owner, 7 Dec 2026).
    const again = (topic: SatoslimFaqTopic): SatoslimStep => {
      const answers = shownFor(topic, state.answers);
      return {
        outcome: "faq_answered",
        patch: { ...(answers ? { answers } : {}), status: "open" },
        send: [...answerMidway(topic, language, ctx), { body: replyIn(ctx, "decision_again", language), kind: "decision_buttons" }],
      };
    };
    const asked = parseMidChatQuestion(inbound);
    if (asked) return again(asked);
    const decision = parseBuyerDecision(inbound, ctx.buttons);
    if (!decision) {
      // "عايز علبتين" instead of a button is a change to that offer.
      const offer = parseOfferChoice(inbound, { offersShown });
      if (offer) {
        return {
          outcome: "language_asked",
          patch: { answers: withOffer(state.answers, offer), buyer_decision: "change", current_question_key: LANGUAGE_STEP, status: "open" },
          send: [{ body: replyIn(ctx, "language_ask", "ar"), kind: "language_buttons" }],
        };
      }
      const topic = parseFaqTopic(inbound);
      if (topic) return again(topic);
      return { outcome: "unrecognised", patch: { status: "open" }, send: [{ body: unrecognised, kind: "decision_buttons" }] };
    }
    return {
      outcome: "language_asked",
      patch: { buyer_decision: decision, current_question_key: LANGUAGE_STEP, status: "open" },
      send: [{ body: replyIn(ctx, "language_ask", "ar"), kind: "language_buttons" }],
    };
  }

  if (current === LANGUAGE_STEP) {
    const chosen = parseBuyerLanguage(inbound);
    if (!chosen) {
      const asked = parseFaqTopic(inbound);
      const answers = asked ? shownFor(asked, state.answers) : undefined;
      return {
        outcome: asked ? "faq_answered" : "unrecognised",
        patch: answers ? { answers } : {},
        send: [...(asked ? answerMidway(asked, "ar", ctx) : []), { body: replyIn(ctx, "language_ask", "ar"), kind: "language_buttons" }],
      };
    }
    const answers = { ...state.answers, language: chosen };
    if (!state.buyerDecision) {
      return { outcome: "language_chosen", patch: { answers, current_question_key: DECISION_STEP, status: "open" }, send: [{ body: replyIn(ctx, "unrecognised", chosen), kind: "decision_buttons" }] };
    }
    return afterLanguage(state.buyerDecision, answers, ctx);
  }

  if (current === CHANGE_STEP) {
    // A question is answered and the change is asked for again — never kept as the change (owner, 7 Dec 2026).
    const asked = parseMidChatQuestion(inbound);
    if (asked) {
      const answers = shownFor(asked, state.answers);
      return { outcome: "faq_answered", patch: answers ? { answers } : {}, send: [...answerMidway(asked, language, ctx), { kind: "text", text: replyIn(ctx, "change_ask", language) }] };
    }
    const typed = typedAnswer(inbound);
    const offer = parseOfferChoice(inbound, { offersShown });
    if (offer) return closeWithOffer(withOffer({ ...state.answers, change_request: typed ?? offerName(offer, "ar") }, offer), offer, ctx);
    if (!typed) return { outcome: "unrecognised", patch: {}, send: [{ kind: "text", text: replyIn(ctx, "change_ask", language) }] };
    return closeWith({ ...state.answers, change_request: typed }, ctx, "completed");
  }

  const question = ctx.questions.find((candidate) => candidate.key === current);
  if (!question) return advance(state.answers, ctx, "answered");

  /** A question or an offer between the chat's questions: answered, then the same question again. */
  const reask = (outcome: SatoslimStep["outcome"], send: SatoslimOutgoing[], answers?: SatoslimAnswers): SatoslimStep => ({
    outcome,
    patch: answers ? { answers } : {},
    send: [...send, askQuestion(question, language)],
  });
  const tappedOffer = inbound.replyId?.startsWith(`${OFFER_PREFIX}|`) ? parseOfferChoice(inbound, { offersShown: true }) : null;
  if (tappedOffer) return reask("offer_chosen", [{ kind: "text", text: offerChosenText(tappedOffer, language, ctx) }], withOffer(state.answers, tappedOffer));

  if (question.kind === "list") {
    const option = matchOption(question, inbound);
    if (option) return advance({ ...state.answers, [question.key]: option.title }, ctx, "answered");
    const offer = parseOfferChoice(inbound, { offersShown: false });
    if (offer) return reask("offer_chosen", [{ kind: "text", text: offerChosenText(offer, language, ctx) }], withOffer(state.answers, offer));
    const topic = parseFaqTopic(inbound);
    if (topic) return reask("faq_answered", answerMidway(topic, language, ctx), shownFor(topic, state.answers));
    return { outcome: "unrecognised", patch: {}, send: [{ kind: "text", text: unrecognised }, askQuestion(question, language)] };
  }

  const asked = parseMidChatQuestion(inbound);
  if (asked) return reask("faq_answered", answerMidway(asked, language, ctx), shownFor(asked, state.answers));
  const typed = typedAnswer(inbound);
  if (!typed) return { outcome: "unrecognised", patch: {}, send: [{ kind: "text", text: unrecognised }, askQuestion(question, language)] };
  // A typed answer that also names an offer ("العنوان صح بس عايزها 3 علب") keeps both.
  const offer = parseOfferChoice({ replyId: null, text: typed }, { offersShown: false });
  const answered = { ...state.answers, [question.key]: typed };
  return advance(offer ? withOffer(answered, offer) : answered, ctx, "answered");
}

// ── What goes on the wire for each outgoing message ──

const LIST_WORDS: Record<SatoslimLanguage, { button: string; section: string }> = {
  ar: { button: "اختار", section: "الاختيارات" },
  en: { button: "Choose", section: "Choices" },
};

/** A question as a Cloud API message: three short answers as buttons, more as a list, a typed answer as text. */
export function questionMessage(question: SatoslimQuestion, language: SatoslimLanguage = "ar"): Record<string, unknown> & { type: string } {
  const prompt = inLanguage(question.prompt, question.promptEn, language);
  if (question.kind === "free_text") return { text: { body: prompt, preview_url: false }, type: "text" };
  const titles = question.options.map((option) => optionTitle(option, language));
  const asButtons = question.options.length <= 3 && titles.every((title) => title.length <= SATOSLIM_BUTTON_MAX);
  if (asButtons) {
    return {
      interactive: {
        action: {
          buttons: question.options.map((option, index) => ({ reply: { id: questionOptionReplyId(question.key, option.id), title: titles[index]! }, type: "reply" })),
        },
        body: { text: prompt },
        type: "button",
      },
      type: "interactive",
    };
  }
  return {
    interactive: {
      action: {
        button: LIST_WORDS[language].button,
        sections: [
          {
            rows: question.options.map((option, index) => ({ id: questionOptionReplyId(question.key, option.id), title: titles[index]!.slice(0, SATOSLIM_LIST_ROW_MAX) })),
            title: LIST_WORDS[language].section,
          },
        ],
      },
      body: { text: prompt },
      type: "list",
    },
    type: "interactive",
  };
}

function replyButtons(body: string, buttons: Array<[string, string]>): Record<string, unknown> & { type: string } {
  return {
    interactive: {
      action: { buttons: buttons.map(([id, title]) => ({ reply: { id, title: title.slice(0, SATOSLIM_BUTTON_MAX) }, type: "reply" })) },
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

/** عربي / English. */
export function languageButtonsMessage(body: string): Record<string, unknown> & { type: string } {
  return replyButtons(body, (["ar", "en"] as const).map((language) => [SATOSLIM_LANGUAGE_REPLY_IDS[language], SATOSLIM_LANGUAGE_BUTTONS[language]]));
}

/** The questions menu (delivery, offers, medical) or the medical one (pregnancy, diabetes, another question). */
export function faqMenuMessage(body: string, menu: "main" | "medical", language: SatoslimLanguage): Record<string, unknown> & { type: string } {
  const topics = menu === "main" ? SATOSLIM_FAQ_MAIN : SATOSLIM_FAQ_MEDICAL;
  return replyButtons(body, topics.map((topic) => [faqReplyId(topic), SATOSLIM_FAQ_BUTTONS[language][topic]]));
}

const OFFER_LIST_WORDS: Record<SatoslimLanguage, { button: string; section: string; currency: string; saving: (was: string, percent: number) => string }> = {
  ar: { button: "اختار العرض", currency: "جنيه", saving: (was, percent) => `بدل ${was} (خصم ${percent}%)`, section: "العروض" },
  en: { button: "Choose an offer", currency: "EGP", saving: (was, percent) => `instead of ${was} (${percent}% off)`, section: "Offers" },
};

/** The offers answer, with the four offers as a list the buyer taps to pick one. */
export function offerListMessage(body: string, language: SatoslimLanguage): Record<string, unknown> & { type: string } {
  const words = OFFER_LIST_WORDS[language];
  return {
    interactive: {
      action: {
        button: words.button,
        sections: [
          {
            rows: SATOSLIM_OFFERS.map((offer) => ({
              id: offerReplyId(offer.boxes),
              title: `${offerName(offer, language)} - ${formatEgp(offer.price)} ${words.currency}`.slice(0, SATOSLIM_LIST_ROW_MAX),
              ...(offer.was > offer.price
                ? { description: words.saving(formatEgp(offer.was), Math.round((1 - offer.price / offer.was) * 100)) }
                : {}),
            })),
            title: words.section,
          },
        ],
      },
      body: { text: body.slice(0, SATOSLIM_BODY_MAX) },
      type: "list",
    },
    type: "interactive",
  };
}

export function outgoingMessage(outgoing: SatoslimOutgoing, labels: SatoslimButtonLabels): Record<string, unknown> & { type: string } {
  if (outgoing.kind === "text") return { text: { body: outgoing.text, preview_url: false }, type: "text" };
  if (outgoing.kind === "question") return questionMessage(outgoing.question, outgoing.language ?? "ar");
  if (outgoing.kind === "language_buttons") return languageButtonsMessage(outgoing.body);
  if (outgoing.kind === "faq_menu") return faqMenuMessage(outgoing.body, outgoing.menu, outgoing.language);
  if (outgoing.kind === "offer_list") return offerListMessage(outgoing.body, outgoing.language);
  return decisionButtonsMessage(outgoing.body, labels);
}

// ── A delivery Meta sends twice ──

const HANDLED_KEPT = 20;

/** True when this message was already answered: Meta redelivers a webhook it did not get a quick 200 for. */
export function wasHandled(answers: SatoslimAnswers, wamid: string): boolean {
  return Array.isArray(answers.handled) && (answers.handled as unknown[]).includes(wamid);
}

/** The chat's answers with this message marked as answered (the latest 20 are kept). */
export function withHandled(answers: SatoslimAnswers, wamid: string): SatoslimAnswers {
  const before = Array.isArray(answers.handled) ? (answers.handled as unknown[]).filter((entry): entry is string => typeof entry === "string") : [];
  return { ...answers, handled: [...before.slice(-(HANDLED_KEPT - 1)), wamid] };
}
