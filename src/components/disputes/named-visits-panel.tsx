"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckSquare, Loader2, RefreshCw } from "lucide-react";

import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxCheckInputClassName } from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { cn } from "@/lib/utils";
import type { NamedVisitItemState, NamedVisitOutcome, NamedVisitProposal, NamedVisitProposalItem } from "@/lib/private-calendar/named-visit-rules";

// THE VISITS A CALENDAR REVIEW REQUEST NAMES — offered, never entered on their own (owner, 5 Dec 2026: "to avoid
// false visits and violation, there must be confirmation first"; he chose "You tick each one"). The request's
// words are read against the person's own Phoenix CRM list for that day and every doctor found is listed with
// what the Super Admin needs to judge him: on that day's plan or not, already visited, not validated yet. Only
// the ones he ticks are entered, and only once the day is accepted. Super Admin only — the route refuses anybody
// else, so hiding this box is never the gate.

const STATE_WORDS: Record<Exclude<NamedVisitItemState, "can_enter">, string> = {
  already_visited: "Already has a visit to this customer that day",
  entered: "Entered from this request",
  needs_address: "Vacant area with no address on file — enter this visit by hand",
};

const CHIP = "border px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide";

function joinNames(names: readonly string[]): string {
  return names.join(", ");
}

function outcomeText(outcome: NamedVisitOutcome): string {
  const parts: string[] = [];
  if (outcome.entered.length > 0) {
    parts.push(`Entered ${outcome.entered.length} visit${outcome.entered.length === 1 ? "" : "s"}: ${joinNames(outcome.entered.map((entry) => entry.name))}.`);
  }
  if (outcome.enteredEarlier.length > 0) parts.push(`Already entered from this request: ${joinNames(outcome.enteredEarlier)}.`);
  if (outcome.alreadyVisited.length > 0) parts.push(`Already visited that day, left as it is: ${joinNames(outcome.alreadyVisited)}.`);
  if (outcome.needsAddress.length > 0) parts.push(`Needs an address, not entered: ${joinNames(outcome.needsAddress)}.`);
  if (outcome.failed.length > 0) {
    parts.push(`Could not be entered: ${outcome.failed.map((entry) => `${entry.name} (${entry.error})`).join("; ")}.`);
  }
  return parts.join(" ") || "Nothing was entered.";
}

function ItemRow({
  canEnter,
  checked,
  item,
  onToggle,
}: {
  canEnter: boolean;
  checked: boolean;
  item: NamedVisitProposalItem;
  onToggle: () => void;
}) {
  const tickable = canEnter && item.state === "can_enter";
  const kind = item.speciality?.trim() || (item.isPharmacy ? "Pharmacy" : null);
  return (
    <li className="border border-slate-200">
      <label className={cn("flex items-start gap-3 px-3 py-2.5", tickable ? "cursor-pointer" : "cursor-default")}>
        <input
          checked={tickable && checked}
          className={cn(phxCheckInputClassName, "mt-0.5")}
          disabled={!tickable}
          onChange={onToggle}
          type="checkbox"
        />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block break-words text-sm font-bold text-slate-900">{item.name}</span>
          <span className="block break-words text-xs text-slate-500">
            {kind ? `${kind} · ` : ""}found from “{item.phrase}”
          </span>
          <span className="flex flex-wrap gap-1.5">
            <span className={cn(CHIP, item.onPlan ? "border-sky-300 bg-sky-50 text-sky-800" : "border-amber-300 bg-amber-50 text-amber-800")}>
              {item.onPlan ? "On that day's plan" : "Not on that day's plan"}
            </span>
            {item.pending ? <span className={cn(CHIP, "border-slate-300 bg-slate-50 text-slate-600")}>Not validated yet — counts once validated</span> : null}
            {item.state !== "can_enter" ? <span className={cn(CHIP, "border-slate-300 bg-slate-100 text-slate-700")}>{STATE_WORDS[item.state]}</span> : null}
          </span>
        </span>
      </label>
    </li>
  );
}

/**
 * `acceptFirst` is what the box says while the request still waits: on the Dispute Center case he accepts it right
 * there; in the Calendar Disputes inbox the card leaves once decided, so it points him at the case.
 */
