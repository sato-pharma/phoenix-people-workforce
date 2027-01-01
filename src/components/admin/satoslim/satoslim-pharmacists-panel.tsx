import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { SatoslimPharmacistDone } from "@/components/admin/satoslim/satoslim-pharmacist-done";
import { logError } from "@/lib/observability/log";
import type { SatoslimPharmacistWork } from "@/lib/satoslim-orders/access";
import { readPharmacistsList, type PharmacistsList } from "@/lib/satoslim-orders/whatsapp/pharmacists-store";

/**
 * The pharmacists of the WhatsApp campaign who wait for a person (owner, 1 Jan 2027): the questions, for A-9, on the Satoslim
 * comments page; the invoices, for OF-0001, on the Satoslim chats page. The pharmacy's own number is drawn, and opens
 * WhatsApp, because the person answers from his own phone. Nothing is drawn while the campaign holds nobody. The CALLER has
 * checked the seat; nothing here is a boundary, and nothing here sends or pays.
 */
const WORDS: Record<SatoslimPharmacistWork, { description: string; empty: string; title: string }> = {
  invoices: {
    description: "Open each picture. Check the distributor's stamp, the invoice number, the date, the boxes and the pharmacy's name, and that the number was not used before. Then press Checked.",
    empty: "No invoice is waiting.",
    title: "Pharmacists' invoices to check",
  },
  questions: {
    description: "Press the number to answer from your own WhatsApp, then press Answered here.",
    empty: "No pharmacist is waiting.",
    title: "Pharmacists waiting for an answer",
  },
};

export async function SatoslimPharmacistsPanel({ work }: { work: SatoslimPharmacistWork }) {
  let list: PharmacistsList | null;
  try {
    list = await readPharmacistsList(work);
  } catch (error) {
    logError("The Satoslim pharmacists could not be read", { error, labels: { event: "satoslim_pharmacists_panel_read_failed", work } });
    return (
      <AdminCallout tone="danger">
        <span>The pharmacists who wait could not be read just now. Refresh the page to try again.</span>
      </AdminCallout>
    );
  }
  if (!list || list.people === 0) return null;
  const words = WORDS[work];
  return (
    <SatoslimPanel description={words.description} title={`${words.title} · ${list.waiting.length}`}>
      {list.waiting.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-500 sm:px-5">{words.empty}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {list.waiting.map((pharmacist) => (
            <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5" key={pharmacist.waId}>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {pharmacist.words.map((said, index) => (
                  <span className="whitespace-pre-wrap break-words text-sm text-slate-900 [unicode-bidi:plaintext]" dir="auto" key={index}>
                    {said}
                  </span>
                ))}
                {pharmacist.pictures.length > 0 ? (
                  <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    {pharmacist.pictures.map((picture, index) =>
                      picture.url ? (
                        <a className="font-semibold text-blue-700 underline underline-offset-2" href={picture.url} key={index} rel="noreferrer" target="_blank">
                          Picture, {picture.atText}
                        </a>
                      ) : (
                        <span className="text-slate-500" key={index}>
                          Picture, {picture.atText}: not ready yet, refresh in a minute
                        </span>
                      ),
                    )}
                  </span>
                ) : work === "invoices" ? (
                  <span className="text-sm text-slate-500">The picture is not in Phoenix yet. Refresh in a minute.</span>
                ) : null}
                <span className="text-xs text-slate-500">
                  <a className="font-semibold text-blue-700 underline underline-offset-2" href={`https://wa.me/${pharmacist.waId}`} rel="noreferrer" target="_blank">
                    <bdi className="tabular-nums">+{pharmacist.waId}</bdi>
                  </a>
                  {pharmacist.pharmacy ? (
                    <>
                      {" · "}
                      <bdi>{pharmacist.pharmacy}</bdi>
                    </>
                  ) : null}
                  {` · ${pharmacist.atText}`}
                </span>
              </div>
              <SatoslimPharmacistDone through={pharmacist.at} waId={pharmacist.waId} work={work} />
            </li>
          ))}
        </ul>
      )}
    </SatoslimPanel>
  );
}
