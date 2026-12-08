"use client";

// Phoenix Support — the Chats tab: the tickets the bot handed to the owner, the ones it is still helping
// with, and the closed ones; the open ticket beside the list with everything said in it.
//
// The owner answers only a ticket that is WITH HIM. One the bot is still helping with is read-only (it can
// be closed), and a closed one is finished — the person writes to the bot again and gets a new ticket.
// Every time on this screen is written by the server in Cairo's clock, so nothing here formats a date.
//
// Phase 2 (owner, 6 Dec 2026). A ticket that reached the desk carries a SUGGESTED reply: it is shown, it
// can be put in the box and changed, and it is sent to nobody until Send is pressed. "I'll handle it"
// tells the person somebody has seen it and stops the digests repeating it. A reply that worked can be
// saved for the bot to give again. While the away switch is on the named stand-in works this tab too
// (`role`): the same list and the same buttons, their words sent under their own name — and no saving of
// answers, which stays the Super Admin's.
//
// Phase 4 (owner, 6 Dec 2026). A ticket with him can be handed to Claude ("Ask Claude to look into it"),
// which opens a session that looks for a real fault and opens a DRAFT pull request; merging stays his word.
// Offered to the Super Admin alone, and only once the Claude task is set up on the server (`claudeReady`).
//
// It refreshes every ten seconds while the tab is visible, and never while it is hidden.

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action, ActionLink } from "@/components/recruitment/workstation/workstation-look";
import { phxLabelClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import type { SupportDeskBoard, SupportDeskCounts, SupportMessageView, SupportThreadView, SupportTicketView } from "@/lib/support-bot/admin";
import { SUPPORT_ADMIN_API, SUPPORT_OWNER_REPLY_MAX, type SupportDeskRole } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportEmpty, SupportNotice, supportTicketStateLine } from "./support-bot-parts";

const POLL_MS = 10_000;

type Status = SupportTicketView["status"];

const LISTS: ReadonlyArray<{ empty: string; id: Status; label: string }> = [
  { empty: "Nothing is waiting for you. A chat arrives here when the bot cannot solve it or the person asks for you.", id: "handed_over", label: "Needs you" },
  { empty: "The bot is not in the middle of helping anyone right now.", id: "open", label: "With the bot" },
  { empty: "No ticket has been closed yet.", id: "closed", label: "Closed" },
];

function boardFrom(data: Record<string, unknown>): SupportDeskBoard | null {
  const counts = data.counts as SupportDeskCounts | undefined;
  if (!counts || !Array.isArray(data.tickets)) return null;
  return { counts, thread: (data.thread as SupportThreadView | null | undefined) ?? null, tickets: data.tickets as SupportTicketView[] };
}

