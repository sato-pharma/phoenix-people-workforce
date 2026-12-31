"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, RefreshCw, X } from "lucide-react";

import {
  phxButtonApproveClassName,
  phxButtonDangerClassName,
  phxButtonGhostClassName,
  phxCheckInputClassName,
  phxLabelClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { explainDayLabel } from "@/lib/dispute-center/explain-reasons";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import {
  UNLOGGED_COMMENT_MAX_CHARS,
  VISIT_CLAIM_STATUS_LABELS,
  visitClaimAnswerText,
  type VisitClaim,
  type VisitClaimRequest,
  type VisitClaimsDecision,
  type VisitClaimsForCase,
} from "@/lib/private-calendar/unlogged-visit-rules";
import { cn } from "@/lib/utils";

// THE VISITS A PERSON DID NOT LOG — DECIDED ONE BY ONE (owner, 5 Dec 2026: "the approval is per visit, and I can
// select and multiple respond on approval or rejection of visits, and my response is written optional"; he chose
// "Visits decide the day"). The Super Admin ticks any number of visits — across requests in the calendar inbox, or
// on one case — and answers them with one press and one optional reply. An approved visit is entered at once and
// counts; the request closes itself when its last visit is decided. The person reads each visit's answer on the
// case. The routes refuse anybody else, so hiding a button is never the gate.

const CHIP = "border px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide";

const STATUS_CHIP: Record<VisitClaim["status"], string> = {
  approved: "border-emerald-300 bg-emerald-50 text-emerald-800",
  pending: "border-slate-300 bg-slate-50 text-slate-700",
  rejected: "border-rose-300 bg-rose-50 text-rose-800",
};

type Fetched<T> = { state: "loading" } | { state: "ready"; data: T } | { state: "error"; message: string };

/** Reads `url` again whenever `version` moves. */
function useFetched<T>(url: string, version: number): Fetched<T> {
  const key = `${url}#${version}`;
  const [loaded, setLoaded] = useState<{ key: string; value: Fetched<T> } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(url)
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.success) throw new Error(payload?.message || "Unable to read the visits.");
        if (live) setLoaded({ key, value: { data: payload.data as T, state: "ready" } });
      })
      .catch((error: unknown) => {
        if (live) setLoaded({ key, value: { message: readFailureMessage(error, "Unable to read the visits."), state: "error" } });
      });
    return () => {
      live = false;
    };
  }, [key, url]);
  return loaded && loaded.key === key ? loaded.value : { state: "loading" };
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function outcomeText(result: VisitClaimsDecision, decision: "approve" | "reject"): string {
  const parts: string[] = [];
  if (result.decided.length > 0) {
    parts.push(
      decision === "approve"
        ? `Approved ${plural(result.decided.length, "visit", "visits")}; each is on the record now.`
        : `Rejected ${plural(result.decided.length, "visit", "visits")}.`,
    );
  }
  if (result.failed.length > 0) {
    parts.push(`Left waiting, not entered: ${result.failed.map((entry) => `${entry.name} (${entry.error})`).join("; ")}.`);
  }
  if (result.alreadyDecided.length > 0) {
    parts.push(`${plural(result.alreadyDecided.length, "visit was", "visits were")} already decided and left as ${result.alreadyDecided.length === 1 ? "it was" : "they were"}.`);
  }
  if (result.closed.length > 0) {
    const accepted = result.closed.filter((entry) => entry.status === "accepted").length;
    const rejected = result.closed.length - accepted;
    const bits = [accepted > 0 ? `${accepted} accepted` : null, rejected > 0 ? `${rejected} rejected` : null].filter(Boolean).join(", ");
    parts.push(`${plural(result.closed.length, "day", "days")} closed with ${result.closed.length === 1 ? "its" : "their"} last visit (${bits}); the person was told in the app.`);
  }
  return parts.join(" ") || "Nothing was decided.";
}

