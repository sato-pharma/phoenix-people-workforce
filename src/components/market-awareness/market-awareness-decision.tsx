"use client";

import { useState } from "react";
import { CheckCircle2, MessageSquare, PauseCircle, PlayCircle, RotateCcw, XCircle } from "lucide-react";

import { phxFieldClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { cn } from "@/lib/utils";

/**
 * Market Awareness — the decision controls, written once for both screens that draw them.
 *
 * WHY ONE COMPONENT (owner, 6 Dec 2026). The buttons used to live inside the approvals inbox's card
 * only. The CEO opened Market Awareness, clicked the request marked "With the CEO", and the detail
 * panel showed him its facts, its decision trail and its conversation — and no Approve, Return or
 * Reject, so the screen naming him as the one it waits on gave him no way to answer it. Both the
 * inbox card and the workspace's detail panel now draw THIS, so the two can never offer different
 * buttons for the same decision.
 *
 * NOTHING HERE DECIDES WHO MAY DECIDE. `canDecide` and `canRelease` come from the server, computed by
 * the same `canDecideStep` / `canReleaseHold` the decision route enforces; a hidden button is not
 * access control and a shown one is refused by the route if the server disagrees.
 */

export type MarketAwarenessDecisionAction = "approve" | "reject" | "return" | "hold" | "release";

const BTN_APPROVE =
  "inline-flex items-center justify-center gap-2 border border-phx-ok bg-phx-ok px-4 py-2.5 text-phx-xs font-black uppercase tracking-[0.10em] text-phx-paper transition disabled:cursor-not-allowed disabled:opacity-60";
const BTN_RETURN =
  "inline-flex items-center justify-center gap-2 border border-phx-warn-line bg-phx-warn-bg px-4 py-2.5 text-phx-xs font-black uppercase tracking-[0.10em] text-phx-warn transition disabled:cursor-not-allowed disabled:opacity-60";
const BTN_REJECT =
  "inline-flex items-center justify-center gap-2 border border-phx-danger-line bg-phx-danger-bg px-4 py-2.5 text-phx-xs font-black uppercase tracking-[0.10em] text-phx-danger transition disabled:cursor-not-allowed disabled:opacity-60";
const BTN_QUIET =
  "inline-flex items-center justify-center gap-2 border border-phx-line bg-phx-paper px-3 py-2 text-phx-2xs font-black uppercase tracking-[0.10em] text-phx-ink-soft transition hover:border-phx-line-strong hover:text-phx-ink";
const INPUT = cn(phxFieldClassName, "w-full px-3 text-phx-sm");
const TEXTAREA = cn(phxTextareaClassName, "min-h-20 w-full px-3 py-2 text-phx-sm");

function money(amount: number, currency: string): string {
  return `${new Intl.NumberFormat("en-EG", { maximumFractionDigits: 0 }).format(amount)} ${currency}`;
}

function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="block text-phx-3xs font-bold uppercase tracking-[0.14em] text-phx-ink-faint">
      {children}
    </span>
  );
}

/**
 * Post one decision. Throws with the server's own sentence when it refuses, so the screen shows why
 * rather than a bare failure.
 */
