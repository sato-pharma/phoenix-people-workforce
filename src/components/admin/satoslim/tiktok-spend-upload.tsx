"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { phxButtonPrimaryClassName, phxFieldClassName, phxLabelClassName } from "@/components/ui/form-tokens";
import { cn } from "@/lib/utils";

/** `message` is written on the server (tiktokReportSavedWords): a browser's own month names differ from one another. */
type UploadAnswer = { success: boolean; error?: string; message?: string };

/**
 * A report exported in TikTok Ads Manager, by campaign and by day (Excel or CSV): the way in until Phoenix reads the TikTok
 * ad account itself. A file loaded twice changes nothing; one that cannot be fully read is refused and saves nothing.
 */
export function SatoslimTikTokSpendUpload() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<UploadAnswer | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setAnswer(null);
    try {
      const response = await fetch("/api/admin/satoslim/tiktok-spend", { method: "POST", body: new FormData(form) });
      const body = (await response.json().catch(() => ({ success: false, error: "The answer could not be read." }))) as UploadAnswer;
      setAnswer(body);
      if (body.success) {
        form.reset();
        router.refresh();
      }
    } catch {
      setAnswer({ success: false, error: "The file could not be sent. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 items-end gap-3 border-t border-slate-200 p-4 md:grid-cols-3">
      <p className="break-words text-sm text-slate-600 md:col-span-3">
        Load a report from TikTok Ads Manager, by campaign and by day, with the cost. It needs three columns: By Day, Campaign name and Cost.
      </p>
      <label className="min-w-0">
        <span className={phxLabelClassName}>TikTok report (.xlsx or .csv)</span>
        <input name="file" type="file" accept=".xlsx,.csv" required className={cn(phxFieldClassName, "py-1.5")} />
      </label>
      <label className="flex min-w-0 items-center gap-2 text-sm text-slate-800 md:pb-3">
        <input name="pounds" type="checkbox" value="yes" className="h-4 w-4 shrink-0" />
        <span className="min-w-0 break-words">The TikTok ad account is in Egyptian pounds</span>
      </label>
      <div className="min-w-0">
        <button type="submit" disabled={busy} className={phxButtonPrimaryClassName}>
          {busy ? "Loading the report" : "Load the TikTok report"}
        </button>
      </div>
      {answer ? (
        <p className={`break-words text-sm md:col-span-3 ${answer.success ? "text-emerald-800" : "text-rose-700"}`} role="status">
          {answer.success ? answer.message : answer.error}
        </p>
      ) : null}
    </form>
  );
}
