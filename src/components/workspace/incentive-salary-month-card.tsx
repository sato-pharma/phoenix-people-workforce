"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { phxButtonPrimaryClassName, phxFieldMessageClassName, phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import { cn } from "@/lib/utils";

/**
 * The Super Admin's choice of the salary month a semester's incentive is worked out on, for everyone at
 * once (owner, 23 Dec 2026). The rule is src/lib/incentives/salary-month.ts.
 */
export function IncentiveSalaryMonthCard({
  current,
  finished,
  options,
  semester,
  semesterLabel,
  unread,
}: {
  current: string | null;
  finished: boolean;
  options: Array<{ label: string; value: string }>;
  semester: string;
  semesterLabel: string;
  /** The stored choice could not be read: said in words, never shown as "Not chosen". */
  unread: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(current ?? "");
  const [month, setMonth] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/automated-payroll/settings/incentive-salary-month", {
        body: JSON.stringify({ month: month || null, semester }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw new Error(replyMessage(data, "The salary month could not be saved. Reload the page to see where it stands."));
      setSaved(month);
      router.refresh();
    } catch (saveError) {
      setError(saveFailureMessage(saveError, "The salary month could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  const savedLabel = options.find((option) => option.value === saved)?.label;
  const status = savedLabel
    ? `Set to ${savedLabel} for everyone. Anyone with no payslip for that month stays on today's salary.`
    : "Not chosen yet: everyone is worked out on today's salary.";

  return (
    <section className="mb-5 border border-slate-200 bg-white p-4 sm:p-5">
      <h2 className="text-phx-lg font-bold tracking-tight text-slate-900">Salary month for the {semesterLabel} incentive</h2>
      <p className="mt-1 text-phx-md leading-relaxed text-slate-600">
        One choice for everyone. Each person&apos;s base salary and line are read from their own payslip of that month.
        {finished ? "" : ` It is used once ${semesterLabel} has ended.`}
      </p>
      {unread ? (
        <p className={phxFieldMessageClassName}>The saved choice could not be read. Reload the page before changing it.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block sm:w-72">
              <span className={phxLabelClassName}>Salary month</span>
              <select className={phxSelectClassName} disabled={busy} onChange={(event) => setMonth(event.target.value)} value={month}>
                <option value="">Not chosen (today&apos;s salary)</option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button className={cn(phxButtonPrimaryClassName, "justify-center")} disabled={busy || month === saved} onClick={() => void save()} type="button">
              {busy ? "Saving" : "Save"}
            </button>
          </div>
          <p className="mt-2 text-phx-sm leading-relaxed text-slate-500">{status}</p>
        </>
      )}
      {error ? <p className={phxFieldMessageClassName}>{error}</p> : null}
    </section>
  );
}
