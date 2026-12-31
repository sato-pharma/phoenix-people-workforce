import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  selectAcceptedDeductionDisputes,
  type AcceptedDailyDisputeListRow,
  type AcceptedDisputeCandidateRow,
  type AcceptedDisputeCommentRow,
  type AcceptedDisputeDecisionRow,
  type AcceptedDisputeEventRow,
} from "../src/lib/dispute-center/accepted-deduction-disputes.ts";
import type { DisputeRefund } from "../src/lib/dispute-center/types.ts";

/**
 * Owner, 2026-12-09: "in deductions module show these" — the deduction disputes that were accepted,
 * with the days they were about.
 *
 * Accepting a dispute clears its deduction, and a cleared deduction leaves the Disputes tab's inbox,
 * so the Deductions module could not list what it had been talked out of. The tab's Accepted view
 * reads `selectAcceptedDeductionDisputes`:
 *
 *   1. a month-end dispute is listed only while it STANDS accepted — newest decision an accept, not
 *      reopened since, and the module's decision still "Do Not Take Action";
 *   2. the claim is the EMPLOYEE's own first words, never an HR reply;
 *   3. a released daily dispute is listed while its status is `accepted`;
 *   4. only a refund still standing is shown, and a retired row is kept and marked;
 *   5. the newest acceptance comes first;
 *   6. the screen: the route hands the list over (null when it could not be read), and the view is
 *      a fixed-share table that cannot scroll sideways.
 */

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

function candidate(over: Partial<AcceptedDisputeCandidateRow> = {}): AcceptedDisputeCandidateRow {
  return {
    category: "crm_half_day",
    dates: ["2026-10-17"],
    employee_hr_id: "B-204",
    employee_hr_id_compact: "b204",
    employee_name: "DIAA FIKRY (stamped)",
    estimated_amount: "483.87",
    id: "cand-1",
    raw_value: "0.50",
    reason: "Worked the afternoon only",
    superseded_at: null,
    unit: "days",
    ...over,
  };
}

function event(over: Partial<AcceptedDisputeEventRow> = {}): AcceptedDisputeEventRow {
  return {
    actor_hr_id: "B-10",
    case_ref: "cand-1",
    created_at: "2026-12-01T14:32:00Z",
    details: { outcome: "accept" },
    event_type: "decided",
    note: null,
    ...over,
  };
}

function decision(candidateId: string, status: string, hrNote: string | null = null): [string, AcceptedDisputeDecisionRow] {
  return [candidateId, { candidate_id: candidateId, decision_status: status, hr_note: hrNote }];
}

function comment(over: Partial<AcceptedDisputeCommentRow> = {}): AcceptedDisputeCommentRow {
  return { author_hr_id: "B-204", body: "It was a double visit.", candidate_id: "cand-1", created_at: "2026-12-01T10:16:00Z", ...over };
}

function daily(over: Partial<AcceptedDailyDisputeListRow> = {}): AcceptedDailyDisputeListRow {
  return {
    amount: "583.33",
    category: "unpaid_vacation",
    claim_text: "Something else: surgery",
    dates: ["2026-11-14"],
    days_count: "1.00",
    decided_at: "2026-12-07T13:17:00Z",
    decided_by_hr_id: "b-10",
    decision_note: null,
    employee_hr_id: "PD-0021",
    employee_hr_id_compact: "pd0021",
    employee_name: "Nawar Soad",
    id: "daily-1",
    reason: "Approved vacation is unpaid",
    status: "accepted",
    ...over,
  };
}

function refund(over: Partial<DisputeRefund> = {}): DisputeRefund {
  return {
    amount: 483.87,
    createdAt: "2026-12-01T14:32:00Z",
    id: "refund-1",
    reason: "Refund of an October 2026 deduction",
    sourceMonthKey: "2026-10",
    status: "recommended",
    targetMonthKey: "2026-11",
    ...over,
  };
}

const labels: Record<string, string> = { crm_half_day: "Half Day (CRM)", unpaid_vacation: "Unpaid Vacation" };
const names = new Map<string, string>([
  ["b-204", "Diaa Fikry"],
  ["b-10", "Omayma Gaweesh"],
]);

function select(over: Partial<Parameters<typeof selectAcceptedDeductionDisputes>[0]> = {}) {
  return selectAcceptedDeductionDisputes({
    candidates: [candidate()],
    categoryLabel: (category) => labels[category] ?? "Deduction",
    comments: [comment()],
    dailyRefunds: new Map(),
    dailyRows: [],
    decisions: new Map([decision("cand-1", "Do Not Take Action")]),
    events: [event()],
    monthlyRefunds: new Map(),
    names,
    ...over,
  });
}

