"use client";

// Phoenix Support — the Super Admin's screen for the Telegram support bot.
//
// Four tabs: Chats (the tickets the bot handed over, the ones it is still helping with, the closed ones),
// All chats (everybody who ever wrote, one chat a person, every message in it — for reading),
// Bot wording (every text the bot sends, his to change) and Connection (whether the bot is connected, the
// one button that connects it, and who is shown the Get help button). The page and every route behind it check the role; hiding a tab is not
// the gate. Owner, 5 Dec 2026: "If he cannot, he loop it to me" — there is no desk in between.
//
// The look is the house's flat one: hairlines, square corners, no shadows or gradients, nothing that
// scrolls sideways.

import { useState } from "react";

import { pageHeaderKickerClassName, pageHeaderTitleClassName } from "@/components/admin/admin-design-tokens";
import type { SupportDeskBoard } from "@/lib/support-bot/admin";
import { cn } from "@/lib/utils";

import { SupportBotAllChats } from "./support-bot-all-chats";
import { SupportBotAudience } from "./support-bot-audience";
import { SupportBotChats } from "./support-bot-chats";
import { SupportBotConnection } from "./support-bot-connection";
import { SupportNotice } from "./support-bot-parts";
import { SupportBotWording } from "./support-bot-wording";

type Tab = "chats" | "all" | "wording" | "connection";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "chats", label: "Chats" },
  { id: "all", label: "All chats" },
  { id: "wording", label: "Bot wording" },
  { id: "connection", label: "Connection" },
];

export function SupportBotScreen({ initialBoard, keySet }: { initialBoard: SupportDeskBoard; keySet: boolean }) {
  const [tab, setTab] = useState<Tab>(keySet || initialBoard.thread ? "chats" : "connection");
  const [waiting, setWaiting] = useState(initialBoard.counts.handed_over);

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-3 border-b border-phx-line pb-3">
        <div className="min-w-0">
          <span className={pageHeaderKickerClassName}>Support · Telegram</span>
          <h1 className={cn(pageHeaderTitleClassName, "mt-1")}>Phoenix Support</h1>
          <p className="mt-1 break-words text-[12px] text-phx-ink-soft">
            Employees write to the Phoenix Support bot on Telegram. The bot helps them step by step; what it cannot solve arrives here, for the Super Admin alone.
          </p>
        </div>
        <nav aria-label="Phoenix Support" className="flex flex-wrap gap-x-1 gap-y-1">
          {TABS.map((item) => (
            <button
              aria-current={tab === item.id ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-bold leading-none",
                tab === item.id ? "border-b-phx-accent text-phx-ink" : "border-b-transparent text-phx-ink-soft hover:text-phx-ink",
              )}
              key={item.id}
              onClick={() => setTab(item.id)}
              type="button"
            >
              {item.label}
              {item.id === "chats" && waiting > 0 ? <span className="bg-phx-accent px-1.5 py-[3px] text-[11px] font-black leading-none tabular-nums text-white">{waiting}</span> : null}
            </button>
          ))}
        </nav>
      </header>

      {!keySet && tab !== "connection" ? <SupportNotice tone="warn">The bot is not set up on this server yet, so no new chats can arrive. Open the Connection tab to see what is missing.</SupportNotice> : null}

      {tab === "chats" ? <SupportBotChats initial={initialBoard} onWaitingChange={setWaiting} /> : null}
      {tab === "all" ? <SupportBotAllChats /> : null}
      {tab === "wording" ? <SupportBotWording /> : null}
      {tab === "connection" ? (
        <div className="flex flex-col gap-4">
          <SupportBotConnection />
          <SupportBotAudience />
        </div>
      ) : null}
    </div>
  );
}
