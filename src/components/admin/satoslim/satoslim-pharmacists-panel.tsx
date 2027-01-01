import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimChatAnswered } from "@/components/admin/satoslim/satoslim-chat-answered";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { logError } from "@/lib/observability/log";
import { readPharmacistsBoard, type PharmacistsBoard } from "@/lib/satoslim-orders/whatsapp/pharmacists-store";

/**
 * The pharmacists who wait for a person (owner, 1 Jan 2027), on top of the Satoslim chats page: what they wrote, the
 * invoices they sent, and the pharmacy's own number, because whoever answers sends back money. Nothing is drawn while no
 * pharmacist has written. The CALLER has checked canViewSatoslimChats; nothing here is a boundary, and nothing here sends.
 */
export async function SatoslimPharmacistsPanel() {
  let board: PharmacistsBoard | null;
  try {
    board = await readPharmacistsBoard();
  } catch (error) {
    logError("The Satoslim pharmacists could not be read", { error, labels: { event: "satoslim_pharmacists_panel_read_failed" } });
    return (
      <AdminCallout tone="danger">
        <span>The pharmacists waiting for an answer could not be read just now. Refresh the page to try again.</span>
      </AdminCallout>
    );
  }
  if (!board || board.people === 0) return null;
  return (
    <SatoslimPanel
      description={`${board.people} in the campaign, ${board.agreed} said yes to more messages. The pictures of the invoices are in the WhatsApp Inbox, under the same number: answer there, then press Answered here.`}
      title={`Pharmacists waiting for an answer · ${board.waiting.length}`}
    >
      {board.waiting.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-500 sm:px-5">Nobody is waiting.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {board.waiting.map((pharmacist) => (
            <li className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5" key={pharmacist.waId}>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {pharmacist.words.map((words, index) => (
                  <span className="whitespace-pre-wrap break-words text-sm text-slate-900 [unicode-bidi:plaintext]" dir="auto" key={index}>
                    {words}
                  </span>
                ))}
                <span className="text-xs text-slate-500">
                  <bdi className="tabular-nums">{pharmacist.phone}</bdi>
                  {pharmacist.pharmacy ? (
                    <>
                      {" · "}
                      <bdi>{pharmacist.pharmacy}</bdi>
                    </>
                  ) : null}
                  {pharmacist.files > 0 ? ` · ${pharmacist.files === 1 ? "1 picture sent" : `${pharmacist.files} pictures sent`}` : ""}
                  {` · ${pharmacist.atText}`}
                </span>
              </div>
              <SatoslimChatAnswered chatId={pharmacist.waId} through={pharmacist.at} />
            </li>
          ))}
        </ul>
      )}
    </SatoslimPanel>
  );
}
