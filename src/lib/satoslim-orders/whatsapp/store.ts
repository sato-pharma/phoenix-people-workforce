import { hrIdForStorage } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { SATOSLIM_UNDELIVERABLE_FAILURE } from "./delivery-shape";
import { readEasyOrdersRecord } from "./easy-orders-plan";
import {
  autoReplyViolations,
  isSatoslimAutoReplyKey,
  readStoredReplyKey,
  SATOSLIM_DEFAULT_BUTTONS,
  SATOSLIM_DEFAULT_TEMPLATE_BODY,
  SATOSLIM_GREET_WITHIN_MS,
  SATOSLIM_REMIND_AFTER_MS,
  SATOSLIM_REMIND_BEFORE_MS,
  SATOSLIM_REORDER_CAP_MAX,
  SATOSLIM_ROUTE_WINDOW_MS,
  settingsFromRow,
  templateViolations,
  type SatoslimAnswers,
  type SatoslimButtonLabels,
  type SatoslimConversationStatus,
  type SatoslimDecision,
  type SatoslimOrderForMessage,
  type SatoslimSettings,
  type SatoslimSettingsRow,
  type SatoslimWhatsAppStateRow,
} from "./rules";

/**
 * The Satoslim WhatsApp bot's database half. Rules: ./rules.ts.
 *
 * READS ARE BEST-EFFORT AND NEVER THROW, like the recruitment bot's wording store: a failed read of the wording falls
 * back to the code defaults, and a failed read of the SETTINGS answers the switch OFF — the safe direction for a bot
 * that writes to members of the public. WRITES THROW: the owner pressed a button and must be told it did not take.
 */

const SETTINGS = "satoslim_whatsapp_settings";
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
  /** The button that opens the address page. */
  addressFormEnabled?: boolean;
  /** The one paid message before the boxes run out, and the most of them in one Cairo day. */
  reorderEnabled?: boolean;
  reorderDailyCap?: number;
  earlierEnabled?: boolean;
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
  const cap = patch.reorderDailyCap;
  if (cap !== undefined && !(Number.isInteger(cap) && cap >= 1 && cap <= SATOSLIM_REORDER_CAP_MAX)) problems.push(`The daily limit is a whole number from 1 to ${SATOSLIM_REORDER_CAP_MAX}.`);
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
        // Written only when they change: every other save works on a database that has not got these columns yet.
        ...(patch.addressFormEnabled !== undefined ? { address_form_enabled: patch.addressFormEnabled } : {}),
        ...(patch.reorderEnabled !== undefined ? { reorder_enabled: patch.reorderEnabled } : {}),
        ...(cap !== undefined ? { reorder_daily_cap: cap } : {}),
        ...(patch.earlierEnabled !== undefined ? { earlier_enabled: patch.earlierEnabled } : {}),
        reminder_enabled: patch.reminderEnabled !== undefined ? patch.reminderEnabled : current.reminderEnabled,
        smart_replies: patch.smartReplies !== undefined ? patch.smartReplies : current.smartReplies,
        team_alerts: patch.teamAlerts !== undefined ? patch.teamAlerts : current.teamAlerts,
        template_body: blankToNull(next.body, SATOSLIM_DEFAULT_TEMPLATE_BODY),
        template_language: next.language,
        template_name: next.name,
        updated_at: new Date().toISOString(),
        updated_by_hr_id: hrIdForStorage(actorHrId),
      },
      { onConflict: "id" },
    );
  if (error) throw new Error(`The Satoslim WhatsApp settings could not be saved: ${error.message}`);
  return loadSatoslimSettings();
}

// ── Automatic replies ──

export async function loadSatoslimReplyOverrides(): Promise<Map<string, string>> {
  try {
    const { data, error } = await getSupabaseAdmin().from(REPLIES).select("key, body");
    if (error) throw error;
    const map = new Map<string, string>();
    for (const row of (data ?? []) as Array<{ key: string; body: string | null }>) {
      const body = typeof row.body === "string" ? row.body.trim() : "";
      // Only a live reply's row is read: the ".en" rows of the retired English wording are left out (8 Dec 2026).
      if (readStoredReplyKey(row.key) && body && autoReplyViolations(body).length === 0) map.set(row.key, body);
    }
    return map;
  } catch (error) {
    logError("Satoslim WhatsApp replies could not be read; the defaults are used", { error, labels: { event: "satoslim_whatsapp_replies_read_failed" } });
    return new Map();
  }
}

