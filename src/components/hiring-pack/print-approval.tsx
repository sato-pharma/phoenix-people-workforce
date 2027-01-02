"use client";

// Printing waits for the required hiring papers (rules: src/lib/hiring-pack/print-approval.ts). Two pieces:
//   PrintApprovalBand  — what the asker reads on a person who is not open yet, with the button that asks.
//   PrintApprovalsPanel — the HR Manager's tab on HR Forms: what waits, Approve and Reject, and the route drawn.

import { Loader2, Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { ApprovalRoutes } from "@/components/approval-charts/approval-routes";
import { APPROVAL_ACTION_LABEL, approvalActionClassName } from "@/components/approvals-hub/approval-action-kit";
import { Button } from "@/components/ui/button";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import type { PrintLock, WaitingPrintRequest } from "@/lib/hiring-pack/print-approval";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";

const ROUTE = "/api/hiring-pack/print-requests";

async function answer<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.message ?? `Request failed (${response.status}).`);
  return body;
}

/** Read live at every press: an approval given a minute ago opens the print with no refresh. */
export async function readPrintLock(hrId: string): Promise<PrintLock> {
  const response = await fetch(`${ROUTE}?hrId=${encodeURIComponent(hrId)}`, { cache: "no-store" });
  return (await answer<{ lock: PrintLock }>(response)).lock;
}

export function PrintApprovalBand({
  document,
  hrId,
  lock,
  onLock,
  person,
}: {
  /** The paper on screen, so the HR Manager reads what was wanted. */
  document: string | null;
  hrId: string;
  lock: Extract<PrintLock, { locked: true }>;
  onLock: (lock: PrintLock) => void;
  person: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = lock.request?.status === "pending";

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(ROUTE, {
        body: JSON.stringify({ document, hrId }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      onLock((await answer<{ lock: PrintLock }>(response)).lock);
    } catch (cause) {
      setError(saveFailureMessage(cause, "The request could not be sent."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div aria-live="polite" className="mb-4 flex flex-col gap-3 border border-phx-accent-line bg-phx-accent/10 px-4 py-3">
      <div className="flex items-start gap-2">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-phx-accent-press" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-phx-ink">
            {waiting
              ? `Waiting for the HR Manager to approve printing for ${person}`
              : `${person} cannot be printed yet`}
          </p>
          {lock.request?.status === "rejected" ? (
            <p className="mt-1 text-sm font-semibold text-phx-ink">The HR Manager refused the last request.</p>
          ) : null}
          <p className="mt-1 text-sm text-phx-ink-soft">
            {lock.missing.length === 1 ? "1 required document is" : `${lock.missing.length} required documents are`} missing:{" "}
            {lock.missing.join(", ")}.
          </p>
          {error ? <p className="mt-1 text-sm font-bold text-rose-700">{error}</p> : null}
        </div>
      </div>
      {waiting ? null : (
        <Button className="h-10 gap-2 self-start" disabled={busy} onClick={() => void ask()} type="button">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {lock.request?.status === "rejected" ? "Ask again" : "Ask to print"}
        </Button>
      )}
    </div>
  );
}

export function PrintApprovalsPanel() {
  const [requests, setRequests] = useState<WaitingPrintRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(ROUTE, { cache: "no-store" });
      setRequests((await answer<{ requests: WaitingPrintRequest[] }>(response)).requests);
      setError(null);
    } catch (cause) {
      setError(readFailureMessage(cause, "The print requests could not be read."));
    }
  }, []);

  useEffect(() => {
    // Off the effect's own turn: no synchronous state write here (react-hooks/set-state-in-effect).
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const decide = async (id: string, decision: "approved" | "rejected") => {
    setBusy(id);
    setError(null);
    try {
      const response = await fetch(ROUTE, {
        body: JSON.stringify({ decision, id }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });
      setRequests((await answer<{ requests: WaitingPrintRequest[] }>(response)).requests);
    } catch (cause) {
      setError(saveFailureMessage(cause, "The answer could not be saved."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {error ? (
        <AdminCallout tone="danger">
          <span className="flex-1">{error}</span>
          <Button className="h-9" onClick={() => void load()} type="button" variant="outline">
            Try again
          </Button>
        </AdminCallout>
      ) : null}

      {requests === null ? (
        error ? null : <p className="text-sm text-phx-ink-soft">Reading the requests</p>
      ) : requests.length === 0 ? (
        <p className="border border-phx-line bg-white px-4 py-6 text-sm text-phx-ink-soft">No request is waiting.</p>
      ) : (
        <ul className="flex flex-col border border-phx-line bg-white">
          {requests.map((request) => (
            <li
              className="flex flex-col gap-3 border-b border-phx-line px-4 py-4 last:border-b-0 lg:flex-row lg:items-center"
              key={request.id}
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-black text-phx-ink">{request.employee}</p>
                <p className="mt-0.5 text-sm text-phx-ink-soft">
                  {request.askedBy} asked on {cairoDateTime12h(request.askedAt)}
                  {request.paper ? (
                    <>
                      {" "}
                      for <span dir="auto">{request.paper}</span>
                    </>
                  ) : null}
                  . Approving opens all of this person&apos;s papers.
                </p>
                <p className="mt-1 text-sm text-phx-ink">Missing when asked: {request.missing.join(", ")}.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  className={approvalActionClassName("approve")}
                  disabled={busy !== null}
                  onClick={() => void decide(request.id, "approved")}
                  type="button"
                >
                  {busy === request.id ? APPROVAL_ACTION_LABEL.working : APPROVAL_ACTION_LABEL.approve}
                </button>
                <button
                  className={approvalActionClassName("reject")}
                  disabled={busy !== null}
                  onClick={() => void decide(request.id, "rejected")}
                  type="button"
                >
                  {APPROVAL_ACTION_LABEL.reject}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ApprovalRoutes chart="hr_form_prints" />
    </div>
  );
}
