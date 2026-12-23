"use client";

import { CalendarPlus, Check, Copy, Loader2 } from "lucide-react";
import { useState } from "react";

import { phxFieldClassName } from "@/components/ui/form-tokens";
import { readFailureMessage } from "@/lib/http/connection-words";

/**
 * "Your team's leave in your calendar" (owner, 15 Dec 2026): one subscription link that puts the approved
 * leave of everyone under the signed-in person into Outlook, Google Calendar or the phone, refreshing on
 * its own. Names and dates only, never the leave type (src/lib/vacation/team-leave-ics.ts).
 */
export function TeamLeaveCalendarLink() {
  const [feedUrl, setFeedUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function makeLink() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/vacation/team-leave-calendar/my-feed", { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { path?: string; message?: string };
      if (!response.ok || !data.path) throw new Error(typeof data.message === "string" ? data.message : "Could not make your calendar link.");
      setFeedUrl(`${window.location.origin}${data.path}`);
    } catch (reason) {
      setError(readFailureMessage(reason, "Could not make your calendar link."));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!feedUrl) return;
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy did not work. Select the link and copy it by hand.");
    }
  }

  const webcalUrl = feedUrl ? feedUrl.replace(/^https?:/, "webcal:") : null;

  return (
    <div className="border-t border-slate-100 pt-2.5">
      {feedUrl ? (
        <div className="flex flex-col gap-2">
          <p className="text-phx-xs text-slate-600">
            Add this link in Outlook, Google Calendar or your phone as a subscribed calendar (not an import). Your team&rsquo;s approved leave then stays there and refreshes on its own.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Your team leave calendar link"
              className={`${phxFieldClassName} min-w-0 flex-1`}
              onFocus={(event) => event.currentTarget.select()}
              readOnly
              value={feedUrl}
            />
            <button
              className="inline-flex items-center gap-1.5 border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:border-orange-400 hover:text-orange-700"
              onClick={() => void copy()}
              type="button"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
            {webcalUrl ? (
              <a
                className="inline-flex items-center gap-1.5 border border-orange-600 bg-orange-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
                href={webcalUrl}
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                Subscribe
              </a>
            ) : null}
          </div>
        </div>
      ) : (
        <button
          className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-700 hover:text-orange-900 disabled:opacity-50"
          disabled={busy}
          onClick={() => void makeLink()}
          type="button"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarPlus className="h-3.5 w-3.5" />}
          Put your team&rsquo;s approved leave in your own calendar
        </button>
      )}
      {error ? <p className="mt-1.5 text-xs font-semibold text-red-700">{error}</p> : null}
    </div>
  );
}
