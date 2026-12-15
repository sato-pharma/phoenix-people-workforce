import assert from "node:assert/strict";

import { getPayrollAwaitingPublish } from "../src/lib/automated-payroll/awaiting-publish.ts";
import { systemAccessContext } from "../src/lib/auth/permissions.ts";
import { getContractRenewalDashboardData } from "../src/lib/contracts/service.ts";
import { getEmployeeDirectoryRows } from "../src/lib/employees/employee-directory.ts";
import { withPostgrestStandIn, type Row, type Seen } from "./support/postgrest-stand-in.ts";

/**
 * 🔒 THE TWO NEEDS YOU SOURCES THAT KEPT TIMING OUT ASK THEIR INDEPENDENT READS TOGETHER (owner,
 * 2026-12-15: "Fix both sources").
 *
 * WHY. Needs You races every source against 8 seconds. Alone, no source comes near it (payroll
 * 2.5 s, contract renewals 0.6 s, measured against production on 15 Dec). But on a busy minute every
 * database request costs 4-5x — 22:24 on 14 Dec carried 813 requests in the minute, median 684 ms —
 * and a source that asks its reads ONE AFTER ANOTHER pays that once per round trip. Contract renewals
 * was 8 of the board's 10 timeouts in the 30 days to 15 Dec, payroll the one at 03:50 on the 15th.
 *
 * WHAT IS COUNTED: ROUNDS, NOT MILLISECONDS. Every request the code makes is held and released in
 * batches — whatever was asked while the previous batch was being answered goes out together — so
 * the number of batches is the length of the read chain, the thing a slow minute multiplies. A clock
 * would make this test as flaky as the board it protects.
 */

/** Runs `body` with every database request held and released in rounds; returns how many rounds. */
async function countRounds(body: () => Promise<void>): Promise<{ rounds: number; requests: number }> {
  const answer = globalThis.fetch;
  let rounds = 0;
  let requests = 0;
  let waiting: Array<() => void> = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const release = () => {
    timer = null;
    const batch = waiting;
    waiting = [];
    rounds += 1;
    for (const go of batch) go();
  };
  globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
    new Promise<Response>((resolve, reject) => {
      requests += 1;
      waiting.push(() => answer(input, init).then(resolve, reject));
      timer ??= setTimeout(release, 20);
    })) as typeof fetch;
  try {
    await body();
  } finally {
    globalThis.fetch = answer;
  }
  return { rounds, requests };
}

const reads = (seen: Seen[]) => seen.filter((entry) => entry.kind === "read").map((entry) => entry.table).sort();

export async function runNeedsYouReadsSideBySideTests() {
  // ── PAYROLL. One month waiting to publish, three published months with held people. ──────────
  // In a row this was open runs → their held rows → the published record → the published months →
  // the months by id → each published month's settlements ONE BY ONE → releases → corrections →
  // entered: 11 rounds here, one more per published month. Together it is 3.
  const published = ["run-aug", "run-sep", "run-oct"];
  const payrollTables = (): Record<string, Row[]> => ({
    automated_payroll_runs: [
      { id: "run-nov", month: 11, year: 2026, phase: "ready", part2_confirmed_at: "2026-12-10T08:00:00Z" },
      { id: "run-aug", month: 8, year: 2026, phase: "published" },
      { id: "run-sep", month: 9, year: 2026, phase: "published" },
      { id: "run-oct", month: 10, year: 2026, phase: "published" },
    ],
    automated_payroll_draft_rows: [{ run_id: "run-nov", on_hold: true }],
    automated_payroll_audit: published.map((runId, index) => ({
      run_id: runId,
      action: "published",
      created_at: `2026-${String(9 + index).padStart(2, "0")}-05T08:00:00Z`,
      detail: { held: [] },
    })),
  });

  let payroll: Awaited<ReturnType<typeof getPayrollAwaitingPublish>> | null = null;
  const payrollSeen = await withPostgrestStandIn({ tables: payrollTables() }, async () => {
    const counted = await countRounds(async () => {
      payroll = await getPayrollAwaitingPublish(systemAccessContext);
    });
    assert.ok(counted.requests > 0, "the round counter must see the payroll reads, or it proves nothing");
    assert.ok(
      counted.rounds <= 4,
      `payroll's reads must be asked together — ${counted.rounds} rounds for ${counted.requests} requests ` +
        "(in a row it was 11 here, plus one per published month)",
    );
  });
  assert.equal(payroll!.ready.length, 1, "the same answer: November is waiting to publish");
  assert.equal(payroll!.ready[0]!.heldCount, 1, "with its one held row");
  for (const runId of published) {
    assert.ok(
      payrollSeen.some((entry) => entry.table === "automated_payroll_held_settlements" && entry.params.toString().includes(runId)),
      `every published month's settlements are still read (${runId})`,
    );
  }

  // ── CONTRACT RENEWALS. 120 people, so the recommendations are three chunks of renewal dates. ───
  // In a row this was the employee list → the two contract tables → each chunk ONE BY ONE. Together
  // the contract tables ride beside the employee list and the chunks go out at once: one round more
  // than the employee list itself takes.
  const employees: Row[] = Array.from({ length: 120 }, (_, index) => {
    const day = new Date(Date.UTC(2020, 0, 1 + index * 3));
    return {
      hr_id: `T-${index + 1}`,
      full_name: `Test Person ${index + 1}`,
      employment_status: "active",
      hire_date: day.toISOString().slice(0, 10),
    };
  });

  let directoryRounds = 0;
  await withPostgrestStandIn({ tables: { employees: employees.map((row) => ({ ...row })) } }, async () => {
    directoryRounds = (await countRounds(async () => void (await getEmployeeDirectoryRows()))).rounds;
  });
  assert.ok(directoryRounds > 0, "the employee list is read through the counter");

  let dashboard: Awaited<ReturnType<typeof getContractRenewalDashboardData>> | null = null;
  const contractSeen = await withPostgrestStandIn(
    { tables: { employees: employees.map((row) => ({ ...row })) } },
    async () => {
      const counted = await countRounds(async () => {
        dashboard = await getContractRenewalDashboardData(undefined);
      });
      assert.ok(
        counted.rounds <= directoryRounds + 1,
        `contract renewals must read its tables beside the employee list and every recommendation chunk at ` +
          `once — ${counted.rounds} rounds where the employee list alone is ${directoryRounds} ` +
          `(in a row it was ${directoryRounds} + 1 + one per chunk)`,
      );
    },
  );
  assert.equal(dashboard!.rows.length, 120, "the same answer: every active person has a row");
  const chunkReads = contractSeen.filter((entry) => entry.table === "contract_renewal_manager_recommendations");
  assert.equal(chunkReads.length, 3, "120 renewal dates are still read as three chunks of 50");
  assert.ok(reads(contractSeen).includes("employee_contracts"), "the contracts are still read");
  assert.ok(reads(contractSeen).includes("contract_renewal_requests"), "and the open requests");
}
