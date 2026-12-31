/**
 * Phoenix CRM — running the location-integrity detectors against what is already on record.
 *
 * The detectors themselves are pure and live in `@/lib/phoenix-crm/location-integrity`; this file is
 * only their I/O: it fetches the history they compare against and files the verdict.
 *
 * TWO RULES GOVERN EVERYTHING HERE, AND BOTH ARE THE OWNER'S (2026-09-25).
 *
 *   1. THE REP MUST NOT KNOW. Nothing in this file can change what a rep sees, reads or waits for.
 *      `judgeCapture` is called AFTER the save has already succeeded, it returns void, and it
 *      swallows every error it can produce. A spoofed visit and an honest one come back identical.
 *
 *   2. IT MUST NEVER COST A REP HIS VISIT. A fraud check that throws would turn a working save into
 *      a failure for a rep standing in front of a doctor — which is a far worse outcome than a
 *      missed catch. Every path here is wrapped; the worst case is one unwritten evidence row, and
 *      the capture it would have described is still on file to be re-judged later.
 */

import { assessCaptureTrust, fixesAreBitIdentical, type CaptureFix } from "@/lib/evidence/capture-trust";
import { logError } from "@/lib/observability/log";
import { cairoBusinessDay } from "@/lib/phoenix-crm/calendar";
import { isSettledIntegrityRow } from "@/lib/phoenix-crm/integrity-settlement";
import {
  checkHeldLocationIntegrity,
  heldSenderOf,
  judgeLaterSweepReading,
  PHOENIX_CRM_STRONG_INTEGRITY_FLAGS,
  REPLAY_DECIMALS,
  SWEEP_RECHECK_SIGNAL,
  type PhoenixCrmHeldPriorFix,
  type PhoenixCrmIntegrityFlag,
  type PhoenixCrmPriorFix,
} from "@/lib/phoenix-crm/location-integrity";
import { HISTORY_RETRY_WAITS_MS, readUntilWhole, type ReadAttempt } from "@/lib/phoenix-crm/server/history-retry";
import {
  captureFromQueueRow,
  captureToQueueRow,
  REJUDGE_BATCH,
  REJUDGE_MAX_ATTEMPTS,
  type JudgeCaptureInput,
} from "@/lib/phoenix-crm/server/integrity-rejudge-rules";
import { loadManagerPhoneArrivals } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { readEveryPage } from "@/lib/phoenix-crm/server/paged-read";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/**
 * How far back the rep's own history is read. Wide enough for the day checks and for a rep who works
 * one week a month in an outstation area; short enough that the query stays small forever.
 */
const OWN_HISTORY_DAYS = 14;

/**
 * How far back a coordinate is considered "used before", company-wide. A preset in a fake-GPS app
 * gets reused for months, so this is deliberately much longer than the rep's own window — and it is
 * bounded rather than unlimited so the scan cannot grow without end.
 */
const REPLAY_HISTORY_DAYS = 180;

/** Half of the last place a six-decimal coordinate can hold, for an index-friendly equality band. */
const COORDINATE_BAND = 0.5 / 10 ** REPLAY_DECIMALS;

/**
 * A stored coordinate, or null when there is none.
 *
 * 🔴 NEVER `Number(row.lat)` ALONE: `Number(null)` is 0, which is finite, so a missing reading became a
 * fix at 0°N 0°E — and the rep's next real visit, in Egypt, read as IMPOSSIBLE TRAVEL from the Gulf of
 * Guinea. A visit the Super Admin entered for a rep who missed logging it (owner, 2026-10-01) has no
 * reading at all, by design: he was not at the door. It is no fix, and it never accuses anybody.
 */
