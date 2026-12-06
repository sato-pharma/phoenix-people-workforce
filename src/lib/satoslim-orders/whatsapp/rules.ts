/**
 * THE SATOSLIM ORDER-CONFIRMATION BOT — its rules, with no database, no network and no clock of its own.
 *
 * The owner (6 Dec 2026): "once a customer submits an order, he receives an automated WhatsApp message confirming his
 * order with the quantity he ordered, exactly like the screening WhatsApp. It confirms the order and keeps asking him
 * questions. I want to be in control of what it can reply on a separate page."
 *
 *   1. A buyer orders on the agency's Easy Orders store; the minute sync copies the order into Phoenix.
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

export type SatoslimSettingsRow = {
  enabled?: boolean | null;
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

export type SatoslimQuestionOption = { id: string; title: string };

export type SatoslimQuestion = {
  key: string;
  position: number;
  prompt: string;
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
      { id: "morning", title: "الصبح" },
      { id: "afternoon", title: "بعد الضهر" },
      { id: "evening", title: "بالليل" },
    ],
    position: 10,
    prompt: "تمام ✅ طلبك اتأكد.\nتحب الطلب يوصلك إمتى؟",
  },
  {
    isActive: true,
    key: "address_check",
    kind: "free_text",
    options: [],
    position: 20,
    prompt: "هل العنوان المكتوب في الطلب صحيح؟ لو في تعديل اكتبه هنا، ولو صحيح اكتب «صحيح».",
  },
];

/** Answer keys the bot writes itself; no question may take one. */
export const SATOSLIM_RESERVED_ANSWER_KEYS = ["change_request", "later_messages"] as const;
const DECISION_STEP = "__decision";
const CHANGE_STEP = "__change";
export const SATOSLIM_DECISION_STEP = DECISION_STEP;

function optionsFrom(value: unknown): SatoslimQuestionOption[] | null {
  if (!Array.isArray(value)) return null;
  const options: SatoslimQuestionOption[] = [];
  for (const raw of value) {
    const record = asRecord(raw);
    const id = asText(record?.id);
    const title = asText(record?.title);
    if (id && title) options.push({ id, title });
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
    });
  }
  return merged.sort((a, b) => a.position - b.position || a.key.localeCompare(b.key));
}

/** Every reason a question cannot be saved. */
export function questionViolations(input: { key: string; prompt: string; kind: string; options: SatoslimQuestionOption[] }): string[] {
  const problems: string[] = [];
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(input.key)) problems.push("A question's key uses small English letters, numbers and _.");
  if ((SATOSLIM_RESERVED_ANSWER_KEYS as readonly string[]).includes(input.key) || input.key.startsWith("__")) problems.push("That key is kept for the bot's own use.");
  const prompt = input.prompt.trim();
  if (!prompt) problems.push("Write the question.");
  if (prompt.length > SATOSLIM_BODY_MAX) problems.push(`A question can be at most ${SATOSLIM_BODY_MAX} characters.`);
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

export type SatoslimAutoReplyKey = "closing" | "change_ask" | "cancel_ack" | "unrecognised" | "after_done";

export type SatoslimAutoReply = { key: SatoslimAutoReplyKey; label: string; note: string; defaultBody: string };

export const SATOSLIM_AUTO_REPLIES: readonly SatoslimAutoReply[] = [
  {
    defaultBody: "شكراً يا {name} 🌿 سجلنا ردك، وفريق ساتوسليم هيتواصل معاك قريب لتأكيد الشحن.",
    key: "closing",
    label: "Closing message",
    note: "Sent after the last question, and after a buyer has written what to change.",
  },
  {
    defaultBody: "تمام 👍 اكتب لنا التعديل اللي محتاجه في الطلب (الكمية، العنوان، أو أي حاجة تانية) في رسالة واحدة.",
    key: "change_ask",
    label: "When the buyer presses Change",
    note: "The buyer's next message is kept as what to change, then the closing message goes.",
  },
  {
    defaultBody: "تمام، وصلنا طلب إلغاء الطلب رقم {order} وهنبلغ الفريق فوراً. لو غيرت رأيك ابعتلنا في أي وقت 🌿",
    key: "cancel_ack",
    label: "When the buyer presses Cancel",
    note: "The chat ends here. Phoenix does not cancel anything on Easy Orders — the agency is told by this page.",
  },
  {
    defaultBody: "معلش مش قادرين نفهم الرد 🙏 من فضلك اختار من الاختيارات.",
    key: "unrecognised",
    label: "When the reply is not understood",
    note: "Sent when a buyer types something that is not one of the choices; the choices are shown again under it.",
  },
  {
    defaultBody: "شكراً لرسالتك 🌿 طلبك متسجل عندنا، وفريق ساتوسليم هيرد عليك قريب.",
    key: "after_done",
    label: "A message after the chat has ended",
    note: "Sent once per order. Later messages are kept on the conversation without a reply.",
  },
];

