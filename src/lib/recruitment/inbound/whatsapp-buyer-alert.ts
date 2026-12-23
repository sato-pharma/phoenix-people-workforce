/**
 * Tells the Super Admin that a CUSTOMER wrote to a hiring WhatsApp number (owner, 23 Dec 2026: "Yes, alert me").
 *
 * Which words are a customer's is whatsapp-buyer.ts. This file only says who wrote, once per sender per Cairo day, and
 * answers whether the reader has been told, so the ordinary "no CV attached" or "CV could not be read" notice about the
 * same message is not sent beside it. When it answers false, those go out exactly as before: a mistake or a failure
 * here never leaves a message with nobody told about it.
 *
 * It sends the customer nothing and takes nothing out of the pipeline. Never throws.
 */
import { logError } from "@/lib/observability/log";
import { recruitmentDb } from "@/lib/recruitment/db";
import { notifyInboundWhatsAppBuyer } from "@/lib/recruitment/inbound/recruitment-notify";
import { asksOnlyIfAvailable, isBuyerMessage } from "@/lib/recruitment/inbound/whatsapp-buyer";
import { isWhatsAppImportSender } from "@/lib/recruitment/inbound/whatsapp-payload-parser";
import { previewInboundText, textOnlySenderLabel } from "@/lib/recruitment/inbound/whatsapp-text-only-applicant";
import { whatsAppInboxLineLabel } from "@/lib/whatsapp-inbox/lines";

/** How close a question and a photo must be to be about the same thing. On 20 Dec 2026 they were 3 seconds apart. */
export const PHOTO_AND_WORDS_WINDOW_MS = 30 * 60 * 1000;

export type WhatsAppBuyerSender = {
  contactName: string | null;
  deliveredToPhoneNumberId: string | null;
  /** The phone, or null for a WhatsApp username sender who shared none. */
  from: string | null;
  historical: boolean;
  userId: string | null;
  username: string | null;
  wamid: string;
};

/**
 * The words that make a photo a buyer's, or null: its own caption first, then what the sender typed around it. "Is it
 * available?" counts here and only here, because here there is a photo of the thing.
 */
export function buyerWordsAroundPhoto(caption: string | null | undefined, typed: readonly string[]): string | null {
  const lines = [caption ?? "", ...typed].filter((line) => line.trim() !== "");
  return lines.find(isBuyerMessage) ?? lines.find(asksOnlyIfAvailable) ?? null;
}

/** A forwarding handset and a replay of old chats are never somebody waiting for an answer now. */
function isSomebodyWaiting(sender: WhatsAppBuyerSender, importSenders: readonly string[]): boolean {
  return !sender.historical && !isWhatsAppImportSender(sender.from, importSenders);
}

async function tell(sender: WhatsAppBuyerSender, now: Date, sentPhoto: boolean, words: string): Promise<boolean> {
  return notifyInboundWhatsAppBuyer({
    lineLabel: whatsAppInboxLineLabel(sender.deliveredToPhoneNumberId),
    now,
    senderKey: sender.from ?? sender.userId ?? sender.wamid,
    senderLabel: textOnlySenderLabel(
      sender.contactName,
      sender.from ? `+${sender.from}` : sender.username ? `@${sender.username}` : "WhatsApp username, no number shared",
    ),
    sentPhoto,
    wamid: sender.wamid,
    // Long enough for a whole question: the reader decides from these words whether to open the chat.
    words: previewInboundText(words, 600),
  });
}

/** A message with no file. True when the reader has been told it is a buyer. */
export async function alertIfBuyerWrote(input: {
  importSenders: readonly string[];
  now?: Date;
  sender: WhatsAppBuyerSender;
  text: string | null;
}): Promise<boolean> {
  if (!input.text || !isSomebodyWaiting(input.sender, input.importSenders)) return false;
  const now = input.now ?? new Date();
  try {
    if (isBuyerMessage(input.text)) {
      return await tell(input.sender, now, false, input.text);
    }
    // "Is it available?" typed after the photo. The intake worker had read the photo already, before there were words.
    if (asksOnlyIfAvailable(input.text) && (await sentAPhotoThatIsNoCv(input.sender, now))) {
      return await tell(input.sender, now, true, input.text);
    }
  } catch (error) {
    logError("WhatsApp buyer alert failed", {
      error,
      labels: { event: "whatsapp_buyer_alert_failed", wamid: input.sender.wamid },
    });
  }
  return false;
}

/** A photo or file the intake read and found no CV in. True when the reader has been told it is a buyer's. */
export async function alertIfBuyerSentPhoto(input: {
  caption: string | null;
  importSenders: readonly string[];
  now?: Date;
  sender: WhatsAppBuyerSender;
}): Promise<boolean> {
  if (!isSomebodyWaiting(input.sender, input.importSenders)) return false;
  const now = input.now ?? new Date();
  try {
    const words = buyerWordsAroundPhoto(input.caption, await typedJustNow(input.sender, now));
    if (!words) return false;
    return await tell(input.sender, now, true, words);
  } catch (error) {
    logError("WhatsApp buyer alert failed", {
      error,
      labels: { event: "whatsapp_buyer_alert_failed", wamid: input.sender.wamid },
    });
    return false;
  }
}

/** What this sender typed in the last half hour, oldest first. Read from the WhatsApp Inbox, which keeps username senders too. */
async function typedJustNow(sender: WhatsAppBuyerSender, now: Date): Promise<string[]> {
  const who = sender.from ?? sender.userId;
  if (!who) return [];
  const { data, error } = await recruitmentDb()
    .from("whatsapp_inbox_messages")
    .select("body")
    .eq("direction", "inbound")
    .eq("message_type", "text")
    .eq(sender.from ? "contact_wa_id" : "contact_user_id", who)
    .gte("sent_at", new Date(now.getTime() - PHOTO_AND_WORDS_WINDOW_MS).toISOString())
    .order("sent_at", { ascending: true })
    .limit(20);
  if (error) throw error;
  return ((data ?? []) as Array<{ body: string | null }>).map((row) => row.body ?? "");
}

/** The intake's own record of a file from this sender that was not a CV, in the last half hour. */
async function sentAPhotoThatIsNoCv(sender: WhatsAppBuyerSender, now: Date): Promise<boolean> {
  const who = sender.from ? `+${sender.from}` : sender.userId;
  if (!who) return false;
  const { data, error } = await recruitmentDb()
    .from("ats_cv_intake_events")
    .select("id")
    .eq("channel", "whatsapp")
    .eq("outcome", "ignored_unsupported_attachment")
    .eq("sender_identifier", who)
    .gte("created_at", new Date(now.getTime() - PHOTO_AND_WORDS_WINDOW_MS).toISOString())
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}
