"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { phxButtonGhostClassName, phxFieldMessageClassName } from "@/components/ui/form-tokens";

/**
 * "Answered" on a Satoslim comment that waits for a person. The answer is written on Facebook or Instagram, where Phoenix
 * cannot see it, so whoever answered presses this. It sends nothing. `answered` = it is on the answered list, and the
 * same button takes that back.
 */
export function SatoslimCommentAnswered({ answered, commentId }: { answered: boolean; commentId: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const busy = saving || refreshing;

  async function press() {
    setSaving(true);
    setProblem(null);
    try {
      const response = await fetch("/api/admin/satoslim/comments/answered", {
        body: JSON.stringify({ answered: !answered, commentId }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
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
    <div className="mt-2">
      <button className={phxButtonGhostClassName} disabled={busy} onClick={press} type="button">
        {busy ? "Saving" : answered ? "Not answered yet" : "Answered"}
      </button>
      {problem ? (
        <span className={phxFieldMessageClassName} role="alert">
          {problem}
        </span>
      ) : null}
    </div>
  );
}
