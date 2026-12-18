import { redirect } from "next/navigation";

import { SatoslimWhatsAppChats } from "@/components/admin/satoslim/satoslim-whatsapp-chats";
import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canViewSatoslimChats } from "@/lib/satoslim-orders/access";
import { readSatoslimChatFilter } from "@/lib/satoslim-orders/whatsapp/chats-shape";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Satoslim WhatsApp chats — the portal address, for Ahmed Amin (owner, 8 Dec 2026: "a page for Ahmed Amin with all the
 * WhatsApp conversations so he can review"). The Super Admin reads the same page at /admin/satoslim/chats. The gate is
 * canViewSatoslimChats (src/lib/satoslim-orders/access.ts), checked here on the server; every other seat is sent home.
 */
export default async function SatoslimChatsPortalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await resolveAccessContextFromPage();
  if (access.source === "guest" || !canViewSatoslimChats(access.role, access.hrId)) redirect("/employee-portals");
  const params = await searchParams;
  const chat = typeof params.chat === "string" && params.chat.trim() ? params.chat.trim() : null;
  return (
    <EmployeePortalPageShell
      badge="Sales"
      title="Satoslim WhatsApp chats"
      description="Every chat the order-confirmation bot had with a Satoslim buyer, both sides, newest first: what the buyer decided, the offer they picked and what reached Easy Orders. Press Answered once you have replied to a waiting buyer."
      errorBoundaryTitle="Satoslim WhatsApp chats unavailable"
    >
      <SatoslimWhatsAppChats basePath="/employee-portals/satoslim/chats" chatId={chat} filter={readSatoslimChatFilter(params)} />
    </EmployeePortalPageShell>
  );
}