/** Blank, or the default typed back word for word, drops the row — no copy of a default is ever stored. */
export async function saveSatoslimReply(replyKey: string, body: string, defaultBody: string): Promise<void> {
  if (!isSatoslimAutoReplyKey(replyKey)) throw new Error(`"${replyKey}" is not one of the automatic replies.`);
  const key = replyKey;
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
  /** The buyer's last message on screen when the team pressed "Answered"; null = not marked answered. */
  team_answered_through: string | null;
  team_answered_at: string | null;
  team_answered_by_hr_id: string | null;
  failure: string | null;
  created_at: string;
};

const CONVERSATION_COLUMNS =
  "id, easy_orders_id, wa_id, status, current_question_key, answers, buyer_decision, template_sent_at, last_inbound_at, last_outbound_at, done_reply_sent_at, reminder_sent_at, team_answered_through, team_answered_at, team_answered_by_hr_id, failure, created_at";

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

/** The chat an address page was made for, or null. Throws: a page that cannot be checked is never called closed. */
export async function satoslimChatByAddressToken(token: string): Promise<SatoslimConversationRow | null> {
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS).eq("answers->address_form->>token", token).limit(1);
  if (error) throw new Error(`The Satoslim chat of an address page could not be read: ${error.message}`);
  return ((data ?? [])[0] as SatoslimConversationRow | undefined) ?? null;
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

/**
 * "Answered" on the chats page (OF-0001, 15 Dec 2026): he replies from the team's own phone, which Phoenix cannot
 * see, so he says so himself. `through` is the buyer's last message that was on his screen, and never later than the
 * chat's own last message: a question that arrived since the page was drawn keeps waiting. `through: null` takes the
 * mark back. Touches only its own three columns, so it never meets a turn the bot is saving. False = no such chat.
 */
export async function markSatoslimChatAnswered(id: string, input: { through: string | null; byHrId: string | null }, now = new Date()): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const { data: chat, error: readError } = await supabase.from(CONVERSATIONS).select("id, last_inbound_at, created_at").eq("id", id).maybeSingle();
  if (readError) throw new Error(`The Satoslim WhatsApp chat could not be read: ${readError.message}`);
  if (!chat) return false;
  const { created_at, last_inbound_at } = chat as { created_at: string; last_inbound_at: string | null };
  const last = last_inbound_at ?? created_at;
  const through = input.through === null ? null : Date.parse(input.through) < Date.parse(last) ? input.through : last;
  const { data, error } = await supabase
    .from(CONVERSATIONS)
    .update({ team_answered_at: through ? now.toISOString() : null, team_answered_by_hr_id: through ? input.byHrId : null, team_answered_through: through })
    .eq("id", id)
    .select("id");
  if (error) throw new Error(`The Satoslim WhatsApp chat could not be marked: ${error.message}`);
  return (data ?? []).length === 1;
}

/**
 * The chats of one number in the last eight days, with their answers: today's in Cairo are counted for the daily cap,
 * and every one of them is asked whether the order about to be greeted is Phoenix's own replacement of an earlier one
 * (an offer is written to Easy Orders up to seven days after the template).
 */
export async function recentClaimsToNumber(waId: string, now: Date): Promise<Array<{ id: string; status: string; created_at: string; answers: SatoslimAnswers | null }>> {
  const since = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select("id, status, created_at, answers").eq("wa_id", waId).gte("created_at", since);
  if (error) throw new Error(`The Satoslim WhatsApp daily count could not be read: ${error.message}`);
  return (data ?? []) as Array<{ id: string; status: string; created_at: string; answers: SatoslimAnswers | null }>;
}

/**
 * Every chat of the last eight days with a replacement made or in flight, WHATEVER ITS NUMBER: the greeter asks them
 * too, because the order Phoenix makes carries the order's CURRENT phone, and the agency may have changed it since the
 * chat (25477 → 25486 on 8 Dec 2026, greeted on a number with no chat). `->>` because a cleared record stores an
 * explicit JSON null, which `->` would not call null. Throws on a failed read, like the daily count beside it.
 */
