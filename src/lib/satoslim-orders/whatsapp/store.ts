import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  autoReplyViolations,
  isSatoslimAutoReplyKey,
  mergeQuestions,
  readStoredReplyKey,
  storedReplyKey,
  questionViolations,
  SATOSLIM_DEFAULT_BUTTONS,
  SATOSLIM_DEFAULT_QUESTIONS,
  SATOSLIM_DEFAULT_TEMPLATE_BODY,
  SATOSLIM_GREET_WITHIN_MS,
  SATOSLIM_REMIND_AFTER_MS,
  SATOSLIM_REMIND_BEFORE_MS,
  settingsFromRow,
  templateViolations,
  type SatoslimAnswers,
  type SatoslimButtonLabels,
  type SatoslimConversationStatus,
  type SatoslimDecision,
  type SatoslimLanguage,
  type SatoslimOrderForMessage,
  type SatoslimQuestion,
  type SatoslimQuestionOption,
  type SatoslimQuestionRow,
  type SatoslimSettings,
  type SatoslimSettingsRow,
} from "./rules";

/**
 * The Satoslim WhatsApp bot's database half. Rules: ./rules.ts.
 *
 * READS ARE BEST-EFFORT AND NEVER THROW, like the recruitment bot's wording store: a failed read of the wording falls
 * back to the code defaults, and a failed read of the SETTINGS answers the switch OFF — the safe direction for a bot
 * that writes to members of the public. WRITES THROW: the owner pressed a button and must be told it did not take.
 */

const SETTINGS = "satoslim_whatsapp_settings";
const QUESTIONS = "satoslim_whatsapp_questions";
const REPLIES = "satoslim_whatsapp_auto_replies";
const CONVERSATIONS = "satoslim_whatsapp_conversations";
const ORDERS = "satoslim_online_orders";

// ── Settings ──

export async function loadSatoslimSettings(): Promise<SatoslimSettings> {
  try {
    const { data, error } = await getSupabaseAdmin().from(SETTINGS).select("*").eq("id", 1).maybeSingle();
    if (error) throw error;
    return settingsFromRow((data ?? null) as SatoslimSettingsRow | null);
  } catch (error) {
    logError("Satoslim WhatsApp settings could not be read; the bot stays off", { error, labels: { event: "satoslim_whatsapp_settings_read_failed" } });
    return settingsFromRow(null);
  }
}

export type SatoslimSettingsPatch = {
  enabled?: boolean;
  /** The AI reading of what the rules cannot read. */
  smartReplies?: boolean;
  /** The one reminder to a buyer who never answered. */
  reminderEnabled?: boolean;
  /** The WhatsApp alert to the team's line when a buyer needs a person. */
  teamAlerts?: boolean;
  templateName?: string;
  templateLanguage?: string;
  /** Blank = back to the default. */
  templateBody?: string;
  buttons?: Partial<SatoslimButtonLabels>;
};

function blankToNull(value: string | undefined, fallback: string): string | null {
  const trimmed = (value ?? "").trim();
  return !trimmed || trimmed === fallback.trim() ? null : trimmed;
}

