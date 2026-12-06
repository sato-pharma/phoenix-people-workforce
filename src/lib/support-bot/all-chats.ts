// Phoenix Support — All chats: everybody who ever wrote to the bot, and one person's whole chat.
//
// Owner, 6 Dec 2026: "I want in the admin account a page that have every chat and every reply to be
// separated chat by chat." He was asked what one chat is and chose ONE PERSON: everything that employee,
// the bot and he ever wrote, oldest to newest, with a line where each ticket begins — and a list with one
// chat opened beside it.
//
// It is a page for READING. He answers a ticket on the Chats tab, where the rules about which ticket may be
// answered live (admin.ts). Like the rest of the desk it hands a browser no Telegram number and no HR id: a
// person is opened by the id of one of their own tickets, and the server finds whose it is.

import { canonicalHrIdKey } from "@/lib/hr-id";
import { ApiError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { SUPPORT_NAME_NOT_ON_FILE, supportCairoTime, supportMessageView, supportTicketView, type SupportMessageView, type SupportTicketView } from "@/lib/support-bot/admin";
import {
  getSupportConversation,
  listEverySupportConversation,
  listSupportConversationsOfPerson,
  listSupportMessagesOfTickets,
  markSupportConversationsRead,
  type SupportConversation,
  type SupportMessage,
} from "@/lib/support-bot/store";

export type SupportChatView = {
  /** The id of one of the person's own tickets. The browser sends it back to open the chat. */
  key: string;
  lastMessageAtText: string | null;
  lastMessagePreview: string | null;
  personName: string;
  /** How many tickets this person has opened. */
  tickets: number;
  unread: number;
  /** How many of those tickets are with the owner now. */
  waiting: number;
};

/** One stretch of a chat: the line that names its ticket, then what was said on it until another ticket spoke. */
export type SupportChatSectionView = {
  /** True when this ticket already has a line higher up: two tickets were alive at once and their messages crossed. */
  continued: boolean;
  messages: SupportMessageView[];
  ticket: SupportTicketView;
};

export type SupportChatThreadView = {
  chat: SupportChatView;
  firstWroteAtText: string | null;
  messageCount: number;
  sections: SupportChatSectionView[];
};

export type SupportChatsBoard = { chats: SupportChatView[]; thread: SupportChatThreadView | null };

/** A stored time as a number to sort by. A time that is not one sorts first. */
function at(iso: string | null | undefined): number {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms : 0;
}

function byText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Who a ticket belongs to, however its HR id was typed. Never handed to a browser. */
function personKey(conversation: Pick<SupportConversation, "hrId">): string {
  return canonicalHrIdKey(conversation.hrId) ?? conversation.hrId;
}

type Gathered = { latest: SupportConversation; named: SupportConversation | null; oldest: SupportConversation; tickets: number; unread: number; waiting: number };

/**
 * One chat a person, whichever Telegram they wrote from and whatever state their tickets are in. The person
 * who wrote most recently is first. Pure.
 */
export function supportChatsOf(conversations: readonly SupportConversation[]): SupportChatView[] {
  const people = new Map<string, Gathered>();
  const counted = new Set<string>();
  for (const conversation of conversations) {
    // A ticket handed over twice is still one ticket.
    if (counted.has(conversation.id)) continue;
    counted.add(conversation.id);
    const named = conversation.personName?.trim() ? conversation : null;
    const waiting = conversation.status === "handed_over" ? 1 : 0;
    const person = people.get(personKey(conversation));
    if (!person) {
      people.set(personKey(conversation), { latest: conversation, named, oldest: conversation, tickets: 1, unread: conversation.unreadForOwner, waiting });
      continue;
    }
    person.tickets += 1;
    person.unread += conversation.unreadForOwner;
    person.waiting += waiting;
    const later = at(conversation.lastMessageAt) - at(person.latest.lastMessageAt);
    if (later > 0 || (later === 0 && conversation.ticketNumber > person.latest.ticketNumber)) person.latest = conversation;
    // Ticket numbers only grow, so the lowest is the person's first ticket and the highest named one carries their current name.
    if (conversation.ticketNumber < person.oldest.ticketNumber) person.oldest = conversation;
    if (named && (!person.named || named.ticketNumber > person.named.ticketNumber)) person.named = named;
  }
  return [...people.values()]
    .sort((left, right) => at(right.latest.lastMessageAt) - at(left.latest.lastMessageAt) || left.oldest.ticketNumber - right.oldest.ticketNumber)
    .map((person) => ({
      key: person.oldest.id,
      lastMessageAtText: supportCairoTime(person.latest.lastMessageAt),
      lastMessagePreview: person.latest.lastMessagePreview,
      personName: person.named?.personName?.trim() || SUPPORT_NAME_NOT_ON_FILE,
      tickets: person.tickets,
      unread: person.unread,
      waiting: person.waiting,
    }));
}

/**
 * One person's tickets and messages as the chat reads: every message in the order it was said, and a line
 * naming the ticket each time the ticket changes. Usually that is one line a ticket. When two tickets were
 * alive at once and their messages crossed, the earlier ticket's line comes back marked `continued`, so no
 * message is ever shown under a ticket it was not said on. A ticket nothing was said on still gets its
 * line, where it was opened. A message of a ticket that is not this person's is left out. Pure.
 */
export function supportChatSections(conversations: readonly SupportConversation[], messages: readonly SupportMessage[]): SupportChatSectionView[] {
  const tickets = new Map<string, SupportConversation>();
  for (const conversation of conversations) tickets.set(conversation.id, conversation);
  type Entry = { conversationId: string; message: SupportMessage | null; order: string; when: number };
  const entries: Entry[] = [];
  const spoken = new Set<string>();
  const placed = new Set<string>();
  for (const message of messages) {
    if (!tickets.has(message.conversationId) || placed.has(message.id)) continue;
    placed.add(message.id);
    spoken.add(message.conversationId);
    entries.push({ conversationId: message.conversationId, message, order: `${message.createdAt} ${message.id}`, when: at(message.createdAt) });
  }
  for (const conversation of tickets.values()) {
    if (!spoken.has(conversation.id)) entries.push({ conversationId: conversation.id, message: null, order: `${conversation.createdAt} ${conversation.id}`, when: at(conversation.createdAt) });
  }
  entries.sort((left, right) => left.when - right.when || byText(left.order, right.order));

  const sections: SupportChatSectionView[] = [];
  const shown = new Set<string>();
  for (const entry of entries) {
    let section = sections[sections.length - 1];
    if (!section || section.ticket.id !== entry.conversationId) {
      const conversation = tickets.get(entry.conversationId);
      if (!conversation) continue;
      section = { continued: shown.has(conversation.id), messages: [], ticket: supportTicketView(conversation) };
      shown.add(conversation.id);
      sections.push(section);
    }
    if (entry.message) section.messages.push(supportMessageView(entry.conversationId, entry.message));
  }
  return sections;
}

/** The list: everybody who ever wrote to the bot. */
export async function loadSupportChats(): Promise<SupportChatView[]> {
  return supportChatsOf(await listEverySupportConversation());
}

/**
 * One person's whole chat, opened by the id of any one of their tickets. Opening it is reading it, as on the
 * Chats tab: the unread count of each of their tickets is cleared — AFTER everything is read, and only on a
 * ticket nothing was said on meanwhile. So a read that failed marks nothing as read, and a message that
 * arrived while the chat was being gathered stays counted until the next read shows it.
 */
export async function loadSupportPersonChat(ticketId: string): Promise<SupportChatThreadView> {
  const asked = isUuid(ticketId) ? await getSupportConversation(ticketId) : null;
  if (!asked) throw new ApiError(404, "not_found", "That chat could not be found.");
  const read = await listSupportConversationsOfPerson(asked.hrId);
  // The ticket that was asked for is part of its own chat, whatever its HR id looks like.
  const own = read.some((ticket) => ticket.id === asked.id) ? read : [...read, asked];
  const messages = await listSupportMessagesOfTickets(own.map((ticket) => ticket.id));
  await markSupportConversationsRead(own.filter((ticket) => ticket.unreadForOwner > 0));
  // Everything read from these tickets is on the page now, so the page shows them as read.
  const tickets = own.map((ticket) => ({ ...ticket, unreadForOwner: 0 }));

  const chat = supportChatsOf(tickets)[0];
  if (!chat) throw new ApiError(404, "not_found", "That chat could not be found.");
  const sections = supportChatSections(tickets, messages);
  const first = tickets.reduce((oldest, ticket) => (ticket.ticketNumber < oldest.ticketNumber ? ticket : oldest), asked);
  return {
    // The key the browser asked with comes back as it was sent, so the chat it opened is the chat it is shown.
    chat: { ...chat, key: asked.id },
    firstWroteAtText: supportCairoTime(first.createdAt),
    messageCount: sections.reduce((count, section) => count + section.messages.length, 0),
    sections,
  };
}

/**
 * The All chats tab in one read: the list, and — with a chat asked for — that person's whole chat. The chat
 * is read first, because opening it clears its unread count and the list read after it then says the same.
 * A chat that does not exist is `thread: null` beside a list that is still whole; a read that FAILED is an
 * error, never an empty list that would look like "nobody has written".
 */
export async function loadSupportChatsBoard(input: { chatId: string | null }): Promise<SupportChatsBoard> {
  let thread: SupportChatThreadView | null = null;
  if (input.chatId) {
    try {
      thread = await loadSupportPersonChat(input.chatId);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
    }
  }
  return { chats: await loadSupportChats(), thread };
}
