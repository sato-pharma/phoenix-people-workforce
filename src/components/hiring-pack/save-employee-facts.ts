import { askConfirm } from "@/components/ui/ask";
import { payChangeQuestion, type HiringPackPayChange } from "@/lib/hiring-pack/pay-change";

/**
 * The one way either hiring screen writes an employee's facts: the boxes, and a value typed on the
 * paper. When the server answers that the save would change what the person is paid, the question is
 * asked here and the save sent again with the confirmed figure.
 *
 * Null means the person kept the pay as it was, and nothing was saved.
 */
export async function putHiringPackRecord(url: string, body: Record<string, unknown>): Promise<Response | null> {
  const put = (payload: Record<string, unknown>) =>
    fetch(url, {
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json" },
      method: "PUT",
    });

  const response = await put(body);
  if (response.status !== 409) return response;

  const refusal = (await response
    .clone()
    .json()
    .catch(() => null)) as { payChange?: HiringPackPayChange } | null;
  if (!refusal?.payChange) return response;

  const sure = await askConfirm(payChangeQuestion(refusal.payChange), {
    cancelLabel: "Keep the pay",
    confirmLabel: "Change the pay",
    title: "This changes the salary",
    tone: "danger",
  });
  return sure ? put({ ...body, confirmedMonthlyPay: refusal.payChange.toMonthly }) : null;
}