export async function satoslimReplacementClaims(now: Date): Promise<Array<{ answers: SatoslimAnswers | null }>> {
  const since = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString();
  const supabase = getSupabaseAdmin();
  const rows = await fetchAllRows<{ id: string; answers: SatoslimAnswers | null }>(
    () =>
      supabase
        .from(CONVERSATIONS)
        .select("id, answers")
        .gte("created_at", since)
        .or("answers->easy_orders->>replacement.not.is.null,answers->easy_orders->>replacing.not.is.null"),
    "id",
  ).catch((error: unknown) => {
    throw new Error(`The Satoslim replacements could not be read: ${error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error)}`);
  });
  return rows.filter((row) => {
    const record = readEasyOrdersRecord(row.answers);
    return record.replacement !== null || record.replacing !== null;
  });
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

// ── What reaches Easy Orders (easy-orders-writes.ts) ──

export type SatoslimChatForEasyOrders = SatoslimConversationRow & { order_number: number | null; order_status: string | null };

/**
 * The chats inside the Easy Orders window (template within seven days) where the buyer decided or picked an offer,
 * oldest first, then the failed and skipped chats made in that window, with their order's number and Phoenix's copy
 * of its status. `pendingEasyOrdersWrites` is the verdict;
 * this only narrows what is read. Throws on a failed read.
 */
export async function satoslimChatsForEasyOrders(now: Date): Promise<SatoslimChatForEasyOrders[]> {
  const supabase = getSupabaseAdmin();
  const since = new Date(now.getTime() - SATOSLIM_ROUTE_WINDOW_MS).toISOString();
  const { data, error } = await supabase
    .from(CONVERSATIONS)
    .select(CONVERSATION_COLUMNS)
    .gte("template_sent_at", since)
    .or("buyer_decision.not.is.null,answers->offer_choice.not.is.null")
    .order("template_sent_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(`The Satoslim chats for Easy Orders could not be read: ${error.message}`);
  // A buyer WhatsApp could not reach is noted for the agency (`unreachableOnWhatsApp`): a no-phone skip has no
  // template time, so these are read by when the chat was made.
  const { data: unreached, error: unreachedError } = await supabase
    .from(CONVERSATIONS)
    .select(CONVERSATION_COLUMNS)
    .in("status", ["failed", "skipped"])
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(200);
  if (unreachedError) throw new Error(`The Satoslim chats WhatsApp could not reach could not be read: ${unreachedError.message}`);
  const seen = new Set<string>();
  const rows = [...((data ?? []) as SatoslimConversationRow[]), ...((unreached ?? []) as SatoslimConversationRow[])].filter((row) => !seen.has(row.id) && Boolean(seen.add(row.id)));
  if (rows.length === 0) return [];
  const { data: orders, error: orderError } = await supabase
    .from(ORDERS)
    .select("easy_orders_id, order_number, status")
    .in("easy_orders_id", rows.map((row) => row.easy_orders_id));
  if (orderError) throw new Error(`The Satoslim orders could not be read: ${orderError.message}`);
  const byId = new Map(((orders ?? []) as Array<{ easy_orders_id: string; order_number: number; status: string | null }>).map((order) => [String(order.easy_orders_id), order]));
  return rows.map((row) => {
    const order = byId.get(row.easy_orders_id);
    return { ...row, order_number: order ? Number(order.order_number) : null, order_status: order?.status ?? null };
  });
}

/** The chat of one order, or null. The reorder reminder's answers are kept on the chat of the order it was about. */
export async function loadSatoslimConversationOfOrder(easyOrdersId: string): Promise<SatoslimConversationRow | null> {
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS).eq("easy_orders_id", easyOrdersId).maybeSingle();
  if (error) throw new Error(`The Satoslim WhatsApp conversation could not be read: ${error.message}`);
  return (data as SatoslimConversationRow | null) ?? null;
}

export async function loadSatoslimConversation(id: string): Promise<SatoslimConversationRow | null> {
  const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select(CONVERSATION_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`The Satoslim WhatsApp conversation could not be read: ${error.message}`);
  return (data as SatoslimConversationRow | null) ?? null;
}

/** Phoenix's copy of an order's Easy Orders status, set right after Phoenix itself changed it there. */
/**
 * Phoenix's copy of a new order of this buyer (E.164 phone) with this many SatoSlim boxes, numbered after
 * `afterOrderNumber` and placed since `since` — the order a create whose answer was lost may have made. The sync
 * reads every new order of the store within minutes. The earliest such order, or null. Throws on a failed read.
 */
export async function satoslimOrderPlacedSince(input: { phone: string; since: string; units: number; afterOrderNumber: number }): Promise<{ id: string; orderNumber: number } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(ORDERS)
    .select("easy_orders_id, order_number")
    .eq("customer_phone", input.phone)
    .eq("units", input.units)
    .gt("order_number", input.afterOrderNumber)
    .gte("ordered_at", input.since)
    .order("order_number", { ascending: true })
    .limit(1);
  if (error) throw new Error(`The Satoslim replacement order could not be looked for: ${error.message}`);
  const row = ((data ?? []) as Array<{ easy_orders_id: string; order_number: number }>)[0];
  return row ? { id: String(row.easy_orders_id), orderNumber: Number(row.order_number) } : null;
}

