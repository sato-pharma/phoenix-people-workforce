"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { LateExpensesOverview } from "@/lib/automated-payroll/late-expenses";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import { cn } from "@/lib/utils";

import { formatPayrollDay, formatPayrollMoney } from "./format";
import { LoadingLine } from "@/components/ui/loading-line";

type Props = {
  month: number;
  year: number;
  /**
   * The step below has unsaved edits. Flipping the switch reloads the step, which would drop them, so
   * the switch waits until the step is saved.
   */
  stepDirty: boolean;
  /** Called after the switch changes, so the wizard reloads the Expenses step with or without the trips. */
  onChanged: () => void;
};

type LateTrip = LateExpensesOverview["trips"][number];

const money = formatPayrollMoney;

/** "3 Sep 2026", or "3 Sep 2026 → 4 Sep 2026" for an overnight trip — the module's one way of writing a day. */
function tripDates(trip: LateTrip): string {
  const start = (trip.expenseDate ?? "").slice(0, 10);
  const end = (trip.toDate ?? "").slice(0, 10);
  if (start && end && start !== end) return `${formatPayrollDay(start)} → ${formatPayrollDay(end)}`;
  return start || end ? formatPayrollDay(start || end) : "—";
}

function route(trip: LateTrip): string {
  const from = trip.fromLocation || "—";
  const to = trip.toLocation || "—";
  return `${from} → ${to}`;
}

/**
 * Approved, not yet in a run (REC-029; owner's decision: "Switch, starts OFF").
 *
 * An outstation trip approved after its payout month was published is read by no run, so it paid nobody.
 * This panel lists every such trip from September 2026 on, and holds the switch: OFF lists them only;
 * ON adds them to this run's Expenses step for the people in this run. Which trips qualify, and how a
 * carried trip is paid exactly once, lives in `src/lib/automated-payroll/late-expenses.ts`, never here.
 */