export function isSatoslimAutoReplyKey(key: string): key is SatoslimAutoReplyKey {
  return SATOSLIM_AUTO_REPLIES.some((reply) => reply.key === key);
}

export function autoReplyViolations(body: string): string[] {
  const text = body.trim();
  if (text.length > SATOSLIM_BODY_MAX) return [`A reply can be at most ${SATOSLIM_BODY_MAX} characters.`];
  return [];
}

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

const DECISION_WORDS: Record<SatoslimDecision, string[]> = {
  cancel: ["الغاء", "الغي", "الغيه", "cancel"],
  change: ["تعديل", "عدل", "تغيير", "change"],
  confirmed: ["تاكيد", "اكد", "مؤكد", "موافق", "نعم", "ايوه", "confirm", "yes"],
};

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
  const hits = (Object.keys(DECISION_WORDS) as SatoslimDecision[]).filter((decision) => DECISION_WORDS[decision].some((word) => words.has(word)));
  return hits.length === 1 ? hits[0]! : null;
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
  | { kind: "question"; question: SatoslimQuestion }
  | { kind: "decision_buttons"; body: string };

export type SatoslimStep = {
  outcome:
    | "confirmed"
    | "change_requested"
    | "cancelled"
    | "answered"
    | "completed"
    | "unrecognised"
    | "after_done"
    | "kept_after_done"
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
  replies: Record<SatoslimAutoReplyKey, string>;
  buttons: SatoslimButtonLabels;
  vars: SatoslimReplyVars;
};

/** The next active question the buyer has not answered yet, or null when they are all answered. */
export function nextQuestion(questions: SatoslimQuestion[], answers: SatoslimAnswers): SatoslimQuestion | null {
  return questions.find((question) => question.isActive && !(question.key in answers)) ?? null;
}

const LIST_ID_PREFIX = "SQ";

/** A list row's / reply button's id: SQ|<question>|<answer>. */
export function questionOptionReplyId(questionKey: string, optionId: string): string {
  return `${LIST_ID_PREFIX}|${questionKey}|${optionId}`;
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
  const byTitle = question.options.find((option) => normaliseArabic(option.title) === typed);
  if (byTitle) return byTitle;
  const number = Number(typed.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))));
  if (Number.isInteger(number) && number >= 1 && number <= question.options.length) return question.options[number - 1]!;
  return null;
}

function typedAnswer(inbound: Pick<SatoslimInbound, "text">): string | null {
  const text = clean(inbound.text ?? null);
  return text ? text.slice(0, SATOSLIM_ANSWER_MAX) : null;
}

function closeWith(answers: SatoslimAnswers, ctx: SatoslimStepContext, outcome: SatoslimStep["outcome"]): SatoslimStep {
  return {
    outcome,
    patch: { answers, current_question_key: null, status: "done" },
    send: [{ kind: "text", text: fillReply(ctx.replies.closing, ctx.vars) }],
  };
}

function advance(answers: SatoslimAnswers, ctx: SatoslimStepContext, outcome: SatoslimStep["outcome"]): SatoslimStep {
  const next = nextQuestion(ctx.questions, answers);
  if (!next) return closeWith(answers, ctx, outcome === "answered" ? "completed" : outcome);
  return { outcome, patch: { answers, current_question_key: next.key, status: "open" }, send: [{ kind: "question", question: next }] };
}

/**
 * What one inbound message does to a chat: the patch to save (the answer is saved BEFORE anything is sent) and the
 * messages to send. Pure — the handler does the reading, writing and sending.
 */
