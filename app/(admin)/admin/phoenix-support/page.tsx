import { redirect } from "next/navigation";

import { SupportBotScreen, type SupportScreenTab } from "@/components/support-bot/support-bot-screen";
import { resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { logError } from "@/lib/observability/log";
import { loadSupportDeskBoard, type SupportDeskBoard } from "@/lib/support-bot/admin";
import { supportClaudeConfigured } from "@/lib/support-bot/fix-session";
import { loadSupportGuidesView } from "@/lib/support-bot/owner-admin";
import { loadSupportOwnerDesk } from "@/lib/support-bot/owner-store";
import { canManageSupportBot, supportDeskRole } from "@/lib/support-bot/rules";
import { supportBotToken } from "@/lib/support-bot/telegram-api";

export const dynamic = "force-dynamic";

// Phoenix Support — the tickets the Telegram support bot handed to the HR Manager, the pages and answers
// the bot may send, its wording, the desk's hours and its connection (docs/phoenix-support.md).
//
// Owner, 5 Dec 2026: what the bot cannot solve "loop it to me" — so this screen is the Super Admin's alone,
// and the bot tells every employee that only the HR Manager can open their chat. One exception, his own of
// 6 Dec 2026: while his away switch is on, the ONE stand-in he named opens the Chats tab ("EVERYTHING" with
// employees' chats) and nothing else. The gate is a role and a named person, not a permission — no grant in
// the matrix is that narrow — and every route under /api/admin/support-bot repeats it (`supportDeskForbidden`
// for the desk, `supportChatDesk` for the chats). This redirect is not the boundary.
// Phase 4: a correction request's alert opens the Fixes tab (`?tab=fixes`). Only the tabs below can be asked
// for, and the screen gives the stand-in none of them.
const ASKABLE_TABS: readonly SupportScreenTab[] = ["fixes", "report", "guides"];

export default async function PhoenixSupportPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; ticket?: string | string[] }> }) {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) === "employee-portal") redirect("/employee-portals");
  // The Super Admin costs no read. Anybody else is asked against the away switch as it stands this second.
  const role = canManageSupportBot(access) ? "owner" : supportDeskRole(access, await loadSupportOwnerDesk({ fresh: true }));
  if (!role) redirect("/admin");

  // An alert on the bell or Telegram opens the screen on its own ticket: /admin/phoenix-support?ticket=<id>.
  const params = await searchParams;
  const asked = params.ticket;
  const ticketId = typeof asked === "string" ? asked : null;
  const askedTab = typeof params.tab === "string" ? ASKABLE_TABS.find((tab) => tab === params.tab) ?? null : null;

  let board: SupportDeskBoard;
  try {
    board = await loadSupportDeskBoard({ status: "handed_over", ticketId });
  } catch (error) {
    // An error state, never an empty list: "nobody has written" and "the tickets could not be read" must not look alike.
    logError("Phoenix Support page could not list tickets", { error, labels: { event: "support_bot_page_list_failed" } });
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-[20px] font-black text-phx-ink">Phoenix Support</h1>
        <div className="border border-phx-warn-line bg-phx-warn-bg px-4 py-3" role="alert">
          <p className="text-[13px] font-bold text-phx-ink">Phoenix Support is not available</p>
          <p className="mt-1 break-words text-[13px] leading-5 text-phx-ink-2">The tickets could not be read just now. Refresh the page to try again.</p>
        </div>
      </div>
    );
  }

  // How many guide pages wait to be read, for the tab's count. A failed read shows no count, never a wrong one.
  const guidesWaiting =
    role === "owner"
      ? await loadSupportGuidesView()
          .then((view) => view.counts.waiting + view.counts.changed)
          .catch(() => 0)
      : 0;

  return (
    <SupportBotScreen
      claudeReady={role === "owner" && supportClaudeConfigured()}
      guidesWaiting={guidesWaiting}
      initialBoard={board}
      initialTab={role === "owner" ? askedTab : null}
      keySet={Boolean(supportBotToken())}
      role={role}
    />
  );
}