function ClaimRow({
  checked,
  claim,
  onToggle,
  tickable,
}: {
  checked: boolean;
  claim: VisitClaim;
  onToggle?: () => void;
  tickable: boolean;
}) {
  const body = (
    <span className="min-w-0 flex-1 space-y-1">
      <span className="block break-words text-sm font-bold text-slate-900">{claim.customerName}</span>
      {claim.customerSpeciality ? <span className="block break-words text-xs text-slate-500">{claim.customerSpeciality}</span> : null}
      <span className="flex flex-wrap gap-1.5">
        <span className={cn(CHIP, STATUS_CHIP[claim.status])}>{VISIT_CLAIM_STATUS_LABELS[claim.status]}</span>
        <span className={cn(CHIP, claim.onPlan ? "border-sky-300 bg-sky-50 text-sky-800" : "border-amber-300 bg-amber-50 text-amber-800")}>
          {claim.onPlan ? "On that day's plan" : "Not on that day's plan"}
        </span>
      </span>
      <span className="block break-words text-sm text-slate-700">
        <span className="font-black text-slate-500">Why not logged: </span>
        {visitClaimAnswerText(claim)}
      </span>
      {claim.comment ? (
        <span className="block whitespace-pre-wrap break-words text-sm text-slate-700">
          <span className="font-black text-slate-500">Comment: </span>
          {claim.comment}
        </span>
      ) : null}
      {claim.decisionNote ? (
        <span className="block whitespace-pre-wrap break-words text-sm text-slate-900">
          <span className="font-black text-slate-500">Reply: </span>
          {claim.decisionNote}
        </span>
      ) : null}
      {claim.entryNote ? (
        <span className="block break-words text-xs font-semibold text-slate-500">On the record: {claim.entryNote}</span>
      ) : null}
    </span>
  );
  return (
    <li className={cn("border", checked ? "border-orange-500" : "border-slate-200")}>
      {tickable && onToggle ? (
        <label className={cn("flex cursor-pointer items-start gap-3 px-3 py-2.5", checked ? "bg-orange-50" : "bg-white")}>
          <input checked={checked} className={cn(phxCheckInputClassName, "mt-0.5")} onChange={onToggle} type="checkbox" />
          {body}
        </label>
      ) : (
        <div className="flex items-start gap-3 bg-white px-3 py-2.5">{body}</div>
      )}
    </li>
  );
}

/**
 * The decider: every request's visits, a tick on each one still waiting, one optional reply and Approve or Reject
 * for everything ticked. `showPerson` heads each request with the person and the day (the inbox's queue).
 */
