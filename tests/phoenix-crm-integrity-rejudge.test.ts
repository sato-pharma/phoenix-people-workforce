import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  captureFromQueueRow,
  captureToQueueRow,
  REJUDGE_BATCH,
  REJUDGE_MAX_ATTEMPTS,
  type JudgeCaptureInput,
} from "../src/lib/phoenix-crm/server/integrity-rejudge-rules.ts";
import { judgeCapture, runIntegrityRejudge } from "../src/lib/phoenix-crm/server/location-integrity.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Phoenix CRM — a capture the location detectors could not judge in full is STORED and judged again
 * (owner, 23 Dec 2026: "prepare the stored queue version").
 *
 * A history read that failed is an empty history to the detectors, so the capture passed clean without
 * having been checked. Each case below CALLS the real judgement and the real hourly pass against the
 * shared in-memory PostgREST and reads what they wrote.
 *
 * Break direction: take `queueForRejudge` out of `judgeCapture` and case 1 fails; let the pass delete a
 * row whose read was still short and case 3 fails; let it judge against later captures and case 2 files
 * `coordinate_replay` too; stop it dropping an unreadable row and case 4 fails.
 */

const QUEUE = "phoenix_crm_integrity_rejudge";
const CASES = "phoenix_crm_location_integrity";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DOWN = { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout (expected by this test)" } };

const capture = (): JudgeCaptureInput => ({
  subjectKind: "visit",
  subjectId: id(1),
  seatId: "SEAT-PED-1",
  repHrId: "B-7",
  customerId: id(50),
  isTest: false,
  fix: { lat: 30.04441237, lon: 31.23571934, accuracyMeters: 12, capturedAt: new Date("2026-12-23T10:00:00.000Z") },
  queuedSeconds: null,
  sentByHrId: "B-7",
  deviceMocked: true,
  readerReplaced: null,
  readerFindings: [],
});

const tables = (extra: Record<string, Row[]> = {}): Record<string, Row[]> => ({
  phoenix_crm_visits: [],
  phoenix_crm_places: [],
  phoenix_crm_visit_capture_provenance: [],
  phoenix_crm_manager_visits: [],
  [CASES]: [],
  [QUEUE]: [],
  ...extra,
});

const queued = (attempts = 0): Row => ({ ...captureToQueueRow(capture()), attempts, created_at: "2026-12-23T10:00:05.000Z", last_tried_at: null });

export async function runPhoenixCrmIntegrityRejudgeTests(): Promise<void> {
  // ── 0 · the queue row carries the reading and comes back as the same capture ─────────────────────
  {
    const row = captureToQueueRow(capture());
    assert.deepEqual([row.subject_kind, row.subject_id, row.is_test], ["visit", id(1), false]);
    assert.equal("flags" in row.capture || "verdict" in row.capture, false, "a queue row holds the reading, never a verdict");
    assert.deepEqual(captureFromQueueRow(JSON.parse(JSON.stringify(row)) as Row), capture(), "and reads back as the capture that was stored");
    assert.equal(captureFromQueueRow({ ...row, capture: { ...row.capture, lat: "30.04" } }), null, "a reading that is not a number is not a capture");
    assert.equal(captureFromQueueRow({ ...row, subject_kind: "photo" }), null, "nor is a kind the queue does not hold");
    assert.equal(captureFromQueueRow(null), null);
    assert.ok(REJUDGE_MAX_ATTEMPTS >= 1 && REJUDGE_BATCH >= 1);
  }

  // ── 1 · a history read that failed every ask queues the capture, once ────────────────────────────
  {
    const standIn: StandIn = { tables: tables(), failReads: { phoenix_crm_visits: DOWN } };
    const seen = await withPostgrestStandIn(standIn, async () => {
      assert.equal(await judgeCapture(capture(), { waitsMs: [] }), "short", "the judgement says it ran short");
    });
    const writes = writesTo(seen, QUEUE);
    assert.equal(writes.length, 1, "the capture is stored to be judged again");
    const row = writtenRow(writes[0]);
    assert.deepEqual([row.subject_kind, row.subject_id], ["visit", id(1)]);
    assert.equal(writes[0].params.get("on_conflict"), "subject_kind,subject_id", "one row per capture");
    assert.match(String(writes[0].headers.get("prefer")), /resolution=ignore-duplicates/, "and a second ask changes nothing");
    assert.equal(writesTo(seen, CASES).length, 1, "what could be judged without the history — the phone's own mock flag — is still filed at once");
  }

  // ── 1b · a history read whole queues nothing ─────────────────────────────────────────────────────
  {
    const seen = await withPostgrestStandIn({ tables: tables() }, async () => {
      assert.equal(await judgeCapture(capture(), { waitsMs: [] }), "whole");
    });
    assert.equal(writesTo(seen, QUEUE).length, 0, "a judgement that read everything stores nothing");
  }

  // ── 2 · the hourly pass judges a waiting capture and removes it once every read answers ──────────
  {
    // Another rep's visit on the very same coordinate, half an hour AFTER this capture.
    const later: Row = {
      id: id(2), lat: 30.04441237, lon: 31.23571934, accuracy_meters: 12, captured_at: "2026-12-23T10:30:00.000Z",
      rep_hr_id: "B-9", customer_id: id(51), entered_by_hr_id: "B-9", is_test: false, imported_from_ireports360_at: null,
    };
    const standIn: StandIn = { tables: tables({ [QUEUE]: [queued()], phoenix_crm_visits: [later] }) };
    const seen = await withPostgrestStandIn(standIn, async () => {
      assert.deepEqual(await runIntegrityRejudge(), { taken: 1, judged: 1, stillShort: 0, dropped: 0 });
    });
    assert.equal(standIn.tables[QUEUE].length, 0, "the judged capture leaves the queue");
    const filed = writesTo(seen, CASES).map(writtenRow);
    assert.equal(filed.length, 1, "and its verdict is filed");
    assert.deepEqual(filed[0].flags, ["mock_provider"], "judged against nothing later than itself: the same coordinate half an hour AFTER it is that visit's replay to answer for, never this one's");
  }

  // ── 3 · a capture whose history is still unreadable stays, counted ───────────────────────────────
  {
    const standIn: StandIn = { tables: tables({ [QUEUE]: [queued(3)] }), failReads: { phoenix_crm_places: DOWN } };
    const seen = await withPostgrestStandIn(standIn, async () => {
      assert.deepEqual(await runIntegrityRejudge(), { taken: 1, judged: 0, stillShort: 1, dropped: 0 });
    });
    assert.equal(standIn.tables[QUEUE].length, 1, "it is not removed");
    assert.equal(standIn.tables[QUEUE][0].attempts, 4, "and the try is counted");
    assert.equal(writesTo(seen, CASES).length, 0, "nothing is filed a second time on a short read");
  }

  // ── 3b · after a day of hours it is tried no more ────────────────────────────────────────────────
  {
    const standIn: StandIn = { tables: tables({ [QUEUE]: [queued(REJUDGE_MAX_ATTEMPTS)] }) };
    await withPostgrestStandIn(standIn, async () => {
      assert.deepEqual(await runIntegrityRejudge(), { taken: 0, judged: 0, stillShort: 0, dropped: 0 });
    });
    assert.equal(standIn.tables[QUEUE].length, 1, "the row stays as the record that it was never judged in full");
  }

  // ── 4 · a row that cannot be read back is dropped, never tried for a day ─────────────────────────
  {
    const standIn: StandIn = { tables: tables({ [QUEUE]: [{ ...queued(), capture: { repHrId: "B-7" } }] }) };
    await withPostgrestStandIn(standIn, async () => {
      assert.deepEqual(await runIntegrityRejudge(), { taken: 1, judged: 0, stillShort: 0, dropped: 1 });
    });
    assert.equal(standIn.tables[QUEUE].length, 0);
  }

  // ── 5 · it rides the hourly Phoenix CRM fire, after the reply ────────────────────────────────────
  {
    const cron = stripComments(readFileSync(new URL("../app/api/cron/phoenix-crm-visit-rollup/route.ts", import.meta.url), "utf8"));
    assert.ok(cron.includes('await afterResponse("phoenix_crm_integrity_rejudge", async () => {') && cron.includes("await runIntegrityRejudge();"), "the pass rides the roll-up, after the reply");
    assert.ok(cron.indexOf("runPhoenixCrmVisitRollup()") < cron.indexOf("runIntegrityRejudge()"), "and never before the roll-up itself");
  }

  console.log("phoenix-crm integrity rejudge: OK");
}
