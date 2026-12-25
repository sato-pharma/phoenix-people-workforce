"use client";

import { useState } from "react";
import { BellRing, X } from "lucide-react";

import { readFailureMessage } from "@/lib/http/connection-words";
import { onesignalAppId, pushUnsupportedMessage, requestOneSignalPermission } from "@/lib/notifications/onesignal-client";

type NudgeStatus = "hidden" | "visible" | "working" | "granted";

/** Answered since this tab was opened: a page brought back from the browser's memory must not ask again. */
let answeredHere = false;

/** Writes the answer. Best effort: at worst this person sees the card once more on a later visit. */
function recordAnswer() {
  answeredHere = true;
  void fetch("/api/notifications/push/nudge", { method: "POST" }).catch(() => undefined);
}

/**
 * A quiet, dismissible card offering to turn push on, for the people who have never found the
 * "Enable push on this device" button — until now the only place that control existed was the
 * Notification Settings panel, reached only through Profile, and nothing anywhere ever pointed a
 * person at it. Measured on production 2026-09-06: 71 of 107 active employees have never enabled
 * push on any device, and 2,276 of the last 30 days' 5,051 push sends skipped with
 * "No active push subscription for recipient."
 *
 * This is a nudge, not a gate: nothing ever blocks on it — no modal, no interstitial, no sign-in step.
 *
 * ASKED ONCE, AND AGAIN ONLY AFTER A DROP (owner, 13 Nov 2026). The SERVER decides who is asked, while it
 * prepares the page (home-notices.ts): nobody with a device receiving push now, and nobody who answered this
 * card before unless a device has stopped receiving since. This component is drawn only for the rest, so it is
 * on the page from its first moment and never pushes it down (owner, 25 Dec 2026). Dismissing —
 * or successfully enabling — writes the answer via POST /api/notifications/push/nudge.
 *
 * Uses requestOneSignalPermission() (PushSubscription.optIn()), the exact call the settings panel
 * makes — never Notifications.requestPermission() directly. See onesignal-client.ts for why
 * swapping that back silently breaks push_subscriptions.
 */
export function PushOptInNudge() {
  const [status, setStatus] = useState<NudgeStatus>(() => (answeredHere ? "hidden" : "visible"));
  const [error, setError] = useState<string | null>(null);

  async function enable() {
    setStatus("working");
    setError(null);
    try {
      const result = await requestOneSignalPermission();
      // optIn() resolves regardless of the actual outcome — check the real state before
      // celebrating, exactly like the settings panel does for the same call.
      if (result.optedIn) {
        setStatus("granted");
        recordAnswer();
      } else {
        setStatus("visible");
        setError(
          result.unsupported
            ? pushUnsupportedMessage(result.unsupported)
            : !result.permission
            ? "Your browser didn't grant notification permission. You can try again anytime from Profile → Notification Settings."
            : "Your browser allowed notifications, but couldn't finish registering with the push service. You can try again from Profile → Notification Settings.",
        );
      }
    } catch (enableError) {
      setStatus("visible");
      setError(readFailureMessage(enableError, "Unable to enable push notifications right now."));
    }
  }

  function dismiss() {
    setStatus("hidden");
    recordAnswer();
  }

  // The app id is fixed when the app is built, so the server and the browser read the same answer.
  if (!onesignalAppId() || status === "hidden") return null;

  return (
    <div className="flex flex-col gap-3 border border-orange-200 bg-orange-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        <BellRing aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-900">
            {status === "granted" ? "Push notifications are on for this device." : "Turn on push notifications for this device?"}
          </p>
          <p className="mt-0.5 text-xs font-medium text-slate-600">
            {status === "granted"
              ? "You will get alerts here even when Phoenix isn't open. Manage this anytime in Profile → Notification Settings."
              : "Get alerted for approvals, reminders and updates even when Phoenix isn't open in your browser."}
          </p>
          {error ? <p className="mt-1 text-xs font-semibold text-rose-700">{error}</p> : null}
        </div>
      </div>
      {status === "granted" ? (
        <button
          className="shrink-0 self-start border border-orange-200 bg-white px-3 py-1.5 text-xs font-bold text-orange-700 sm:self-center"
          onClick={dismiss}
          type="button"
        >
          Got it
        </button>
      ) : (
        <div className="flex shrink-0 items-center gap-2 self-start sm:self-center">
          <button
            className="inline-flex items-center gap-1.5 border border-orange-600 bg-orange-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
            disabled={status === "working"}
            onClick={enable}
            type="button"
          >
            <BellRing className="h-3.5 w-3.5" />
            {status === "working" ? "Enabling…" : "Turn on"}
          </button>
          <button
            aria-label="Dismiss"
            className="inline-flex items-center justify-center border border-slate-300 bg-white p-3 text-slate-500 hover:text-slate-700 disabled:opacity-60 md:p-2.5"
            disabled={status === "working"}
            onClick={dismiss}
            type="button"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