export async function runDeductionsAcceptedDisputesListTests(): Promise<void> {
  // 1. WHAT STANDS ACCEPTED — and everything one row says.
  {
    const [row, ...rest] = select({ monthlyRefunds: new Map([["cand-1", [refund()]]]) });
    assert.equal(rest.length, 0);
    assert.deepEqual(row, {
      acceptedAt: "2026-12-01T14:32:00Z",
      acceptedByName: "Omayma Gaweesh",
      amount: 483.87,
      categoryLabel: "Half Day (CRM)",
      claim: "It was a double visit.",
      dates: ["2026-10-17"],
      days: 0.5,
      employeeKey: "b204",
      employeeName: "Diaa Fikry",
      kind: "deduction",
      note: null,
      reason: "Worked the afternoon only",
      ref: "cand-1",
      refund: { amount: 483.87, targetMonthKey: "2026-11" },
      retired: false,
    });

    assert.equal(select({ events: [event({ details: { outcome: "reject" } })] }).length, 0, "a rejected dispute is not listed");
    assert.equal(select({ events: [event({ details: { outcome: "reduce" } })] }).length, 0, "a reduced dispute still charges days");
    assert.equal(
      select({ events: [event(), event({ created_at: "2026-12-02T09:00:00Z", details: {}, event_type: "reopened" })] }).length,
      0,
      "a dispute reopened after its accept is open again",
    );
    assert.equal(
      select({
        events: [
          event({ created_at: "2026-11-22T19:37:00Z", details: { outcome: "reject" } }),
          event({ created_at: "2026-11-22T20:58:38Z", details: {}, event_type: "reopened" }),
          event({ created_at: "2026-11-22T20:58:59Z" }),
        ],
      })[0]?.acceptedAt,
      "2026-11-22T20:58:59Z",
      "rejected, reopened, then accepted: it stands accepted, at the time of the accept",
    );
    assert.equal(
      select({ decisions: new Map([decision("cand-1", "Approved for Payroll")]) }).length,
      0,
      "HR put the deduction back, so payroll charges it and it is not an accepted dispute",
    );
    assert.equal(select({ decisions: new Map() }).length, 0, "no decision on record is not a cleared deduction");
  }

  // 2. THE CLAIM IS THE EMPLOYEE'S OWN FIRST WORDS.
  {
    const rows = select({
      comments: [
        comment({ author_hr_id: "B-10", body: "Send the email please.", created_at: "2026-12-01T09:00:00Z" }),
        comment({ body: "Second message.", created_at: "2026-12-01T12:00:00Z" }),
        comment({ body: "  First message.  ", created_at: "2026-12-01T10:16:00Z" }),
        comment({ body: "Somebody else's deduction.", candidate_id: "cand-other", created_at: "2026-11-01T10:00:00Z" }),
      ],
    });
    assert.equal(rows[0]?.claim, "First message.", "the employee's earliest line, trimmed — an earlier HR line is not the claim");
    assert.equal(select({ comments: [] })[0]?.claim, null, "no words recorded is null, never an empty string");
    assert.equal(
      select({ candidates: [candidate({ employee_hr_id: "B-999", employee_hr_id_compact: "b999", employee_name: null })] })[0]?.employeeName,
      "Employee",
      "a person with no name on record is never shown as a code",
    );
    assert.equal(
      select({ decisions: new Map([decision("cand-1", "Do Not Take Action", "Noted")]) })[0]?.note,
      "Noted",
      "the decision's own note is kept",
    );
  }

  // 3. A RELEASED DAILY DISPUTE.
  {
    const rows = select({
      candidates: [],
      dailyRows: [daily(), daily({ id: "daily-open", status: "open" })],
      events: [],
    });
    assert.equal(rows.length, 1, "an open daily dispute is not an accepted one");
    assert.deepEqual(rows[0], {
      acceptedAt: "2026-12-07T13:17:00Z",
      acceptedByName: "Omayma Gaweesh",
      amount: 583.33,
      categoryLabel: "Unpaid Vacation",
      claim: "Something else: surgery",
      dates: ["2026-11-14"],
      days: 1,
      employeeKey: "pd0021",
      employeeName: "Nawar Soad",
      kind: "daily",
      note: null,
      reason: "Approved vacation is unpaid",
      ref: "daily-1",
      refund: null,
      retired: false,
    });
  }

  // 4. REFUNDS AND RETIRED ROWS.
  {
    assert.equal(
      select({ monthlyRefunds: new Map([["cand-1", [refund({ status: "cancelled" })]]]) })[0]?.refund,
      null,
      "a cancelled refund was taken back and is not shown",
    );
    assert.deepEqual(
      select({ monthlyRefunds: new Map([["cand-1", [refund({ id: "old", status: "cancelled" }), refund({ amount: 225 })]]]) })[0]?.refund,
      { amount: 225, targetMonthKey: "2026-11" },
      "the refund still standing is the one shown",
    );
    const retired = select({ candidates: [candidate({ superseded_at: "2026-10-12T00:00:00Z" })] });
    assert.equal(retired.length, 1, "a deduction a later collection retired is still an accepted dispute");
    assert.equal(retired[0]?.retired, true, "and it says so");
    assert.equal(select({ candidates: [candidate({ estimated_amount: null })] })[0]?.amount, null, "an unpriced deduction is null, never 0");
    assert.equal(
      select({ candidates: [candidate({ raw_value: "400", unit: "amount" })] })[0]?.days,
      null,
      "an amount deduction has no day count",
    );
    assert.deepEqual(
      select({ candidates: [candidate({ dates: ["2026-10-19", "2026-10-17", "2026-10-17", "not-a-date"] })] })[0]?.dates,
      ["2026-10-17", "2026-10-19"],
      "the days are real dates, once each, oldest first",
    );
  }

  // 5. NEWEST ACCEPTANCE FIRST, BOTH KINDS IN ONE LIST.
  {
    const rows = select({
      candidates: [candidate(), candidate({ id: "cand-2" })],
      dailyRows: [daily()],
      decisions: new Map([decision("cand-1", "Do Not Take Action"), decision("cand-2", "Do Not Take Action")]),
      events: [event(), event({ case_ref: "cand-2", created_at: "2026-12-08T20:11:00Z" })],
    });
    assert.deepEqual(
      rows.map((row) => row.ref),
      ["cand-2", "daily-1", "cand-1"],
    );
  }

  // 6. THE SCREEN.
  {
    const route = read("app/api/admin/deductions/comments/route.ts");
    assert.match(
      route,
      /listAcceptedDeductionDisputes\(\{ categoryLabel: acceptedCategoryLabel \}\)\.catch\(\(\) => null\)/,
      "a failed accepted read is handed over as null (unknown), and never takes the inbox down",
    );
    assert.match(route, /NextResponse\.json\(\{ accepted, daily, success: true, threads \}\)/, "the tab's one read carries the accepted list");
    assert.ok(
      route.indexOf("assertDeductionsReadActor(access);") < route.indexOf("listAcceptedDeductionDisputes({"),
      "the list is read only after the module's read gate",
    );

    const tab = read("src/components/admin/deductions-disputes-tab.tsx");
    assert.match(tab, /\{ count: accepted === null \? null : accepted\.length, key: "accepted", label: "Accepted" \}/, "the Accepted filter, with no count when it is unknown");
    assert.match(tab, /activeFilter === "accepted" \? \(\s*<AcceptedDisputes query=\{query\.trim\(\)\} rows=\{visibleAccepted\} \/>/, "the view is mounted");
    assert.match(tab, /if \(rows === null\) \{[\s\S]{0,400}could not be loaded/, "an unread list says so in words");
    const view = tab.slice(tab.indexOf("function AcceptedDisputes("), tab.indexOf("export function DisputesTab("));
    assert.match(view, /<table className="w-full table-fixed border-collapse">\s*<colgroup>/, "a fixed-layout table with its columns declared");
    const shares = Array.from(view.matchAll(/<col className="w-\[(\d+(?:\.\d+)?)%\]" \/>/g)).map((match) => Number(match[1]));
    assert.equal(shares.length, 5, "five columns");
    assert.equal(
      shares.reduce((sum, share) => sum + share, 0),
      100,
      "whose shares fill the table exactly",
    );
    assert.equal(/overflow-x-|min-w-\[|whitespace-nowrap|truncate|line-clamp|rounded/.test(view), false, "no sideways scroll, nothing cut short, square edges");
    assert.match(view, /@min-\[900px\]:hidden/, "cards take over when the tab is narrow");
    assert.match(tab, /href=\{`\/admin\/disputes\?kind=\$\{row\.kind\}&case=\$\{encodeURIComponent\(row\.ref\)\}`\}/, "each row opens its case in the Dispute Center");
  }
}
