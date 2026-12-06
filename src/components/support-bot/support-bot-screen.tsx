"use client";

// Phoenix Support — the screen for the Telegram support bot.
//
// For the Super Admin, eight tabs: Chats (the tickets the bot handed over, the ones it is still helping
// with, the closed ones), All chats (everybody who ever wrote, one chat a person, every message in it — for
// reading), Guides (the how-to pages the bot sends, each waiting for approval), Saved answers (replies kept
// for the bot to give again), Bot wording (every fixed text the bot sends), Report (a screen that may be
// failing, the week in numbers, what the bot sent on its own, the AI cost and its off-switch), Your desk
// (away and the stand-in, the reminders, the night hours) and Connection (whether the bot is connected, the
// one button that connects it, and who is shown the Get help button). Phase 4 adds Fixes: the corrections
// people asked for on their own mobile number or home address, and the Claude sessions started from a ticket
// or a failing screen.
//
// For the stand-in named on Your desk, while away is on: the Chats tab and nothing else (owner, 6 Dec
// 2026: "EVERYTHING" with employees' chats; the desk itself, All chats included, stays the Super Admin's).
//
// The page and every route behind it check who is asking; hiding a tab is not the gate. Owner, 5 Dec 2026:
// "If he cannot, he loop it to me" — there is no desk in between.
//
// The look is the house's flat one: hairlines, square corners, no shadows or gradients, nothing that
// scrolls sideways.

import { useState } from "react";

import { pageHeaderKickerClassName, pageHeaderTitleClassName } from "@/components/admin/admin-design-tokens";
import type { SupportDeskBoard } from "@/lib/support-bot/admin";
import type { SupportDeskRole } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportBotAnswers } from "./support-bot-answers";
import { SupportBotAllChats } from "./support-bot-all-chats";
import { SupportBotAudience } from "./support-bot-audience";
import { SupportBotChats } from "./support-bot-chats";
import { SupportBotConnection } from "./support-bot-connection";
import { SupportBotDesk } from "./support-bot-desk";
import { SupportBotFixes } from "./support-bot-fixes";
import { SupportBotGuides } from "./support-bot-guides";
import { SupportNotice } from "./support-bot-parts";
import { SupportBotReport } from "./support-bot-report";
import { SupportBotWording } from "./support-bot-wording";

export type SupportScreenTab = "chats" | "all" | "guides" | "answers" | "wording" | "report" | "fixes" | "desk" | "connection";
type Tab = SupportScreenTab;

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "chats", label: "Chats" },
  { id: "all", label: "All chats" },
  { id: "guides", label: "Guides" },
  { id: "answers", label: "Saved answers" },
  { id: "wording", label: "Bot wording" },
  { id: "report", label: "Report" },
  { id: "fixes", label: "Fixes" },
  { id: "desk", label: "Your desk" },
  { id: "connection", label: "Connection" },
];

export function SupportBotScreen({
  claudeReady = false,
  guidesWaiting = 0,
  initialBoard,
  initialTab = null,
  keySet,
  role = "owner",
}: {
  claudeReady?: boolean;
  guidesWaiting?: number;
  initialBoard: SupportDeskBoard;
  /** The tab an alert's link asked for (`?tab=fixes`). Only the Super Admin's tabs can be asked for, and only by him. */
  initialTab?: SupportScreenTab | null;
  keySet: boolean;
  role?: SupportDeskRole;
}) {
  const owner = role === "owner";
  const [tab, setTab] = useState<Tab>(owner && initialTab ? initialTab : !owner || keySet || initialBoard.thread ? "chats" : "connection");
  const [waiting, setWaiting] = useState(initialBoard.counts.handed_over);
  const [unreadGuides, setUnreadGuides] = useState(guidesWaiting);
  const tabs = owner ? TABS : TABS.filter((item) => item.id === "chats");

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-3 border-b border-phx-line pb-3">
        <div className="min-w-0">
          <span className={pageHeaderKickerClassName}>Support · Telegram</span>
          <h1 className={cn(pageHeaderTitleClassName, "mt-1")}>Phoenix Support</h1>
          <p className="mt-1 break-words text-[12px] text-phx-ink-soft">
            {owner
              ? "Employees write to the Phoenix Support bot on Telegram. The bot helps them step by step; what it cannot solve arrives here, for the Super Admin alone."
              : "You are standing in for the HR Manager, who is away. Employees write to the Phoenix Support bot on Telegram; what the bot cannot solve arrives here. What you send reaches the person under your own name."}
          </p>
        </div>
        <nav aria-label="Phoenix Support" className="flex flex-wrap gap-x-1 gap-y-1">
          {tabs.map((item) => {
            const count = item.id === "chats" ? waiting : item.id === "guides" ? unreadGuides : 0;
            return (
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
                {count > 0 ? <span className="bg-phx-accent px-1.5 py-[3px] text-[11px] font-black leading-none tabular-nums text-white">{count}</span> : null}
              </button>
            );
          })}
        </nav>
      </header>

      {!keySet && tab !== "connection" ? (
        <SupportNotice tone="warn">
          {owner ? "The bot is not set up on this server yet, so no new chats can arrive. Open the Connection tab to see what is missing." : "The bot is not set up on this server yet, so no new chats can arrive."}
        </SupportNotice>
      ) : null}

      {tab === "chats" ? <SupportBotChats claudeReady={claudeReady} initial={initialBoard} onWaitingChange={setWaiting} role={role} /> : null}
      {owner && tab === "all" ? <SupportBotAllChats /> : null}
      {owner && tab === "guides" ? <SupportBotGuides onWaitingChange={setUnreadGuides} /> : null}
      {owner && tab === "answers" ? <SupportBotAnswers /> : null}
      {owner && tab === "wording" ? <SupportBotWording /> : null}
      {owner && tab === "report" ? <SupportBotReport /> : null}
      {owner && tab === "fixes" ? <SupportBotFixes /> : null}
      {owner && tab === "desk" ? <SupportBotDesk /> : null}
      {owner && tab === "connection" ? (
        <div className="flex flex-col gap-4">
          <SupportBotConnection />
          <SupportBotAudience />
        </div>
      ) : null}
    </div>
  );
}
