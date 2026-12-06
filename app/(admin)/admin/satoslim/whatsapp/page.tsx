import Link from "next/link";
import { redirect } from "next/navigation";
import { Ban, CheckCheck, MessageCircle, Power } from "lucide-react";

import { AdminPageHero, AdminStatCard } from "@/components/admin/admin-design-system";
import { SatoslimWhatsAppConversations } from "@/components/admin/satoslim/satoslim-whatsapp-conversations";
import { SatoslimWhatsAppQuestionsEditor } from "@/components/admin/satoslim/satoslim-whatsapp-questions-editor";
import { SatoslimWhatsAppRepliesEditor } from "@/components/admin/satoslim/satoslim-whatsapp-replies-editor";
import { SatoslimWhatsAppSettingsPanel } from "@/components/admin/satoslim/satoslim-whatsapp-settings-panel";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { logError } from "@/lib/observability/log";
import { canManageSatoslimWhatsApp } from "@/lib/satoslim-orders/access";
import { SATOSLIM_AUTO_REPLIES, storedReplyKey } from "@/lib/satoslim-orders/whatsapp/rules";
import {
  listRecentSatoslimConversations,
  loadSatoslimQuestions,
  loadSatoslimReplyOverrides,
  loadSatoslimSettings,
  type SatoslimConversationListing,
} from "@/lib/satoslim-orders/whatsapp/store";

export const dynamic = "force-dynamic";

/**
 * Satoslim WhatsApp confirmations — the owner's control page for the order-confirmation bot (6 Dec 2026: "I want to be
 * in control of what it can reply on a separate page"). Super Admin only: canManageSatoslimWhatsApp is checked here and
 * again by every route under /api/admin/satoslim/whatsapp; this redirect is not the boundary.
 */
export default async function SatoslimWhatsAppPage() {
  const access = await resolveAccessContextFromPage();
  if (access.source === "guest" || !canManageSatoslimWhatsApp(access.role)) redirect("/admin");

  const [settings, questions, overrides] = await Promise.all([loadSatoslimSettings(), loadSatoslimQuestions(), loadSatoslimReplyOverrides()]);
  let rows: SatoslimConversationListing[] = [];
  let rowsError: string | null = null;
  try {
    rows = await listRecentSatoslimConversations(100);
  } catch (error) {
    logError("Satoslim WhatsApp page could not list conversations", { error, labels: { event: "satoslim_whatsapp_page_list_failed" } });
    rowsError = "The chats could not be read just now (or the bot's tables are not installed yet). Refresh to try again.";
  }

  const greeted = rows.filter((row) => row.status === "sent" || row.status === "open" || row.status === "done").length;
  const confirmed = rows.filter((row) => row.buyer_decision === "confirmed").length;
  const changeOrCancel = rows.filter((row) => row.buyer_decision === "change" || row.buyer_decision === "cancel").length;

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <AdminPageHero
        eyebrow="Satoslim"
        title="WhatsApp order confirmations"
        description="Every new online order can get one WhatsApp message confirming the boxes and the total, then a few questions. Every word the buyer reads is set on this page."
        icon={<MessageCircle className="h-3.5 w-3.5" />}
        actions={
          <Link className="text-sm font-semibold text-blue-700 underline underline-offset-2" href="/admin/satoslim">
            Satoslim online sales
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <AdminStatCard description={settings.enabled ? "New buyers are messaged" : "Nobody is messaged"} icon={<Power className="h-5 w-5" />} label="Switch" size="compact" tone={settings.enabled ? "emerald" : "rose"} value={settings.enabled ? "On" : "Off"} />
        <AdminStatCard description="Of the latest 100 chats" icon={<MessageCircle className="h-5 w-5" />} label="Messaged" size="compact" tone="blue" value={String(greeted)} />
        <AdminStatCard description="Pressed Confirm" icon={<CheckCheck className="h-5 w-5" />} label="Confirmed" size="compact" tone="emerald" value={String(confirmed)} />
        <AdminStatCard description="For the agency to act on" icon={<Ban className="h-5 w-5" />} label="Change or cancel" size="compact" tone="orange" value={String(changeOrCancel)} />
      </div>

      <SatoslimWhatsAppSettingsPanel initialSettings={settings} />
      <SatoslimWhatsAppQuestionsEditor initialQuestions={questions} />
      <SatoslimWhatsAppRepliesEditor initialReplies={SATOSLIM_AUTO_REPLIES.map((reply) => ({ ...reply, savedBody: overrides.get(reply.key) ?? null, savedBodyEn: overrides.get(storedReplyKey(reply.key, "en")) ?? null }))} />
      <SatoslimWhatsAppConversations error={rowsError} questions={questions} rows={rows} />
    </div>
  );
}
