import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { calculateVacationPayment } from "../src/lib/vacation/calculations.ts";

function source(path: string) {
  return readFileSync(path, "utf8");
}

// Mirror of the SQL split arithmetic in phx_apply_vacation_paid_approval. It must stay
// identical to splitVacationPayment in src/lib/vacation/calculations.ts; this test guards
// against the JS<->SQL formula drifting apart. (Exact round() identity between Postgres and
// JS is validated on staging; here we validate the FORMULA the SQL ports.)
function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
function sqlMirrorSplit(entitlementDays: number, usedPaidDays: number, durationDays: number) {
  const used = round2(usedPaidDays);
  const balanceBefore = round2(Math.max(0, entitlementDays - used));
  const paid = round2(Math.min(durationDays, Math.max(0, balanceBefore)));
  const unpaid = round2(Math.max(0, durationDays - paid));
  const balanceAfter = round2(Math.max(0, balanceBefore - paid));
  const paymentStatus = unpaid > 0 && paid > 0 ? "partial" : unpaid > 0 ? "unpaid" : "paid";
  return { balanceAfter, balanceBefore, paid, paymentStatus, unpaid };
}

export function runVacationPaidApprovalAtomicTests() {
  // ---- Numeric parity: the ported SQL split must match the production JS split. ----
  const hireDate = "2000-01-01"; // long-tenured → standard accrued annual period
  const startDate = "2024-06-15";
  for (const used of [0, 3, 7.5, 20, 21, 100]) {
    for (const duration of [0.5, 1, 5, 10, 30]) {
      const res = calculateVacationPayment({
        approvedPaidDaysInPeriod: used,
        durationDays: duration,
        hireDate,
        startDate,
        vacationType: "annual",
      });
      const mirror = sqlMirrorSplit(res.entitlementDays, res.usedPaidDays, duration);
      assert.equal(res.paidDurationDays, mirror.paid, `paid mismatch used=${used} dur=${duration}`);
      assert.equal(res.unpaidDurationDays, mirror.unpaid, `unpaid mismatch used=${used} dur=${duration}`);
      assert.equal(res.paymentStatus, mirror.paymentStatus, `status mismatch used=${used} dur=${duration}`);
      assert.equal(res.balanceBeforeDays, mirror.balanceBefore, `before mismatch used=${used} dur=${duration}`);
      assert.equal(res.balanceAfterDays, mirror.balanceAfter, `after mismatch used=${used} dur=${duration}`);
    }
  }

  // ---- Migration shape: lock + CAS + period sum + split + server-only grant. ----
  const migration = source("supabase/_migrations_archive/pre-baseline-2026-07-11/20260615080500_vacation_paid_approval_atomic.sql");
  assert.match(migration, /create or replace function public\.phx_apply_vacation_paid_approval/);
  assert.match(migration, /security definer/);
  assert.match(migration, /pg_advisory_xact_lock\(hashtext\(lower\(v_employee_hr_id\)\)\)/);
  assert.match(migration, /status is distinct from p_expected_status/);
  assert.match(migration, /coalesce\(sum\(paid_duration_days\), 0\)/);
  assert.match(migration, /vacation_type in \('annual', 'emergency'\)/);
  assert.match(migration, /v_payment_status := 'partial'/);
  assert.match(migration, /v_unpaid_reason := case when v_unpaid > 0 then 'insufficient_balance'/);
  assert.match(migration, /grant execute on function public\.phx_apply_vacation_paid_approval[\s\S]*to service_role/);
  assert.match(migration, /from authenticated/);

  // ---- THE FUNCTION IN FORCE COUNTS EVERY WAY A DAY IS SPENT (31 Dec 2026). ----
  // The newest migration that defines it, whichever that is by now: a redefinition that drops a pool, the
  // earlier HR record or the carried debt approves as paid a day the request page priced as unpaid. What the
  // service sends, and that approval and price then agree, is RUN in tests/hr-decisions-rollback-and-race.test.ts (c).
  const definesIt = /create or replace function public\.phx_apply_vacation_paid_approval\(/;
  const newest = readdirSync("supabase/migrations")
    .filter((name) => name.endsWith(".sql") && definesIt.test(source(`supabase/migrations/${name}`)))
    .sort()
    .at(-1);
  assert.ok(newest && newest >= "20261231035154", `the function in force is defined by ${newest}`);
  const inForce = source(`supabase/migrations/${newest}`).replace(/\r\n/g, "\n");
  const from = inForce.search(definesIt);
  const paidApproval = inForce.slice(from, inForce.indexOf("\n$$;", from)).replace(/--[^\n]*/g, "");
  const spent = paidApproval.slice(paidApproval.indexOf("with spent as ("), paidApproval.indexOf("into v_used, v_past_days"));
  assert.equal((spent.match(/union all/g) ?? []).length, 2, "three pools: requests, leave-balance charges, payroll settlements");
  assert.match(spent, /from public\.v2_vacation_requests r\s+where lower\(r\.employee_hr_id\) = any \(v_hr_ids\)\s+and r\.status = 'approved'\s+and r\.id <> p_request_id/);
  assert.match(spent, /from public\.attendance_annual_balance_charges c\s+where v_annual_pool\s+and lower\(c\.employee_hr_id\) = any \(v_hr_ids\)/);
  assert.match(
    spent,
    /from public\.payroll_copilot_vacation_settlements s\s+where v_annual_pool\s+and s\.employee_hr_id_compact = any \(v_compact_hr_ids\)\s+and s\.settlement_method in \('balance', 'partial_balance', 'defer_to_balance'\)\s+and s\.superseded_at is null/,
  );
  assert.match(source("src/lib/vacation/service.ts"), /\.in\("settlement_method", \["balance", "partial_balance", "defer_to_balance"\]\)/, "the same three methods the price counts");
  assert.match(paidApproval, /array_append\(coalesce\(p_earlier_hr_ids, '\{\}'::text\[\]\), v_row\.employee_hr_id\)/, "his own HR ID and every earlier one");
  assert.match(paidApproval, /order by lower\(ids\.hr_id\)\) into v_hr_ids/, "in one fixed order, so two approvals cannot wait on each other");
  assert.ok(
    paidApproval.indexOf("perform pg_advisory_xact_lock(hashtext(v_lock_hr_id));") > 0 &&
      paidApproval.indexOf("perform pg_advisory_xact_lock(hashtext(v_lock_hr_id));") < paidApproval.indexOf("with spent as ("),
    "every one of them locked BEFORE the days are counted",
  );
  assert.match(paidApproval, /sum\(days\) filter \(where spent_on >= p_period_start and spent_on < p_period_end\), 0\),\s+coalesce\(sum\(days\) filter \(where spent_on >= p_past_from and spent_on < p_period_start\), 0\)/, "this leave year, and the years before it, each its own days");
  assert.match(paidApproval, /p_seen_past_days is not null and round\(v_past_days, 3\) <> round\(p_seen_past_days, 3\)[\s\S]{0,200}errcode = '40001'/, "a price made from days that have moved is refused");
  // At 2 decimals the two sides round a half apart, and the person is refused every time: the service's own total of
  // half a day taken and a 0.285 day charge.
  const seenByTheService = 0.5 + 0.285;
  assert.notEqual(Math.round(seenByTheService * 100), 79, "control: at 2 decimals it reads 0.78, where SQL's exact 0.785 reads 0.79");
  assert.equal(Math.round(seenByTheService * 1000), 785, "at 3 decimals, the ledger's own, both read 0.785");
  assert.match(paidApproval, /v_used := v_used \+ greatest\(0, coalesce\(p_carried_debt_days, 0\)\);/, "the debt carried from an earlier year is spent");
  assert.doesNotMatch(paidApproval.slice(0, paidApproval.indexOf("returns ")), /default/, "a caller that forgets the earlier record or the debt is an error, never a zero");

  // The wrapper: what a server that does not send the new four is answered with, until the deploy.
  const wrapperAt = inForce.search(/create or replace function public\.phx_apply_vacation_paid_approval_with_step\(/);
  const wrapper = inForce.slice(wrapperAt, inForce.indexOf("\n$$;", wrapperAt));
  assert.match(
    wrapper,
    /p_earlier_hr_ids text\[\] default '\{\}'::text\[\],\s+p_carried_debt_days numeric default 0,\s+p_seen_past_days numeric default null,\s+p_past_from date default null\s+\)/,
    "null, never 0, for the past days: 0 would refuse the running server's approval of anyone with leave in an earlier year",
  );
  for (const [name, body, signature] of [
    ["phx_apply_vacation_paid_approval", paidApproval, "uuid, text, text, text, text, text, timestamptz, numeric, date, date, numeric, text, text[], numeric, numeric, date"],
    ["phx_apply_vacation_paid_approval_with_step", wrapper, "uuid, text, uuid, text, text, text, text, text, timestamptz, numeric, date, date, numeric, text, text[], numeric, numeric, date"],
  ]) {
    assert.match(body, /\nsecurity definer\nset search_path = public\nas \$\$/, `${name} runs as its owner, on a fixed search path`);
    assert.ok(inForce.includes(`revoke execute on function public.${name}(${signature}) from public, anon, authenticated;`), `${name}: no browser role may call it`);
    assert.ok(inForce.includes(`grant execute on function public.${name}(${signature}) to service_role;`), `${name}: the server may`);
  }

  // ---- Every reason the code can store is one the table takes: a value it refuses fails the person's request.
  const reasons = [...readFileSync("src/lib/vacation/types.ts", "utf8").match(/export type VacationUnpaidReason = ([^;]+);/)![1].matchAll(/"([a-z_]+)"/g)].map((match) => match[1]).sort();
  assert.ok(reasons.includes("late_emergency"));
  const production = readFileSync("supabase/schema/production.sql", "utf8").match(/v2_vacation_requests_unpaid_reason_check CHECK \((.+)\)/)![1];
  assert.deepEqual([...production.matchAll(/'([a-z_]+)'::text/g)].map((match) => match[1]).sort(), reasons, "production's own CHECK holds the same reasons as the code");

  // ---- Service rewire: contended final approval routes through the atomic RPC. ----
  const service = source("src/lib/vacation/service.ts");
  assert.match(service, /const isPaidBalanceContended =/);
  // Since 13 Nov 2026 (F-HR-010) through the wrapper that writes the approver's step in the same
  // transaction (pinned in tests/hr-atomic-writes.test.ts), and hands this RPC all sixteen values.
  assert.match(service, /\.rpc\("phx_apply_vacation_paid_approval_with_step"/);
  assert.match(
    inForce,
    /perform public\.phx_apply_vacation_step_decision\([\s\S]*?from public\.phx_apply_vacation_paid_approval\([^)]*p_vacation_type,\s+p_earlier_hr_ids,\s+p_carried_debt_days,\s+p_seen_past_days,\s+p_past_from\s+\)/,
    "the wrapper decides the step, then runs the paid-balance RPC with every value it was given",
  );
  assert.match(service, /p_expected_status: input\.request\.status/);
  // Forced-unpaid and compensatory must NOT take the atomic path.
  assert.match(service, /balance\.unpaidReason !== "first_six_months"/);
  assert.match(service, /balance\.unpaidReason !== "missing_hire_date"/);
}