export function SupportBotChats({
  claudeReady = false,
  initial,
  onWaitingChange,
  role = "owner",
}: {
  claudeReady?: boolean;
  initial: SupportDeskBoard;
  onWaitingChange?: (waiting: number) => void;
  role?: SupportDeskRole;
}) {
  const [board, setBoard] = useState(initial);
  const [status, setStatus] = useState<Status>(initial.thread?.ticket.status ?? "handed_over");
  const [selectedId, setSelectedId] = useState<string | null>(initial.thread?.ticket.id ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = useRef({ selectedId, status });

  useEffect(() => {
    onWaitingChange?.(board.counts.handed_over);
  }, [board.counts.handed_over, onWaitingChange]);

  const load = useCallback(async (want: { selectedId: string | null; status: Status }) => {
    const params = new URLSearchParams({ status: want.status });
    if (want.selectedId) params.set("ticket", want.selectedId);
    try {
      const next = boardFrom(await getJson(`${SUPPORT_ADMIN_API}/tickets?${params.toString()}`));
      // An answer for a view the owner has already left is dropped, so a slow read never puts an old list back.
      if (!next || view.current.selectedId !== want.selectedId || view.current.status !== want.status) return;
      setBoard(next);
      setError(null);
    } catch (caught) {
      if (view.current.selectedId === want.selectedId && view.current.status === want.status) setError(caught instanceof Error ? caught.message : "The tickets could not be read just now.");
    } finally {
      if (view.current.selectedId === want.selectedId) setLoading(false);
    }
  }, []);

  function show(next: { selectedId: string | null; status: Status }) {
    view.current = next;
    setStatus(next.status);
    setSelectedId(next.selectedId);
    setLoading(Boolean(next.selectedId));
    setError(null);
    void load(next);
  }

  const refresh = useCallback(() => load(view.current), [load]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  const thread = board.thread && board.thread.ticket.id === selectedId ? board.thread : null;
  const list = LISTS.find((item) => item.id === status) ?? LISTS[0]!;

  return (
    <div className="grid h-[calc((100vh_-_14rem)_/_var(--phx-scale-applied,1))] min-h-[calc(30rem_/_var(--phx-scale-applied,1))] grid-cols-1 border border-phx-line bg-white lg:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)]">
      <aside className={cn("min-h-0 flex-col border-phx-line lg:flex lg:border-r", selectedId ? "hidden" : "flex")}>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-phx-line p-2.5">
          {LISTS.map((item) => (
            <Action key={item.id} onClick={() => show({ selectedId: null, status: item.id })} tone={status === item.id ? "quiet" : "ghost"}>
              {item.label}
              <span className="tabular-nums">{board.counts[item.id]}</span>
            </Action>
          ))}
        </div>
        {error && !selectedId ? <SupportNotice tone="warn">{error}</SupportNotice> : null}
        <ul className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {board.tickets.length === 0 ? (
            <li>
              <SupportEmpty body={list.empty} compact title="No tickets here" />
            </li>
          ) : null}
          {board.tickets.map((ticket) => {
            const active = ticket.id === selectedId;
            const unread = ticket.unread > 0;
            return (
              <li className="border-b border-phx-line" key={ticket.id}>
                <button
                  aria-current={active ? "true" : undefined}
                  className={cn("flex w-full flex-col gap-1 border-l-[3px] px-3 py-2.5 text-left", active ? "border-l-phx-accent bg-phx-surface-2" : "border-l-transparent hover:bg-phx-paper")}
                  onClick={() => show({ selectedId: ticket.id, status })}
                  type="button"
                >
                  <span className="flex w-full items-baseline gap-2">
                    <span className={cn("min-w-0 flex-1 break-words text-[13px] leading-snug", unread ? "font-black text-phx-ink" : "font-bold text-phx-ink-2")} dir="auto">
                      {ticket.personName}
                    </span>
                    <span className="shrink-0 text-[11px] font-bold tabular-nums text-phx-ink-faint">{ticket.ticket}</span>
                  </span>
                  {ticket.reason ? <span className="break-words text-[12px] font-semibold leading-snug text-phx-ink-2">{ticket.reason}</span> : null}
                  <span className="flex w-full items-start gap-2">
                    <span className={cn("min-w-0 flex-1 break-words text-[12px] leading-snug", unread ? "text-phx-ink-2" : "text-phx-ink-soft")} dir="auto">
                      {ticket.lastMessagePreview ?? ""}
                    </span>
                    {unread ? <span className="min-w-[1.375rem] shrink-0 bg-phx-accent px-1.5 py-[3px] text-center text-[11px] font-black leading-none tabular-nums text-white">{ticket.unread}</span> : null}
                  </span>
                  <span className="text-[11px] tabular-nums text-phx-ink-faint">{ticket.lastMessageAtText ?? ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section className={cn("min-h-0 flex-col", selectedId ? "flex" : "hidden lg:flex")}>
        {selectedId ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {thread ? (
              <SupportThread
                claudeReady={claudeReady && role === "owner"}
                key={thread.ticket.id}
                onBack={() => show({ selectedId: null, status })}
                onClosed={() => show({ selectedId: null, status })}
                onSent={() => void refresh()}
                role={role}
                thread={thread}
              />
            ) : null}
            {error ? (
              <div className="flex flex-col gap-2 p-3">
                <SupportNotice tone="warn">{error}</SupportNotice>
                <Action className="self-start" onClick={() => show({ selectedId: null, status })} tone="ghost">
                  Back to the tickets
                </Action>
              </div>
            ) : null}
            {loading && !thread && !error ? (
              <p className="flex flex-1 items-center justify-center gap-2 text-[13px] text-phx-ink-soft">
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                Opening the ticket
              </p>
            ) : null}
            {!loading && !thread && !error ? <SupportEmpty body="This ticket could not be found. It may belong to another list." title="Ticket not found" /> : null}
          </div>
        ) : (
          <SupportEmpty body="Choose a ticket to read everything the person and the bot said, and to answer it." title="Pick a ticket" />
        )}
      </section>
    </div>
  );
}

/**
 * Who a line on the thread is from, for whoever is reading it. A reply is "You" only for the one who could
 * have sent it: the stand-in's replies are never shown as the Super Admin's own, nor the other way round.
 */
function authorLabel(message: SupportMessageView, personName: string, role: SupportDeskRole): string {
  if (message.author === "person") return personName;
  if (message.author === "bot") return "Phoenix Support bot";
  if (message.byStandIn) return role === "stand_in" ? "You" : "The stand-in";
  return role === "owner" ? "You" : "The HR Manager";
}

/**
 * One message as the desk draws it. The All chats tab draws a person's whole chat with the same row; it is
 * the owner's alone, so it names no role and a stand-in's reply reads "The stand-in" there.
 */
export function SupportMessageRow({ message, personName, role = "owner" }: { message: SupportMessageView; personName: string; role?: SupportDeskRole }) {
  const mine = message.author !== "person";
  return (
    <li className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "flex min-w-0 max-w-[88%] flex-col gap-1 border px-3 py-2 sm:max-w-[75%]",
          message.author === "person" ? "border-phx-line bg-phx-surface-2" : message.author === "owner" ? "border-phx-line border-l-[3px] border-l-phx-accent bg-white" : "border-phx-line bg-white",
        )}
      >
        <span className="break-words text-[11px] font-black uppercase tracking-[0.1em] text-phx-ink-faint" dir="auto">
          {authorLabel(message, personName, role)}
          {message.kind === "voice" ? " · voice note" : message.kind === "photo" ? " · photo" : message.kind === "tap" ? " · pressed a button" : ""}
        </span>
        {message.fileUrl && message.kind === "voice" ? (
          // preload="none": the note is fetched from Telegram only when the owner presses play.
          // The three rounded-none classes are the square edge: the browser draws the player as a pill from its
          // own shadow tree, the admin shell has no rule to square it (globals.css RULE 1b is the portal's), and
          // the element's own computed radius reads 0px while the pill is on screen.
          <audio className="w-full max-w-full rounded-none [&::-webkit-media-controls-enclosure]:rounded-none [&::-webkit-media-controls-panel]:rounded-none" controls preload="none" src={message.fileUrl} />
        ) : null}
        {message.body ? (
          <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-phx-ink" dir="auto">
            {message.body}
          </p>
        ) : null}
        {message.pictureText ? (
          // What the bot read in the picture. It is for the owner alone: the bot never says it back to the person.
          <div className="min-w-0 border-l-[3px] border-phx-line pl-2">
            <span className="block text-[11px] font-bold uppercase tracking-wide text-phx-ink-faint">What the bot read in the picture</span>
            <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-phx-ink" dir="auto">
              {message.pictureText}
            </p>
          </div>
        ) : null}
        {message.fileUrl ? (
          <ActionLink className="self-start" href={message.fileUrl} rel="noreferrer" target="_blank" tone="ghost">
            {message.kind === "voice" ? "Open the voice note" : "Open the photo"}
          </ActionLink>
        ) : null}
        {message.sendError ? <span className="break-words text-[11px] font-bold text-phx-danger">Not delivered. {message.sendError}</span> : null}
        {/* Telegram did not take it at first, and a later try reached the person: said, so the time above is not read as when they got it. */}
        {message.lateAtText ? <span className="break-words text-[11px] font-bold text-phx-ink-faint">Delivered late, at {message.lateAtText}.</span> : null}
        <span className="text-[11px] tabular-nums text-phx-ink-faint">{message.createdAtText ?? ""}</span>
      </div>
    </li>
  );
}

function SupportThread({
  claudeReady,
  onBack,
  onClosed,
  onSent,
  role,
  thread,
}: {
  claudeReady: boolean;
  onBack: () => void;
  onClosed: () => void;
  onSent: () => void;
  role: SupportDeskRole;
  thread: SupportThreadView;
}) {
  const { messages, ticket } = thread;
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<"reply" | "close" | "take" | "keep" | "claude" | null>(null);
  const [claudeUrl, setClaudeUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const foot = useRef<HTMLLIElement | null>(null);
  const count = messages.length;

  // The newest message is what he came for: the thread opens at its foot and follows a new message down.
  useEffect(() => {
    foot.current?.scrollIntoView({ block: "end" });
  }, [count]);

  async function send() {
    if (!reply.trim() || busy) return;
    setBusy("reply");
    setProblem(null);
    try {
      const data = await postJson(`${SUPPORT_ADMIN_API}/reply`, { text: reply, ticket: ticket.id });
      if (data.delivered === false) {
        const why = typeof data.error === "string" && data.error ? data.error : null;
        setProblem(["This reply was not delivered.", why, "It is kept on the ticket, marked not delivered."].filter(Boolean).join(" "));
      } else {
        setReply("");
        // It reached the person but could not be kept on the ticket: said in words, so it is not sent twice.
        if (data.unrecorded === true) setProblem("This reply reached the person, but Phoenix could not keep it on the ticket. Do not send it again.");
      }
      onSent();
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "The reply was not sent.");
    } finally {
      setBusy(null);
    }
  }

  // "I'll handle it": the person is told somebody has seen it, and the digests stop repeating it.
  async function take() {
    if (busy) return;
    setBusy("take");
    setProblem(null);
    setSaid(null);
    try {
      const data = await postJson(`${SUPPORT_ADMIN_API}/take`, { ticket: ticket.id });
      if (data.delivered === false) {
        const why = typeof data.error === "string" && data.error ? data.error : null;
        setProblem(["The ticket is marked as yours, but the note to the person was not delivered.", why].filter(Boolean).join(" "));
      }
      onSent();
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "The ticket was not marked as yours.");
    } finally {
      setBusy(null);
    }
  }

  // Keeps the last reply of the Super Admin's own that reached the person, for the bot to give again.
  async function keep() {
    if (busy) return;
    setBusy("keep");
    setProblem(null);
    setSaid(null);
    try {
      const data = await postJson(`${SUPPORT_ADMIN_API}/answers`, { action: "keep", ticket: ticket.id });
      // No typed question on the ticket to file it under: kept switched off until he writes one.
      if (data.pending === true) setSaid("Saved, but switched off: this ticket has no typed question to file it under. Write the question on the Saved answers tab, then switch it on.");
      else setSaid(data.already === true ? "This answer was already saved." : "Saved. The bot can give this answer the next time somebody asks the same thing. You can change or switch it off on the Saved answers tab.");
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "The answer was not saved.");
    } finally {
      setBusy(null);
    }
  }

  // "Ask Claude to look into it": one Claude session for this ticket; a second press gives the first one's link.
  async function askClaude() {
    if (busy) return;
    setBusy("claude");
    setProblem(null);
    setSaid(null);
    try {
      const data = await postJson(`${SUPPORT_ADMIN_API}/fixes`, { claude: { id: ticket.id, source: "ticket" } });
      const url = typeof data.url === "string" ? data.url : null;
      setClaudeUrl(url);
      const message = typeof data.message === "string" ? data.message : null;
      if (url) setSaid(message);
      else setProblem(message ?? "Claude was not started.");
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "Claude was not started.");
    } finally {
      setBusy(null);
    }
  }

  async function close(solved: boolean) {
    if (busy) return;
    setBusy("close");
    setProblem(null);
    try {
      // A closing message Telegram refused is kept on the closed ticket, marked not delivered.
      await postJson(`${SUPPORT_ADMIN_API}/close`, { solved, ticket: ticket.id });
      onClosed();
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "The ticket was not closed.");
      setBusy(null);
    }
  }

  const tooLong = reply.trim().length > SUPPORT_OWNER_REPLY_MAX;
  // Offered while the box is empty or still holds something else: once it is in the box it is the reply.
  const suggestion = ticket.status === "handed_over" && ticket.draft && ticket.draft.trim() !== reply.trim() ? ticket.draft : null;
  const ownReplyReached = role === "owner" && messages.some((message) => message.author === "owner" && !message.byStandIn && !message.sendError);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-col gap-1.5 border-b border-phx-line px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <Action className="lg:hidden" onClick={onBack} tone="ghost">
            <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
            Tickets
          </Action>
          <h2 className="min-w-0 flex-1 break-words text-[15px] font-black text-phx-ink" dir="auto">
            {ticket.personName}
          </h2>
          <span className="shrink-0 text-[12px] font-black tabular-nums text-phx-ink-2">{ticket.ticket}</span>
        </div>
        <p className="break-words text-[12px] leading-snug text-phx-ink-soft">
          {supportTicketStateLine(ticket)}
          {ticket.customerName ? (
            <>
              {" "}
              Customer: <span dir="auto">{ticket.customerName}</span>.
            </>
          ) : null}{" "}
          Writes in {ticket.language === "ar" ? "Arabic" : "English"}.
        </p>
        {ticket.reason ? <SupportNotice tone={ticket.status === "handed_over" ? "warn" : "quiet"}>{ticket.reason}</SupportNotice> : null}
        {ticket.summary ? (
          <p className="whitespace-pre-wrap break-words text-[12px] leading-snug text-phx-ink-2" dir="auto">
            {ticket.summary}
          </p>
        ) : null}
      </header>

      <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden bg-phx-paper p-3 sm:p-4">
        {messages.length === 0 ? (
          <li>
            <SupportEmpty body="Nothing has been said on this ticket yet." compact title="No messages" />
          </li>
        ) : null}
        {messages.map((message) => (
          <SupportMessageRow key={message.id} message={message} personName={ticket.personName} role={role} />
        ))}
        <li aria-hidden ref={foot} />
      </ul>

      {/* The suggested reply can make this taller than a phone has room for: it scrolls by itself and always leaves the thread a share. */}
      <footer className="flex max-h-[70%] shrink-0 flex-col gap-2 overflow-y-auto overflow-x-hidden border-t border-phx-line p-3 sm:p-4">
        {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
        {said ? <SupportNotice tone="good">{said}</SupportNotice> : null}
        {claudeUrl ? (
          <ActionLink className="self-start" href={claudeUrl} rel="noreferrer" target="_blank" tone="quiet">
            Open the Claude session
          </ActionLink>
        ) : null}
        {ticket.status === "handed_over" ? (
          <>
            {ticket.handlingBy ? (
              <SupportNotice>
                <span dir="auto">{ticket.handlingBy}</span> is handling this ticket{ticket.handlingAtText ? `, since ${ticket.handlingAtText}` : ""}. The person was told. It can still be answered and closed here.
              </SupportNotice>
            ) : null}
            {suggestion ? (
              <div className="flex min-w-0 flex-col gap-1.5 border border-phx-line border-l-[3px] border-l-phx-accent bg-phx-surface-2 px-3 py-2">
                <span className="text-[11px] font-black uppercase tracking-[0.1em] text-phx-ink-faint">Suggested reply. Nothing is sent until you press Send</span>
                <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-phx-ink" dir="auto">
                  {suggestion}
                </p>
                <Action className="self-start" disabled={busy !== null} onClick={() => setReply(suggestion)} tone="quiet">
                  Put it in the reply box
                </Action>
              </div>
            ) : null}
            <label className="flex flex-col">
              <span className={phxLabelClassName}>
                {role === "stand_in" ? "Your reply — it reaches the person on Telegram under your own name, on behalf of the HR Manager" : "Your reply — it reaches the person on Telegram under your name"}
              </span>
              <textarea
                className={phxTextareaClassName}
                dir="auto"
                disabled={busy !== null}
                onChange={(event) => setReply(event.target.value)}
                placeholder="Write your answer"
                rows={3}
                value={reply}
              />
            </label>
            {tooLong ? (
              <SupportNotice tone="warn">
                This reply is {reply.trim().length} characters; one message holds {SUPPORT_OWNER_REPLY_MAX}. Send it in two parts.
              </SupportNotice>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Action disabled={busy !== null || !reply.trim() || tooLong} onClick={() => void send()} size="md" tone="primary">
                {busy === "reply" ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
                Send reply
              </Action>
              {ticket.handlingBy ? null : (
                <Action disabled={busy !== null} onClick={() => void take()} size="md" tone="quiet">
                  {busy === "take" ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
                  I&apos;ll handle it
                </Action>
              )}
              <Action disabled={busy !== null} onClick={() => void close(true)} size="md" tone="quiet">
                Close as solved
              </Action>
              <Action disabled={busy !== null} onClick={() => void close(false)} size="md" tone="ghost">
                Close as not solved
              </Action>
              {ownReplyReached ? (
                <Action disabled={busy !== null} onClick={() => void keep()} size="md" tone="ghost">
                  {busy === "keep" ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
                  Save my last reply for next time
                </Action>
              ) : null}
              {claudeReady ? (
                <Action disabled={busy !== null} onClick={() => void askClaude()} size="md" tone="ghost">
                  {busy === "claude" ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
                  Ask Claude to look into it
                </Action>
              ) : null}
            </div>
          </>
        ) : null}
        {ticket.status === "open" ? (
          <>
            <SupportNotice>The bot is still helping with this ticket. It reaches you if the bot cannot solve it or the person asks for you.</SupportNotice>
            <div className="flex flex-wrap items-center gap-2">
              <Action disabled={busy !== null} onClick={() => void close(true)} size="md" tone="quiet">
                Close as solved
              </Action>
              <Action disabled={busy !== null} onClick={() => void close(false)} size="md" tone="ghost">
                Close as not solved
              </Action>
            </div>
          </>
        ) : null}
        {ticket.status === "closed" ? <SupportNotice>This ticket is closed. When the person writes to the bot again, a new ticket opens.</SupportNotice> : null}
      </footer>
    </div>
  );
}
