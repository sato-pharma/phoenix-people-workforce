"use client";

import { PauseCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { approvalActionClassName } from "@/components/approvals-hub/approval-action-kit";
import { phxTextareaClassName } from "@/components/ui/form-tokens";
import { ON_HOLD_SENTENCE, ON_HOLD_TITLE, type HoldAction, type HoldReason, type RequestHold } from "@/lib/approvals/fake-location-hold-words";
import { saveFailureMessage } from "@/lib/http/connection-words";

/**
 * A request on hold with the administrator (owner, 26 Dec 2026), on the request's own page.
 *
 * The administrator reads why, and releases or cancels it here. Everybody else reads that it is on hold and nothing more:
 * `reasons` is null for them on the server, so there is nothing on this page to find.
 */
export function FakeLocationHoldBand({ hold }: { hold: RequestHold | null | undefined }) {
  if (!hold) return null;
  if (hold.reasons === null) {
    return (
      <div className="border border-amber-300 bg-amber-50 px-4 py-3" data-request-on-hold="">
        <p className="flex items-start gap-1.5 text-phx-sm font-black text-amber-900">
          <PauseCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{ON_HOLD_TITLE}</span>
        </p>
        <p className="mt-1 text-phx-sm text-amber-900">{ON_HOLD_SENTENCE}</p>
      </div>
    );
  }
  return (
    <div className="border border-rose-300 bg-rose-50 px-4 py-3" data-request-on-hold="">
      <p className="flex items-start gap-1.5 text-phx-sm font-black text-rose-900">
        <PauseCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <span>On hold for you: a fake location was used on its customer</span>
      </p>
      <p className="mt-1 text-phx-xs text-rose-800">
        On hold since {hold.since}. Everybody else reads only that it is on hold with the administrator.
      </p>
      <HoldReasons reasons={hold.reasons} />
      <HoldDecision holdId={hold.id} />
    </div>
  );
}

export function HoldReasons({ reasons }: { reasons: readonly HoldReason[] }) {
  if (reasons.length === 0) {
    return <p className="mt-2 text-phx-sm text-rose-900">Why it is held could not be read, or is no longer on record. Reload the page before you decide.</p>;
  }
  return (
    <ul className="mt-2 space-y-2">
      {reasons.map((reason, index) => (
        <li className="border-l-2 border-rose-300 pl-3" key={`${reason.person}:${reason.customer}:${index}`}>
          <p className="text-phx-sm text-rose-900">
            <span className="font-black">{reason.person}</span>: {reason.what}
          </p>
          <p className="text-phx-xs text-rose-800">{reason.when}</p>
          <p className="text-phx-xs text-rose-800">
            {reason.how}: <bdi className="font-bold">{reason.customer}</bdi>
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Release puts it back where it was. Cancel ends it, and asks for a reason only the administrator reads. */
export function HoldDecision({ holdId }: { holdId: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<HoldAction | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  async function decide(action: HoldAction) {
    if (action === "cancel" && !note.trim()) {
      setSaid("Write the reason first. Only you will read it.");
      return;
    }
    setBusy(action);
    setSaid(null);
    try {
      const response = await fetch(`/api/approvals/on-hold/${encodeURIComponent(holdId)}`, {
        body: JSON.stringify({ action, note: note.trim() || null }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        setSaid(payload?.message ?? "It could not be saved. Reload the page and try again.");
        return;
      }
      router.refresh();
    } catch (error) {
      setSaid(saveFailureMessage(error, "It could not be saved. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-3">
      {cancelling ? (
        <label className="block text-phx-sm font-bold text-rose-900">
          Why are you cancelling it? Only you will read this.
          <textarea className={`${phxTextareaClassName} mt-1`} disabled={busy !== null} onChange={(event) => setNote(event.target.value)} rows={2} value={note} />
        </label>
      ) : null}
      {said ? (
        <p className="mt-1.5 text-phx-sm font-bold text-rose-800" role="alert">
          {said}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {cancelling ? (
          <>
            <button className={approvalActionClassName("reject")} disabled={busy !== null} onClick={() => decide("cancel")} type="button">
              {busy === "cancel" ? "Cancelling…" : "Yes, cancel the request"}
            </button>
            <button className={approvalActionClassName("neutral")} disabled={busy !== null} onClick={() => setCancelling(false)} type="button">
              Go back
            </button>
          </>
        ) : (
          <>
            <button className={approvalActionClassName("approve")} disabled={busy !== null} onClick={() => decide("release")} type="button">
              {busy === "release" ? "Releasing…" : "Release"}
            </button>
            <button className={approvalActionClassName("reject")} disabled={busy !== null} onClick={() => setCancelling(true)} type="button">
              Cancel the request
            </button>
          </>
        )}
      </div>
      <p className="mt-1.5 text-phx-xs text-rose-800">
        Release puts it back in approval exactly where it was. If you cancel it, the person who raised it is told so, never why.
      </p>
    </div>
  );
}
