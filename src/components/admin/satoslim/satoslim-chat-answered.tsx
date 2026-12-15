"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { phxButtonGhostClassName, phxFieldMessageClassName } from "@/components/ui/form-tokens";

/**
 * "Answered" on the Satoslim chats page (15 Dec 2026). The team replies to a waiting buyer from its own phone, which is
 * not connected to Phoenix, so nothing here can notice the reply: the person who replied presses this. It sends nothing
 * to the buyer. `through` is the buyer's last message this page showed; null takes the mark back.
 */
export function SatoslimChatAnswered({ chatId, through }: { chatId: string; through: string | null }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const busy = saving || refreshing;

  async function press() {
    setSaving(true);
    setProblem(null);
    try {
      const response = await fetch("/api/admin/satoslim/chats/answered", {
        body: JSON.stringify({ chatId, through }),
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
    <div className="shrink-0">
      <button className={phxButtonGhostClassName} disabled={busy} onClick={press} type="button">
        {busy ? "Saving" : through === null ? "Not answered yet" : "Answered"}
      </button>
      {problem ? (
        <span className={phxFieldMessageClassName} role="alert">
          {problem}
        </span>
      ) : null}
    </div>
  );
}