export function NamedVisitsPanel({
  acceptFirst = "Accept the request first. Then tick the visits to enter.",
  disputeId,
  readOnOpen = true,
}: {
  acceptFirst?: string;
  disputeId: string;
  /** False in an inbox of many cards: the list is read when he asks, not for every card at once. */
  readOnOpen?: boolean;
}) {
  const [proposal, setProposal] = useState<NamedVisitProposal | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"load" | "enter" | null>(readOnOpen ? "load" : null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const base = `/api/dispute-center/cases/calendar/${encodeURIComponent(disputeId)}/named-visits`;

  const read = useCallback(async () => {
    try {
      const response = await fetch(base);
      const payload = (await response.json().catch(() => ({}))) as { message?: string; proposal?: NamedVisitProposal; success?: boolean };
      if (!response.ok || payload.success !== true || !payload.proposal) {
        throw new Error(payload.message || "The visits this request names could not be read.");
      }
      setProposal(payload.proposal);
      setTicked(new Set());
      setError(null);
    } catch (loadError) {
      setError(readFailureMessage(loadError, "The visits this request names could not be read."));
    } finally {
      setBusy(null);
    }
  }, [base]);

  useEffect(() => {
    if (!readOnOpen) return;
    // Every setter in read() runs inside the promise, after the fetch, but the rule reads the synchronous call itself.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read();
  }, [read, readOnOpen]);

  function load() {
    setBusy("load");
    setError(null);
    void read();
  }

  async function enterTicked() {
    setBusy("enter");
    setError(null);
    setResult(null);
    try {
      const response = await fetch(base, {
        body: JSON.stringify({ keys: [...ticked] }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        outcome?: NamedVisitOutcome;
        proposal?: NamedVisitProposal;
        success?: boolean;
      };
      if (!response.ok || payload.success !== true || !payload.outcome) {
        throw new Error(payload.message || "The ticked visits could not be entered.");
      }
      setResult(outcomeText(payload.outcome));
      if (payload.proposal) setProposal(payload.proposal);
      setTicked(new Set());
    } catch (enterError) {
      setError(saveFailureMessage(enterError, "The ticked visits could not be entered."));
    } finally {
      setBusy(null);
    }
  }

  // A request that names no visit (Training, Meeting, an entry of the calendar, several days) shows no box.
  if (proposal?.status === "skipped") return null;

  const items = proposal?.items ?? [];
  const canEnter = proposal?.canEnter === true;
  const tickable = items.filter((item) => item.state === "can_enter");

  function toggle(key: string) {
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <section className="border border-slate-200 bg-white">
      <h3 className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-phx-xs font-black uppercase tracking-wide text-slate-600">
        Visits named in this request
      </h3>
      <div className="space-y-4 p-4">
        <p className="text-xs leading-relaxed text-slate-500">
          The person&apos;s own words, read against their Phoenix CRM list for that day. Accepting the request enters no
          visit: only the ones you tick are entered, as planned visits entered by the Super Admin.
        </p>

        {!proposal && busy === null ? (
          <button className={phxButtonGhostClassName} onClick={() => void load()} type="button">
            <RefreshCw aria-hidden className="h-4 w-4" />
            Find the customers this request names
          </button>
        ) : null}

        {busy === "load" && !proposal ? (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            Reading their list for that day
          </p>
        ) : null}

        {proposal?.status === "failed" ? (
          <p className="border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
            Their list could not be read: {proposal.why ?? "the read failed"}. Nothing was entered.
          </p>
        ) : null}

        {proposal?.detailText ? (
          <p className="whitespace-pre-wrap break-words border-l-2 border-l-slate-300 pl-3 text-sm text-slate-700" dir="auto">
            {proposal.detailText}
          </p>
        ) : null}

        {proposal?.status === "ready" && !canEnter ? (
          <p className="border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
            {acceptFirst}
          </p>
        ) : null}

        {proposal?.status === "ready" && items.length === 0 && proposal.ambiguous.length === 0 && proposal.notOnList.length === 0 ? (
          <p className="text-sm text-slate-500">No customer&apos;s name was found in the request&apos;s words.</p>
        ) : null}

        {items.length > 0 ? (
          <ul className="space-y-2">
            {items.map((item) => (
              <ItemRow canEnter={canEnter} checked={ticked.has(item.key)} item={item} key={item.key} onToggle={() => toggle(item.key)} />
            ))}
          </ul>
        ) : null}

        {proposal && proposal.ambiguous.length > 0 ? (
          <div className="space-y-1">
            <p className="text-phx-xs font-black uppercase tracking-wide text-slate-500">More than one customer on the list — not offered</p>
            <ul className="space-y-1">
              {proposal.ambiguous.map((entry) => (
                <li className="break-words text-xs text-slate-600" key={entry.phrase}>
                  “{entry.phrase}” could be {joinNames(entry.names)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {proposal && proposal.notOnList.length > 0 ? (
          <div className="space-y-1">
            <p className="text-phx-xs font-black uppercase tracking-wide text-slate-500">Not found on their list</p>
            <ul className="space-y-1">
              {proposal.notOnList.map((phrase) => (
                <li className="break-words text-xs text-slate-600" key={phrase}>
                  “{phrase}”
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {proposal?.status === "ready" && canEnter && tickable.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <button
              className={phxButtonPrimaryClassName}
              disabled={busy !== null || ticked.size === 0}
              onClick={() => void enterTicked()}
              type="button"
            >
              <CheckSquare aria-hidden className="h-4 w-4" />
              {busy === "enter" ? "Entering the visits" : `Enter the ticked visits${ticked.size > 0 ? ` (${ticked.size})` : ""}`}
            </button>
          </div>
        ) : null}

        {proposal ? (
          <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void load()} type="button">
            <RefreshCw aria-hidden className="h-4 w-4" />
            Read the list again
          </button>
        ) : null}

        {result ? <p className="text-xs font-bold text-slate-700">{result}</p> : null}
        {error ? <p className="text-xs font-bold text-rose-700">{error}</p> : null}
      </div>
    </section>
  );
}
