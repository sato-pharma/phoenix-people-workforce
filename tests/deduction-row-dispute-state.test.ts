import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  dailyRowDispute,
  monthRowDispute,
  selectRowDisputes,
  type RowDailyDisputeRow,
  type RowDisputeCandidate,
} from "../src/lib/dispute-center/row-disputes.ts";
import type { DisputeCaseEvent } from "../src/lib/dispute-center/types.ts";

/**
 * Owner, 2026-12-09, looking at the CRM tab of the Deductions module: "if a deduction is appeared and it
 * was disputed show this and show the approval on the dispute either approval or refuse … in the same
 * screen I am opening".
 *
 *   1. A deduction's own dispute reads on its row exactly as the Dispute Center reads it: not decided
 *      yet, accepted, rejected, reduced — and open again once reopened.
 *   2. A dispute on a daily deduction released for the same person, type and day reads on the month row
 *      that holds that day, and on no other row.
 *   3. A row nobody disputed carries nothing.
 *   4. The candidates route joins it, a failed read is SAID rather than shown as "no dispute", and the
 *      tab draws it on the desktop row and on the phone card.
 */

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

function candidate(over: Partial<RowDisputeCandidate> = {}): RowDisputeCandidate {
  return {
    category: "crm",
    dates: ["2026-11-19"],
    decisionDecidedAt: null,
    decisionStatus: null,
    employeeHrId: "CN-0044",
    hasActiveLine: false,
    id: "cand-1",
    unit: "days",
    ...over,
  };
}

let eventSeq = 0;
function event(eventType: DisputeCaseEvent["eventType"], createdAt: string, over: Partial<DisputeCaseEvent> = {}): DisputeCaseEvent {
  eventSeq += 1;
  return {
    actorHrId: "B-10",
    actorName: "Omayma Gaweesh",
    actorRole: "Super Admin",
    createdAt,
    details: {},
    eventType,
    id: `event-${eventSeq}`,
    note: null,
    ...over,
  };
}

function dailyRow(over: Partial<RowDailyDisputeRow> = {}): RowDailyDisputeRow {
  return {
    category: "crm",
    created_at: "2026-11-20T09:00:00Z",
    dates: ["2026-11-19"],
    decided_at: null,
    decided_by_hr_id: null,
    decision_note: null,
    employee_hr_id_compact: "cn0044",
    id: "daily-1",
    status: "open",
    ...over,
  };
}

const OPENED = "2026-11-21T10:00:00Z";