export function decideInboundStep(state: SatoslimConversationState, inbound: Pick<SatoslimInbound, "replyId" | "text">, ctx: SatoslimStepContext): SatoslimStep {
  const unrecognised = fillReply(ctx.replies.unrecognised, ctx.vars);

  if (state.status === "done") {
    const typed = typedAnswer(inbound);
    const later = Array.isArray(state.answers.later_messages) ? (state.answers.later_messages as unknown[]).slice(-19) : [];
    const answers = typed ? { ...state.answers, later_messages: [...later, typed] } : state.answers;
    if (state.doneReplySent) return { outcome: "kept_after_done", patch: typed ? { answers } : {}, send: [] };
    return {
      outcome: "after_done",
      patch: { ...(typed ? { answers } : {}), done_reply_sent: true },
      send: [{ kind: "text", text: fillReply(ctx.replies.after_done, ctx.vars) }],
    };
  }

  if (state.status !== "sent" && state.status !== "open") return { outcome: "ignored", patch: {}, send: [] };

  const current = state.currentQuestionKey ?? DECISION_STEP;

  if (current === DECISION_STEP) {
    const decision = parseBuyerDecision(inbound, ctx.buttons);
    if (!decision) return { outcome: "unrecognised", patch: { status: "open" }, send: [{ body: unrecognised, kind: "decision_buttons" }] };
    if (decision === "cancel") {
      return {
        outcome: "cancelled",
        patch: { buyer_decision: "cancel", current_question_key: null, status: "done" },
        send: [{ kind: "text", text: fillReply(ctx.replies.cancel_ack, ctx.vars) }],
      };
    }
    if (decision === "change") {
      return {
        outcome: "change_requested",
        patch: { buyer_decision: "change", current_question_key: CHANGE_STEP, status: "open" },
        send: [{ kind: "text", text: fillReply(ctx.replies.change_ask, ctx.vars) }],
      };
    }
    const step = advance(state.answers, ctx, "confirmed");
    return { ...step, patch: { ...step.patch, buyer_decision: "confirmed" } };
  }

  if (current === CHANGE_STEP) {
    const typed = typedAnswer(inbound);
    if (!typed) return { outcome: "unrecognised", patch: {}, send: [{ kind: "text", text: fillReply(ctx.replies.change_ask, ctx.vars) }] };
    return closeWith({ ...state.answers, change_request: typed }, ctx, "completed");
  }

  const question = ctx.questions.find((candidate) => candidate.key === current);
  if (!question) return advance(state.answers, ctx, "answered");

  if (question.kind === "list") {
    const option = matchOption(question, inbound);
    if (!option) return { outcome: "unrecognised", patch: {}, send: [{ kind: "text", text: unrecognised }, { kind: "question", question }] };
    return advance({ ...state.answers, [question.key]: option.title }, ctx, "answered");
  }

  const typed = typedAnswer(inbound);
  if (!typed) return { outcome: "unrecognised", patch: {}, send: [{ kind: "text", text: unrecognised }, { kind: "question", question }] };
  return advance({ ...state.answers, [question.key]: typed }, ctx, "answered");
}

// ── What goes on the wire for each outgoing message ──

const LIST_BUTTON = "اختار";
const LIST_SECTION = "الاختيارات";

/** A question as a Cloud API message: three short answers as buttons, more as a list, a typed answer as text. */
export function questionMessage(question: SatoslimQuestion): Record<string, unknown> & { type: string } {
  if (question.kind === "free_text") return { text: { body: question.prompt, preview_url: false }, type: "text" };
  const asButtons = question.options.length <= 3 && question.options.every((option) => option.title.length <= SATOSLIM_BUTTON_MAX);
  if (asButtons) {
    return {
      interactive: {
        action: {
          buttons: question.options.map((option) => ({ reply: { id: questionOptionReplyId(question.key, option.id), title: option.title }, type: "reply" })),
        },
        body: { text: question.prompt },
        type: "button",
      },
      type: "interactive",
    };
  }
  return {
    interactive: {
      action: {
        button: LIST_BUTTON,
        sections: [{ rows: question.options.map((option) => ({ id: questionOptionReplyId(question.key, option.id), title: option.title })), title: LIST_SECTION }],
      },
      body: { text: question.prompt },
      type: "list",
    },
    type: "interactive",
  };
}

/** The three decision buttons again, inside the chat (free while the buyer's window is open). */
export function decisionButtonsMessage(body: string, labels: SatoslimButtonLabels): Record<string, unknown> & { type: string } {
  const decisions: Array<[SatoslimDecision, string]> = [
    ["confirmed", labels.confirm],
    ["change", labels.change],
    ["cancel", labels.cancel],
  ];
  return {
    interactive: {
      action: { buttons: decisions.map(([decision, title]) => ({ reply: { id: SATOSLIM_DECISION_PAYLOADS[decision], title: title.slice(0, SATOSLIM_BUTTON_MAX) }, type: "reply" })) },
      body: { text: body },
      type: "button",
    },
    type: "interactive",
  };
}

export function outgoingMessage(outgoing: SatoslimOutgoing, labels: SatoslimButtonLabels): Record<string, unknown> & { type: string } {
  if (outgoing.kind === "text") return { text: { body: outgoing.text, preview_url: false }, type: "text" };
  if (outgoing.kind === "question") return questionMessage(outgoing.question);
  return decisionButtonsMessage(outgoing.body, labels);
}
