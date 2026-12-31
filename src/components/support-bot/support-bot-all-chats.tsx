"use client";

// Phoenix Support — the All chats tab: everybody who ever wrote to the bot, one line each, and the chosen
// person's whole chat beside the list — every message they, the bot and the owner wrote, in the order it was
// said, with a line where each ticket begins.
//
// Owner, 6 Dec 2026: "a page that have every chat and every reply to be separated chat by chat." One chat is
// one PERSON (his choice), whatever state their tickets are in — nothing is hidden behind "Needs you", "With
// the bot" or "Closed" here.
//
// It is for reading: a ticket is answered on the Chats tab. Opening a chat is reading it, so the unread count
// of that person's tickets is cleared, as on the Chats tab. Every time on this screen is written by the
// server in Cairo's clock, so nothing here formats a date.
//
// It refreshes every ten seconds while the tab is visible, and never while it is hidden.

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";

import { getJson } from "@/components/recruitment/recruitment-fetch";
import { Action } from "@/components/recruitment/workstation/workstation-look";
import { readFailureMessage } from "@/lib/http/connection-words";
import type { SupportChatSectionView, SupportChatThreadView, SupportChatView, SupportChatsBoard } from "@/lib/support-bot/all-chats";
import { SUPPORT_ADMIN_API } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportMessageRow } from "./support-bot-chats";
import { SupportEmpty, SupportNotice, supportTicketStateLine } from "./support-bot-parts";

const POLL_MS = 10_000;
const READ_FAILED = "The chats could not be read just now.";

function boardFrom(data: Record<string, unknown>): SupportChatsBoard | null {
  if (!Array.isArray(data.chats)) return null;
  return { chats: data.chats as SupportChatView[], thread: (data.thread as SupportChatThreadView | null | undefined) ?? null };
}

const ticketCount = (count: number) => (count === 1 ? "1 ticket" : `${count} tickets`);
const messageCount = (count: number) => (count === 1 ? "1 message" : `${count} messages`);