export async function setSatoslimOrderStatus(easyOrdersId: string, status: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(ORDERS).update({ status }).eq("easy_orders_id", easyOrdersId);
  if (error) throw new Error(`The Satoslim order's status could not be saved: ${error.message}`);
}

// ── Each order's WhatsApp chat, for the orders export ──

export type SatoslimWhatsAppStateForExport = SatoslimWhatsAppStateRow & { answers: SatoslimAnswers | null; template_sent_at: string | null; created_at: string };

/**
 * Each order's latest WhatsApp chat, by Easy Orders id, for the chats CREATED since `sinceIso`. A chat is claimed
 * within two hours of its order being placed (SATOSLIM_GREET_WITHIN_MS), so the chats since a period's first day
 * hold every chat of that period's orders — one paged read instead of an id list per 200 orders. An order with no
 * chat is simply absent: the export says "No WhatsApp sent". Throws on a failed read.
 */
export async function satoslimWhatsAppStateSince(sinceIso: string): Promise<Map<string, SatoslimWhatsAppStateForExport>> {
  const supabase = getSupabaseAdmin();
  const rows = await fetchAllRows<SatoslimWhatsAppStateForExport & { easy_orders_id: string }>(
    () =>
      supabase
        .from(CONVERSATIONS)
        .select("id, easy_orders_id, status, buyer_decision, last_inbound_at, failure, answers, template_sent_at, created_at")
        .gte("created_at", sinceIso),
    "id",
  );
  const out = new Map<string, SatoslimWhatsAppStateForExport>();
  for (const row of rows) {
    const id = String(row.easy_orders_id);
    const held = out.get(id);
    if (!held || held.created_at < row.created_at) out.set(id, row);
  }
  return out;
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

// ── The buyer's second phone (second-phone.ts) ──

export type SatoslimChatForSecondPhone = { chat: SatoslimConversationRow; order: SatoslimOrderForMessage };

/**
 * The chats Meta refused for the buyer's NUMBER, made inside the greeting window and still silent, oldest first, with
 * their order. A chat is made within two hours of its order (SATOSLIM_GREET_WITHIN_MS), so the chats made since then
 * hold every chat whose order is still inside that window. `secondPhoneDue` (second-phone-shape.ts) is the verdict;
 * this only narrows what is read. Throws on a failed read.
 */
export async function satoslimChatsForSecondPhone(now: Date): Promise<SatoslimChatForSecondPhone[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from(CONVERSATIONS)
    .select(CONVERSATION_COLUMNS)
    .eq("status", "failed")
    .eq("failure", SATOSLIM_UNDELIVERABLE_FAILURE)
    .is("last_inbound_at", null)
    .gte("created_at", new Date(now.getTime() - SATOSLIM_GREET_WITHIN_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) throw new Error(`The Satoslim chats to try on a second phone could not be read: ${error.message}`);
  const chats = (data ?? []) as SatoslimConversationRow[];
  if (chats.length === 0) return [];
  const { data: orders, error: orderError } = await supabase
    .from(ORDERS)
    .select(ORDER_FOR_MESSAGE_COLUMNS)
    .in("easy_orders_id", chats.map((chat) => chat.easy_orders_id));
  if (orderError) throw new Error(`The Satoslim orders could not be read: ${orderError.message}`);
  const byId = new Map(((orders ?? []) as Array<Record<string, unknown>>).map((row) => [String(row.easy_orders_id), orderForMessage(row)]));
  return chats.flatMap((chat) => {
    const order = byId.get(chat.easy_orders_id);
    return order ? [{ chat, order }] : [];
  });
}

/**
 * THE SECOND PHONE'S CLAIM. Moves the chat onto the second number and back to "claimed", with the look recorded, only
 * where it is still the refused, silent chat that was read; false means another run got there first (or the buyer
 * just wrote), and the caller sends nothing.
 */
export async function claimSatoslimSecondPhone(id: string, input: { waId: string; answers: SatoslimAnswers }): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(CONVERSATIONS)
    .update({ answers: input.answers, status: "claimed", wa_id: input.waId })
    .eq("id", id)
    .eq("status", "failed")
    .eq("failure", SATOSLIM_UNDELIVERABLE_FAILURE)
    .is("last_inbound_at", null)
    .select("id");
  if (error) throw new Error(`The Satoslim second-phone claim could not be written: ${error.message}`);
  return (data ?? []).length === 1;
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
