import { SATOSLIM_NAME_FALLBACK, SATOSLIM_REMINDER_TEMPLATE, SATOSLIM_ROUTE_WINDOW_MS, formatEgp, stillWaiting, type SatoslimAnswers, type SatoslimButtonLabels } from "./rules";

/**
 * THE SATOSLIM WHATSAPP CHATS PAGE, its pure half (owner, 8 Dec 2026: "a page for OF-0001 in Phoenix with all the
 * WhatsApp conversations so he can review"). The reading is chats.ts; this file shapes what the page draws, so the
 * tests load it with no database.
 *
 * 🔴 A CHAT IS ONE ORDER'S WINDOW, NEVER THE BUYER'S WHOLE HISTORY. The messages are the Recruitment line's, of the
 * buyer's number, from the moment the template went out until that buyer's next Satoslim chat or seven days — so a buyer
 * who is also a job applicant never shows the job messages here.
 *
 * 🔴 NO REPLY BOX AND NO PHONE NUMBER: the page sends nothing and shows the buyer's first name only. Its one action is
 * "Answered", which takes a question off the waiting list.
 */

export const SATOSLIM_CHATS_LIST_MAX = 200;

export const SATOSLIM_CHAT_STATES = ["Confirmed", "Cancelled", "Change requested", "Replied, no decision", "No reply", "Not delivered", "Not sent"] as const;
export type SatoslimChatStateFilter = (typeof SATOSLIM_CHAT_STATES)[number];

export type SatoslimChatFilter = {
  /** Cairo days (YYYY-MM-DD) the chat began on; null = open-ended. */
  from: string | null;
  to: string | null;
  state: SatoslimChatStateFilter | null;
  needsPerson: boolean;
  offerPicked: boolean;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();

/** The page's filters from its address. Anything malformed is simply ignored. Pure. */
export function readSatoslimChatFilter(params: Record<string, string | string[] | undefined>): SatoslimChatFilter {
  const from = one(params.from);
  const to = one(params.to);
  const state = one(params.state);
  return {
    from: DAY.test(from) ? from : null,
    needsPerson: one(params.needs) === "1",
    offerPicked: one(params.offer) === "1",
    state: (SATOSLIM_CHAT_STATES as readonly string[]).includes(state) ? (state as SatoslimChatStateFilter) : null,
    to: DAY.test(to) ? to : null,
  };
}

/** The address of the page with these filters and, optionally, one chat open. Pure. */
export function satoslimChatsHref(basePath: string, filter: SatoslimChatFilter, chatId?: string | null): string {
  const query = new URLSearchParams();
  if (filter.from) query.set("from", filter.from);
  if (filter.to) query.set("to", filter.to);
  if (filter.state) query.set("state", filter.state);
  if (filter.needsPerson) query.set("needs", "1");
  if (filter.offerPicked) query.set("offer", "1");
  if (chatId) query.set("chat", chatId);
  const text = query.toString();
  return text ? `${basePath}?${text}` : basePath;
}

/**
 * A person from the team must read this chat: the buyer asked for the specialist, complained, or asked what the bot could
 * not answer, and nobody has pressed "Answered" since. The buyer's words decide; the alert alone counts only where a chat
 * holds no words.
 */
export function chatNeedsPerson(answers: SatoslimAnswers | null | undefined, answeredThrough: string | null = null): boolean {
  const said = (through: string | null) => stillWaiting(answers, "needs_human", through).length + stillWaiting(answers, "unanswered", through).length;
  if (said(null) > 0) return said(answeredThrough) > 0;
  return typeof answers?.alerted_at === "string" && (!answeredThrough || Date.parse(answers.alerted_at) > Date.parse(answeredThrough));
}

/** True when the chat's WhatsApp status matches the filter's ("Not sent" covers every "Not sent: …"). Pure. */
export function chatStateMatches(label: string, state: SatoslimChatStateFilter | null): boolean {
  if (!state) return true;
  // Both carry their reason after the words ("Not delivered: Meta could not deliver it to this number").
  if (state === "Not sent" || state === "Not delivered") return label.startsWith(state);
  // "No reply (reminder not delivered: …)" is still a buyer who has not answered.
  return state === "No reply" ? label === state || label.startsWith(`${state} (`) : label === state;
}

/**
 * The stretch of the buyer's messages that belongs to this chat: from a minute before the template went out (or the
 * claim, when it never went) until the same number's next Satoslim chat, and never past seven days. Pure.
 */
export function chatMessageWindow(chat: { template_sent_at: string | null; created_at: string }, nextChatAt: string | null): { from: string; until: string } {
  const start = new Date(chat.template_sent_at ?? chat.created_at).getTime() - 60_000;
  const cap = start + 60_000 + SATOSLIM_ROUTE_WINDOW_MS;
  const next = nextChatAt ? new Date(nextChatAt).getTime() : Number.NaN;
  const until = Number.isFinite(next) && next > start ? Math.min(next, cap) : cap;
  return { from: new Date(start).toISOString(), until: new Date(until).toISOString() };
}

/** "{{1}}" → the first name, "{{2}}" → the boxes, "{{3}}" → the total, exactly as the template filled them. Pure. */
export function fillTemplateText(body: string, order: { customer_first_name: string | null; units: number; total_value: number } | null): string {
  const values: Record<string, string> = {
    "1": order?.customer_first_name?.trim() || SATOSLIM_NAME_FALLBACK,
    "2": order ? String(Math.max(0, Math.trunc(order.units || 0))) : "…",
    "3": order ? formatEgp(order.total_value) : "…",
  };
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (whole, name: string) => values[name] ?? whole);
}

const cairoFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", hour: "2-digit", hourCycle: "h23", minute: "2-digit", month: "short", timeZone: "Africa/Cairo", year: "numeric" });

/** "8 Dec 2026, 13:05" in Cairo's clock; empty for no time. Pure. */
export function cairoChatTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : cairoFormat.format(at).replace(/ at /, ", ");
}

// ── One message, as the page draws it ──

export type SatoslimChatInboxRow = {
  id: string;
  wamid: string | null;
  direction: string;
  message_type: string | null;
  body: string | null;
  event: string | null;
  template_name: string | null;
  payload: unknown;
  sent_at: string | null;
  received_at: string | null;
  status: string | null;
  sent_by_hr_id: string | null;
};

export type SatoslimChatBubble = {
  id: string;
  side: "buyer" | "bot" | "team";
  kind: "text" | "tap" | "voice" | "template" | "media";
  text: string;
  /** The buttons or list rows the message offered, as their titles. */
  choices: string[];
  at: string;
  atText: string;
  /** Delivered / read / failed, for what Phoenix sent. */
  status: string | null;
};

const MEDIA_WORDS: Record<string, string> = {
  document: "A file",
  image: "A picture",
  location: "A location",
  sticker: "A sticker",
  video: "A video",
};

function offeredChoices(payload: unknown): string[] {
  const interactive = (payload as { interactive?: { action?: { buttons?: unknown; parameters?: { display_text?: unknown }; sections?: unknown } } } | null)?.interactive;
  const action = interactive?.action;
  if (!action) return [];
  const buttons = Array.isArray(action.buttons) ? (action.buttons as Array<{ reply?: { title?: unknown } }>).map((button) => button.reply?.title) : [];
  const rows = Array.isArray(action.sections)
    ? (action.sections as Array<{ rows?: Array<{ title?: unknown }> }>).flatMap((section) => (Array.isArray(section.rows) ? section.rows.map((row) => row.title) : []))
    : [];
  // The button that opens the address page.
  return [...buttons, ...rows, action.parameters?.display_text].filter((title): title is string => typeof title === "string" && title.trim() !== "");
}

/**
 * One stored message → one bubble. The first message and the reminder are templates, which the inbox keeps only as
 * "Template: …", so they are rebuilt from their wording and the order; a tap shows the words tapped; a voice note shows
 * what the bot heard when it wrote it out. Pure.
 */
export function bubbleOf(
  row: SatoslimChatInboxRow,
  ctx: {
    templateBody: string;
    buttons: SatoslimButtonLabels;
    order: { customer_first_name: string | null; units: number; total_value: number } | null;
    voiceTexts: Record<string, string>;
  },
): SatoslimChatBubble {
  const at = row.sent_at ?? row.received_at ?? "";
  const base = { at, atText: cairoChatTime(at), choices: [] as string[], id: row.id, status: row.direction === "outbound" ? row.status : null };
  const body = (row.body ?? "").trim();
  if (row.direction !== "inbound") {
    const side = row.sent_by_hr_id ? ("team" as const) : ("bot" as const);
    if (row.message_type === "template") {
      const reminder = row.template_name === SATOSLIM_REMINDER_TEMPLATE.name || row.event === "satoslim_order_reminder_template";
      const wording = reminder ? SATOSLIM_REMINDER_TEMPLATE.body : row.template_name && !body.startsWith("Template:") ? body : ctx.templateBody;
      return {
        ...base,
        choices: [ctx.buttons.confirm, ctx.buttons.change, ctx.buttons.cancel],
        kind: "template",
        side,
        text: fillTemplateText(wording, ctx.order),
      };
    }
    return { ...base, choices: offeredChoices(row.payload), kind: "text", side, text: body };
  }
  const type = row.message_type ?? "";
  if (type === "button" || type === "interactive") return { ...base, kind: "tap", side: "buyer", text: body };
  if (type === "audio" || type === "voice") {
    const heard = row.wamid ? ctx.voiceTexts[row.wamid] : undefined;
    return { ...base, kind: "voice", side: "buyer", text: heard ? heard : "A voice note (not written out)" };
  }
  if (type && type !== "text" && !body) return { ...base, kind: "media", side: "buyer", text: MEDIA_WORDS[type] ?? "A message the bot cannot read" };
  return { ...base, kind: "text", side: "buyer", text: body };
}

/** The voice notes the bot wrote out, kept on the chat by their message id. Pure. */
export function voiceTextsOf(answers: SatoslimAnswers | null | undefined): Record<string, string> {
  const raw = answers?.voice_notes;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}
