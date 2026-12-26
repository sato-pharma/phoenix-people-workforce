"use client";

/**
 * Phoenix CRM: his answer about one phone a visit was saved from (owner, 26 Dec 2026). One press, and the other answer can
 * be given at any time. The route and the service check who is asking; this only offers the press.
 *
 * 🔴 Under `components/admin`, never `components/phoenix-crm`: that folder is the rep's own bundle.
 */

import { useRouter } from "next/navigation";
import { useState } from "react";

import { crmPost } from "@/components/phoenix-crm/api";
import { phxButtonGhostClassName, phxFieldMessageClassName } from "@/components/ui/form-tokens";
import { saveFailureMessage } from "@/lib/http/connection-words";
import type { PhoneStatus } from "@/lib/phoenix-crm/visit-phone-rules";

const ANSWERS = [
  { status: "own", label: "This is their phone" },
  { status: "not_own", label: "Not their phone" },
] as const;

export function AccountPhoneAnswer({ phoneId, status }: { phoneId: string; status: PhoneStatus }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function answer(next: (typeof ANSWERS)[number]["status"]) {
    setBusy(true);
    setProblem(null);
    try {
      await crmPost("/api/admin/phoenix-crm/account-phones", { phoneId, status: next }, "decided");
      router.refresh();
    } catch (error) {
      setProblem(saveFailureMessage(error, "Could not save your answer."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {ANSWERS.filter((entry) => entry.status !== status).map((entry) => (
          <button className={phxButtonGhostClassName} disabled={busy} key={entry.status} onClick={() => void answer(entry.status)} type="button">
            {entry.label}
          </button>
        ))}
      </div>
      {problem ? <span className={phxFieldMessageClassName}>{problem}</span> : null}
    </div>
  );
}
