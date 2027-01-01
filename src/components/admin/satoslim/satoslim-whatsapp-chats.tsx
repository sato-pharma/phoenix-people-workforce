import Link from "next/link";
import { Fragment } from "react";
import { ArrowLeft, MessageCircle } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimChatAnswered } from "@/components/admin/satoslim/satoslim-chat-answered";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { SatoslimPharmacistsPanel } from "@/components/admin/satoslim/satoslim-pharmacists-panel";
import { FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxCheckInputClassName, phxFieldClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { logError } from "@/lib/observability/log";
import { readSatoslimChatsBoard, type SatoslimChatListRow, type SatoslimChatsBoard, type SatoslimChatThread } from "@/lib/satoslim-orders/whatsapp/chats";
import { SATOSLIM_CHAT_STATES, satoslimChatsHref, type SatoslimChatBubble, type SatoslimChatFilter } from "@/lib/satoslim-orders/whatsapp/chats-shape";
import { formatEgp } from "@/lib/satoslim-orders/whatsapp/rules";
import { cn } from "@/lib/utils";

/**
 * THE SATOSLIM WHATSAPP CHATS PAGE (owner, 8 Dec 2026: "a page for OF-0001 with all the WhatsApp conversations so he
 * can review"). Server-drawn: every chat, newest first, and the one chosen beside the list — both sides, the buttons
 * each message offered and the words each buyer tapped. No reply box, no buyer's phone number. Its one action is "Answered"
 * (satoslim-chat-answered.tsx): the team replies from its own phone, which Phoenix cannot see, so a person says it here.
 *
 * Shared by /admin/satoslim/chats (Super Admin) and /employee-portals/satoslim/chats (OF-0001). The CALLER checks
 * canViewSatoslimChats first; nothing here is a boundary.
 */

const STATE_TONE: Record<string, string> = {
  Cancelled: "text-rose-700",
  "Change requested": "text-amber-800",
  Confirmed: "text-emerald-700",
  "No reply": "text-slate-500",
  "Replied, no decision": "text-blue-700",
};

const stateTone = (state: string): string => STATE_TONE[state] ?? (state.startsWith("Not sent") ? "text-rose-700" : "text-slate-600");
const boxes = (count: number | null): string => (count === null ? "" : count === 1 ? "1 box" : `${count} boxes`);
const orderLine = (chat: SatoslimChatListRow): Array<string | null> => [chat.orderNumber !== null ? `Order ${chat.orderNumber}` : "Order not in Phoenix yet", chat.firstName];
const orderFacts = (chat: SatoslimChatListRow): string[] =>
  [chat.governorate, boxes(chat.boxes), chat.totalEgp !== null ? `${formatEgp(chat.totalEgp)} EGP` : null].filter((part): part is string => Boolean(part));

/**
 * 🔴 EACH PART IS ISOLATED (<bdi>): an Arabic name or governorate beside "1 box" otherwise swaps places with the number
 * on an English line ("1 الشرقية box", seen on production 8 Dec 2026).
 */
function Joined({ parts }: { parts: Array<string | null | undefined> }) {
  const kept = parts.filter((part): part is string => Boolean(part));
  return (
    <>
      {kept.map((part, index) => (
        <Fragment key={`${index}:${part}`}>
          {index > 0 ? " · " : ""}
          <bdi>{part}</bdi>
        </Fragment>
      ))}
    </>
  );
}

/**
 * 🔴 EVERY LINE OF A MESSAGE FINDS ITS OWN DIRECTION (unicode-bidi: plaintext): a message with an Arabic line and an
 * English line otherwise sets the English one right to left, its question mark at the wrong end.
 */
const OWN_DIRECTION_PER_LINE = "[unicode-bidi:plaintext]";

const STATUS_WORDS: Record<string, string> = { delivered: "Delivered", failed: "Not delivered", read: "Read", sent: "Sent" };

export async function SatoslimWhatsAppChats({ basePath, chatId, filter }: { basePath: string; chatId: string | null; filter: SatoslimChatFilter }) {
  let board: SatoslimChatsBoard | null = null;
  try {
    board = await readSatoslimChatsBoard(filter, chatId);
  } catch (error) {
    logError("The Satoslim WhatsApp chats page could not read the chats", { error, labels: { event: "satoslim_chats_page_read_failed" } });
  }

  return (
    <div className="space-y-5">
      {board?.waitingForEasyOrdersKey ? (
        <AdminCallout tone="warning">
          <span>
            Easy Orders has not let Phoenix write yet: the key Phoenix uses may only read orders. Until the update permission is ticked on that key, what the
            buyers said waits here and reaches Easy Orders by itself once it is.
          </span>
        </AdminCallout>
      ) : null}

      <SatoslimPharmacistsPanel work="invoices" />

      <ChatFilters basePath={basePath} filter={filter} />

      {board === null ? (
        <AdminCallout tone="danger">
          <span>The chats could not be read just now. Refresh the page to try again.</span>
        </AdminCallout>
      ) : (
        <>
          {board.unanswered.length > 0 ? <Unanswered board={board} /> : null}
          <ChatsBoard basePath={basePath} board={board} chatId={chatId} filter={filter} />
        </>
      )}
    </div>
  );
}

function ChatFilters({ basePath, filter }: { basePath: string; filter: SatoslimChatFilter }) {
  const filtered = Boolean(filter.from || filter.to || filter.state || filter.needsPerson || filter.offerPicked);
  return (
    <form action={basePath} className="grid grid-cols-1 items-end gap-3 border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]" method="get">
      <FormField htmlFor="satoslim-chats-from" label="Began on or after">
        <input className={phxFieldClassName} defaultValue={filter.from ?? ""} id="satoslim-chats-from" name="from" type="date" />
      </FormField>
      <FormField htmlFor="satoslim-chats-to" label="Began on or before">
        <input className={phxFieldClassName} defaultValue={filter.to ?? ""} id="satoslim-chats-to" name="to" type="date" />
      </FormField>
      <FormField htmlFor="satoslim-chats-state" label="WhatsApp status">
        <select className={phxSelectClassName} defaultValue={filter.state ?? ""} id="satoslim-chats-state" name="state">
          <option value="">Every status</option>
          {SATOSLIM_CHAT_STATES.map((state) => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </select>
      </FormField>
      <div className="flex flex-wrap items-center gap-2">
        <button className={phxButtonPrimaryClassName} type="submit">
          Show
        </button>
        {filtered ? (
          <Link className={phxButtonGhostClassName} href={basePath}>
            Clear
          </Link>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 sm:col-span-2 lg:col-span-4">
        <label className="flex items-center gap-2 text-sm text-slate-700" htmlFor="satoslim-chats-needs">
          <input className={phxCheckInputClassName} defaultChecked={filter.needsPerson} id="satoslim-chats-needs" name="needs" type="checkbox" value="1" />
          Needs a person from the team
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700" htmlFor="satoslim-chats-offer">
          <input className={phxCheckInputClassName} defaultChecked={filter.offerPicked} id="satoslim-chats-offer" name="offer" type="checkbox" value="1" />
          Picked an offer
        </label>
      </div>
    </form>
  );
}

function Unanswered({ board }: { board: SatoslimChatsBoard }) {
  return (
    <SatoslimPanel
      description="What buyers asked that the bot passed to the team, newest first. Phoenix cannot see a reply sent from the team's own phone: press Answered once you have replied, and the question leaves this list."
      title="Questions the bot could not answer"
    >
      <ul className="divide-y divide-slate-100">
        {board.unanswered.map((item, index) => (
          <li className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5" key={`${item.chatId ?? item.orderNumber ?? "none"}:${index}`}>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className={cn("whitespace-pre-wrap break-words text-sm text-slate-900", OWN_DIRECTION_PER_LINE)} dir="auto">
                {item.text}
              </span>
              <span className="text-xs text-slate-500">{item.orderNumber !== null ? `Order ${item.orderNumber}` : "Order not in Phoenix yet"}</span>
            </div>
            {item.chatId && item.at ? <SatoslimChatAnswered chatId={item.chatId} through={item.at} /> : null}
          </li>
        ))}
      </ul>
    </SatoslimPanel>
  );
}

function ChatsBoard({ basePath, board, chatId, filter }: { basePath: string; board: SatoslimChatsBoard; chatId: string | null; filter: SatoslimChatFilter }) {
  const open = Boolean(chatId);
  return (
    <div className="grid grid-cols-1 border border-slate-200 bg-white lg:h-[75vh] lg:min-h-[32rem] lg:grid-cols-[minmax(17rem,24rem)_minmax(0,1fr)]">
      <aside className={cn("min-h-0 flex-col border-slate-200 lg:flex lg:border-r", open ? "hidden" : "flex")}>
        <p className="shrink-0 break-words border-b border-slate-200 px-3 py-3 text-[11px] font-black uppercase leading-tight tracking-[0.14em] text-slate-600">
          WhatsApp chats <span className="tabular-nums">· {board.matching}</span>
        </p>
        {board.matching > board.chats.length ? (
          <p className="shrink-0 break-words border-b border-slate-200 px-3 py-2 text-xs text-slate-500">
            The newest {board.chats.length} are listed. Choose the days above to reach older chats.
          </p>
        ) : null}
        <ul className="min-h-0 flex-1 overflow-x-hidden lg:overflow-y-auto">
          {board.chats.length === 0 ? <li className="px-3 py-6 text-sm text-slate-500">No chat matches these filters.</li> : null}
          {board.chats.map((chat) => {
            const active = chat.id === chatId;
            return (
              <li className="border-b border-slate-200" key={chat.id}>
                <Link
                  aria-current={active ? "true" : undefined}
                  className={cn("flex w-full flex-col gap-1 border-l-[3px] px-3 py-2.5 text-left", active ? "border-l-orange-600 bg-slate-50" : "border-l-transparent hover:bg-slate-50")}
                  href={satoslimChatsHref(basePath, filter, chat.id)}
                >
                  <span className="flex w-full items-baseline gap-2">
                    <span className="min-w-0 flex-1 break-words text-[13px] font-bold leading-snug text-slate-900" dir="auto">
                      <Joined parts={orderLine(chat)} />
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-slate-500">{chat.lastAtText}</span>
                  </span>
                  {orderFacts(chat).length > 0 ? (
                    <span className="break-words text-xs text-slate-500">
                      <Joined parts={orderFacts(chat)} />
                    </span>
                  ) : null}
                  <span className={cn("break-words text-xs font-bold", stateTone(chat.state))}>
                    {chat.state}
                    {chat.offerPicked ? <span className="font-semibold text-slate-700"> · Offer: {chat.offerPicked}</span> : null}
                  </span>
                  {chat.needsPerson ? <span className="break-words text-xs font-bold text-orange-700">Needs a person from the team</span> : null}
                  {chat.sentToEasyOrders ? <span className="break-words text-xs text-slate-500">Easy Orders: {chat.sentToEasyOrders}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </aside>

      <section className={cn("min-h-0 flex-col", open ? "flex" : "hidden lg:flex")}>
        {board.thread ? (
          <ChatThread backHref={satoslimChatsHref(basePath, filter)} thread={board.thread} />
        ) : open ? (
          <div className="flex flex-1 flex-col items-start gap-3 p-4">
            <p className="text-sm text-slate-600">This chat could not be found.</p>
            <Link className={phxButtonGhostClassName} href={satoslimChatsHref(basePath, filter)}>
              <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
              All chats
            </Link>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <MessageCircle aria-hidden className="h-5 w-5 text-slate-400" />
            <p className="text-sm font-bold text-slate-700">Pick a chat</p>
            <p className="max-w-sm text-sm text-slate-500">Choose an order on the left to read everything the buyer and the bot wrote, oldest first.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function ChatThread({ backHref, thread }: { backHref: string; thread: SatoslimChatThread }) {
  const { chat } = thread;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-col gap-1.5 border-b border-slate-200 px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link className={cn(phxButtonGhostClassName, "lg:hidden")} href={backHref}>
            <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
            All chats
          </Link>
          <h2 className="min-w-0 flex-1 break-words text-[15px] font-black text-slate-900" dir="auto">
            <Joined parts={orderLine(chat)} />
          </h2>
          <span className={cn("shrink-0 text-xs font-black", stateTone(chat.state))}>{chat.state}</span>
        </div>
        <p className="break-words text-xs leading-snug text-slate-500">
          <Joined parts={[...orderFacts(chat), thread.startedAtText ? `Began ${thread.startedAtText}` : null]} />
        </p>
        {chat.offerPicked || chat.sentToEasyOrders ? (
          <p className="break-words text-xs leading-snug text-slate-700">
            {chat.offerPicked ? `Offer picked: ${chat.offerPicked}. ` : ""}
            {chat.sentToEasyOrders ? `Easy Orders: ${chat.sentToEasyOrders}.` : ""}
          </p>
        ) : null}
        {thread.changeRequest ? (
          <p className="whitespace-pre-wrap break-words border-l-[3px] border-amber-500 pl-2 text-xs leading-snug text-slate-800" dir="auto">
            <span className="font-bold">Asked to change: </span>
            <bdi>{thread.changeRequest}</bdi>
          </p>
        ) : null}
        {thread.addressCorrected ? (
          <p className="break-words border-l-[3px] border-amber-500 pl-2 text-xs leading-snug text-slate-800">
            <span className="font-bold">New address sent on the form.</span> It goes to the order&rsquo;s private note on Easy Orders and to the orders export.
          </p>
        ) : null}
        {thread.needsHuman.length > 0 ? (
          <div className="border-l-[3px] border-orange-600 pl-2 text-xs leading-snug text-slate-800">
            <span className="font-bold">Waiting for a person from the team:</span>
            <ul className="mt-0.5 space-y-0.5">
              {thread.needsHuman.map((text, index) => (
                <li className={cn("whitespace-pre-wrap break-words", OWN_DIRECTION_PER_LINE)} dir="auto" key={index}>
                  {text}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {chat.needsPerson ? <SatoslimChatAnswered chatId={chat.id} through={thread.answeredThrough} /> : null}
        {thread.answered ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs leading-snug text-slate-700">
            <span>
              Answered by {thread.answered.by ? <bdi>{thread.answered.by}</bdi> : "the team"}, {thread.answered.atText}
            </span>
            <SatoslimChatAnswered chatId={chat.id} through={null} />
          </div>
        ) : null}
      </header>

      <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-x-hidden bg-slate-50 p-3 sm:p-4 lg:overflow-y-auto">
        {thread.bubbles.length === 0 ? <li className="text-sm text-slate-500">No message of this chat is in Phoenix&rsquo;s WhatsApp inbox.</li> : null}
        {thread.bubbles.map((bubble) => (
          <Bubble bubble={bubble} key={bubble.id} />
        ))}
      </ul>

      <footer className="shrink-0 border-t border-slate-200 px-3 py-2.5 text-xs text-slate-500 sm:px-4">
        Nothing here sends a message. Times are Cairo time.
      </footer>
    </div>
  );
}

function Bubble({ bubble }: { bubble: SatoslimChatBubble }) {
  const buyer = bubble.side === "buyer";
  const who = buyer ? "Buyer" : bubble.side === "team" ? "The team" : "The bot";
  const kind = bubble.kind === "tap" ? " · pressed a button" : bubble.kind === "voice" ? " · voice note" : bubble.kind === "template" ? " · first message" : "";
  return (
    <li className={cn("flex", buyer ? "justify-start" : "justify-end")}>
      <div
        className={cn(
          "flex min-w-0 max-w-[88%] flex-col gap-1 border px-3 py-2 sm:max-w-[75%]",
          buyer ? "border-slate-200 bg-white" : bubble.side === "team" ? "border-slate-200 border-l-[3px] border-l-orange-600 bg-white" : "border-emerald-200 bg-emerald-50/60",
        )}
      >
        <span className="break-words text-[11px] font-black uppercase tracking-[0.1em] text-slate-500">
          {who}
          {kind}
        </span>
        <p className={cn("whitespace-pre-wrap break-words text-[13px] leading-relaxed", OWN_DIRECTION_PER_LINE, bubble.kind === "media" ? "italic text-slate-500" : "text-slate-900")} dir="auto">
          {bubble.text}
        </p>
        {bubble.choices.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5 pt-0.5">
            {bubble.choices.map((choice, index) => (
              <li className="border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-700" dir="auto" key={`${choice}:${index}`}>
                {choice}
              </li>
            ))}
          </ul>
        ) : null}
        <span className="text-[11px] tabular-nums text-slate-500">
          {bubble.atText}
          {bubble.status && STATUS_WORDS[bubble.status] ? ` · ${STATUS_WORDS[bubble.status]}` : ""}
        </span>
      </div>
    </li>
  );
}