export function VisitClaimsDecider({
  caseHref,
  name,
  onDecided,
  requests,
  showPerson,
}: {
  caseHref?: (disputeId: string) => string;
  name: string;
  onDecided: (result: VisitClaimsDecision, decision: "approve" | "reject") => void;
  requests: VisitClaimRequest[];
  showPerson: boolean;
}) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [outcome, setOutcome] = useState<{ text: string; tone: "done" | "error" } | null>(null);
  const waitingIds = useMemo(
    () => requests.flatMap((request) => request.claims.filter((claim) => claim.status === "pending").map((claim) => claim.id)),
    [requests],
  );
  // A tick on a visit that is no longer waiting (decided meanwhile, then re-read) is dropped, so the count is true.
  const live = ticked.filter((id) => waitingIds.includes(id));
  const allTicked = waitingIds.length > 0 && live.length === waitingIds.length;
  const noteId = `${name}-reply`;

  function toggle(id: string) {
    setOutcome(null);
    setTicked((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  }

  async function decide(decision: "approve" | "reject") {
    if (live.length === 0) return;
    setBusy(decision);
    setOutcome(null);
    try {
      const response = await fetch("/api/private-calendar/visit-claims", {
        body: JSON.stringify({ claimIds: live, decision, note: note.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Unable to decide these visits.");
      const result = payload.data as VisitClaimsDecision;
      setOutcome({ text: outcomeText(result, decision), tone: result.failed.length > 0 ? "error" : "done" });
      setTicked([]);
      setNote("");
      onDecided(result, decision);
    } catch (error) {
      setOutcome({ text: saveFailureMessage(error, "Unable to decide these visits."), tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {requests.map((request) => (
        <div className="space-y-2" key={request.disputeId}>
          {showPerson ? (
            <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-black text-slate-900">
              <span className="break-words">{request.employeeName ?? "Name not on file"}</span>
              <span className="text-xs font-semibold text-slate-500">{explainDayLabel(request.date)}</span>
              {caseHref ? (
                <Link className="text-xs font-bold text-slate-600 underline underline-offset-2 hover:text-orange-600" href={caseHref(request.disputeId)}>
                  Open the case
                </Link>
              ) : null}
            </p>
          ) : null}
          <ul className="space-y-2">
            {request.claims.map((claim) => (
              <ClaimRow
                checked={live.includes(claim.id)}
                claim={claim}
                key={claim.id}
                onToggle={() => toggle(claim.id)}
                tickable={claim.status === "pending"}
              />
            ))}
          </ul>
        </div>
      ))}

      {waitingIds.length > 0 ? (
        <div className="space-y-3 border border-slate-200 bg-slate-50 p-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-800">
            <input
              checked={allTicked}
              className={phxCheckInputClassName}
              onChange={() => {
                setOutcome(null);
                setTicked(allTicked ? [] : waitingIds);
              }}
              type="checkbox"
            />
            Tick every visit still waiting ({waitingIds.length})
          </label>
          <p className="text-sm font-semibold text-slate-600">
            <span className="font-black text-emerald-800">Approve</span> enters each ticked visit as planned, and it counts
            at once (a customer not validated yet counts once validated).{" "}
            <span className="font-black text-red-800">Reject</span> leaves it off the record. A day closes itself when its
            last visit is decided.
          </p>
          <div>
            <label className={phxLabelClassName} htmlFor={noteId}>
              Reply <span className="font-semibold normal-case tracking-normal text-slate-500">(optional, shown on each ticked visit)</span>
            </label>
            <textarea
              className={phxTextareaClassName}
              id={noteId}
              maxLength={UNLOGGED_COMMENT_MAX_CHARS}
              onChange={(event) => setNote(event.target.value)}
              placeholder="What you found when you checked"
              rows={2}
              value={note}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className={phxButtonApproveClassName} disabled={busy !== null || live.length === 0} onClick={() => decide("approve")} type="button">
              {busy === "approve" ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : <Check aria-hidden className="h-3.5 w-3.5" />}
              Approve {live.length > 0 ? plural(live.length, "visit", "visits") : "ticked"}
            </button>
            <button className={phxButtonDangerClassName} disabled={busy !== null || live.length === 0} onClick={() => decide("reject")} type="button">
              {busy === "reject" ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : <X aria-hidden className="h-3.5 w-3.5" />}
              Reject {live.length > 0 ? plural(live.length, "visit", "visits") : "ticked"}
            </button>
          </div>
        </div>
      ) : null}

      {outcome ? (
        <p
          className={cn(
            "break-words border px-3 py-2 text-sm font-semibold",
            outcome.tone === "done" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900",
          )}
          role="status"
        >
          {outcome.text}
        </p>
      ) : null}
    </div>
  );
}

function PanelShell({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="border border-slate-200 bg-white shadow-sm">
      <h3 className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-700">{title}</h3>
      <div className="p-4">{children}</div>
    </section>
  );
}

function ReadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-rose-800">
      <span className="min-w-0 flex-1 break-words">{message}</span>
      <button className={phxButtonGhostClassName} onClick={onRetry} type="button">
        <RefreshCw aria-hidden className="h-3.5 w-3.5" />
        Try again
      </button>
    </div>
  );
}

/**
 * One calendar case's visits, in the Dispute Center: the person reads each answer, the Super Admin decides while the
 * request is open. Draws nothing on a request that names no visit. `onCounts` tells the case how many still wait,
 * so it can hold back the day-level decision while the visits decide the day.
 */
export function VisitClaimsCasePanel({
  disputeId,
  onCounts,
  onDecided,
}: {
  disputeId: string;
  onCounts?: (counts: { total: number; waiting: number }) => void;
  onDecided?: () => void;
}) {
  const [version, setVersion] = useState(0);
  const read = useFetched<VisitClaimsForCase>(`/api/dispute-center/cases/calendar/${encodeURIComponent(disputeId)}/visit-claims`, version);
  const total = read.state === "ready" ? read.data.claims.length : null;
  const waiting = read.state === "ready" ? read.data.claims.filter((claim) => claim.status === "pending").length : null;
  // Told only when the counts change, so a parent that re-renders on them never loops.
  const reported = useRef<string | null>(null);

  useEffect(() => {
    if (total === null || waiting === null) return;
    const counts = `${total}:${waiting}`;
    if (reported.current === counts) return;
    reported.current = counts;
    onCounts?.({ total, waiting });
  }, [onCounts, total, waiting]);

  if (read.state === "loading") return null;
  if (read.state === "error") {
    return (
      <PanelShell title="Visits not logged on Phoenix">
        <ReadFailed message={read.message} onRetry={() => setVersion((current) => current + 1)} />
      </PanelShell>
    );
  }
  const { canDecide, claims, date } = read.data;
  if (claims.length === 0) return null;
  const title = `Visits not logged on Phoenix · ${explainDayLabel(date)}`;

  if (canDecide) {
    return (
      <PanelShell title={title}>
        <VisitClaimsDecider
          name={`case-${disputeId}`}
          onDecided={() => {
            setVersion((current) => current + 1);
            onDecided?.();
          }}
          requests={[{ claims, date, disputeId, employeeHrId: "", employeeName: null }]}
          showPerson={false}
        />
      </PanelShell>
    );
  }
  return (
    <PanelShell title={title}>
      <p className="mb-3 text-sm font-semibold text-slate-600">
        Each visit is decided on its own. An approved visit is on the record; the reply, when there is one, is under it.
      </p>
      <ul className="space-y-2">
        {claims.map((claim) => (
          <ClaimRow checked={false} claim={claim} key={claim.id} tickable={false} />
        ))}
      </ul>
    </PanelShell>
  );
}

/**
 * The calendar inbox's queue: every visit still waiting, across requests, oldest first. Draws nothing when none
 * waits. `onClosed` hands back the requests a decision closed, so the inbox drops them.
 */
export function VisitClaimsQueue({
  caseHref,
  onClosed,
}: {
  caseHref?: (disputeId: string) => string;
  onClosed?: (disputeIds: string[]) => void;
}) {
  const [version, setVersion] = useState(0);
  // What the last press did, kept here so it still reads after the queue empties and the decider is gone.
  const [lastOutcome, setLastOutcome] = useState<string | null>(null);
  const read = useFetched<VisitClaimRequest[]>("/api/private-calendar/visit-claims", version);

  if (read.state === "loading") return null;
  if (read.state === "error") {
    return (
      <div className="border-b border-slate-200 px-5 py-3">
        <ReadFailed message={read.message} onRetry={() => setVersion((current) => current + 1)} />
      </div>
    );
  }
  const requests = read.data;
  if (requests.length === 0) {
    return lastOutcome ? (
      <p className="break-words border-b border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-semibold text-emerald-800" role="status">
        {lastOutcome} No visit is waiting now.
      </p>
    ) : null;
  }
  const waiting = requests.reduce((sum, request) => sum + request.claims.filter((claim) => claim.status === "pending").length, 0);
  const people = new Set(requests.map((request) => request.employeeHrId)).size;

  return (
    <div className="border-b border-slate-200">
      <div className="border-b border-slate-200 bg-slate-100 px-5 py-2.5">
        <h3 className="flex items-center gap-2 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-700">
          <span aria-hidden className="h-2 w-2 shrink-0 bg-orange-600" />
          Visits waiting for your decision
          <span className="tabular-nums text-slate-500">· {waiting}</span>
        </h3>
        <p className="mt-0.5 pl-4 text-xs font-semibold text-slate-500">
          {plural(waiting, "visit", "visits")} from {plural(people, "person", "people")}, each picked from their own list
          with why it was not logged. Tick any number, across people, and answer them with one press.
        </p>
      </div>
      <div className="px-5 py-4">
        <VisitClaimsDecider
          caseHref={caseHref}
          name="visit-queue"
          onDecided={(result, decision) => {
            setLastOutcome(outcomeText(result, decision));
            setVersion((current) => current + 1);
            if (result.closed.length > 0) onClosed?.(result.closed.map((entry) => entry.disputeId));
          }}
          requests={requests}
          showPerson
        />
      </div>
    </div>
  );
}
