"use client";

import { useState, useTransition } from "react";

import { FormError } from "@/components/ui/form-kit";
import { phxButtonDangerClassName, phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { replyMessage } from "@/lib/http/reply-words";

/** Takes one distributor's code off a pharmacy. It is asked twice, because no later run puts the code back. */
export function PharmacyRegisterSeparate({ company, codeKey, shopName }: { company: string; codeKey: string; shopName: string }) {
  const [step, setStep] = useState<"closed" | "asking" | "done">("closed");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const takeOff = () => {
    setError(null);
    startTransition(async () => {
      const response = await fetch("/api/pharmacy-register/separate", { body: JSON.stringify({ company, codeKey }), headers: { "Content-Type": "application/json" }, method: "POST" }).catch(() => null);
      const payload = (await response?.json().catch(() => null)) as { error?: string } | null;
      if (response?.ok) setStep("done");
      else setError(replyMessage(payload, "The code could not be taken off. Try again."));
    });
  };
  if (step === "done") return <p className="shrink-0 text-xs font-black text-emerald-700" role="status">Taken off this pharmacy.</p>;
  if (step === "closed") {
    return (
      <button aria-label={`${shopName} is not this pharmacy`} className="shrink-0 text-xs font-bold text-slate-500 underline underline-offset-2 hover:text-rose-700" type="button" onClick={() => setStep("asking")}>
        Not this pharmacy
      </button>
    );
  }
  return (
    <div className="mt-1.5 basis-full space-y-1.5">
      <p className="text-xs font-semibold text-slate-600">Take this code off the pharmacy? Phoenix will not link it here again.</p>
      <div className="flex flex-wrap gap-2">
        <button className={phxButtonDangerClassName} disabled={pending} type="button" onClick={takeOff}>
          Take it off
        </button>
        <button className={phxButtonGhostClassName} disabled={pending} type="button" onClick={() => setStep("closed")}>
          Keep it
        </button>
      </div>
      <FormError>{error}</FormError>
    </div>
  );
}
