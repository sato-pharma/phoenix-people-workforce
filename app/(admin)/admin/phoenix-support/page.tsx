import { redirect } from "next/navigation";

import { SupportBotScreen } from "@/components/support-bot/support-bot-screen";
import { resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { logError } from "@/lib/observability/log";
import { loadSupportDeskBoard, type SupportDeskBoard } from "@/lib/support-bot/admin";
import { canManageSupportBot } from "@/lib/support-bot/rules";
import { supportBotToken } from "@/lib/support-bot/telegram-api";

export const dynamic = "force-dynamic";

// Phoenix Support — the tickets the Telegram support bot handed to the HR Manager, the bot's wording and
// its connection (docs/phoenix-support.md).
//
// Owner, 5 Dec 2026: what the bot cannot solve "loop it to me" — so this screen is the Super Admin's alone,
// and the bot tells every employee that only the HR Manager can open their chat. The gate is a role check,
// not a permission — no grant in the matrix is that narrow — and every route under /api/admin/support-bot
// repeats it (`supportDeskForbidden`). This redirect is not the boundary.
export default async function PhoenixSupportPage({ searchParams }: { searchParams: Promise<{ ticket?: string | string[] }> }) {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) === "employee-portal") redirect("/employee-portals");
  if (!canManageSupportBot(access)) redirect("/admin");

  // An alert on the bell or Telegram opens the screen on its own ticket: /admin/phoenix-support?ticket=<id>.
  const asked = (await searchParams).ticket;
  const ticketId = typeof asked === "string" ? asked : null;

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

  return <SupportBotScreen initialBoard={board} keySet={Boolean(supportBotToken())} />;
}