export function SupportBotAllChats() {
  const [board, setBoard] = useState<SupportChatsBoard | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = useRef<{ selectedKey: string | null }>({ selectedKey: null });

  const load = useCallback(async (want: string | null) => {
    try {
      const next = boardFrom(await getJson(`${SUPPORT_ADMIN_API}/chats${want ? `?chat=${encodeURIComponent(want)}` : ""}`));
      // An answer for a chat the owner has already left is dropped, so a slow read never puts an old chat back.
      if (view.current.selectedKey !== want) return;
      if (next) setBoard(next);
      setError(next ? null : READ_FAILED);
    } catch (caught) {
      if (view.current.selectedKey === want) setError(readFailureMessage(caught, READ_FAILED));
    } finally {
      if (view.current.selectedKey === want) setLoading(false);
    }
  }, []);

  function show(key: string | null) {
    view.current = { selectedKey: key };
    setSelectedKey(key);
    setLoading(Boolean(key));
    setError(null);
    void load(key);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load(view.current.selectedKey);
    const tick = () => {
      if (document.visibilityState === "visible") void load(view.current.selectedKey);
    };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  if (!board) {
    return error ? (
      <SupportNotice tone="warn">{error}</SupportNotice>
    ) : (
      <p className="flex items-center gap-2 text-[12px] text-phx-ink-soft">
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
        Reading the chats
      </p>
    );
  }

  return <SupportBotAllChatsView board={board} error={error} loading={loading} onShow={show} selectedKey={selectedKey} />;
}

/**
 * What the tab draws for one answer from the server: the list, and the chosen person's chat beside it. Kept
 * apart from the reading above so it can be drawn, and measured, with no server behind it.
 */
export function SupportBotAllChatsView({
  board,
  error,
  loading,
  onShow: show,
  selectedKey,
}: {
  board: SupportChatsBoard;
  error: string | null;
  loading: boolean;
  onShow: (key: string | null) => void;
  selectedKey: string | null;
}) {
  const thread = board.thread && board.thread.chat.key === selectedKey ? board.thread : null;

  return (
    <div className="grid h-[calc((100vh_-_14rem)_/_var(--phx-scale-applied,1))] min-h-[calc(30rem_/_var(--phx-scale-applied,1))] grid-cols-1 border border-phx-line bg-white lg:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)]">
      <aside className={cn("min-h-0 flex-col border-phx-line lg:flex lg:border-r", selectedKey ? "hidden" : "flex")}>
        <p className="shrink-0 break-words border-b border-phx-line px-3 py-3 text-[11px] font-black uppercase leading-tight tracking-[0.14em] text-phx-ink-2">
          Everyone who wrote to the bot <span className="tabular-nums">· {board.chats.length}</span>
        </p>
        {error && !selectedKey ? <SupportNotice tone="warn">{error}</SupportNotice> : null}
        <ul className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {board.chats.length === 0 ? (
            <li>
              <SupportEmpty body="A chat appears here the first time somebody writes to the Phoenix Support bot, and stays here after its tickets are closed." compact title="No chats yet" />
            </li>
          ) : null}
          {board.chats.map((chat) => {
            const active = chat.key === selectedKey;
            const unread = chat.unread > 0;
            return (
              <li className="border-b border-phx-line" key={chat.key}>
                <button
                  aria-current={active ? "true" : undefined}
                  className={cn("flex w-full flex-col gap-1 border-l-[3px] px-3 py-2.5 text-left", active ? "border-l-phx-accent bg-phx-surface-2" : "border-l-transparent hover:bg-phx-paper")}
                  onClick={() => show(chat.key)}
                  type="button"
                >
                  <span className="flex w-full items-baseline gap-2">
                    <span className={cn("min-w-0 flex-1 break-words text-[13px] leading-snug", unread ? "font-black text-phx-ink" : "font-bold text-phx-ink-2")} dir="auto">
                      {chat.personName}
                    </span>
                    <span className="shrink-0 text-[11px] font-bold tabular-nums text-phx-ink-faint">{ticketCount(chat.tickets)}</span>
                  </span>
                  {chat.waiting > 0 ? (
                    <span className="break-words text-[12px] font-semibold leading-snug text-phx-ink-2">{chat.waiting === 1 ? "1 ticket is waiting for you" : `${chat.waiting} tickets are waiting for you`}</span>
                  ) : null}
                  <span className="flex w-full items-start gap-2">
                    <span className={cn("min-w-0 flex-1 break-words text-[12px] leading-snug", unread ? "text-phx-ink-2" : "text-phx-ink-soft")} dir="auto">
                      {chat.lastMessagePreview ?? ""}
                    </span>
                    {unread ? <span className="min-w-[1.375rem] shrink-0 bg-orange-600 px-1.5 py-[3px] text-center text-[11px] font-black leading-none tabular-nums text-white">{chat.unread}</span> : null}
                  </span>
                  <span className="text-[11px] tabular-nums text-phx-ink-faint">{chat.lastMessageAtText ?? ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section className={cn("min-h-0 flex-col", selectedKey ? "flex" : "hidden lg:flex")}>
        {selectedKey ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {thread ? <SupportPersonChat key={thread.chat.key} onBack={() => show(null)} thread={thread} /> : null}
            {error ? (
              <div className="flex flex-col gap-2 p-3">
                <SupportNotice tone="warn">{error}</SupportNotice>
                <Action className="self-start" onClick={() => show(null)} tone="ghost">
                  Back to all chats
                </Action>
              </div>
            ) : null}
            {loading && !thread && !error ? (
              <p className="flex flex-1 items-center justify-center gap-2 text-[13px] text-phx-ink-soft">
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                Opening the chat
              </p>
            ) : null}
            {!loading && !thread && !error ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-3">
                <SupportEmpty body="This chat could not be found." compact title="Chat not found" />
                <Action onClick={() => show(null)} tone="ghost">
                  Back to all chats
                </Action>
              </div>
            ) : null}
          </div>
        ) : (
          <SupportEmpty body="Choose a person to read everything they, the bot and you wrote, ticket by ticket." title="Pick a chat" />
        )}
      </section>
    </div>
  );
}

/** The line that names a ticket inside a person's chat: a hairline, the ticket's number, when it was opened and where it stands. */
function SupportTicketLine({ first, section }: { first: boolean; section: SupportChatSectionView }) {
  const { ticket } = section;
  return (
    <li className={cn("flex flex-col gap-0.5 border-t border-phx-line-strong pt-2", first ? "" : "mt-3")}>
      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[13px] font-black tabular-nums text-phx-ink">{ticket.ticket}</span>
        <span className="break-words text-[11px] font-black uppercase tracking-[0.1em] text-phx-ink-faint">{section.continued ? "Continues" : `Opened ${ticket.createdAtText ?? ""}`}</span>
      </span>
      <span className="break-words text-[12px] leading-snug text-phx-ink-soft">
        {supportTicketStateLine(ticket)}
        {ticket.customerName ? (
          <>
            {" "}
            Customer: <span dir="auto">{ticket.customerName}</span>.
          </>
        ) : null}
      </span>
      {ticket.reason && !section.continued ? <span className="break-words text-[12px] font-semibold leading-snug text-phx-ink-2">{ticket.reason}</span> : null}
      {section.messages.length === 0 ? <span className="text-[12px] leading-snug text-phx-ink-soft">Nothing was said on this ticket.</span> : null}
    </li>
  );
}

function SupportPersonChat({ onBack, thread }: { onBack: () => void; thread: SupportChatThreadView }) {
  const { chat, sections } = thread;
  const foot = useRef<HTMLLIElement | null>(null);
  const count = thread.messageCount;

  // The newest message is what he came for: the chat opens at its foot and follows a new message down.
  useEffect(() => {
    foot.current?.scrollIntoView({ block: "end" });
  }, [count]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-col gap-1.5 border-b border-phx-line px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <Action className="lg:hidden" onClick={onBack} tone="ghost">
            <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
            All chats
          </Action>
          <h2 className="min-w-0 flex-1 break-words text-[15px] font-black text-phx-ink" dir="auto">
            {chat.personName}
          </h2>
          <span className="shrink-0 text-[12px] font-black tabular-nums text-phx-ink-2">{ticketCount(chat.tickets)}</span>
        </div>
        <p className="break-words text-[12px] leading-snug text-phx-ink-soft">
          {thread.firstWroteAtText ? `First wrote ${thread.firstWroteAtText}. ` : ""}
          {messageCount(thread.messageCount)} in all, oldest first.
        </p>
      </header>

      <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden bg-phx-paper p-3 sm:p-4">
        {sections.map((section, index) => (
          // A ticket can have more than one stretch (two tickets alive at once), so its place in the chat is part of the key.
          <SupportTicketStretch first={index === 0} key={`${section.ticket.id}:${index}`} section={section} />
        ))}
        <li aria-hidden ref={foot} />
      </ul>

      <footer className="shrink-0 border-t border-phx-line p-3 sm:p-4">
        <SupportNotice>This page is for reading. To answer a ticket that is with you, open it on the Chats tab.</SupportNotice>
      </footer>
    </div>
  );
}

function SupportTicketStretch({ first, section }: { first: boolean; section: SupportChatSectionView }) {
  return (
    <>
      <SupportTicketLine first={first} section={section} />
      {section.messages.map((message) => (
        <SupportMessageRow key={message.id} message={message} personName={section.ticket.personName} />
      ))}
    </>
  );
}
