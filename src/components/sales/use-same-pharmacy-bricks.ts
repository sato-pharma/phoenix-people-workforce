"use client";

import { useEffect, useState } from "react";

import type { SamePharmacyAnswer, SamePharmacyQuestion } from "@/lib/sales/normalizer/same-pharmacy-brick";

type Result = { asked: string; answers: SamePharmacyAnswer[]; failed: boolean };

/**
 * Asks, once per list of blocked pharmacies, which of them already have a brick at another distributor.
 * Read-only. A failure is said and never stops the hand mapping beside it.
 */
export function useSamePharmacyBricks(distributorCode: string, questions: SamePharmacyQuestion[], onAnswers: (answers: SamePharmacyAnswer[]) => void) {
  const asked = questions.length === 0 ? "" : JSON.stringify({ distributorCode, kind: "pharmacy", unknowns: questions });
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    async function ask(): Promise<Result> {
      try {
        const response = await fetch("/api/sales/monthly-import/ai-suggest", { body: asked, headers: { "content-type": "application/json" }, method: "POST" });
        const payload = (await response.json()) as { success?: boolean; data?: { suggestions?: SamePharmacyAnswer[] } };
        return { answers: payload.data?.suggestions ?? [], asked, failed: payload.success !== true };
      } catch {
        return { answers: [], asked, failed: true };
      }
    }
    void ask().then((next) => {
      if (!live) return;
      setResult(next);
      if (next.answers.length > 0) onAnswers(next.answers);
    });
    return () => { live = false; };
    // Asked again only when the list itself changes, never when the screen draws again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  const current = result?.asked === asked ? result : null;
  return { answers: current?.answers ?? [], failed: current?.failed ?? false, looking: asked !== "" && !current };
}