export function LateExpensesPanel({ month, year, stepDirty, onChanged }: Props) {
  const [on, setOn] = useState(false);
  const [trips, setTrips] = useState<LateTrip[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * THE SWITCH ASKS FIRST (payroll audit 2026-11-14). Either way it clears the saved Expenses figures of
   * every open run and reopens that step, and ON adds money to this run — one stray tap did all of that.
   * Holds the position the switch was asked to move to, until HR confirms or cancels.
   */
  const [pendingSwitch, setPendingSwitch] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ month: String(month), year: String(year) });
      const res = await fetch(`/api/automated-payroll/late-expenses?${query.toString()}`);
      const data = await res.json().catch(() => {
        throw new Error(`The server did not answer properly (${res.status}).`);
      });
      if (!res.ok) throw new Error(replyMessage(data, "Failed to load the approved expenses not yet in a run."));
      setOn(data.setting?.carryLateExpenses === true);
      setTrips((data.trips ?? []) as LateTrip[]);
    } catch (loadError) {
      setError(readFailureMessage(loadError, "Failed to load the approved expenses not yet in a run."));
    } finally {
      setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const flip = async (next: boolean) => {
    if (busy || stepDirty) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/automated-payroll/settings/carry-late-expenses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ on: next }),
      });
      const data = await res.json().catch(() => {
        throw new Error(`The server did not answer properly (${res.status}). Reload to see where the switch stands.`);
      });
      // A refusal (409 while a run is in Part 2 or confirmed) says why, in its own words.
      if (!res.ok) throw new Error(replyMessage(data, "Failed to change the switch."));
      setOn(data.setting?.carryLateExpenses === true);
      onChanged();
    } catch (flipError) {
      const message = saveFailureMessage(flipError, "Failed to change the switch.");
      // A refusal can come AFTER the switch moved (a run's Expenses step that could not be reopened), so
      // read where it really stands and reload the step, then show the refusal's own words.
      await load();
      onChanged();
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const total = trips.reduce((sum, trip) => sum + trip.amount, 0);

  return (
    <div className="flex flex-col gap-3 border border-slate-200 bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-base font-black tracking-tight text-slate-900">Approved, not yet in a run</h3>
          <p className="mt-0.5 text-sm text-slate-500">
            Outstation trips approved after their payout month was already paid. No run reads that month again, so
            they are listed here. Being listed does not prove a trip was never paid: one marked for a check by hand
            may have been paid by a typed amount, and is never added to a run. Changing the switch clears the saved
            Expenses figures of every open run and reopens its Expenses step.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Switch
            checked={on}
            label="Add these trips to this run's Expenses step"
            onChange={(checked) => {
              if (busy || stepDirty) return;
              setPendingSwitch(checked);
            }}
          />
          <span className="text-sm font-semibold text-slate-800">
            {busy ? "Saving…" : on ? "ON — added to this run's Expenses step" : "OFF — listed only"}
          </span>
        </div>
      </div>

      {pendingSwitch !== null ? (
        <div
          role="alertdialog"
          aria-labelledby="late-expenses-switch-title"
          className="border border-amber-300 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          <div id="late-expenses-switch-title" className="font-black">
            {pendingSwitch ? "Add the late-approved trips to this run?" : "Take the late-approved trips out of this run?"}
          </div>
          <p className="mt-1 break-words">
            {/* Nothing listed is said in words — "The 0 trips listed here (0.00) are added" read as a broken sum
                on the October 2026 run (owner: "fix the 0-trips wording"). */}
            {pendingSwitch
              ? trips.length === 0
                ? "No late-approved trip is listed right now, so nothing is added yet. Any that is listed later is added to this run's Expenses step for the people in it. "
                : `The ${trips.length} trip${trips.length === 1 ? "" : "s"} listed here (${money(total)}) ${trips.length === 1 ? "is" : "are"} added to this run's Expenses step for the people in it. `
              : trips.length === 0
                ? "Late-approved trips are no longer added to this run's Expenses step; any that appears is only listed. "
                : "The trips listed here leave this run's Expenses step and are only listed again. "}
            The saved Expenses figures of every open run are cleared and its Expenses step reopens, so it has to be
            confirmed again.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              className="border border-orange-600 bg-orange-600 text-white hover:bg-orange-700"
              disabled={busy || stepDirty}
              onClick={() => {
                const next = pendingSwitch;
                setPendingSwitch(null);
                void flip(next);
              }}
            >
              {pendingSwitch ? "Turn the switch ON" : "Turn the switch OFF"}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setPendingSwitch(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <div className="border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div> : null}
      {stepDirty ? (
        <div className="border-l-4 border-amber-400 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          Save the changes on the step below first — changing the switch reloads it.
        </div>
      ) : null}
      {on ? (
        <div className="border-l-4 border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-600">
          Trips of people in this run are in the Expenses step below, marked as carried from their month. A trip is
          recorded as paid only when the confirmed Expenses figure covers it exactly; anyone else&apos;s stays on this
          list, and so does a trip marked as a likely duplicate or as needing a check by hand.
        </div>
      ) : null}

      {loading ? (
        <LoadingLine className="text-sm text-slate-500">Loading approved expenses…</LoadingLine>
      ) : trips.length > 0 ? (
        <>
          {/* Desktop: a fixed table that fits its width — names and routes wrap, never scroll. */}
          <table className="hidden w-full table-fixed border border-slate-200 text-sm md:table">
            <colgroup>
              <col className="w-[26%]" />
              <col className="w-[16%]" />
              <col />
              <col className="w-[16%]" />
              <col className="w-[14%]" />
            </colgroup>
            <thead className="bg-slate-900">
              <tr>
                {["Employee", "Trip date", "Route", "Payout month", "Amount"].map((label) => (
                  <th
                    key={label}
                    className={cn(
                      "px-3 py-2 text-left text-phx-xs font-bold uppercase tracking-wide text-slate-300",
                      label === "Amount" && "text-right",
                    )}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trips.map((trip, index) => (
                <tr key={trip.id} className={cn("border-b border-slate-200 align-top", index % 2 ? "bg-slate-50/60" : "bg-white")}>
                  <td className="break-words px-3 py-2 font-semibold text-slate-900">{trip.name}</td>
                  <td className="break-words px-3 py-2 text-slate-700">{tripDates(trip)}</td>
                  <td className="break-words px-3 py-2 text-slate-700">{route(trip)}</td>
                  <td className="break-words px-3 py-2 text-slate-700">
                    {trip.payoutLabel}
                    {trip.duplicateOf ? <span className="mt-1 block text-xs font-semibold text-amber-800">{trip.duplicateOf}</span> : null}
                    {trip.needsChecking ? (
                      <span className="mt-1 block text-xs text-slate-700">
                        <span className="font-black uppercase tracking-wide text-slate-900">Needs checking by hand · </span>
                        {trip.needsChecking}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">{money(trip.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Mobile: cards, as every admin table does on a phone. */}
          <div className="flex flex-col gap-2 md:hidden">
            {trips.map((trip) => (
              <div key={trip.id} className="border border-slate-200 bg-white">
                <div className="border-b border-slate-200 bg-slate-900 px-3 py-2">
                  <span className="break-words text-sm font-black tracking-tight text-white">{trip.name}</span>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 p-3 text-sm">
                  <dt className="text-[11px] font-black uppercase tracking-wide text-slate-500">Trip date</dt>
                  <dd className="break-words text-slate-800">{tripDates(trip)}</dd>
                  <dt className="text-[11px] font-black uppercase tracking-wide text-slate-500">Route</dt>
                  <dd className="break-words text-slate-800">{route(trip)}</dd>
                  <dt className="text-[11px] font-black uppercase tracking-wide text-slate-500">Payout month</dt>
                  <dd className="break-words text-slate-800">
                    {trip.payoutLabel}
                    {trip.duplicateOf ? <span className="mt-1 block text-xs font-semibold text-amber-800">{trip.duplicateOf}</span> : null}
                    {trip.needsChecking ? (
                      <span className="mt-1 block text-xs text-slate-700">
                        <span className="font-black uppercase tracking-wide text-slate-900">Needs checking by hand · </span>
                        {trip.needsChecking}
                      </span>
                    ) : null}
                  </dd>
                  <dt className="text-[11px] font-black uppercase tracking-wide text-slate-500">Amount</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">{money(trip.amount)}</dd>
                </dl>
              </div>
            ))}
          </div>

          {/* The total, one line under the table or the cards. */}
          <div className="flex items-center justify-between gap-3 border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <span className="text-[11px] font-black uppercase tracking-wide text-slate-500">
              Total · {trips.length} trip{trips.length === 1 ? "" : "s"}
            </span>
            <span className="font-black tabular-nums text-slate-900">{money(total)}</span>
          </div>
        </>
      ) : error ? null : (
        <div className="text-sm text-slate-500">No approved trip is waiting from a month already paid.</div>
      )}
    </div>
  );
}
