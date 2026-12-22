// Recruitment / ATS — pure WhatsApp Cloud API webhook payload parsing (no I/O). Flattens BOTH of
// Meta's envelopes — the live entry[].changes[].value.messages[] structure and the coexistence
// entry[].changes[].value.history[].threads[].messages[] backfill — and matches each message to
// its sender's self-reported profile name via the sibling contacts[] array (matched by wa_id, or by
// user_id for a sender who has adopted a WhatsApp username).
//
// 🔴 A SENDER IS NOT ALWAYS A PHONE NUMBER. A user who adopts a WhatsApp username is identified by a
// business-scoped user id (BSUID, "EG.1349…") — `from_user_id` on the message, `user_id` on the
// contact — and Meta OMITS `from` and `wa_id` unless the business exchanged messages with that phone
// in the last 30 days or holds it as a contact. Until 2026-09-15 a message with no `from` was dropped
// here before anything was written: a Future Talents intern's closing videos and submission id left
// no trace in production. A message now needs a message id and EITHER identity; one with neither is
// handed back in `unattributed` (parseWhatsAppWebhookDelivery) so the webhook records it.
//
// A CV arrives as a `type: "document"` message OR a `type: "image"` message — applicants very
// commonly PHOTOGRAPH their CV rather than attach a file, and the downstream vision path reads
// images natively. Both carry a downloadable media id (the actual download happens later in the
// worker), so both produce a `document` ref here; an image simply has no filename. Other message
// types (text, audio, …) carry no `document` and are ignored by the webhook.
//
// A VIDEO is the one exception, and it is a separate field rather than a `document` on purpose.
// `document` means "this is a CV" to everything downstream — the intake queue, the extraction, the
// candidate record — so a video arriving as a document node would be read as a curriculum vitae.
// Videos reach this webhook because the Future Talents programme's closing videos were sent to the
// HR handset; they are captured by the webhook into a holding table and claimed by that separate
// application. Nothing here turns one into a candidate.
//
// 🔴 THE ROUTING IS ON THE MIME TYPE, NEVER ON THE NODE NAME. WhatsApp sends the same file two
// ways: tapping the camera icon produces `type: "video"`, and attaching the same file produces
// `type: "document"` with `mime_type: "video/mp4"` and a filename — which is what a sender does
// deliberately to dodge WhatsApp's compression, so it is the likely shape rather than the exotic
// one. Reading the node name alone sends half of them into the CV queue.

import { normalizePhone } from "@/lib/recruitment/candidate-matching";
import { nameFromAttachmentFilename, parseImportSenderList } from "@/lib/recruitment/inbound/cv-import-shared";
import type { InboundCvAttachment, InboundCvIntakeInput } from "@/lib/recruitment/inbound/cv-intake-service";

type ParsedWhatsAppDocument = {
  mediaId: string;
  mimeType: string;
  filename: string | null;
  // The caption typed on the document itself, if any (Meta puts it on the media node). Shown as
  // part of the candidate's "source" context.
  caption: string | null;
};

/**
 * A video message, held apart from `document` so nothing downstream reads it as a CV.
 *
 * Shaped like ParsedWhatsAppDocument rather than sharing the type, because the two are only
 * incidentally similar: this one is never extracted, never matched to a candidate, and its consumer
 * is another application entirely. A shared type would invite exactly the code that treats them
 * alike.
 */
type ParsedWhatsAppVideo = {
  mediaId: string;
  mimeType: string;
  /** Only a video attached as a document carries one; a `type: "video"` node has no filename. */
  filename: string | null;
  caption: string | null;
};