export async function saveSatoslimSettings(patch: SatoslimSettingsPatch, actorHrId: string | null): Promise<SatoslimSettings> {
  const current = await loadSatoslimSettings();
  const next = {
    body: patch.templateBody !== undefined ? patch.templateBody.trim() || SATOSLIM_DEFAULT_TEMPLATE_BODY : current.templateBody,
    buttons: {
      cancel: patch.buttons?.cancel !== undefined ? patch.buttons.cancel.trim() || SATOSLIM_DEFAULT_BUTTONS.cancel : current.buttons.cancel,
      change: patch.buttons?.change !== undefined ? patch.buttons.change.trim() || SATOSLIM_DEFAULT_BUTTONS.change : current.buttons.change,
      confirm: patch.buttons?.confirm !== undefined ? patch.buttons.confirm.trim() || SATOSLIM_DEFAULT_BUTTONS.confirm : current.buttons.confirm,
    },
    language: patch.templateLanguage !== undefined ? patch.templateLanguage.trim() : current.templateLanguage,
    name: patch.templateName !== undefined ? patch.templateName.trim() : current.templateName,
  };
  const problems = templateViolations({ body: next.body, buttons: next.buttons, language: next.language, name: next.name });
  if (problems.length > 0) throw new Error(problems.join(" "));

  const { error } = await getSupabaseAdmin()
    .from(SETTINGS)
    .upsert(
      {
        button_cancel: blankToNull(next.buttons.cancel, SATOSLIM_DEFAULT_BUTTONS.cancel),
        button_change: blankToNull(next.buttons.change, SATOSLIM_DEFAULT_BUTTONS.change),
        button_confirm: blankToNull(next.buttons.confirm, SATOSLIM_DEFAULT_BUTTONS.confirm),
        enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
        id: 1,
        reminder_enabled: patch.reminderEnabled !== undefined ? patch.reminderEnabled : current.reminderEnabled,
        smart_replies: patch.smartReplies !== undefined ? patch.smartReplies : current.smartReplies,
        team_alerts: patch.teamAlerts !== undefined ? patch.teamAlerts : current.teamAlerts,
        template_body: blankToNull(next.body, SATOSLIM_DEFAULT_TEMPLATE_BODY),
        template_language: next.language,
        template_name: next.name,
        updated_at: new Date().toISOString(),
        updated_by_hr_id: actorHrId,
      },
      { onConflict: "id" },
    );
  if (error) throw new Error(`The Satoslim WhatsApp settings could not be saved: ${error.message}`);
  return loadSatoslimSettings();
}

// ── Questions ──

export async function loadSatoslimQuestions(): Promise<SatoslimQuestion[]> {
  try {
    const { data, error } = await getSupabaseAdmin().from(QUESTIONS).select("key, position, prompt, prompt_en, kind, options, is_active");
    if (error) throw error;
    return mergeQuestions((data ?? []) as SatoslimQuestionRow[]);
  } catch (error) {
    logError("Satoslim WhatsApp questions could not be read; the defaults are used", { error, labels: { event: "satoslim_whatsapp_questions_read_failed" } });
    return mergeQuestions([]);
  }
}