export function runDeductionRowDisputeStateTests(): void {
  // 1. THE DEDUCTION'S OWN DISPUTE.
  {
    assert.equal(monthRowDispute({ candidate: candidate(), events: [], openedAt: null }), null, "no thread, no dispute");

    const open = monthRowDispute({ candidate: candidate(), events: [], openedAt: OPENED });
    assert.equal(open?.standing, "open", "a thread nobody decided is open");
    assert.equal(open?.label, "Disputed — not decided yet");
    assert.equal(open?.kind, "deduction");
    assert.equal(open?.ref, "cand-1", "the Dispute Center opens the case by the candidate id");
    assert.equal(open?.decidedAt, null);

    // The row in his screenshot: cleared by an ACCEPTED dispute, which the tab could not tell from a
    // deduction he cleared himself.
    const accepted = monthRowDispute({
      candidate: candidate({ decisionStatus: "Do Not Take Action" }),
      events: [event("decided", "2026-11-22T20:58:27Z", { details: { outcome: "accept" }, note: "He was on a double visit." })],
      openedAt: OPENED,
    });
    assert.equal(accepted?.standing, "accepted");
    assert.equal(accepted?.label, "Dispute accepted");
    assert.equal(accepted?.decidedAt, "2026-11-22T20:58:27Z", "the decision's own time, not the thread's");
    assert.equal(accepted?.decidedByName, "Omayma Gaweesh");
    assert.equal(accepted?.note, "He was on a double visit.");
    assert.equal(accepted?.reopenRequested, false);

    const rejected = monthRowDispute({
      candidate: candidate({ decisionStatus: "Approved for Payroll" }),
      events: [event("decided", "2026-11-22T21:00:00Z", { details: { outcome: "reject" } })],
      openedAt: OPENED,
    });
    assert.equal(rejected?.standing, "rejected");
    assert.equal(rejected?.label, "Dispute rejected");

    const reduced = monthRowDispute({
      candidate: candidate({ dates: ["2026-11-18", "2026-11-19"], decisionStatus: "Approved for Payroll" }),
      events: [event("decided", "2026-11-22T21:00:00Z", { details: { outcome: "reduce", reducedTo: 0.5 } })],
      openedAt: OPENED,
    });
    assert.equal(reduced?.standing, "reduced");
    assert.equal(reduced?.label, "Dispute reduced to 0.5 day", "a reduce names what is still charged");

    const reducedMoney = monthRowDispute({
      candidate: candidate({ decisionStatus: "Approved for Payroll", unit: "amount" }),
      events: [event("decided", "2026-11-22T21:00:00Z", { details: { outcome: "reduce", reducedTo: 250 } })],
      openedAt: OPENED,
    });
    assert.equal(reducedMoney?.label, "Dispute reduced to 250.00 EGP", "an amount deduction is reduced in money");

    // The NEWEST decision is the one on the row: accepted first, then reopened and rejected.
    const redecided = monthRowDispute({
      candidate: candidate({ decisionStatus: "Approved for Payroll" }),
      events: [
        event("decided", "2026-11-22T10:00:00Z", { details: { outcome: "accept" } }),
        event("reopened", "2026-11-23T10:00:00Z"),
        event("decided", "2026-11-24T10:00:00Z", { details: { outcome: "reject" } }),
      ],
      openedAt: OPENED,
    });
    assert.equal(redecided?.standing, "rejected", "an older accept never outlives a later reject");

    const reopened = monthRowDispute({
      candidate: candidate({ decisionStatus: "Do Not Take Action" }),
      events: [event("decided", "2026-11-22T10:00:00Z", { details: { outcome: "accept" } }), event("reopened", "2026-11-23T10:00:00Z")],
      openedAt: OPENED,
    });
    assert.equal(reopened?.standing, "open", "a reopened dispute is not decided, whatever it was before");
    assert.equal(reopened?.decidedAt, null);

    const asked = monthRowDispute({
      candidate: candidate({ decisionStatus: "Approved for Payroll" }),
      events: [event("decided", "2026-11-22T10:00:00Z", { details: { outcome: "reject" } }), event("reopen_requested", "2026-11-25T10:00:00Z")],
      openedAt: OPENED,
    });
    assert.equal(asked?.standing, "rejected", "a request to reopen does not undo the decision");
    assert.equal(asked?.reopenRequested, true, "but the row says the employee asked");

    const interrupted = monthRowDispute({
      candidate: candidate(),
      events: [event("decision_interrupted", "2026-11-22T10:00:00Z")],
      openedAt: OPENED,
    });
    assert.equal(interrupted?.standing, "needs_attention", "a half-finished decision reads neither open nor decided");

    // Decided before events existed: the Dispute Center calls a cancelled deduction with no event decided.
    const old = monthRowDispute({
      candidate: candidate({ decisionDecidedAt: "2026-10-01T08:00:00Z", decisionStatus: "Do Not Take Action" }),
      events: [],
      openedAt: "2026-09-30T08:00:00Z",
    });
    assert.equal(old?.standing, "accepted");
    assert.equal(old?.decidedAt, "2026-10-01T08:00:00Z", "with no event, the module's own decision gives the time");
    const stillOnPayslip = monthRowDispute({
      candidate: candidate({ decisionStatus: "Do Not Take Action", hasActiveLine: true }),
      events: [],
      openedAt: OPENED,
    });
    assert.equal(stillOnPayslip?.standing, "open", "a line still on the payslip is not a settled case");
    const approvedNoEvent = monthRowDispute({ candidate: candidate({ decisionStatus: "Approved for Payroll" }), events: [], openedAt: OPENED });
    assert.equal(approvedNoEvent?.standing, "open", "an approval made on the tab never answers a dispute");
  }

  // 2. A DISPUTE ON A RELEASED DAILY DEDUCTION, ON THE MONTH ROW THAT HOLDS ITS DAY.
  {
    const base = { decidedByName: null, events: [] as DisputeCaseEvent[] };
    assert.equal(dailyRowDispute({ ...base, candidate: candidate({ employeeHrId: "CN-0099" }), row: dailyRow() }), null, "another person");
    assert.equal(dailyRowDispute({ ...base, candidate: candidate({ category: "finger_print" }), row: dailyRow() }), null, "another type");
    assert.equal(dailyRowDispute({ ...base, candidate: candidate({ dates: ["2026-11-20"] }), row: dailyRow() }), null, "another day");

    const open = dailyRowDispute({ ...base, candidate: candidate(), row: dailyRow() });
    assert.equal(open?.kind, "daily");
    assert.equal(open?.standing, "open");
    assert.equal(open?.ref, "daily-1", "the Dispute Center opens a daily case by the dispute's own id");

    const accepted = dailyRowDispute({
      candidate: candidate({ dates: ["2026-11-18", "2026-11-19", "2026-11-25"] }),
      decidedByName: "Omayma Gaweesh",
      events: [],
      row: dailyRow({
        dates: ["2026-11-19", "2026-11-25", "2026-11-30"],
        decided_at: "2026-11-26T12:00:00Z",
        decision_note: " Meeting confirmed. ",
        status: "accepted",
      }),
    });
    assert.equal(accepted?.standing, "accepted");
    assert.deepEqual(accepted?.dates, ["2026-11-19", "2026-11-25"], "only the days this row holds are named");
    assert.equal(accepted?.decidedAt, "2026-11-26T12:00:00Z");
    assert.equal(accepted?.decidedByName, "Omayma Gaweesh");
    assert.equal(accepted?.note, "Meeting confirmed.");

    const rejected = dailyRowDispute({
      ...base,
      candidate: candidate(),
      row: dailyRow({ decided_at: "2026-11-26T12:00:00Z", status: "rejected" }),
    });
    assert.equal(rejected?.standing, "rejected");
    assert.equal(rejected?.label, "Dispute rejected");

    // The hyphenated and the compact spelling are one person.
    const hyphen = dailyRowDispute({ ...base, candidate: candidate({ employeeHrId: "cn-0044" }), row: dailyRow() });
    assert.equal(hyphen?.standing, "open", "an HR id matches with or without its hyphen and in either case");
  }

  // 3. THE WHOLE TAB: OWN DISPUTE FIRST, DAILY AFTER, AND AN UNDISPUTED ROW ABSENT.
  {
    const rows = [candidate(), candidate({ employeeHrId: "PD-0010", id: "cand-2" }), candidate({ dates: ["2026-11-12"], id: "cand-3" })];
    const picked = selectRowDisputes({
      candidates: rows,
      dailyDecidedByNames: new Map([["daily-1", "Omayma Gaweesh"]]),
      dailyDisputes: [dailyRow({ decided_at: "2026-11-26T12:00:00Z", status: "rejected" })],
      dailyEvents: new Map(),
      monthEvents: new Map([["cand-1", [event("decided", "2026-11-22T20:58:27Z", { details: { outcome: "accept" } })]]]),
      openedAtByCandidate: new Map([["cand-1", OPENED]]),
    });
    assert.deepEqual(
      picked.get("cand-1")?.map((dispute) => `${dispute.kind}:${dispute.standing}`),
      ["deduction:accepted", "daily:rejected"],
      "a row shows its own dispute and the daily one for the same day",
    );
    assert.equal(picked.get("cand-1")?.[1]?.decidedByName, "Omayma Gaweesh");
    assert.equal(picked.has("cand-2"), false, "another person's row carries nothing");
    assert.equal(picked.has("cand-3"), false, "the same person's row for another day carries nothing");
  }

  // 4. THE ROUTE JOINS IT, SAYS WHEN IT COULD NOT, AND THE TAB DRAWS IT ON BOTH LAYOUTS.
  {
    const route = read("app/api/admin/deductions/candidates/route.ts");
    assert.match(route, /loadDeductionRowDisputes\(/, "the candidates route reads the disputes");
    assert.match(route, /disputes: rowDisputes\.get\(candidate\.id\) \?\? \[\]/, "and puts them on each row");
    assert.match(route, /catch \(error\) \{\s*disputesUnavailable = true;/, "a failed read is flagged, never swallowed into 'no dispute'");
    assert.match(route, /candidates: withPushState, disputesUnavailable/, "and the flag reaches the screen");

    const loader = read("src/lib/dispute-center/row-disputes.ts");
    assert.doesNotMatch(
      loader.slice(loader.indexOf("export async function loadDeductionRowDisputes")),
      /catch\s*[({]/,
      "the loader throws on a failed read: an empty answer would read as 'nobody disputed this'",
    );

    const screen = read("src/components/admin/deductions-workspace.tsx");
    assert.equal(screen.match(/<RowDisputeNote row=\{row\} \/>/g)?.length, 2, "drawn on the desktop row AND on the phone card");
    assert.match(screen, /setDisputesUnavailable\(Boolean\(payload\.disputesUnavailable\)\)/, "the tab keeps the flag");
    assert.match(screen, /The disputes on these deductions could not be read just now/, "and says so in words");
    assert.match(
      screen,
      /import type \{ DeductionRowDispute \} from "@\/lib\/dispute-center\/row-disputes\.ts";/,
      "type only: the database loader must never reach the browser bundle",
    );
    assert.doesNotMatch(screen, /import \{[^}]*\} from "@\/lib\/dispute-center\/row-disputes/, "no value import of the loader's file");
  }
}