export type ParsedWhatsAppMessage = {
  wamid: string;
  /**
   * The sender's phone number, digits-only, Meta convention (e.g. "201001234567"). NULL for a sender
   * who uses a WhatsApp username when Meta did not share the phone — `userId` is then the only
   * identity. Every path that answers a sender or keys a person on a phone needs this set.
   */
  from: string | null;
  /** The business-scoped user id (BSUID), whenever Meta sends one — with or without a phone. */
  userId: string | null;
  /** The sender's WhatsApp username, as they set it. A hint for a human, never an identity. */
  username: string | null;
  contactName: string | null;
  messageType: string;
  document: ParsedWhatsAppDocument | null;
  /**
   * Set for a video, whether it arrived as `type: "video"` or as a video-MIME document. When this
   * is set, `document` is null — the two are mutually exclusive by construction, which is what
   * keeps a video out of the CV queue without every consumer having to remember to check.
   */
  video: ParsedWhatsAppVideo | null;
  /**
   * When the SENDER sent it, from Meta's `timestamp` (unix seconds), as an ISO string. Null when
   * Meta omits or malforms it.
   *
   * Distinct from when we received it, and on a coexistence replay the two are weeks apart. For a
   * CV that difference is already carried by `historical`; for a video it is the only thing that
   * says which of an intern's files is which, since none of them carry a meaningful filename.
   */
  sentAt: string | null;
  // For a plain "text" message, its body — buffered per sender so the first few messages can be
  // shown next to the candidate once their CV document arrives. Null for non-text messages.
  text: string | null;
  // The row id echoed back when the sender TAPS an option on an interactive message we sent
  // (`type: "interactive"`). This is how the three-question self-classification flow receives its
  // answers: WhatsApp returns only the id we set, never the applicant's own words, so a tapped
  // answer is unambiguous by construction. Null for every other message type.
  interactiveReplyId: string | null;
  /** What a filled-in form carried back (`interactive.nfm_reply.response_json`), unread. Null otherwise. */
  formResponseJson: string | null;
  // Meta sets context.forwarded on a forwarded message. Captured for the audit trail only —
  // import routing keys off the configured sender allowlist below, which does not depend on
  // Meta populating this field.
  forwarded: boolean;
  // The BUSINESS number this message was delivered TO (Meta's value.metadata). Once more than one
  // intake line feeds the same webhook (e.g. a second HR number in coexistence mode), this is the
  // only thing that tells apart which line a CV arrived on — the sender/from is the applicant, not
  // the receiving number. Null when Meta omits metadata (older payload shapes / test fixtures).
  deliveredToPhoneNumberId: string | null;
  deliveredToDisplayNumber: string | null;
  // True when this message came from a coexistence HISTORY sync (Meta replaying the HR handset's
  // past chats) rather than arriving live. Same message shape, completely different meaning: it
  // already happened, sometimes months ago. Anything that treats an arrival as "recent" — the
  // silence clock, the public-reach measurement, the applicant auto-reply — must exclude these.
  historical: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * A message node that could not become a ParsedWhatsAppMessage, handed back so it is RECORDED rather
 * than dropped: `no_sender` has neither a phone number nor a BSUID, `no_message_id` has no wamid to
 * be idempotent on.
 */
export type UnattributedWhatsAppNode = {
  wamid: string | null;
  reason: "no_sender" | "no_message_id";
  messageType: string;
  /** Whether it carried a document, image or video — decides which intake outcome records it. */
  hasMedia: boolean;
  from: string | null;
  userId: string | null;
  username: string | null;
  contactName: string | null;
  sentAt: string | null;
  historical: boolean;
  deliveredToPhoneNumberId: string | null;
  deliveredToDisplayNumber: string | null;
};

export type ParsedWhatsAppDelivery = {
  messages: ParsedWhatsAppMessage[];
  unattributed: UnattributedWhatsAppNode[];
};

type WhatsAppContact = {
  name: string | null;
  username: string | null;
  waId: string | null;
  userId: string | null;
};

type MessageContext = {
  /** Keyed `wa:<phone>` and `user:<bsuid>`, so either identity on a message finds its contact. */
  contacts: Map<string, WhatsAppContact>;
  deliveredToDisplayNumber: string | null;
  deliveredToPhoneNumberId: string | null;
  historical: boolean;
};

type ParsedNode =
  | { kind: "message"; message: ParsedWhatsAppMessage }
  | { kind: "unattributed"; node: UnattributedWhatsAppNode };

// One Meta message node -> a ParsedWhatsAppMessage, or an unattributed node when it has no message id
// or no sender at all, or null when it is not a message node. Shared by the live `messages` array and
// the coexistence `history` backfill: the two envelopes differ, the message node inside them does not.
function parseMessageNode(raw: unknown, ctx: MessageContext): ParsedNode | null {
  const message = asRecord(raw);
  // Not an object at all: nothing to record, not even a type.
  if (!message) return null;
  const wamid = asString(message.id);

  // Either identity finds the contact; the contact fills whichever one the message left out. Meta's
  // documented key on the message is `from_user_id`; `user_id` is read too, because the contact uses
  // that spelling and a payload that copies it must not be dropped over a key name.
  const messageFrom = asString(message.from);
  const messageUserId = asString(message.from_user_id) ?? asString(message.user_id);
  const contact =
    (messageFrom ? ctx.contacts.get(`wa:${messageFrom}`) : undefined) ??
    (messageUserId ? ctx.contacts.get(`user:${messageUserId}`) : undefined);
  const from = messageFrom ?? contact?.waId ?? null;
  const userId = messageUserId ?? contact?.userId ?? null;
  const username = contact?.username ?? null;
  const contactName = contact?.name ?? null;

  const messageType = asString(message?.type) ?? "unknown";
  // A document OR an image (photographed CV) both carry a CV. The image node has the same
  // id/mime_type/caption shape as document, just no filename. A video node has that shape too,
  // which is why the split below is on what the file IS, not on which key it arrived under.
  const mediaNode =
    messageType === "document"
      ? asRecord(message?.document)
      : messageType === "image"
        ? asRecord(message?.image)
        : messageType === "video"
          ? asRecord(message?.video)
          : null;
  const mediaId = asString(mediaNode?.id);
  const mimeType = asString(mediaNode?.mime_type) ?? "application/octet-stream";
  // `type: "video"` settles it on its own; a document whose MIME type is video/* is the same file
  // attached instead of recorded, and must not reach the CV path either. Checking both means
  // neither shape depends on Meta labelling the message the way a human would.
  const isVideo = Boolean(mediaId) && (messageType === "video" || mimeType.startsWith("video/"));

  const media = mediaId
    ? {
        caption: asString(mediaNode?.caption),
        filename: asString(mediaNode?.filename),
        mediaId,
        mimeType,
      }
    : null;
  const document: ParsedWhatsAppDocument | null = media && !isVideo ? media : null;
  const video: ParsedWhatsAppVideo | null = media && isVideo ? media : null;

  // Meta sends unix SECONDS as a string. Anything else — absent, non-numeric, zero — reads as null
  // rather than as 1970, which would file every affected video as the oldest thing in the inbox.
  const timestampSeconds = Number(asString(message?.timestamp));
  const sentAt =
    Number.isFinite(timestampSeconds) && timestampSeconds > 0
      ? new Date(timestampSeconds * 1000).toISOString()
      : null;

  if (!wamid || (!from && !userId)) {
    return {
      kind: "unattributed",
      node: {
        contactName,
        deliveredToDisplayNumber: ctx.deliveredToDisplayNumber,
        deliveredToPhoneNumberId: ctx.deliveredToPhoneNumberId,
        from,
        hasMedia: Boolean(media),
        historical: ctx.historical,
        messageType,
        reason: wamid ? "no_sender" : "no_message_id",
        sentAt,
        userId,
        username,
        wamid,
      },
    };
  }

  // An interactive reply carries the id of the row the sender tapped, nested one level under the
  // reply kind. Both kinds are read: a list_reply for the menus this app sends today, a
  // button_reply so a future three-option prompt needs no parser change.
  const interactive = messageType === "interactive" ? asRecord(message?.interactive) : null;
  const interactiveReplyId = interactive
    ? (asString(asRecord(interactive.list_reply)?.id) ?? asString(asRecord(interactive.button_reply)?.id))
    : null;
  // A form filled in inside WhatsApp comes back as a JSON text, read by whoever sent the form.
  const formResponseJson = asString(asRecord(interactive?.nfm_reply)?.response_json);

  return {
    kind: "message",
    message: {
      contactName,
      deliveredToDisplayNumber: ctx.deliveredToDisplayNumber,
      deliveredToPhoneNumberId: ctx.deliveredToPhoneNumberId,
      document,
      formResponseJson,
      forwarded: asRecord(message?.context)?.forwarded === true,
      from,
      historical: ctx.historical,
      interactiveReplyId,
      messageType,
      sentAt,
      text: messageType === "text" ? asString(asRecord(message?.text)?.body) : null,
      userId,
      username,
      video,
      wamid,
    },
  };
}

/** The attributable messages only. A node naming nobody is left out — use parseWhatsAppWebhookDelivery to record it. */
export function parseWhatsAppWebhookPayload(payload: unknown): ParsedWhatsAppMessage[] {
  return parseWhatsAppWebhookDelivery(payload).messages;
}

/** Every message node in a delivery: the attributable ones, and the ones that must be recorded instead. */
export function parseWhatsAppWebhookDelivery(payload: unknown): ParsedWhatsAppDelivery {
  const messages: ParsedWhatsAppMessage[] = [];
  const unattributed: UnattributedWhatsAppNode[] = [];
  const root = asRecord(payload);
  const entries = Array.isArray(root?.entry) ? root!.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(asRecord(entry)?.changes) ? (asRecord(entry)!.changes as unknown[]) : [];
    for (const change of changes) {
      const value = asRecord(asRecord(change)?.value);
      if (!value) continue;

      // Which business line this batch was delivered to. Meta puts it once per change, so it
      // applies to every message in this value block.
      const metadata = asRecord(value.metadata);
      const deliveredToPhoneNumberId = asString(metadata?.phone_number_id);
      const deliveredToDisplayNumber = asString(metadata?.display_phone_number);

      // A username sender's contact has `user_id` and no `wa_id`; one who also shares a phone has both.
      // The handle is `profile.username` in Meta's documented shape, and a top-level `username` is read
      // as well rather than losing it over where it was nested.
      const contactsByKey = new Map<string, WhatsAppContact>();
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      for (const contact of contacts) {
        const contactRecord = asRecord(contact);
        const profile = asRecord(contactRecord?.profile);
        const entry: WhatsAppContact = {
          name: asString(profile?.name),
          userId: asString(contactRecord?.user_id),
          username: asString(profile?.username) ?? asString(contactRecord?.username),
          waId: asString(contactRecord?.wa_id),
        };
        if (entry.waId) contactsByKey.set(`wa:${entry.waId}`, entry);
        if (entry.userId) contactsByKey.set(`user:${entry.userId}`, entry);
      }

      const base = { contacts: contactsByKey, deliveredToDisplayNumber, deliveredToPhoneNumberId };

      const rawMessages = Array.isArray(value.messages) ? value.messages : [];
      for (const raw of rawMessages) {
        const parsed = parseMessageNode(raw, { ...base, historical: false });
        if (parsed?.kind === "message") messages.push(parsed.message);
        else if (parsed) unattributed.push(parsed.node);
      }

      // Coexistence history sync. Once the HR handset is linked, Meta replays that phone's past
      // conversations under `history` rather than `messages` — the same message nodes, two levels
      // deeper (history[].threads[].messages[]). Reading only `messages` means a backfill is
      // acknowledged with a 200 and then discarded, which is exactly how a backlog of real CVs
      // would vanish with no error recorded anywhere.
      const history = Array.isArray(value.history) ? value.history : [];
      for (const chunk of history) {
        const threads = Array.isArray(asRecord(chunk)?.threads) ? (asRecord(chunk)!.threads as unknown[]) : [];
        for (const thread of threads) {
          const threadRecord = asRecord(thread);
          const threadMessages = Array.isArray(threadRecord?.messages) ? (threadRecord!.messages as unknown[]) : [];
          for (const raw of threadMessages) {
            const parsed = parseMessageNode(raw, { ...base, historical: true });
            if (!parsed) continue;
            // A thread replays BOTH directions. The business's own outgoing messages carry the
            // receiving number as `from`; turning those into candidates would file the company as
            // an applicant to itself, once per past conversation.
            const sender = parsed.kind === "message" ? parsed.message.from : parsed.node.from;
            if (isSameWhatsAppNumber(sender, deliveredToDisplayNumber)) continue;
            if (parsed.kind === "message") messages.push(parsed.message);
            else unattributed.push(parsed.node);
          }
        }
      }
    }
  }

  return { messages, unattributed };
}

