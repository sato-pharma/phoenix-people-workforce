"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { phxButtonGhostClassName, phxFieldMessageClassName } from "@/components/ui/form-tokens";
import type { SatoslimPharmacistWork } from "@/lib/satoslim-orders/access";

/** "Answered" or "Checked" beside one pharmacist. It sends nothing to the pharmacist; `through` is the last message this page showed. */
export function SatoslimPharmacistDone({ through, waId, work }: { through: string; waId: string; work: SatoslimPharmacistWork }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const busy = saving || refreshing;

  async function press() {
    setSaving(true);
    setProblem(null);
    try {
      const response = await fetch("/api/admin/satoslim/pharmacists/done", { body: JSON.stringify({ through, waId, work }), headers: { "Content-Type": "application/json" }, method: "POST" });
      if (response.ok) {
        startRefresh(() => router.refresh());
      } else {
        const answer = (await response.json().catch(() => ({}))) as { message?: string };
        setProblem(answer.message ?? "It was not saved. Try again.");
      }
    } catch {
      setProblem("It was not saved. Check the connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="shrink-0">
      <button className={phxButtonGhostClassName} disabled={busy} onClick={press} type="button">
        {busy ? "Saving" : work === "questions" ? "Answered" : "Checked"}
      </button>
      {problem ? (
        <span className={phxFieldMessageClassName} role="alert">
          {problem}
        </span>
      ) : null}
    </div>
  );
}