function coordinate(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toPriorFix(row: Row, customerKey: string): PhoenixCrmPriorFix | null {
  const lat = coordinate(row.lat);
  const lon = coordinate(row.lon);
  const capturedAt = new Date(String(row.captured_at));
  // 🔴 THE REP, ELSE THE MANAGER (review, 23 Dec 2026): a manager's own single visit stores `manager_hr_id` and
  // no rep, so reading the rep column alone dropped every one of his fixes and none of his visits was ever
  // compared with an earlier one. The same `rep ?? manager` the nightly passes use (`personOnTheVisit`); a
  // double visit keeps its rep, and a place row carries no manager at all.
  const repHrId = String(row.rep_hr_id ?? row.manager_hr_id ?? "").toUpperCase();
  if (lat === null || lon === null || Number.isNaN(capturedAt.getTime()) || !repHrId) return null;
  const accuracy = row.accuracy_meters === null || row.accuracy_meters === undefined ? null : Number(row.accuracy_meters);
  return {
    lat,
    lon,
    accuracyMeters: accuracy !== null && Number.isFinite(accuracy) ? accuracy : null,
    capturedAt,
    repHrId,
    customerId: row[customerKey] ? String(row[customerKey]) : null,
  };
}

type LoadedHistory = { history: PhoenixCrmHeldPriorFix[]; ownArrivals: Date[]; arrivalsBySender: Map<string, Date[]> };

/**
 * When each OTHER phone that held a save reached the server — a manager entering visits on a rep's territory
 * (owner, 24 Nov 2026: the visit retry "for managers also"). A visit he entered anywhere, and his own single visit,
 * are each his phone online. Read by the server's insert time (`created_at`): a manager's entry often carries a
 * `captured_at` that is not its arrival (61 of 71 on production, 14 days to 24 Nov 2026). A failed read answers
 * nothing, so the claim is then believed — which only ever CORRECTS a reading, never erases one.
 */
async function loadSenderArrivals(senders: ReadonlySet<string>, isTest: boolean, since: string): Promise<Map<string, Date[]>> {
  if (senders.size === 0) return new Map();
  const who = [...senders];
  const [entered, ownSingles] = await Promise.all([
    getSupabaseAdmin()
      .from("phoenix_crm_visits")
      .select("created_at, entered_by_hr_id")
      .in("entered_by_hr_id", who)
      .eq("is_test", isTest)
      .is("imported_from_ireports360_at", null)
      .gte("created_at", since)
      .limit(500),
    loadManagerPhoneArrivals({ hrIds: who, sinceIso: since, isTest }).catch(() => new Map<string, Date[]>()),
  ]);
  const arrivals = new Map<string, Date[]>(ownSingles);
  for (const row of (entered.data ?? []) as Row[]) {
    const sender = String(row.entered_by_hr_id ?? "").toUpperCase();
    const arrivedAt = new Date(String(row.created_at));
    if (!senders.has(sender) || Number.isNaN(arrivedAt.getTime())) continue;
    arrivals.set(sender, [...(arrivals.get(sender) ?? []), arrivedAt]);
  }
  return arrivals;
}

/**
 * Everything the detectors compare one fix against: this rep's recent captures, plus any capture by
 * ANYONE that sits on the same coordinate. Visits and validated places both count as fixes — a rep
 * who spoofs a place and then visits it honestly is still a rep who spoofed a place.
 */
async function loadHistory(repHrId: string, fix: { lat: number; lon: number }, isTest: boolean, heldSender: string | null): Promise<ReadAttempt<LoadedHistory>> {
  const supabase = getSupabaseAdmin();
  const ownSince = new Date(Date.now() - OWN_HISTORY_DAYS * 86_400_000).toISOString();
  const replaySince = new Date(Date.now() - REPLAY_HISTORY_DAYS * 86_400_000).toISOString();
  const latLow = fix.lat - COORDINATE_BAND;
  const latHigh = fix.lat + COORDINATE_BAND;
  const lonLow = fix.lon - COORDINATE_BAND;
  const lonHigh = fix.lon + COORDINATE_BAND;

  const visitColumns = "id, lat, lon, accuracy_meters, captured_at, rep_hr_id, manager_hr_id, customer_id, entered_by_hr_id";
  // A place records who created it rather than a "rep", so it is aliased into the same shape.
  const placeColumns = "lat, lon, accuracy_meters, captured_at, rep_hr_id:created_by_hr_id, customer_id";
  // A loose day bound for the manager index (manager_hr_id, visit_date); `captured_at` below is the exact window.
  const ownSinceDay = new Date(Date.now() - (OWN_HISTORY_DAYS + 2) * 86_400_000).toISOString().slice(0, 10);

  const [ownVisits, ownManagerVisits, ownPlaces, replayVisits, replayPlaces, held] = await Promise.all([
    // Visits with a reading only: one the Super Admin entered for the rep has none, and must not spend
    // a row of the 500 — toPriorFix would drop it anyway.
    supabase
      .from("phoenix_crm_visits")
      .select(visitColumns)
      .eq("rep_hr_id", repHrId)
      .eq("is_test", isTest)
      // A converted old visit carries the old check-in's position (owner, 2026-11-07): never a prior fix.
      .is("imported_from_ireports360_at", null)
      .gte("captured_at", ownSince)
      .not("lat", "is", null)
      .limit(500),
    // 🔴 HIS OWN SINGLE VISITS, WHEN HE IS A MANAGER (review, 23 Dec 2026). They store `manager_hr_id` and NO rep,
    // so the read above never returned one and his visits were judged against no history at all: the replay,
    // travel and zero-jitter checks stayed silent for him (25 such visits on production). Empty for a rep.
    supabase
      .from("phoenix_crm_visits")
      .select(visitColumns)
      .is("rep_hr_id", null)
      .eq("manager_hr_id", repHrId)
      .eq("is_test", isTest)
      .is("imported_from_ireports360_at", null)
      .gte("visit_date", ownSinceDay)
      .gte("captured_at", ownSince)
      .not("lat", "is", null)
      .limit(500),
    supabase.from("phoenix_crm_places").select(placeColumns).eq("created_by_hr_id", repHrId).eq("is_test", isTest).gte("captured_at", ownSince).limit(500),
    supabase
      .from("phoenix_crm_visits")
      .select(visitColumns)
      .eq("is_test", isTest)
      .is("imported_from_ireports360_at", null)
      .gte("captured_at", replaySince)
      .gte("lat", latLow)
      .lte("lat", latHigh)
      .gte("lon", lonLow)
      .lte("lon", lonHigh)
      .limit(50),
    supabase
      .from("phoenix_crm_places")
      .select(placeColumns)
      .eq("is_test", isTest)
      // A copy from another line repeats its source's exact point by design — never a replay.
      .neq("point_source", "line_twin")
      .gte("captured_at", replaySince)
      .gte("lat", latLow)
      .lte("lat", latHigh)
      .gte("lon", lonLow)
      .lte("lon", lonHigh)
      .limit(50),
    // This rep's saves a phone held for want of signal. Rare, and the partial index holds only them.
    supabase
      .from("phoenix_crm_visit_capture_provenance")
      .select("visit_id, queued_seconds")
      .eq("rep_hr_id", repHrId)
      .gte("captured_at", ownSince)
      .not("queued_seconds", "is", null)
      .limit(500),
  ]);

  // 🔴 A HELD SAVE ARRIVED LATE, SO ITS `captured_at` IS NOT WHEN HE WAS THERE. Each row carries the wait its phone
  // claimed and stays at its arrival; `checkHeldLocationIntegrity` decides what to believe. A failed read here
  // claims nothing: the check runs as it did before the queue.
  const heldSeconds = new Map(((held.data ?? []) as Row[]).map((row) => [String(row.visit_id), Number(row.queued_seconds)]));
  const history: PhoenixCrmHeldPriorFix[] = [];
  // A failed read is an empty history to the detectors, so it is COUNTED: the caller asks again before it judges.
  let unread = 0;
  for (const result of [ownVisits, ownManagerVisits, ownPlaces, replayVisits, replayPlaces]) {
    if (result.error) unread += 1;
    for (const row of (result.data ?? []) as Row[]) {
      const prior = toPriorFix(row, "customer_id");
      if (prior) history.push({ ...prior, queuedSeconds: heldSeconds.get(String(row.id)) ?? null, sentByHrId: row.entered_by_hr_id ? String(row.entered_by_hr_id) : null });
    }
  }

  // The other phones whose held saves are judged here: this save's own, when a manager's phone held it, and each
  // held save on record that a manager entered.
  const senders = new Set<string>();
  if (heldSender) senders.add(heldSender);
  for (const prior of history) {
    const other = prior.queuedSeconds ? heldSenderOf(prior.sentByHrId, repHrId) : null;
    if (other) senders.add(other);
  }
  const arrivalsBySender = await loadSenderArrivals(senders, isTest, ownSince).catch(() => new Map<string, Date[]>());

  // When this rep's phone reached the server, for testing a claimed wait. Their own visits only, because a save by a
  // manager or an admin is not this phone online, and a place's `captured_at` is not confirmed to be a receipt.
  // On a visit it is: 5,686 of 5,694 sat within a second of `created_at` on production, 14 days to 3 Nov 2026.
  const ownArrivals: Date[] = [];
  for (const row of [...((ownVisits.data ?? []) as Row[]), ...((ownManagerVisits.data ?? []) as Row[])]) {
    const arrivedAt = new Date(String(row.captured_at));
    if (String(row.entered_by_hr_id ?? "").toUpperCase() === repHrId && !Number.isNaN(arrivedAt.getTime())) ownArrivals.push(arrivedAt);
  }
  return { value: { history, ownArrivals, arrivalsBySender }, unread };
}

export type { JudgeCaptureInput };

/**
 * Judge one capture and file the evidence if anything fired. Clean captures write nothing — the
 * denominator is the visits table itself, and an evidence log that records "nothing happened"
 * hundreds of times a day is a log nobody reads.
 *
 * Throws nothing, by design: see the header. It answers whether the judgement ran on the WHOLE history
 * ("whole") or could not ("short"); the two saving doors ignore the answer, the hourly pass acts on it.
 *
 * 🔴 A CAPTURE STILL SHORT AFTER EVERY ASK IS QUEUED (integrity-rejudge-rules.ts) and judged again by the
 * hourly pass. `rejudge` is that pass: it asks once, files nothing on a short read (the first judgement
 * already filed what could be read), and judges against the captures up to this one only — the later ones
 * were each judged against it when they arrived, and judging it against them would file the same finding twice.
 */
export async function judgeCapture(
  input: JudgeCaptureInput,
  options: { rejudge?: boolean; waitsMs?: readonly number[] } = {},
): Promise<"whole" | "short"> {
  const rejudge = options.rejudge === true;
  try {
    const repHrId = input.repHrId.toUpperCase();
    const heldSender = input.queuedSeconds ? heldSenderOf(input.sentByHrId, repHrId) : null;
    // Asked again when a history read failed (history-retry.ts): this runs after the reply, so nobody waits.
    const waitsMs = rejudge ? [] : (options.waitsMs ?? HISTORY_RETRY_WAITS_MS);
    const read = await readUntilWhole(() => loadHistory(repHrId, input.fix, input.isTest, heldSender), waitsMs);
    if (rejudge && read.unread > 0) return "short";
    // 🔴 STILL SHORT AFTER EVERY ASK = UNJUDGED, AND IT IS SAID. The capture is judged on what was read, which
    // can only miss a flag, never invent one — and the error log names it, so "passed clean" is never the story.
    if (read.unread > 0) {
      logError("Phoenix CRM location integrity unjudged: the capture's history could not be read", {
        labels: { event: "phoenix_crm_location_integrity_unjudged", subjectKind: input.subjectKind },
        context: { subjectId: input.subjectId, asks: read.asks, readsMissing: Number.isFinite(read.unread) ? read.unread : "all" },
      });
      await queueForRejudge(input);
    }
    const whole = read.unread === 0;
    // The pass judges against the captures BEFORE this one only (see above); the door reads them all.
    const before = (prior: { capturedAt: Date }) => !rejudge || prior.capturedAt.getTime() < input.fix.capturedAt.getTime();
    const { history, ownArrivals, arrivalsBySender } = read.value ?? { history: [], ownArrivals: [], arrivalsBySender: new Map<string, Date[]>() };
    // The capture being judged is already on file by now, so it would otherwise match itself.
    // Judged at arrival and again at the door. What is FILED below keeps the arrival: it must agree with the visit.
    const verdict = checkHeldLocationIntegrity({
      fix: input.fix,
      queuedSeconds: input.queuedSeconds,
      ownArrivals,
      sentByHrId: input.sentByHrId ?? null,
      arrivalsBySender,
      repHrId,
      customerId: input.customerId,
      deviceMocked: input.deviceMocked,
      readerReplaced: input.readerReplaced ?? null,
      readerFindings: input.readerFindings ?? [],
      history: history.filter((prior) => prior.capturedAt.getTime() !== input.fix.capturedAt.getTime() && before(prior)),
    });
    if (verdict.flags.length === 0) return whole ? "whole" : "short";

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("phoenix_crm_location_integrity").upsert(
      {
        subject_kind: input.subjectKind,
        subject_id: input.subjectId,
        // 🔴 Which detector is speaking, and it is part of the unique key. Before 2026-09-27 it was
        // not: this upsert conflicted on the capture alone, so a second detector filing evidence
        // about the same visit would have REPLACED this verdict rather than sitting beside it — the
        // write succeeds, the row is there, and the flags are simply somebody else's. The photo
        // sweep files under 'photo' against the same visit.
        source: "gps",
        seat_id: input.seatId,
        rep_hr_id: repHrId,
        customer_id: input.customerId,
        captured_at: input.fix.capturedAt.toISOString(),
        // 🔴 THE VISIT DAY ENDS AT 02:00 CAIRO (owner, 2026-09-29) — the same arithmetic as
        // `phoenix_crm_save_visit`'s own `visit_date`. This filed the CALENDAR day until 2026-10-02,
        // so a visit logged at 01:30 carried a different day here from the one on the visit itself and
        // on every other CRM screen: evidence about a day the rep did not work.
        visit_date: cairoBusinessDay(input.fix.capturedAt),
        lat: input.fix.lat,
        lon: input.fix.lon,
        accuracy_meters: input.fix.accuracyMeters,
        device_mocked: input.deviceMocked,
        flags: verdict.flags,
        strong: verdict.strong,
        signals: verdict.signals,
        is_test: input.isTest,
      },
      { onConflict: "subject_kind,subject_id,source" },
    );
    if (error) {
      // Logged, never surfaced: the rep's save has already returned successfully by this point.
      console.error("[phoenix-crm] location integrity not recorded", { subjectId: input.subjectId, message: error.message });
      // Evidence that was not filed is a judgement that has not finished: the pass keeps its row.
      return "short";
    }
    return whole ? "whole" : "short";
  } catch (error) {
    console.error("[phoenix-crm] location integrity check failed", { subjectId: input.subjectId, error });
    return "short";
  }
}

/** Store a capture the judgement could not finish. One row per capture; a second ask changes nothing. */
async function queueForRejudge(input: JudgeCaptureInput): Promise<void> {
  try {
    const { error } = await getSupabaseAdmin()
      .from("phoenix_crm_integrity_rejudge")
      .upsert(captureToQueueRow(input), { onConflict: "subject_kind,subject_id", ignoreDuplicates: true });
    if (error) console.error("[phoenix-crm] unjudged capture not queued", { subjectId: input.subjectId, message: error.message });
  } catch (error) {
    console.error("[phoenix-crm] unjudged capture not queued", { subjectId: input.subjectId, error });
  }
}

export type IntegrityRejudgeRun = { taken: number; judged: number; stillShort: number; dropped: number };

/**
 * The hourly pass over the captures waiting to be judged again. Oldest first, a batch at a time: a
 * capture judged on its whole history leaves the queue, one still short is counted and waits for the
 * next hour, and one whose row cannot be read back is dropped. Never throws for one capture.
 */
export async function runIntegrityRejudge(): Promise<IntegrityRejudgeRun> {
  const run: IntegrityRejudgeRun = { taken: 0, judged: 0, stillShort: 0, dropped: 0 };
  const supabase = getSupabaseAdmin();
  // A batch of work, not a figure anybody reads: what is past the batch is next hour's.
  const { data, error } = await supabase
    .from("phoenix_crm_integrity_rejudge")
    .select("subject_kind, subject_id, capture, attempts, is_test")
    .lt("attempts", REJUDGE_MAX_ATTEMPTS)
    .order("created_at", { ascending: true })
    .limit(REJUDGE_BATCH);
  if (error) throw new Error(`Could not read the captures waiting to be judged again: ${error.message}`);

  for (const row of (data ?? []) as Row[]) {
    run.taken += 1;
    const mine = () => supabase.from("phoenix_crm_integrity_rejudge");
    const key = { subject_kind: String(row.subject_kind), subject_id: String(row.subject_id) };
    const input = captureFromQueueRow(row);
    const outcome = input ? await judgeCapture(input, { rejudge: true }) : "unreadable";
    if (outcome === "short") {
      run.stillShort += 1;
      const bumped = await mine().update({ attempts: Number(row.attempts ?? 0) + 1, last_tried_at: new Date().toISOString() }).match(key);
      if (bumped.error) console.error("[phoenix-crm] waiting capture not counted", { subjectId: key.subject_id, message: bumped.error.message });
      continue;
    }
    const removed = await mine().delete().match(key);
    if (removed.error) {
      console.error("[phoenix-crm] judged capture not removed from the queue", { subjectId: key.subject_id, message: removed.error.message });
      continue;
    }
    if (outcome === "whole") run.judged += 1;
    else run.dropped += 1;
  }
  return run;
}

/**
 * The flags a MEASURED pair of readings earns; none when the two agree.
 *
 * One rule for the filer below and for the nightly sweep's second look at a shared venue
 * (`noteCleanRechecks`), so the two can never disagree about what "nothing to file" means.
 */
export function captureTrustFlags(
  assessment: ReturnType<typeof assessCaptureTrust>,
  pinFix: CaptureFix | null,
  photoFix: CaptureFix | null,
): PhoenixCrmIntegrityFlag[] {
  const flags: PhoenixCrmIntegrityFlag[] = [];
  if (assessment.verdict === "disagrees") flags.push("photo_pin_disagrees");
  else if (assessment.verdict === "drifted") flags.push("photo_pin_drifted");
  if (assessment.gapIsLong) flags.push("photo_pin_gap_long");
  if (fixesAreBitIdentical(pinFix, photoFix)) flags.push("photo_pin_identical");
  return flags;
}

/**
 * Compare a place's TWO readings with each other and file what the comparison says.
 *
 * A place stores the photo's own shutter fix and the separate Capture-location pin, and until
 * 2026-10-08 nothing anywhere compared them: each was measured against its own ceiling and that was
 * all. `assessCaptureTrust` already answers exactly this question for three other modules, so no
 * threshold is declared here — the verdict is read, never re-derived.
 *
 * 🔴 A FLAG, NEVER A REFUSAL AND NEVER A HOLD. A rep cannot pass a gap refusal by standing anywhere:
 * he does not choose which of his two readings drifted, and the photo's fix is taken once by the
 * shutter with no retry. A hold would stall his admission and stop his visits counting over a signal
 * that says nothing about WHO the customer is.
 *
 * 🔴 `source: "capture_trust"`, NEVER `"gps"`. `source` is part of this table's unique key, so filing
 * under `"gps"` would REPLACE `judgeCapture`'s own verdict on the same place — the write succeeds, the
 * row is there, and the flags are somebody else's. The `source` CHECK was widened to allow this value
 * in migration 20261008023051; this function has its own `catch` as well, so a database that has not
 * had that migration applied can never turn a successful validation into a 500 after the place saved.
 *
 * Void and never throws, by rule 2 of this file's header.
 */
export async function filePlaceCaptureTrust(input: {
  placeId: string;
  /**
   * Which kind of subject `placeId` names. Defaults to an ordinary place.
   *
   * 🔴 `"shared_place"` IS THE SAME CHECK OVER A DIFFERENT TABLE, AND IT IS ON PURPOSE THAT THERE IS
   * ONLY ONE FILER. `phoenix_crm_shared_places` carries the identical pair of independent fixes — the
   * photo's shutter reading and the capture pin — and the second-pass audit found the 24 active
   * venues reached NO detector at all. A second filer would have been a second place for the
   * threshold, the flags and the upsert key to drift. `subject_kind` is part of
   * UNIQUE (subject_kind, subject_id, source), so a venue's case cannot collide with a place's even
   * if the two tables ever shared an id.
   */
  subjectKind?: "place" | "shared_place";
  seatId: string;
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
  photoFix: CaptureFix | null;
  pinFix: CaptureFix | null;
  /** The place's own fixed point, so the evidence row reads on its own like every other one. */
  fixed: { lat: number; lon: number; accuracyMeters: number | null; capturedAt: Date };
}): Promise<void> {
  try {
    const assessment = assessCaptureTrust({ locationFix: input.pinFix, photoFix: input.photoFix });
    // 🔴 `unmeasured` writes NOTHING. A place with only one reading has not been measured, and an
    // unmeasured pair is never corroboration — filing it would put a row on the board for every
    // place captured before the shutter fix shipped.
    if (!assessment.measured) return;

    const flags = captureTrustFlags(assessment, input.pinFix, input.photoFix);
    if (flags.length === 0) return;

    const strong = flags.some((flag) => PHOENIX_CRM_STRONG_INTEGRITY_FLAGS.includes(flag));
    const { error } = await getSupabaseAdmin().from("phoenix_crm_location_integrity").upsert(
      {
        subject_kind: input.subjectKind ?? "place",
        subject_id: input.placeId,
        source: "capture_trust",
        seat_id: input.seatId,
        rep_hr_id: input.repHrId.toUpperCase(),
        customer_id: input.customerId,
        captured_at: input.fixed.capturedAt.toISOString(),
        visit_date: cairoBusinessDay(input.fixed.capturedAt),
        lat: input.fixed.lat,
        lon: input.fixed.lon,
        accuracy_meters: input.fixed.accuracyMeters,
        device_mocked: null,
        flags,
        strong,
        // The measurements themselves, so a reader can see the gap rather than take the flag on trust.
        signals: {
          gapSeconds: assessment.gapSeconds,
          metresApart: assessment.distanceMeters,
          verdict: assessment.verdict,
        },
        is_test: input.isTest,
      },
      { onConflict: "subject_kind,subject_id,source" },
    );
    if (error) {
      console.error("[phoenix-crm] capture trust not recorded", { placeId: input.placeId, message: error.message });
    }
  } catch (error) {
    console.error("[phoenix-crm] capture trust check failed", { placeId: input.placeId, error });
  }
}

/**
 * File what the signboard in a place's own photo said, when it said the wrong thing.
 *
 * Only the two confident negatives reach here; a match and an `unjudged` write nothing, for the same
 * reason `judgeCapture` writes nothing on a clean capture — an evidence log that records "nothing
 * happened" six hundred times is a log nobody reads. What the system read is kept on the place row
 * itself (`phoenix_crm_places.signboard_check`), for every place and not only the flagged ones, so
 * "how many validated places has the system actually read the sign of" stays a query.
 *
 * 🔴 `source: "signboard"`, beside the other detectors and never instead of one. And a FLAG only: the
 * owner's ruling of 2026-10-08 is that he decides each of the already-validated places himself, so
 * nothing here un-validates a customer or tells a rep anything.
 *
 * Void and never throws.
 */
export async function filePlaceSignboardFlag(input: {
  placeId: string;
  seatId: string;
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
  flag: "sign_other_name" | "sign_no_name";
  /** What was read, for the board: the sign's own words and the names on it. */
  signals: Record<string, unknown>;
  fixed: { lat: number; lon: number; accuracyMeters: number | null; capturedAt: Date };
}): Promise<void> {
  try {
    const flags: PhoenixCrmIntegrityFlag[] = [input.flag];
    const { error } = await getSupabaseAdmin().from("phoenix_crm_location_integrity").upsert(
      {
        subject_kind: "place",
        subject_id: input.placeId,
        source: "signboard",
        seat_id: input.seatId,
        rep_hr_id: input.repHrId.toUpperCase(),
        customer_id: input.customerId,
        captured_at: input.fixed.capturedAt.toISOString(),
        visit_date: cairoBusinessDay(input.fixed.capturedAt),
        lat: input.fixed.lat,
        lon: input.fixed.lon,
        accuracy_meters: input.fixed.accuracyMeters,
        device_mocked: null,
        flags,
        strong: PHOENIX_CRM_STRONG_INTEGRITY_FLAGS.includes(input.flag),
        signals: input.signals,
        is_test: input.isTest,
      },
      { onConflict: "subject_kind,subject_id,source" },
    );
    if (error) {
      console.error("[phoenix-crm] signboard flag not recorded", { placeId: input.placeId, message: error.message });
    }
  } catch (error) {
    console.error("[phoenix-crm] signboard flag failed", { placeId: input.placeId, error });
  }
}

// ── The three silent detectors' filers (2026-10-12) ─────────────────────────────────────────────
//
// 🔴 EACH IS ITS OWN `source`, NEVER `"gps"`. `source` is part of UNIQUE (subject_kind, subject_id,
// source), so filing a roster finding under `"gps"` would REPLACE `judgeCapture`'s own verdict on the
// same visit — the write succeeds, the row is there, and the flags are somebody else's. That is the
// mistake `capture_trust`'s own comment above records, and these three repeat the shape, not the bug.
//
// 🔴 AND EVERY FLAG THEY CARRY IS WEAK, so `strong` is computed from the one shared list rather than
// written false by hand: the day one of these is promoted the row must follow, and the day one is
// NOT promoted a hand-written `false` would hide it.
//
// All three are void and never throw, by rule 2 of this file's header.

/**
 * File what the ROSTER says about the day a visit was saved on — leave, an away day, or a companion
 * who was himself off duty.
 *
 * `visitId` is the subject, because the finding is about one capture and not about the rep's month.
 */
export async function fileVisitRosterFlags(input: {
  visitId: string;
  seatId: string;
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
  capturedAt: Date;
  visitDate: string;
  flags: PhoenixCrmIntegrityFlag[];
  /** What the roster actually said, so a reader sees the day rather than taking the flag on trust. */
  signals: Record<string, unknown>;
}): Promise<void> {
  if (input.flags.length === 0) return;
  try {
    const { error } = await getSupabaseAdmin().from("phoenix_crm_location_integrity").upsert(
      {
        subject_kind: "visit",
        subject_id: input.visitId,
        source: "roster",
        seat_id: input.seatId,
        rep_hr_id: input.repHrId.toUpperCase(),
        customer_id: input.customerId,
        captured_at: input.capturedAt.toISOString(),
        visit_date: input.visitDate,
        // No position is claimed: the roster knows nothing about where anybody stood, and a lat/lon
        // copied off the visit here would read on the board as this detector's own evidence.
        lat: null,
        lon: null,
        accuracy_meters: null,
        device_mocked: null,
        flags: input.flags,
        strong: input.flags.some((flag) => PHOENIX_CRM_STRONG_INTEGRITY_FLAGS.includes(flag)),
        signals: input.signals,
        is_test: input.isTest,
      },
      { onConflict: "subject_kind,subject_id,source" },
    );
    if (error) console.error("[phoenix-crm] roster flags not recorded", { visitId: input.visitId, message: error.message });
  } catch (error) {
    console.error("[phoenix-crm] roster check failed", { visitId: input.visitId, error });
  }
}

/**
 * File that one rep called one CUSTOMER too often in too few days.
 *
 * 🔴 THE SUBJECT IS THE CUSTOMER, NOT A VISIT, and that is what `subject_kind: "customer"` is for.
 * Picking one of the three visits would make the finding look like a judgement on that call, and the
 * upsert key would then file the same pattern again under the next visit every night.
 */
export async function fileCustomerCadenceFlag(input: {
  customerId: string;
  seatId: string;
  repHrId: string;
  isTest: boolean;
  /** The last of the calls, so the row sorts on the board with the rest of this week's evidence. */
  capturedAt: Date;
  visitDate: string;
  flags: PhoenixCrmIntegrityFlag[];
  signals: Record<string, unknown>;
}): Promise<void> {
  if (input.flags.length === 0) return;
  try {
    const { error } = await getSupabaseAdmin().from("phoenix_crm_location_integrity").upsert(
      {
        subject_kind: "customer",
        subject_id: input.customerId,
        source: "cadence",
        seat_id: input.seatId,
        rep_hr_id: input.repHrId.toUpperCase(),
        // The same id in both columns deliberately: `customer_id` is what the board joins to print a
        // NAME instead of a uuid, and a customer case has to read as a name like every other row.
        customer_id: input.customerId,
        captured_at: input.capturedAt.toISOString(),
        visit_date: input.visitDate,
        lat: null,
        lon: null,
        accuracy_meters: null,
        device_mocked: null,
        flags: input.flags,
        strong: input.flags.some((flag) => PHOENIX_CRM_STRONG_INTEGRITY_FLAGS.includes(flag)),
        signals: input.signals,
        is_test: input.isTest,
      },
      { onConflict: "subject_kind,subject_id,source" },
    );
    if (error) console.error("[phoenix-crm] cadence flag not recorded", { customerId: input.customerId, message: error.message });
  } catch (error) {
    console.error("[phoenix-crm] cadence check failed", { customerId: input.customerId, error });
  }
}

/**
 * File that a visit sits far from the PHOTOGRAPH of the place it names (2026-10-13).
 *
 * The owner's instruction, in his own words: "since u have the accurate validation the photo with
 * location then drop the suspected one and compare visits vs the accurate", and then "i want the
 * integrity report to show exactly this with story with the pictures and live loc numbers and
 * photos". The comparison had been a sentence on a PLACE's panel since #5825; 47 of the 48 visits it
 * found sitting far from the door reached the board through no case of their own, which is what this
 * filer is for.
 *
 * 🔴 `source: "visit_photo"`, NEVER `"gps"`. `source` is part of
 * UNIQUE (subject_kind, subject_id, source), so filing under `"gps"` would REPLACE
 * `judgeCapture`'s own verdict on the same visit — the write succeeds, the row is there, and the
 * flags are somebody else's. That is the mistake `filePlaceCaptureTrust`'s comment above records,
 * and this repeats its shape, not its bug. The value is allowed by the `source` CHECK from
 * migration 20261013_phoenix_crm_visit_photograph_gap; this function has its own `catch` as well, so
 * a database without that migration can never turn a nightly pass into a 500.
 *
 * 🔴 ITS EVIDENCE POINT IS THE VISIT'S OWN FIX, and the photograph travels in the signals. The row's
 * lat/lon is where the rep's phone was when the box was filled in — the reading the case is ABOUT —
 * and the board draws the photograph beside it from the place, by label, so the panel says which of
 * the two is which rather than printing two bare coordinates.
 *
 * Void and never throws, by rule 2 of this file's header.
 */
export async function fileVisitPhotographGap(input: {
  visitId: string;
  seatId: string;
  /** The rep who saved it. A visit with none is not filed at all — see the pass's own note. */
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
  capturedAt: Date;
  visitDate: string;
  flags: PhoenixCrmIntegrityFlag[];
  /** Where the visit was saved: the row's own evidence point. */
  fix: { lat: number; lon: number; accuracyMeters: number | null };
  /** What it was measured against, and the numbers the panel prints. */
  signals: Record<string, unknown>;
}): Promise<void> {
  if (input.flags.length === 0) return;
  try {
    const { error } = await getSupabaseAdmin().from("phoenix_crm_location_integrity").upsert(
      {
        subject_kind: "visit",
        subject_id: input.visitId,
        source: "visit_photo",
        seat_id: input.seatId,
        rep_hr_id: input.repHrId.toUpperCase(),
        customer_id: input.customerId,
        captured_at: input.capturedAt.toISOString(),
        visit_date: input.visitDate,
        lat: input.fix.lat,
        lon: input.fix.lon,
        accuracy_meters: input.fix.accuracyMeters,
        // Nothing is claimed about the phone's mock-location answer: that is `judgeCapture`'s own
        // verdict on this same visit, filed under its own source, and a `false` written here would
        // read on the board as this detector having asked.
        device_mocked: null,
        flags: input.flags,
        // From the one shared list, never a hand-written false: the day one of these is promoted the
        // row must follow, and the day one is NOT promoted a hand-written false would hide it.
        strong: input.flags.some((flag) => PHOENIX_CRM_STRONG_INTEGRITY_FLAGS.includes(flag)),
        signals: input.signals,
        is_test: input.isTest,
      },
      { onConflict: "subject_kind,subject_id,source" },
    );
    if (error) console.error("[phoenix-crm] visit photograph gap not recorded", { visitId: input.visitId, message: error.message });
  } catch (error) {
    console.error("[phoenix-crm] visit photograph check failed", { visitId: input.visitId, error });
  }
}

/**
 * File that a place sits far outside the brick it is filed under.
 *
 * A finding about the DATA, which is why it carries the place's own fixed point as its evidence: the
 * reader's first question is "where is it then", and the answer is on the row.
 */
export async function filePlaceCoverageFlag(input: {
  placeId: string;
  seatId: string;
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
  flags: PhoenixCrmIntegrityFlag[];
  signals: Record<string, unknown>;
  fixed: { lat: number; lon: number; accuracyMeters: number | null; capturedAt: Date };
}): Promise<void> {
  if (input.flags.length === 0) return;
  try {
    const { error } = await getSupabaseAdmin().from("phoenix_crm_location_integrity").upsert(
      {
        subject_kind: "place",
        subject_id: input.placeId,
        source: "coverage",
        seat_id: input.seatId,
        rep_hr_id: input.repHrId.toUpperCase(),
        customer_id: input.customerId,
        captured_at: input.fixed.capturedAt.toISOString(),
        visit_date: cairoBusinessDay(input.fixed.capturedAt),
        lat: input.fixed.lat,
        lon: input.fixed.lon,
        accuracy_meters: input.fixed.accuracyMeters,
        device_mocked: null,
        flags: input.flags,
        strong: input.flags.some((flag) => PHOENIX_CRM_STRONG_INTEGRITY_FLAGS.includes(flag)),
        signals: input.signals,
        is_test: input.isTest,
      },
      { onConflict: "subject_kind,subject_id,source" },
    );
    if (error) console.error("[phoenix-crm] coverage flag not recorded", { placeId: input.placeId, message: error.message });
  } catch (error) {
    console.error("[phoenix-crm] coverage check failed", { placeId: input.placeId, error });
  }
}

// ── The nightly passes' second look (review, 23 Dec 2026) ───────────────────────────────────────

/** The ceiling on the cases one pass's second look reads. A bound on memory, never a bound on the field. */
const RECHECK_READ_MAX = 20_000;

/** How many notes are written at once; each is its own update on its own row. */
const RECHECK_NOTES_AT_ONCE = 4;

/**
 * Note, on the case itself, that the pass which filed it judged the same subject again tonight and found nothing.
 *
 * `cleanSubjectIds` is what the pass judged TO A VERDICT and did not flag — never a subject it could not
 * measure, and never anything from a read that stopped at its ceiling; each pass decides both before it
 * calls. `judgeLaterSweepReading` is the readers' half, and says why the case then gives way, like a
 * signboard case, instead of being deleted.
 *
 * 🔴 ONLY A STANDING CASE IS NOTED. One the Super Admin has settled is his decision already, and one that
 * carries the note keeps its first date. The flags, the measurements and the settlement are never touched:
 * the update names `signals` alone, with every key it held. A night that finds the subject AGAIN re-files
 * the case through its own filer, which replaces `signals` whole — so the note goes by itself.
 *
 * Void and never throws, by rule 2 of this file's header: a note that was not written leaves the case standing.
 */
export async function noteCleanRechecks(input: {
  source: string;
  subjectKind: "visit" | "customer" | "place" | "shared_place";
  cleanSubjectIds: ReadonlySet<string>;
  /** A further test on the case's own measurements, for a pass whose finding rests on days that leave its window. */
  restsOnTonight?: (signals: Record<string, unknown>) => boolean;
}): Promise<void> {
  if (input.cleanSubjectIds.size === 0) return;
  try {
    const supabase = getSupabaseAdmin();
    const read = await readEveryPage<Row>(
      () =>
        supabase
          .from("phoenix_crm_location_integrity")
          .select("id, subject_id, flags, signals, settled_at, settled_by, settled_note, settled_flags")
          .eq("is_test", false)
          .eq("source", input.source)
          .eq("subject_kind", input.subjectKind)
          .order("id", { ascending: true }),
      { maxRows: RECHECK_READ_MAX, whenFull: "stop", what: `Phoenix CRM ${input.source} cases for the second look`, uniqueBy: (row) => String(row.id) },
    );
    if (read.error) {
      console.error("[phoenix-crm] cases not read for the second look", { source: input.source, error: read.error });
      return;
    }
    const signalsOf = (row: Row): Record<string, unknown> =>
      row.signals && typeof row.signals === "object" && !Array.isArray(row.signals) ? (row.signals as Record<string, unknown>) : {};
    const due = read.rows.filter((row) => {
      if (!input.cleanSubjectIds.has(String(row.subject_id))) return false;
      if (isSettledIntegrityRow(row) || judgeLaterSweepReading(row.signals) !== null) return false;
      return input.restsOnTonight ? input.restsOnTonight(signalsOf(row)) : true;
    });
    const at = new Date().toISOString();
    await mapWithConcurrency(due, RECHECK_NOTES_AT_ONCE, async (row) => {
      const { error } = await supabase
        .from("phoenix_crm_location_integrity")
        .update({ signals: { ...signalsOf(row), [SWEEP_RECHECK_SIGNAL]: at } })
        .eq("id", String(row.id));
      if (error) console.error("[phoenix-crm] second look not noted", { caseId: String(row.id), message: error.message });
    });
  } catch (error) {
    console.error("[phoenix-crm] second look failed", { source: input.source, error });
  }
}