/** Splits the configured comma-separated import-sender list (env var) into entries. */
export const parseWhatsAppImportSenders = parseImportSenderList;

// Last 9 significant digits, so a number configured in local form (01001234567) still matches
// the international form Meta reports (201001234567). Being format-tolerant matters here: a
// silently non-matching entry would send an entire bulk import down the normal sender path and
// merge every forwarded CV onto one candidate — the exact failure this feature exists to avoid.
function phoneTail(value: string): string | null {
  const digits = normalizePhone(value)?.replace(/^0+/, "") ?? null;
  return digits && digits.length >= 9 ? digits.slice(-9) : null;
}

/** Whether two numbers are the same line, tolerating Meta's spaced display form. */
function isSameWhatsAppNumber(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const left = phoneTail(a);
  return left !== null && left === phoneTail(b);
}

/**
 * Whether this message came from an account configured as a bulk CV import source (an old
 * WhatsApp being migrated in), rather than from an applicant messaging the business directly.
 */
export function isWhatsAppImportSender(from: string | null, importSenders?: readonly string[]): boolean {
  // A sender with no phone number is never a configured import source — those are listed by number.
  if (!from) return false;
  const sender = phoneTail(from);
  if (!sender) return false;
  return (importSenders ?? []).some((entry) => phoneTail(entry) === sender);
}

