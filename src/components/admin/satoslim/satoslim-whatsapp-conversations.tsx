import { AdminTableShell } from "@/components/admin/admin-design-system";
import { collectUnanswered, type SatoslimQuestion } from "@/lib/satoslim-orders/whatsapp/rules";
import type { SatoslimConversationListing } from "@/lib/satoslim-orders/whatsapp/store";

/** The latest chats: what each buyer decided and answered. Server-rendered; a table on desktop, cards on a phone. */

const CAIRO_TIME = new Intl.DateTimeFormat("en-GB", { day: "numeric", hour: "2-digit", hourCycle: "h23", minute: "2-digit", month: "short", timeZone: "Africa/Cairo" });

function cairo(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : CAIRO_TIME.format(date);
}

function statusWords(row: SatoslimConversationListing): string {
  switch (row.status) {
    case "claimed":
      return "Sending now";
    case "sent":
      return "Message sent, waiting for the buyer";
    case "open":
      return "Buyer is answering";
    case "done":
      return "Finished";
    case "failed":
      return `Not delivered${row.failure ? `: ${row.failure}` : ""}`;
    case "skipped":
      return `Not sent${row.failure ? `: ${row.failure}` : ""}`;
    default:
      return row.status;
  }
}

const DECISION_WORDS: Record<string, string> = { cancel: "Asked to cancel", change: "Asked to change", confirmed: "Confirmed" };

function answerLines(row: SatoslimConversationListing, questions: SatoslimQuestion[]): string[] {
  const answers = row.answers ?? {};
  const lines: string[] = [];
  for (const question of questions) {
    const value = answers[question.key];
    if (typeof value === "string" && value) lines.push(`${question.prompt.split("\n").filter(Boolean).pop() ?? question.prompt}: ${value}`);
  }
  if (typeof answers.change_request === "string") lines.push(`What to change: ${answers.change_request}`);
  const offer = answers.offer_choice as { boxes?: unknown; price?: unknown } | undefined;
  if (offer && typeof offer.boxes === "number") lines.push(`Picked the offer: ${offer.boxes === 1 ? "1 box" : `${offer.boxes} boxes`} for ${String(offer.price)} EGP`);
  if (Array.isArray(answers.later_messages) && answers.later_messages.length > 0) lines.push(`Wrote later: ${answers.later_messages.join(" · ")}`);
  if (Array.isArray(answers.needs_human) && answers.needs_human.length > 0) lines.unshift(`Needs a person: ${answers.needs_human.join(" · ")}`);
  return lines;
}

function timeLines(row: SatoslimConversationListing): string[] {
  return [
    row.template_sent_at ? `Sent ${cairo(row.template_sent_at)}` : `Seen ${cairo(row.created_at)}`,
    row.reminder_sent_at ? `Reminded ${cairo(row.reminder_sent_at)}` : "",
    row.last_inbound_at ? `Last reply ${cairo(row.last_inbound_at)}` : "",
  ].filter(Boolean);
}

export function SatoslimWhatsAppConversations({ rows, questions, error }: { rows: SatoslimConversationListing[]; questions: SatoslimQuestion[]; error: string | null }) {
  const unanswered = error ? [] : collectUnanswered(rows);
  return (
    <>
      {unanswered.length > 0 ? (
        <AdminTableShell
          title="Questions the bot could not answer"
          description="From the latest 100 chats, newest first. Each buyer was given the team's number and the chat was marked “Needs a person”. Type the answer as a fact in “What the bot knows” and the bot answers it itself next time."
        >
          <ul className="divide-y divide-slate-200">
            {unanswered.map((item) => (
              <li className="px-4 py-3 text-sm" key={`${item.orderNumber ?? "none"}-${item.text}`}>
                <p className="break-words text-slate-900" dir="auto">
                  {item.text}
                </p>
                <p className="break-words text-xs text-slate-500">{[item.orderNumber !== null ? `Order #${item.orderNumber}` : "", cairo(item.at)].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
        </AdminTableShell>
      ) : null}
    <AdminTableShell title="The latest 100 chats" description="Newest first. Times are Cairo time. Change and cancel requests are for the agency to act on — Phoenix changes nothing on Easy Orders.">
      {error ? (
        <p className="p-4 text-sm text-rose-700">{error}</p>
      ) : rows.length === 0 ? (
        <p className="p-4 text-sm text-slate-600">No buyer has been messaged yet.</p>
      ) : (
        <>
          <table className="hidden w-full table-fixed text-sm md:table">
            <colgroup>
              <col style={{ width: "16%" }} />
              <col style={{ width: "22%" }} />
              <col style={{ width: "40%" }} />
              <col style={{ width: "22%" }} />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-semibold">Order</th>
                <th className="px-3 py-2 font-semibold">Where it stands</th>
                <th className="px-3 py-2 font-semibold">Answers</th>
                <th className="px-3 py-2 font-semibold">When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr className={`align-top ${index % 2 ? "bg-slate-50/60" : ""}`} key={row.id}>
                  <td className="break-words px-3 py-2 text-slate-800" dir="auto">
                    <span className="block font-semibold">{row.order_number !== null ? `#${row.order_number}` : "Order not found"}</span>
                    <span className="block">{[row.first_name, row.governorate].filter(Boolean).join(", ")}</span>
                    {row.units !== null ? <span className="block text-slate-500">{row.units === 1 ? "1 box" : `${row.units} boxes`}</span> : null}
                  </td>
                  <td className="break-words px-3 py-2 text-slate-800">
                    <span className="block">{statusWords(row)}</span>
                    {row.buyer_decision ? <span className="block font-semibold">{DECISION_WORDS[row.buyer_decision]}</span> : null}
                  </td>
                  <td className="break-words px-3 py-2 text-slate-800" dir="auto">
                    {answerLines(row, questions).map((line) => (
                      <span className="block" key={line}>
                        {line}
                      </span>
                    ))}
                  </td>
                  <td className="break-words px-3 py-2 text-slate-600">
                    {timeLines(row).map((line) => (
                      <span className="block" key={line}>
                        {line}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-slate-200 md:hidden">
            {rows.map((row) => (
              <li className="space-y-1 px-4 py-3 text-sm" key={row.id}>
                <p className="break-words font-semibold text-slate-900" dir="auto">
                  {row.order_number !== null ? `#${row.order_number}` : "Order not found"} {[row.first_name, row.governorate].filter(Boolean).join(", ")}
                </p>
                <p className="break-words text-slate-800">
                  {statusWords(row)}
                  {row.buyer_decision ? ` · ${DECISION_WORDS[row.buyer_decision]}` : ""}
                </p>
                {answerLines(row, questions).map((line) => (
                  <p className="break-words text-slate-700" dir="auto" key={line}>
                    {line}
                  </p>
                ))}
                <p className="break-words text-xs text-slate-500">{timeLines(row).join(" · ")}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </AdminTableShell>
    </>
  );
}
