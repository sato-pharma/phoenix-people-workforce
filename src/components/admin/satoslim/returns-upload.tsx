"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxLabelClassName } from "@/components/ui/form-tokens";

type UploadAnswer = {
  success: boolean;
  error?: string;
  saved?: number;
  matched?: number;
  orderColumn?: string | null;
  skipped?: Array<{ line: number; text: string }>;
};

/**
 * The agency's daily returns sheet (المرتجعات): an Excel or CSV file with a column of order numbers (headed
 * رقم الطلب or Order), and optionally a date and a reason column. Loading the same sheet twice changes nothing.
 * Beside it (owner, 7 Dec 2026): the blank template the agency fills, and the returns Phoenix holds for the
 * dashboard's period as an Excel file that loads back unchanged.
 */
export function SatoslimReturnsUpload({ today, from, to }: { today: string; from: string; to: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<UploadAnswer | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setAnswer(null);
    try {
      const response = await fetch("/api/admin/satoslim/returns", { method: "POST", body: new FormData(event.currentTarget) });
      const body = (await response.json().catch(() => ({ success: false, error: "The answer could not be read." }))) as UploadAnswer;
      setAnswer(body);
      if (body.success) router.refresh();
    } catch {
      setAnswer({ success: false, error: "The sheet could not be sent. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 border border-slate-200 bg-white p-4 sm:grid-cols-3">
      <label className="min-w-0 sm:col-span-1">
        <span className={phxLabelClassName}>Returns sheet (.xlsx or .csv)</span>
        <input name="file" type="file" accept=".xlsx,.csv" required className={phxFieldClassName} />
      </label>
      <label className="min-w-0">
        <span className={phxLabelClassName}>Returned on (when the sheet has no date column)</span>
        <input name="date" type="date" defaultValue={today} max={today} className={phxFieldClassName} />
      </label>
      <div className="flex min-w-0 items-end">
        <button type="submit" disabled={busy} className={phxButtonPrimaryClassName}>
          {busy ? "Loading the sheet" : "Load returns"}
        </button>
      </div>
      <div className="flex min-w-0 flex-wrap gap-2 sm:col-span-3">
        <a href="/api/admin/satoslim/returns/template" download className={phxButtonGhostClassName}>
          Download the blank template
        </a>
        <a href={`/api/admin/satoslim/returns/export?from=${from}&to=${to}`} download className={phxButtonGhostClassName}>
          Export this period&rsquo;s returns
        </a>
      </div>
      {answer ? (
        <p className={`text-sm sm:col-span-3 ${answer.success ? "text-emerald-800" : "text-rose-700"}`} role="status">
          {answer.success
            ? `Loaded ${answer.saved} returns (order numbers read from ${answer.orderColumn ?? "the sheet"}); ${answer.matched} of them match an order Phoenix holds.${
                answer.skipped && answer.skipped.length ? ` ${answer.skipped.length} rows had no order number and were left out (first: line ${answer.skipped[0].line}, “${answer.skipped[0].text}”).` : ""
              }`
            : answer.error}
        </p>
      ) : null}
    </form>
  );
}