/**
 * Turns a parsed message plus its already-downloaded attachment (or null, for a non-document
 * message / a download that failed) into an inbound-CV-intake input. Pure — the caller has
 * already done any async media download.
 *
 * `options.importSenders` lists accounts whose messages are bulk CV imports rather than direct
 * applications. For those, the sender describes the person doing the forwarding, so no identity
 * is taken from it at all and intake reads the CV instead (identitySource: "cv").
 */
export function buildWhatsAppIntakeInput(
  message: ParsedWhatsAppMessage,
  attachment: InboundCvAttachment | null,
  options?: { importSenders?: readonly string[] },
): Omit<InboundCvIntakeInput, "channel"> {
  // A sender with no phone number — a WhatsApp username, where Meta shared only the BSUID — is
  // processed with its identity read from the CV (owner decision, 15 Sep 2026). There is no number to
  // trust, so the document's own name, phone and email build the candidate: the rule a forwarded
  // import already follows. No phone is ever invented, so nothing can print "+null".
  const phone = message.from ? `+${message.from}` : null;
  const senderIdentifier = phone ?? message.userId ?? `whatsapp:${message.wamid}`;
  const isImport = isWhatsAppImportSender(message.from, options?.importSenders);
  const rawMetadata: Record<string, unknown> = {
    messageType: message.messageType,
    ...(message.from ? { wa_id: message.from } : {}),
    ...(message.userId ? { userId: message.userId } : {}),
    ...(message.username ? { username: message.username } : {}),
    ...(message.forwarded ? { forwarded: true } : {}),
    ...(isImport ? { bulkImport: true } : {}),
    // Marks a coexistence backfill so it is never mistaken for a fresh application. Read by the
    // intake health check, which must not let a replay of the past reset the silence clock or
    // claim that applicants are getting through right now.
    ...(message.historical ? { historyImport: true } : {}),
    // Recorded on every intake event so the two lines are distinguishable in the data and a
    // future per-number silence check can query it. Only present when Meta supplied metadata.
    ...(message.deliveredToPhoneNumberId ? { deliveredToPhoneNumberId: message.deliveredToPhoneNumberId } : {}),
    ...(message.deliveredToDisplayNumber ? { deliveredToDisplayNumber: message.deliveredToDisplayNumber } : {}),
  };

  // senderIdentifier stays the forwarding account either way — it is genuinely who transmitted
  // this message, and the intake-events log needs it to trace an import back to its source.
  if (isImport || !phone) {
    // The fallback name for a CV that yields none. A forwarder's profile name is the forwarder's, so an
    // import never uses it; a username sender's profile name is the applicant's own, so it does.
    const fallbackName = isImport
      ? (nameFromAttachmentFilename(message.document?.filename ?? null) ?? `WhatsApp Import (${message.wamid.slice(-8)})`)
      : message.contactName || `WhatsApp Applicant (${message.username ? `@${message.username}` : senderIdentifier})`;
    return {
      attachment,
      candidate: {
        email: null,
        fullName: fallbackName,
        notes: null,
        phone: null,
      },
      identitySource: "cv",
      providerMessageId: message.wamid,
      rawMetadata,
      senderDisplayName: message.contactName,
      senderIdentifier,
    };
  }

  return {
    attachment,
    candidate: { email: null, fullName: message.contactName || `WhatsApp Applicant (${phone})`, notes: null, phone },
    identitySource: "sender",
    providerMessageId: message.wamid,
    rawMetadata,
    senderDisplayName: message.contactName,
    senderIdentifier,
  };
}