export async function postMarketAwarenessDecision(
  activityId: string,
  action: MarketAwarenessDecisionAction,
  comment: string,
  amendedCost: number | null,
): Promise<void> {
  const response = await fetch(`/api/market-awareness/${activityId}/decision`, {
    body: JSON.stringify({ action, amendedCost, comment: comment.trim() || null }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new Error(payload?.message ?? `Could not record that decision (HTTP ${response.status}).`);
  }
}

/**
 * The controls themselves. Renders nothing when the viewer may neither decide nor release — the
 * caller says who it is waiting on in its own words.
 */
export function MarketAwarenessDecisionControls({
  activity,
  busy,
  canAmend,
  canDecide,
  canRelease,
  onDecide,
}: {
  activity: { status: string; estimatedCost: number; currency: string };
  busy: boolean;
  /** Only the CEO step may approve at a different amount. */
  canAmend: boolean;
  /** Whether the decision route would accept a decision from this viewer, resolved server-side. */
  canDecide: boolean;
  /** Whether the release route would accept a release from this viewer, resolved server-side. */
  canRelease: boolean;
  onDecide: (action: MarketAwarenessDecisionAction, comment: string, amendedCost: number | null) => void;
}) {
  const [comment, setComment] = useState("");
  const [amend, setAmend] = useState("");
  const [confirming, setConfirming] = useState<"reject" | null>(null);
  // Hold belongs to the group, never to the CEO — his answers are approve, reject and return, as
  // they have always been. The server refuses it either way; this stops the button appearing.
  const canHold = canDecide && activity.status === "pending_group";

  const asked = activity.estimatedCost;
  const amendedValue = amend.trim() === "" ? null : Number(amend);
  const amendInvalid = amendedValue !== null && !(amendedValue > 0);

  if (canDecide) {
    return (
      <div className="mt-4 flex min-w-0 flex-col gap-3 border-t border-phx-line pt-4">
        <label className="block min-w-0">
          <span className="mb-1.5 flex flex-wrap items-center gap-2">
            <MicroLabel>Comment</MicroLabel>
            <span className="inline-flex items-center gap-1 text-phx-3xs font-bold uppercase tracking-[0.10em] text-phx-ink-faint">
              <MessageSquare aria-hidden="true" className="h-3 w-3 shrink-0" />
              Required to return it
            </span>
          </span>
          <textarea
            className={TEXTAREA}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Say what needs changing, or leave a note with your approval."
            value={comment}
          />
        </label>

        {/* The CEO may approve at a different figure — the common real case, "yes but 50,000".
            Only his step offers it, because an amended amount is HIS decision and nobody else's. */}
        {canAmend ? (
          <label className="block min-w-0 sm:max-w-xs">
            <span className="mb-1.5 block">
              <MicroLabel>Approve at a different amount (EGP)</MicroLabel>
            </span>
            <input
              className={INPUT}
              inputMode="decimal"
              onChange={(event) => setAmend(event.target.value)}
              placeholder={String(Math.round(asked))}
              value={amend}
            />
            <span className="mt-1.5 block break-words text-phx-3xs font-medium text-phx-ink-faint">
              {amendInvalid
                ? "An amended amount has to be greater than zero."
                : amendedValue === null
                  ? `Leave blank to approve the ${money(asked, activity.currency)} asked for.`
                  : `Approves at ${money(amendedValue, activity.currency)} instead of ${money(asked, activity.currency)}.`}
            </span>
          </label>
        ) : null}

        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <button
            className={BTN_APPROVE}
            disabled={busy || amendInvalid}
            onClick={() => onDecide("approve", comment, canAmend ? amendedValue : null)}
            type="button"
          >
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{busy ? "Saving" : "Approve"}</span>
          </button>

          <button
            className={BTN_RETURN}
            disabled={busy || comment.trim() === ""}
            onClick={() => onDecide("return", comment, null)}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>Return for changes</span>
          </button>

          {/* A rejection is the one action with no way back, so it asks twice. */}
          {confirming === "reject" ? (
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <button
                className={BTN_REJECT}
                disabled={busy}
                onClick={() => {
                  setConfirming(null);
                  onDecide("reject", comment, null);
                }}
                type="button"
              >
                <XCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>Confirm reject</span>
              </button>
              <button className={BTN_QUIET} onClick={() => setConfirming(null)} type="button">
                Cancel
              </button>
            </span>
          ) : (
            <button
              className={BTN_REJECT}
              disabled={busy}
              onClick={() => setConfirming("reject")}
              type="button"
            >
              <XCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>Reject</span>
            </button>
          )}

          {/* Hold freezes it for EVERYONE, so it says why — the requester is told, and the
              reason is the only thing that tells him what it is waiting on. */}
          {canHold ? (
            <button
              className={BTN_RETURN}
              disabled={busy || comment.trim() === ""}
              onClick={() => onDecide("hold", comment, null)}
              type="button"
            >
              <PauseCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>Put on hold</span>
            </button>
          ) : null}
        </div>

        <p className="break-words text-phx-3xs font-medium text-phx-ink-faint">
          {activity.status === "pending_ceo"
            ? "Approving releases it: every district manager in the region for this line, the national sales manager, the SFE manager, the area's rep and Finance are told."
            : "It goes to the CEO once everyone here has approved. Returning it sends it back to the requester to edit and resubmit, and the whole group is asked again. Putting it on hold freezes it for everyone until you release it."}
        </p>
      </div>
    );
  }

  if (canRelease) {
    return (
      <div className="mt-4 flex min-w-0 flex-wrap items-center gap-2.5 border-t border-phx-line pt-4">
        <button
          className={BTN_APPROVE}
          disabled={busy}
          onClick={() => onDecide("release", "", null)}
          type="button"
        >
          <PlayCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{busy ? "Saving" : "Release the hold"}</span>
        </button>
        <span className="min-w-0 break-words text-phx-3xs font-medium text-phx-ink-faint">
          Puts it back in front of everyone who has not answered. The days it spent on hold do not
          count against them.
        </span>
      </div>
    );
  }

  return null;
}