export async function saveSatoslimQuestion(input: {
  key: string;
  prompt: string;
  /** The English question; blank = the Arabic one is sent to a buyer who chose English. */
  promptEn?: string;
  kind: "list" | "free_text";
  options: SatoslimQuestionOption[];
  isActive: boolean;
  position: number | null;
}): Promise<SatoslimQuestion[]> {
  const problems = questionViolations(input);
  if (problems.length > 0) throw new Error(problems.join(" "));
  const questions = await loadSatoslimQuestions();
  const existing = questions.find((question) => question.key === input.key);
  const position = input.position ?? existing?.position ?? Math.max(0, ...questions.map((question) => question.position)) + 10;
  const fallback = SATOSLIM_DEFAULT_QUESTIONS.find((question) => question.key === input.key) ?? null;
  const options = input.kind === "list" ? input.options.map((option) => (option.titleEn?.trim() ? { id: option.id, title: option.title.trim(), titleEn: option.titleEn.trim() } : { id: option.id, title: option.title.trim() })) : [];
  const { error } = await getSupabaseAdmin()
    .from(QUESTIONS)
    .upsert(
      {
        // A default question stores only what differs from the code: no copy of a default goes stale in the table.
        is_active: fallback && input.isActive === fallback.isActive ? null : input.isActive,
        key: input.key,
        kind: fallback && input.kind === fallback.kind ? null : input.kind,
        options: fallback && JSON.stringify(options) === JSON.stringify(fallback.options) ? null : options,
        position: fallback && position === fallback.position ? null : position,
        prompt: fallback && input.prompt.trim() === fallback.prompt ? null : input.prompt.trim(),
        prompt_en: !input.promptEn?.trim() || (fallback && input.promptEn.trim() === fallback.promptEn) ? null : input.promptEn.trim(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
  if (error) throw new Error(`The question could not be saved: ${error.message}`);
  return loadSatoslimQuestions();
}

/** A default question goes back to its code wording; a question he added is removed. */
export async function resetSatoslimQuestion(key: string): Promise<SatoslimQuestion[]> {
  const { error } = await getSupabaseAdmin().from(QUESTIONS).delete().eq("key", key);
  if (error) throw new Error(`The question could not be reset: ${error.message}`);
  return loadSatoslimQuestions();
}

/** Writes ONLY the position of each key (a default question keeps NULL wording, i.e. its code default). */
export async function reorderSatoslimQuestions(keys: string[]): Promise<SatoslimQuestion[]> {
  const known = new Set((await loadSatoslimQuestions()).map((question) => question.key));
  const now = new Date().toISOString();
  const supabase = getSupabaseAdmin();
  for (const [index, key] of keys.entries()) {
    if (!known.has(key)) continue;
    const { error } = await supabase.from(QUESTIONS).upsert({ key, position: (index + 1) * 10, updated_at: now }, { onConflict: "key" });
    if (error) throw new Error(`The order could not be saved: ${error.message}`);
  }
  return loadSatoslimQuestions();
}

// ── Automatic replies ──

export async function loadSatoslimReplyOverrides(): Promise<Map<string, string>> {
  try {
    const { data, error } = await getSupabaseAdmin().from(REPLIES).select("key, body");
    if (error) throw error;
    const map = new Map<string, string>();
    for (const row of (data ?? []) as Array<{ key: string; body: string | null }>) {
      const body = typeof row.body === "string" ? row.body.trim() : "";
      // "<key>" is the Arabic wording, "<key>.en" the English one.
      if (readStoredReplyKey(row.key) && body && autoReplyViolations(body).length === 0) map.set(row.key, body);
    }
    return map;
  } catch (error) {
    logError("Satoslim WhatsApp replies could not be read; the defaults are used", { error, labels: { event: "satoslim_whatsapp_replies_read_failed" } });
    return new Map();
  }
}

/** Blank, or the default typed back word for word, drops the row — no copy of a default is ever stored. */
export async function saveSatoslimReply(replyKey: string, body: string, defaultBody: string, language: SatoslimLanguage = "ar"): Promise<void> {
  if (!isSatoslimAutoReplyKey(replyKey)) throw new Error(`"${replyKey}" is not one of the automatic replies.`);
  const key = storedReplyKey(replyKey, language);
  if (!readStoredReplyKey(key)) throw new Error("That reply has one wording for every buyer; it has no English version.");
  const text = body.trim();
  const supabase = getSupabaseAdmin();
  if (!text || text === defaultBody.trim()) {
    const { error } = await supabase.from(REPLIES).delete().eq("key", key);
    if (error) throw new Error(`The reply could not be reset: ${error.message}`);
    return;
  }
  const problems = autoReplyViolations(text);
  if (problems.length > 0) throw new Error(problems.join(" "));
  const { error } = await supabase.from(REPLIES).upsert({ body: text, key, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(`The reply could not be saved: ${error.message}`);
}

// ── Conversations ──

export type SatoslimConversationRow = {
  id: string;
  easy_orders_id: string;
  wa_id: string | null;
  status: SatoslimConversationStatus;
  current_question_key: string | null;
  answers: SatoslimAnswers | null;
  buyer_decision: SatoslimDecision | null;
  template_sent_at: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  done_reply_sent_at: string | null;
  /** When the one reminder went to a buyer who never answered; null = none. */
  reminder_sent_at: string | null;
  failure: string | null;
  created_at: string;
};

const CONVERSATION_COLUMNS =
  "id, easy_orders_id, wa_id, status, current_question_key, answers, buyer_decision, template_sent_at, last_inbound_at, last_outbound_at, done_reply_sent_at, reminder_sent_at, failure, created_at";

/**
 * THE CLAIM. Inserting the row is what reserves the order; a unique violation (23505) means another run got there
 * first, and the answer is false — the caller sends nothing.
 */
export async function claimSatoslimConversation(input: {
  easyOrdersId: string;
  waId: string | null;
  status: "claimed" | "skipped";
  failure?: string | null;
}): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(CONVERSATIONS)
    .insert({ easy_orders_id: input.easyOrdersId, failure: input.failure ?? null, status: input.status, wa_id: input.waId })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return null;
    throw new Error(`The Satoslim WhatsApp claim could not be written: ${error.message}`);
  }
  return String((data as { id: string }).id);
}

export async function updateSatoslimConversation(id: string, patch: Partial<Omit<SatoslimConversationRow, "id" | "easy_orders_id" | "created_at">>): Promise<void> {
  const { error } = await getSupabaseAdmin().from(CONVERSATIONS).update(patch).eq("id", id);
  if (error) throw new Error(`The Satoslim WhatsApp conversation could not be saved: ${error.message}`);
}

/**
 * Saves a buyer's turn ONLY WHERE THE CHAT HAS NOT MOVED SINCE IT WAS READ. Every turn stamps `last_inbound_at`, so
 * that stamp is the chat's version: `readInboundAt` is the value the caller read (exactly as read, or the stamp of
 * its own earlier save). False means another message of the same buyer was saved meanwhile — two deliveries in the
 * same second — and nothing was written; the caller reads the chat again. A plain update here let the later save
 * drop the earlier answer and its handled mark.
 */
export async function saveSatoslimTurn(
  id: string,
  readInboundAt: string | null,
  patch: Partial<Omit<SatoslimConversationRow, "id" | "easy_orders_id" | "created_at">>,
): Promise<boolean> {
  const update = getSupabaseAdmin().from(CONVERSATIONS).update(patch).eq("id", id);
  const { data, error } = await (readInboundAt === null ? update.is("last_inbound_at", null) : update.eq("last_inbound_at", readInboundAt)).select("id");
  if (error) throw new Error(`The Satoslim WhatsApp conversation could not be saved: ${error.message}`);
  return (data ?? []).length === 1;
}

/** The claims to one number in the last 36 hours — enough to count today's in Cairo. */
export async function recentClaimsToNumber(waId: string, now: Date): Promise<Array<{ status: string; created_at: string }>> {
  const since = new Date(now.getTime() - 36 * 60 * 60 * 1000).toISOString();
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select("status, created_at").eq("wa_id", waId).gte("created_at", since);
  if (error) throw new Error(`The Satoslim WhatsApp daily count could not be read: ${error.message}`);
  return (data ?? []) as Array<{ status: string; created_at: string }>;
}

/**
 * The chats of these numbers that may take a reply (sent, open or done, template within seven days). NEVER throws: a
 * failed read — or the table not installed yet — answers none, so the delivery goes on to recruitment exactly as before.
 */
export async function routableConversationsFor(waIds: string[], now: Date): Promise<SatoslimConversationRow[]> {
  if (waIds.length === 0) return [];
  try {
    const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await getSupabaseAdmin()
      .from(CONVERSATIONS)
      .select(CONVERSATION_COLUMNS)
      .in("wa_id", waIds)
      .in("status", ["sent", "open", "done"])
      .gte("template_sent_at", since);
    if (error) throw error;
    return (data ?? []) as SatoslimConversationRow[];
  } catch (error) {
    logError("Satoslim WhatsApp conversations could not be read for routing", { error, labels: { event: "satoslim_whatsapp_route_read_failed" } });
    return [];
  }
}

/**
 * The chats whose buyer never answered and has had no reminder, with a first message between three and twenty hours
 * old. `reminderDue` (rules.ts) is the verdict; this only narrows what is read. Throws on a failed read.
 */
export async function silentSatoslimConversations(now: Date): Promise<SatoslimConversationRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(CONVERSATIONS)
    .select(CONVERSATION_COLUMNS)
    .eq("status", "sent")
    .is("last_inbound_at", null)
    .is("reminder_sent_at", null)
    .gte("template_sent_at", new Date(now.getTime() - SATOSLIM_REMIND_BEFORE_MS).toISOString())
    .lte("template_sent_at", new Date(now.getTime() - SATOSLIM_REMIND_AFTER_MS).toISOString())
    .order("template_sent_at", { ascending: true })
    .limit(100);
  if (error) throw new Error(`The silent Satoslim chats could not be read: ${error.message}`);
  return (data ?? []) as SatoslimConversationRow[];
}

/**
 * THE REMINDER'S CLAIM. Stamps `reminder_sent_at` only where it is still empty and the buyer is still silent; false
 * means another run got there first (or the buyer just answered), and the caller sends nothing.
 */
export async function claimSatoslimReminder(id: string, at: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(CONVERSATIONS)
    .update({ reminder_sent_at: at })
    .eq("id", id)
    .eq("status", "sent")
    .is("reminder_sent_at", null)
    .is("last_inbound_at", null)
    .select("id");
  if (error) throw new Error(`The Satoslim reminder claim could not be written: ${error.message}`);
  return (data ?? []).length === 1;
}

const ORDER_FOR_MESSAGE_COLUMNS = "easy_orders_id, order_number, ordered_at, units, total_value, customer_first_name, customer_phone, governorate";

function orderForMessage(row: Record<string, unknown>): SatoslimOrderForMessage {
  return {
    customer_first_name: (row.customer_first_name as string | null) ?? null,
    customer_phone: (row.customer_phone as string | null) ?? null,
    easy_orders_id: String(row.easy_orders_id),
    governorate: (row.governorate as string | null) ?? null,
    order_number: Number(row.order_number),
    ordered_at: String(row.ordered_at),
    total_value: Number(row.total_value ?? 0),
    units: Number(row.units ?? 0),
  };
}

export async function loadOrderForMessage(easyOrdersId: string): Promise<SatoslimOrderForMessage | null> {
  const { data, error } = await getSupabaseAdmin().from(ORDERS).select(ORDER_FOR_MESSAGE_COLUMNS).eq("easy_orders_id", easyOrdersId).maybeSingle();
  if (error) throw new Error(`The Satoslim order could not be read: ${error.message}`);
  return data ? orderForMessage(data as Record<string, unknown>) : null;
}

/**
 * The orders placed inside the greeting window (SATOSLIM_GREET_WITHIN_MS) that no run has claimed yet. A run whose
 * WhatsApp step threw, or whose sync state did not save, leaves its new orders held and never offers them again —
 * they are no longer new to Phoenix — so every run offers these too. The claim still keeps it to one message an
 * order, and the start's own rules (the window, the daily cap, the switch) decide as before. Throws on a failed read.
 */
export async function ungreetedRecentSatoslimOrders(now: Date): Promise<SatoslimOrderForMessage[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from(ORDERS)
    .select(ORDER_FOR_MESSAGE_COLUMNS)
    .gte("ordered_at", new Date(now.getTime() - SATOSLIM_GREET_WITHIN_MS).toISOString())
    .order("ordered_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(`The recent Satoslim orders could not be read: ${error.message}`);
  const orders = ((data ?? []) as Array<Record<string, unknown>>).map(orderForMessage);
  if (orders.length === 0) return [];
  const { data: claims, error: claimError } = await supabase
    .from(CONVERSATIONS)
    .select("easy_orders_id")
    .in("easy_orders_id", orders.map((order) => order.easy_orders_id));
  if (claimError) throw new Error(`The Satoslim WhatsApp claims could not be read: ${claimError.message}`);
  const claimed = new Set(((claims ?? []) as Array<{ easy_orders_id: string }>).map((row) => String(row.easy_orders_id)));
  return orders.filter((order) => !claimed.has(order.easy_orders_id));
}

export type SatoslimConversationListing = SatoslimConversationRow & {
  order_number: number | null;
  first_name: string | null;
  governorate: string | null;
  units: number | null;
};

/** The latest 100 chats with their order's number, first name and governorate. Throws on a failed read. */
export async function listRecentSatoslimConversations(limit = 100): Promise<SatoslimConversationListing[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from(CONVERSATIONS).select(CONVERSATION_COLUMNS).order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(`The Satoslim WhatsApp conversations could not be read: ${error.message}`);
  const rows = (data ?? []) as SatoslimConversationRow[];
  if (rows.length === 0) return [];
  const { data: orders, error: orderError } = await supabase
    .from(ORDERS)
    .select("easy_orders_id, order_number, customer_first_name, governorate, units")
    .in(
      "easy_orders_id",
      rows.map((row) => row.easy_orders_id),
    );
  if (orderError) throw new Error(`The Satoslim orders could not be read: ${orderError.message}`);
  const byId = new Map((orders ?? []).map((order) => [String((order as { easy_orders_id: string }).easy_orders_id), order as Record<string, unknown>]));
  return rows.map((row) => {
    const order = byId.get(row.easy_orders_id);
    return {
      ...row,
      first_name: (order?.customer_first_name as string | null) ?? null,
      governorate: (order?.governorate as string | null) ?? null,
      order_number: order ? Number(order.order_number) : null,
      units: order ? Number(order.units ?? 0) : null,
    };
  });
}
