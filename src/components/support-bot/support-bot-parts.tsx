"use client";

// Phoenix Support — the small flat pieces the four tabs draw with.
//
// The look is the house's flat one, the same as the Approvals WhatsApp screen beside it: hairlines, square
// corners, no shadows or gradients, nothing that scrolls sideways, and text that wraps instead of being cut.

import type { SupportTicketView } from "@/lib/support-bot/admin";
import { cn } from "@/lib/utils";

/** Where a ticket stands, in one sentence. One wording, so the Chats tab and All chats can never say two things about one ticket. */
export function supportTicketStateLine(ticket: Pick<SupportTicketView, "closedAtText" | "handedOverAtText" | "solved" | "status">): string {
  if (ticket.status === "handed_over") return `With you since ${ticket.handedOverAtText ?? "the bot passed it on"}.`;
  if (ticket.status === "open") return "The bot is still helping with this one.";
  return `Closed ${ticket.closedAtText ?? ""}${ticket.solved === true ? " as solved" : ticket.solved === false ? " as not solved" : ""}.`;
}

/** A flat section on the page: a hairline box, a title line and its body. */
export function SupportPanel({ aside, children, className, title }: { aside?: React.ReactNode; children: React.ReactNode; className?: string; title?: string }) {
  return (
    <section className={cn("border border-phx-line bg-white", className)}>
      {title ? (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-phx-line px-3 py-2 sm:px-4">
          <h2 className="min-w-0 break-words text-[11px] font-black uppercase tracking-[0.14em] text-phx-ink-2">{title}</h2>
          {aside}
        </header>
      ) : null}
      <div className="p-3 sm:p-4">{children}</div>
    </section>
  );
}

export function SupportNotice({ children, tone = "quiet" }: { children: React.ReactNode; tone?: "quiet" | "warn" | "good" }) {
  return (
    <p
      className={cn(
        "break-words border-l-[3px] px-3 py-2 text-[12px] leading-snug",
        tone === "warn" ? "border-l-phx-warn bg-phx-warn-bg text-phx-ink" : tone === "good" ? "border-l-phx-ok bg-phx-ok-bg text-phx-ink" : "border-l-phx-line-strong bg-phx-surface-2 text-phx-ink-2",
      )}
      role={tone === "warn" ? "alert" : undefined}
    >
      {children}
    </p>
  );
}

/** "Nothing here" — said in words, flat, so an empty list never looks like a list that failed to load. */
export function SupportEmpty({ body, compact = false, title }: { body: string; compact?: boolean; title: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-1 text-center", compact ? "px-4 py-8" : "flex-1 p-8")}>
      <p className="text-[14px] font-black text-phx-ink">{title}</p>
      <p className="max-w-sm break-words text-[12px] leading-5 text-phx-ink-soft">{body}</p>
    </div>
  );
}

/** A yes / no fact with its sentence, for the Connection tab. */
export function SupportFact({ good, label, says }: { good: boolean; label: string; says: string }) {
  return (
    <div className="flex flex-col gap-1 border border-phx-line bg-white px-3 py-2">
      <span className="text-[10px] font-black uppercase leading-tight tracking-[0.14em] text-phx-ink-faint">{label}</span>
      <span className={cn("text-[13px] font-black leading-none", good ? "text-phx-ok" : "text-phx-warn")}>{good ? "Yes" : "No"}</span>
      <span className="break-words text-[12px] leading-snug text-phx-ink-2">{says}</span>
    </div>
  );
}
