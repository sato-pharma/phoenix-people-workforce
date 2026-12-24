import Link from "next/link";
import { redirect } from "next/navigation";
import { MessageCircle } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { SatoslimWhatsAppChats } from "@/components/admin/satoslim/satoslim-whatsapp-chats";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canViewSatoslimChats } from "@/lib/satoslim-orders/access";
import { readSatoslimChatFilter } from "@/lib/satoslim-orders/whatsapp/chats-shape";

export const dynamic = "force-dynamic";

/**
 * Satoslim WhatsApp chats — the admin-shell address, for the Super Admin. OF-0001, a portal seat, reads the same
 * page at /employee-portals/satoslim/chats. The gate is canViewSatoslimChats (src/lib/satoslim-orders/access.ts),
 * checked here on the server; the page sends nothing, and its one action marks a question answered.
 */
export default async function SatoslimChatsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await resolveAccessContextFromPage();
  if (access.source === "guest" || !canViewSatoslimChats(access.role, access.hrId)) redirect("/admin/satoslim");
  const params = await searchParams;
  const chat = typeof params.chat === "string" && params.chat.trim() ? params.chat.trim() : null;
  return (
    <div className="space-y-5">
      <AdminPageHero
        eyebrow="Satoslim"
        title="WhatsApp chats"
        description="Every chat the order-confirmation bot had with a Satoslim buyer, both sides, newest first: what the buyer decided, the offer they picked and what reached Easy Orders. Press Answered once the team has replied to a waiting buyer. Open to the Super Admin and the Admin Assistant."
        icon={<MessageCircle className="h-3.5 w-3.5" />}
        actions={
          <Link className="text-sm font-semibold text-blue-700 underline underline-offset-2" href="/admin/satoslim">
            Satoslim online sales
          </Link>
        }
      />
      <SatoslimWhatsAppChats basePath="/admin/satoslim/chats" chatId={chat} filter={readSatoslimChatFilter(params)} />
    </div>
  );
}
