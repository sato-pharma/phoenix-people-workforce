/**
 * Phoenix CRM — the four safeguards around a customer's place, with their I/O (owner, 2026-11-10).
 *
 * The rules and the numbers live in `@/lib/phoenix-crm/far-visit-safeguards` (pure, tested without a
 * database). This file reads what they judge and writes what they decide:
 *
 *   A · `guardPlaceReadings` — a validation's pin, or its photo's reading, that the rep could not have
 *       reached from his own visit saved minutes earlier is refused (the pin) or dropped (the photo).
 *   B · `farVisitOutcome` → `notifyStuckRep` — the fifth far refusal from one tight spot on one customer in
 *       one day tells the Super Admin and the SFE Manager, once, in-app, on Telegram and the phone.
 *   C · `farVisitOutcome` → a hold row — the next visit from that spot is saved as a refused attempt
 *       (`farVisitRefusedByRule`; owner, 9 Dec 2026: refused by default, nobody approves it). The two
 *       countable views leave it out, and the page only shows it.
 *   D · the 500 m line of an account is applied by the caller (`farRefusalLineFor`), before any of this.
 *   E · `refuseReadingsApart` — a capture whose pin and photo reading cannot both be the door is refused
 *       (owner, 2026-11-11), for a place and for a building alike.
 *   F · `holdVisitsBeforePlace` — a rep's visits logged before the customer had a place, found past the
 *       line of the place he was then validated at, are kept as refused attempts exactly as C keeps one.
 *   G · `loadOwnFarLines` — the narrower line the owner set for ONE rep at ONE customer (31 Dec 2026). A try that
 *       line refused never says "the place may be wrong": no alert, no hold. Anybody else's there still does.
 *
 * 🔴 EVERY READ HERE FAILS OPEN TOWARDS THE RULE THAT WAS ALREADY THERE. A read that fails gives no anchor
 * (no impossible refusal), no tries (no hold, no alert) — the rep meets exactly the door he met before
 * these safeguards existed, never a new refusal on a count nobody could read.
 */

import { buildCaseMap, type CaseMap } from "@/lib/crm-integrity/integrity-case-map";
import { forbiddenError, validationError } from "@/lib/http/api-errors";
import { phoenixCrmChannels } from "@/lib/notifications/phoenix-crm-channel-guard";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { cairoBusinessDay } from "@/lib/phoenix-crm/calendar";
import { type PlaceDraft, type VisitDraft } from "@/lib/phoenix-crm/entry-rules";
import { distanceMeters, isUsableFix } from "@/lib/phoenix-crm/geo";
import {
  FAR_VISIT_REFUSED_BY_RULE_ACTOR,
  FAR_VISIT_REFUSED_BY_RULE_LABEL,
  FAR_VISIT_REJECTED_LABEL,
  FAR_VISIT_REJECTED_NOTE,
  FAR_VISIT_REJECTED_POINT_LABELS,
  IMPOSSIBLE_LOCATION_REFUSED,
  IMPOSSIBLE_POINT_MEMORY_HOURS,
  IMPOSSIBLE_TRAVEL_LOOKBACK_MINUTES,
  READINGS_APART_REFUSED,
  STUCK_LOOKBACK_DAYS,
  farVisitRefusedByRule,
  holdInsteadOfRefuse,
  impossibleLocationApplies,
  judgeImpossibleLocation,
  parseFarVisitHoldBasis,
  parseFarVisitHoldStatus,
  readingsApartMeters,
  stuckAtOneSpot,
  type FarVisitHoldBasis,
  type FarVisitHoldStatus,
  type TimedReading,
  type TwoReadings,
} from "@/lib/phoenix-crm/far-visit-safeguards";
import { seatIsInLiveTeam } from "@/lib/phoenix-crm/live-team-rules";
import { personKey, territoryName, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { numberOrNull, selectByIds, throwIfError } from "@/lib/phoenix-crm/server/db";
import { loadLiveTeamSeatIds } from "@/lib/phoenix-crm/server/live-teams";
import { PHOENIX_CRM_NOTIFICATION_CATEGORY, PHOENIX_CRM_NOTIFICATION_MODULE, sfeManagerHrIds } from "@/lib/phoenix-crm/server/notifications";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import {
  loadImpossiblePoints,
  loadRecentFarTries,
  recordFarVisitRefusal,
  recordImpossibleTravelRefusal,
} from "@/lib/phoenix-crm/server/refused-readings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** The page the stuck-rep alert opens: the far visits kept as refused attempts, each with its map. */
const FAR_VISIT_HOLDS_PATH = "/admin/phoenix-crm/far-visit-holds";

/**
 * Who may read the far visits kept as refused attempts, and the places to re-check under them: the Super Admin
 * and the SFE Manager, nobody else. Named for the decision it gated until 9 Dec 2026; nobody decides a hold now
 * (owner: "No option to approve … the screen is only showing me their trials").
 */
export function canDecideFarVisitHolds(viewer: PhoenixCrmViewer): boolean {
  return viewer.isSuperAdmin || viewer.isSfeManager;
}

// ── A · an impossible location at validation ────────────────────────────────────────────────────

/**
 * The rep's own visits saved in the last hour, as anchors. Only visits HE entered as the rep (a manager's
 * phone is not his), never a copied old visit, never an archived one, and never a save the phone held for
 * want of signal (`phoenix_crm_visit_capture_provenance.queued_seconds`, or an offline anchor): those
 * arrived late, so their saved time is not when he stood there. Empty on any error.
 */
async function loadVisitAnchors(input: { repHrId: string; isTest: boolean; now: Date }): Promise<TimedReading[]> {
  try {
    const since = new Date(input.now.getTime() - IMPOSSIBLE_TRAVEL_LOOKBACK_MINUTES * 60 * 1000).toISOString();
    const supabase = getSupabaseAdmin();
    const [visits, queued] = await Promise.all([
      supabase
        .from("phoenix_crm_visits")
        .select("id, lat, lon, accuracy_meters, captured_at, entered_by_hr_id, time_anchor_id")
        .eq("rep_hr_id", input.repHrId)
        .eq("is_test", input.isTest)
        .is("imported_from_ireports360_at", null)
        .is("archived_at", null)
        .gte("captured_at", since)
        .not("lat", "is", null)
        .limit(100),
      supabase
        .from("phoenix_crm_visit_capture_provenance")
        .select("visit_id")
        .eq("rep_hr_id", input.repHrId)
        .gte("captured_at", since)
        .not("queued_seconds", "is", null)
        .limit(100),
    ]);
    if (visits.error || queued.error) {
      console.error("[phoenix-crm] visit anchors not read", { message: visits.error?.message ?? queued.error?.message });
      return [];
    }
    const late = new Set(((queued.data ?? []) as Row[]).map((row) => String(row.visit_id)));
    const rep = personKey(input.repHrId);
    const anchors: TimedReading[] = [];
    for (const row of (visits.data ?? []) as Row[]) {
      if (late.has(String(row.id)) || row.time_anchor_id) continue;
      if (personKey(typeof row.entered_by_hr_id === "string" ? row.entered_by_hr_id : null) !== rep) continue;
      const lat = numberOrNull(row.lat);
      const lon = numberOrNull(row.lon);
      if (lat === null || lon === null || typeof row.captured_at !== "string") continue;
      anchors.push({ lat, lon, accuracyMeters: numberOrNull(row.accuracy_meters), at: row.captured_at });
    }
    return anchors;
  } catch (error) {
    console.error("[phoenix-crm] visit anchors not read", { error });
    return [];
  }
}

/**
 * A · judge a place's readings before it is saved. The rep's own save only (the caller asks), from
 * 2026-11-10 on. A PIN the rep could not have reached is refused, with his own work in the sentence and
 * nothing about the check; a PHOTO reading that is impossible beside a good pin is filed silently and
 * dropped from the draft, so the place is fixed from the pin (`pickPlacePoint` falls back to it).
 */
export async function guardPlaceReadings(input: {
  place: PlaceDraft;
  seatId: string;
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
  now?: Date;
}): Promise<PlaceDraft> {
  const place = await dropImpossibleReadings(input);
  // E: asked of the draft as A leaves it — a photo reading A dropped can no longer put the point wrong.
  await refuseReadingsApart({ place, seatId: input.seatId, repHrId: input.repHrId, customerId: input.customerId, isTest: input.isTest });
  return place;
}

/**
 * E · a capture whose pin and photo reading cannot both be the door is refused, and its two readings are
 * filed (owner, 2026-11-11 — `readingsApartMeters`, far-visit-safeguards.ts). Asked of EVERY capture: a
 * rep's, a manager's beside him, a second clinic's and a building's — it is about the phone, never about
 * who holds it. No read is involved, so there is nothing here to fail open.
 */
export async function refuseReadingsApart(input: {
  place: TwoReadings & { photoPath: string | null; deviceCapturedAt: string | null; deviceMocked?: boolean | null };
  seatId: string;
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
}): Promise<void> {
  const { place } = input;
  const metres = readingsApartMeters(place);
  if (metres === null || place.photoLat === null || place.photoLon === null) return;
  await recordImpossibleTravelRefusal({
    reason: "readings_apart",
    reading: { lat: place.lat, lon: place.lon, accuracyMeters: place.accuracyMeters },
    photo: { lat: place.photoLat, lon: place.photoLon, accuracyMeters: place.photoAccuracyMeters },
    photoPath: place.photoPath,
    deviceCapturedAt: place.deviceCapturedAt,
    deviceMocked: place.deviceMocked ?? null,
    seatId: input.seatId,
    repHrId: input.repHrId,
    customerId: input.customerId,
    metres,
    isTest: input.isTest,
  });
  throw validationError(READINGS_APART_REFUSED);
}

async function dropImpossibleReadings(input: {
  place: PlaceDraft;
  seatId: string;
  repHrId: string;
  customerId: string | null;
  isTest: boolean;
  now?: Date;
}): Promise<PlaceDraft> {
  const now = input.now ?? new Date();
  if (!impossibleLocationApplies(cairoBusinessDay(now))) return input.place;
  const [anchors, refusedPoints] = await Promise.all([
    loadVisitAnchors({ repHrId: input.repHrId, isTest: input.isTest, now }),
    loadImpossiblePoints({ repHrId: input.repHrId, isTest: input.isTest, since: new Date(now.getTime() - IMPOSSIBLE_POINT_MEMORY_HOURS * 3600 * 1000) }),
  ]);
  if (anchors.length === 0 && refusedPoints.length === 0) return input.place;
  const { place } = input;
  const pin = judgeImpossibleLocation({ reading: { lat: place.lat, lon: place.lon }, now, anchors, refusedPoints });
  const photoReading = place.photoLat !== null && place.photoLon !== null ? { lat: place.photoLat, lon: place.photoLon } : null;
  const photo = photoReading ? judgeImpossibleLocation({ reading: photoReading, now, anchors, refusedPoints }) : { impossible: false as const };
  const common = {
    photoPath: place.photoPath,
    deviceCapturedAt: place.deviceCapturedAt,
    deviceMocked: place.deviceMocked,
    seatId: input.seatId,
    repHrId: input.repHrId,
    customerId: input.customerId,
    isTest: input.isTest,
  };
  if (pin.impossible) {
    await recordImpossibleTravelRefusal({
      ...common,
      reading: { lat: place.lat, lon: place.lon, accuracyMeters: place.accuracyMeters },
      photo: photo.impossible && photoReading ? { ...photoReading, accuracyMeters: place.photoAccuracyMeters } : null,
      metres: pin.metres,
    });
    throw validationError(IMPOSSIBLE_LOCATION_REFUSED);
  }
  if (photo.impossible && photoReading) {
    await recordImpossibleTravelRefusal({
      ...common,
      reading: { ...photoReading, accuracyMeters: place.photoAccuracyMeters },
      photo: null,
      metres: photo.metres,
    });
    return { ...place, photoLat: null, photoLon: null, photoAccuracyMeters: null };
  }
  return place;
}

// ── B and C · a rep refused again and again from one spot ───────────────────────────────────────

export type FarVisitOutcome = { hold: false } | { hold: true; tries: number };

// ── G · one rep's own line at one customer ──────────────────────────────────────────────────────

export type OwnFarLine = { repHrId: string; customerId: string; meters: number };

/**
 * The lines in force, for one customer or for all. The rows are the owner's word, never written by a screen. A read
 * that fails gives none, so the rep meets the line everybody has and a visit is never lost to this table.
 */
export async function loadOwnFarLines(customerId: string | null = null): Promise<OwnFarLine[]> {
  try {
    let query = getSupabaseAdmin().from("phoenix_crm_rep_customer_far_lines").select("rep_hr_id, customer_id, max_meters").is("ended_at", null);
    if (customerId) query = query.eq("customer_id", customerId);
    const { data, error } = await query;
    if (error) {
      console.error("[phoenix-crm] own far lines not read", { message: error.message });
      return [];
    }
    return ((data ?? []) as Row[]).flatMap((row) => {
      const repHrId = personKey(typeof row.rep_hr_id === "string" ? row.rep_hr_id : null);
      const meters = numberOrNull(row.max_meters);
      return repHrId && meters !== null ? [{ repHrId, customerId: String(row.customer_id), meters }] : [];
    });
  } catch (error) {
    console.error("[phoenix-crm] own far lines not read", { error });
    return [];
  }
}

/** This rep's own line among one customer's, or null: everybody else keeps the ordinary one. */
export function ownFarLineOf(lines: readonly OwnFarLine[], repHrId: string | null): number | null {
  const rep = personKey(repHrId);
  return lines.find((line) => line.repHrId === rep)?.meters ?? null;
}

/**
 * A rep's visit is past the far line. Either it is KEPT AS A REFUSED ATTEMPT (C: the tries before it already
 * put him at one tight spot and this reading is at that spot) — the hold row is written now, already refused,
 * before the save, so the visit is never counted for an instant — or it is REFUSED at the door as before, its
 * reading filed, and the
 * try that makes him stuck tells the Super Admin and the SFE Manager (B). The caller throws the refusal.
 *
 * 🔴 A HOLD THAT CANNOT BE WRITTEN REFUSES AS BEFORE: a visit saved without its hold would count.
 */
export async function farVisitOutcome(input: {
  visitId: string;
  visit: Pick<
    VisitDraft,
    "lat" | "lon" | "accuracyMeters" | "photoLat" | "photoLon" | "photoAccuracyMeters" | "photoPath" | "deviceCapturedAt" | "deviceMocked"
  >;
  seat: OrgSeat;
  repHrId: string;
  customerId: string;
  placeId: string | null;
  metres: number | null;
  farMeters: number;
  /** Refused by this rep's own closer line, set by the owner: the place is right, so it is refused and nothing more. */
  ownLine?: boolean;
  isTest: boolean;
  /** The day the visit was captured, as the save will date it — the hold's own day. Today when absent. */
  captureDay?: string;
  now?: Date;
}): Promise<FarVisitOutcome> {
  const now = input.now ?? new Date();
  const visitDate = cairoBusinessDay(now);
  // With no earlier tries nothing can say "he is stuck, so the place may be wrong": no hold and no alert.
  const earlier = input.ownLine
    ? []
    : await loadRecentFarTries({
        seatId: input.seat.seatId,
        repHrId: input.repHrId,
        customerId: input.customerId,
        isTest: input.isTest,
        visitDate,
        days: STUCK_LOOKBACK_DAYS,
      });
  // Its time rides along: the alert below counts this try in the two-minute spread (STUCK_MIN_SPAN_SECONDS).
  const reading = { lat: input.visit.lat, lon: input.visit.lon, accuracyMeters: input.visit.accuracyMeters, at: now.toISOString() };
  const verdict = holdInsteadOfRefuse(earlier, reading);
  // One rejected visit a customer a day is enough to show who tried (owner, 28 Dec 2026, "Allow second try"): since a
  // rejected one no longer uses up the day, a later try from the wrong place is refused at the door, never kept again.
  if (verdict.hold && !(await rejectedAlreadyThatDay({ ...input, visitDate: input.captureDay ?? visitDate }))) {
    const held = await writeHold({
      visitId: input.visitId,
      seatId: input.seat.seatId,
      repHrId: input.repHrId,
      customerId: input.customerId,
      placeId: input.placeId,
      metres: input.metres,
      farMeters: input.farMeters,
      tries: verdict.tries,
      spot: verdict.centre,
      visitDate: input.captureDay ?? visitDate,
      isTest: input.isTest,
    });
    if (held) return { hold: true, tries: verdict.tries };
  }
  await recordFarVisitRefusal({
    visit: input.visit,
    seatId: input.seat.seatId,
    repHrId: input.repHrId,
    customerId: input.customerId,
    placeId: input.placeId,
    metres: input.metres,
    farMeters: input.farMeters,
    isTest: input.isTest,
  });
  // B: told ONCE, on the try that makes him stuck — never again while the week's tries keep him stuck.
  const before = stuckAtOneSpot(earlier);
  const after = stuckAtOneSpot([...earlier, reading]);
  if (!before.stuck && after.stuck && !input.isTest) {
    await notifyStuckRep({
      seat: input.seat,
      repHrId: input.repHrId,
      customerId: input.customerId,
      tries: after.tries,
      metres: input.metres,
      visitDate,
    });
  }
  return { hold: false };
}

/** Whether ANOTHER visit to this customer was already kept as rejected that day. An unreadable answer keeps the visit, as before. */
async function rejectedAlreadyThatDay(input: { visitId: string; seat: OrgSeat; customerId: string; isTest: boolean; visitDate: string }): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_visits")
    .select("id")
    .eq("seat_id", input.seat.seatId)
    .eq("customer_id", input.customerId)
    .eq("visit_date", input.visitDate)
    .eq("is_test", input.isTest)
    .eq("far_refused", true)
    .is("imported_from_ireports360_at", null)
    // The visit being saved is never its own earlier try, so a save sent again keeps its hold.
    .neq("id", input.visitId)
    .limit(1);
  return !error && (data ?? []).length > 0;
}

async function writeHold(input: {
  visitId: string;
  seatId: string;
  repHrId: string;
  customerId: string;
  placeId: string | null;
  metres: number | null;
  farMeters: number;
  tries: number;
  spot: { lat: number; lon: number } | null;
  visitDate: string;
  isTest: boolean;
}): Promise<boolean> {
  try {
    const { error } = await getSupabaseAdmin()
      .from("phoenix_crm_far_visit_holds")
      // A retried save of the same visit finds its hold already written, and keeps it.
      .upsert(
        {
          visit_id: input.visitId,
          seat_id: input.seatId,
          rep_hr_id: input.repHrId.toUpperCase(),
          customer_id: input.customerId,
          place_id: input.placeId,
          distance_meters: input.metres === null || !Number.isFinite(input.metres) ? null : Math.round(input.metres),
          far_meters: Math.round(input.farMeters),
          tries: Math.min(1000, Math.max(1, input.tries)),
          basis: "stuck",
          spot_lat: input.spot?.lat ?? null,
          spot_lon: input.spot?.lon ?? null,
          visit_date: input.visitDate,
          is_test: input.isTest,
          // 🔴 REFUSED AS IT IS WRITTEN (owner, 9 Dec 2026): nobody approves a far visit.
          ...farVisitRefusedByRule(new Date()),
        },
        { onConflict: "visit_id", ignoreDuplicates: true },
      );
    if (error) {
      console.error("[phoenix-crm] far visit hold not written", { seatId: input.seatId, message: error.message });
      return false;
    }
    return true;
  } catch (error) {
    console.error("[phoenix-crm] far visit hold not written", { seatId: input.seatId, error });
    return false;
  }
}

/**
 * B · the alert. The Super Admin and the SFE Managers, in-app, on Telegram and the phone — never email
 * (`phoenixCrmChannels` bars it for the whole module). Once per rep, customer and day: the caller sends it
 * only on the try that crosses the line, and the key would fold a second send into the first. Never
 * throws: the rep is about to read his refusal either way.
 */
async function notifyStuckRep(input: {
  seat: OrgSeat;
  repHrId: string;
  customerId: string;
  tries: number;
  metres: number | null;
  visitDate: string;
}): Promise<void> {
  try {
    // Only a LIVE team is told anything (owner, 2026-10-08), asked fresh; an unreadable gate fails open.
    const live = await loadLiveTeamSeatIds();
    if (live && !seatIsInLiveTeam(input.seat, live)) return;
    const supabase = getSupabaseAdmin();
    const [admins, sfe, names, customer] = await Promise.all([
      resolveHrIdsForRole("Super Admin", "Phoenix CRM — a rep stuck at one spot"),
      sfeManagerHrIds(),
      loadPeopleNames([input.repHrId]),
      supabase.from("phoenix_crm_customers").select("name").eq("id", input.customerId).maybeSingle(),
    ]);
    const recipients = [...new Set([...admins.hrIds, ...sfe])].filter((hrId) => !hrId.startsWith("TEST-"));
    if (recipients.length === 0) return;
    const rep = nameOf(names, input.repHrId, "A rep");
    const customerName = typeof (customer.data as Row | null)?.name === "string" ? String((customer.data as Row).name) : "a customer";
    const away =
      input.metres === null || !Number.isFinite(input.metres)
        ? "away from"
        : input.metres < 1000
          ? `${Math.round(input.metres)} m from`
          : `${(input.metres / 1000).toFixed(1)} km from`;
    await createSystemNotificationForRecipients(
      {
        actionUrl: FAR_VISIT_HOLDS_PATH,
        category: PHOENIX_CRM_NOTIFICATION_CATEGORY,
        channels: phoenixCrmChannels("far_visit_stuck"),
        eventType: "far_visit_stuck",
        message:
          `${rep} (${territoryName(input.seat)}) has had ${input.tries} visits to ${customerName} refused in the last ${STUCK_LOOKBACK_DAYS} days, every one from the same spot, ` +
          `${away} the place saved for this customer. The saved place may be wrong. Their next visit from that spot is kept as a refused attempt and does not count. ` +
          `Open Far visits held to see the spot on the map, and move the place from Places to re-check there if the spot is the right door.`,
        metadata: { idempotencyKey: `phoenix_crm:far_visit_stuck:${personKey(input.repHrId)}:${input.customerId}:${input.visitDate}`, seatId: input.seat.seatId },
        module: PHOENIX_CRM_NOTIFICATION_MODULE,
        priority: "normal",
        recordId: input.customerId,
        subjectHrId: input.repHrId,
        telegram: { ctaLabel: "Open far visits held", ctaUrl: FAR_VISIT_HOLDS_PATH },
        title: `Rep stuck at one spot: ${rep}, ${customerName}`,
      },
      recipients,
    );
  } catch (error) {
    logError("Phoenix CRM stuck-rep alert failed", { error, labels: { event: "phoenix_crm_far_visit_stuck_notify_failed" } });
  }
}

// ── F · a visit logged before the customer had a place ──────────────────────────────────────────

/** One of the rep's earlier visits, found past the line of the place the customer was then validated at. */
export type VisitBeforePlace = {
  visitId: string;
  repHrId: string;
  placeId: string | null;
  metres: number | null;
  farMeters: number;
  spot: { lat: number; lon: number };
  visitDate: string;
};

/**
 * F · keep, as refused attempts, the rep's earlier visits that the place now shows were taken past the line
 * (`visitHeldBeforePlace` chose them). `tries` is 0: nobody was turned away at the door. A visit already held
 * keeps its row as it stands.
 *
 * 🔴 IT THROWS, unlike the hold of a visit being saved: the caller writes these BEFORE it re-stamps the
 * visits, so a hold that cannot be written leaves the visit `no_place` — counted in nothing new, and found
 * again by the next re-stamp — never measured, counted and forgotten.
 */
export async function holdVisitsBeforePlace(input: {
  seatId: string;
  customerId: string;
  isTest: boolean;
  visits: readonly VisitBeforePlace[];
}): Promise<number> {
  if (input.visits.length === 0) return 0;
  const refusedByRule = farVisitRefusedByRule(new Date());
  const { error } = await getSupabaseAdmin()
    .from("phoenix_crm_far_visit_holds")
    .upsert(
      input.visits.map((visit) => ({
        visit_id: visit.visitId,
        seat_id: input.seatId,
        rep_hr_id: visit.repHrId.toUpperCase(),
        customer_id: input.customerId,
        place_id: visit.placeId,
        distance_meters: visit.metres === null || !Number.isFinite(visit.metres) ? null : Math.round(visit.metres),
        far_meters: Math.round(visit.farMeters),
        tries: 0,
        basis: "before_place",
        spot_lat: visit.spot.lat,
        spot_lon: visit.spot.lon,
        visit_date: visit.visitDate,
        is_test: input.isTest,
        // 🔴 REFUSED AS IT IS WRITTEN (owner, 9 Dec 2026): nobody approves a far visit.
        ...refusedByRule,
      })),
      { onConflict: "visit_id", ignoreDuplicates: true },
    );
  throwIfError(error);
  return input.visits.length;
}

// ── C · the readers that must know a visit is held ──────────────────────────────────────────────

/**
 * The holds that do not count, on visits dated `from` to `to` (Cairo visit days), by visit id — what a screen
 * reading the RAW visits needs to say what the countable views say. Every hold since 9 Dec 2026 is refused; a row
 * approved before that day counts, so it is never read, and one left waiting from before does not count either. One read, whatever the number of visits: the table holds only these
 * holds. A failed read throws — a reader must never count a held visit.
 */
export async function loadUncountedFarVisitHolds(range: { from: string; to: string }): Promise<Map<string, FarVisitHoldStatus>> {
  const statuses = new Map<string, FarVisitHoldStatus>();
  const page = 1000;
  for (let start = 0; ; start += page) {
    const { data, error } = await getSupabaseAdmin()
      .from("phoenix_crm_far_visit_holds")
      .select("visit_id, status")
      .neq("status", "approved")
      .gte("visit_date", range.from)
      .lte("visit_date", range.to)
      .order("visit_id", { ascending: true })
      .range(start, start + page - 1);
    throwIfError(error);
    const rows = (data ?? []) as Row[];
    for (const row of rows) {
      const status = parseFarVisitHoldStatus(row.status);
      if (status) statuses.set(String(row.visit_id), status);
    }
    if (rows.length < page) break;
  }
  return statuses;
}

/**
 * The hold carries the visit's own day, as the save dated it — the readers above find it by that day. The
 * save answers with the day only after the hold is written, so it is stamped here; a failed stamp leaves the
 * capture day, which is the same day for every visit that was not held on the phone.
 */
export async function stampFarVisitHoldDay(visitId: string, visitDate: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) return;
  try {
    const { error } = await getSupabaseAdmin().from("phoenix_crm_far_visit_holds").update({ visit_date: visitDate }).eq("visit_id", visitId).neq("visit_date", visitDate);
    if (error) console.error("[phoenix-crm] far visit hold day not stamped", { visitId, message: error.message });
  } catch (error) {
    console.error("[phoenix-crm] far visit hold day not stamped", { visitId, error });
  }
}

/**
 * An off-plan visit kept as a refused far attempt files an approval row like any other, and nobody may approve a far
 * visit (owner, 9 Dec 2026). So the row is closed as refused with the visit, by the rule and by no person, and it never
 * waits in the manager's queue, his badge or the reminder. Answers whether it is closed; never throws — the visit is saved.
 */
export async function closeOffPlanApprovalOfRefusedFarVisit(visitId: string): Promise<boolean> {
  try {
    const admin = getSupabaseAdmin();
    const now = new Date().toISOString();
    const { data, error } = await admin
      .from("phoenix_crm_unplanned_visits")
      .update({ status: "refused", decided_at: now, updated_at: now })
      .eq("visit_id", visitId)
      .in("status", ["admin_pending", "manager_pending", "sfe_pending"])
      .select("visit_id");
    if (error) {
      console.error("[phoenix-crm] off-plan approval of a refused far visit not closed", { visitId, message: error.message });
      return false;
    }
    // Nothing waiting: a save sent twice finds it closed already.
    if ((data ?? []).length === 0) return true;
    const logged = await admin
      .from("phoenix_crm_unplanned_visit_events")
      .insert({ visit_id: visitId, event_type: "refused", actor_hr_id: FAR_VISIT_REFUSED_BY_RULE_ACTOR, to_status: "refused", note: "Kept as a refused far visit, by rule." });
    if (logged.error) console.error("[phoenix-crm] off-plan approval closed, its event not logged", { visitId, message: logged.error.message });
    return true;
  } catch (error) {
    console.error("[phoenix-crm] off-plan approval of a refused far visit not closed", { visitId, error });
    return false;
  }
}

/** Which of these few visits a hold keeps out of every count. Null when it cannot be read. */
export async function loadHeldVisitIdsAmong(visitIds: readonly string[]): Promise<Set<string> | null> {
  if (visitIds.length === 0) return new Set();
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("phoenix_crm_far_visit_holds")
      .select("visit_id")
      .in("visit_id", [...visitIds])
      .neq("status", "approved");
    if (error) return null;
    return new Set(((data ?? []) as Row[]).map((row) => String(row.visit_id)));
  } catch {
    return null;
  }
}

export type FarVisitHoldRow = {
  visitId: string;
  status: FarVisitHoldStatus;
  /** Why it is held: refused again and again from one spot, or logged before the customer had a place. */
  basis: FarVisitHoldBasis;
  seatId: string;
  territory: string;
  repName: string;
  customerName: string;
  visitDate: string;
  heldAt: string;
  tries: number;
  distanceMeters: number | null;
  farMeters: number;
  placeId: string | null;
  /** Where the rep stood, as the try map draws it (marker 1), with the tries' spread as its accuracy. */
  spot: { lat: number; lon: number; accuracyMeters: number | null } | null;
  place: { lat: number; lon: number; address: string | null } | null;
  /** The rep's spot beside the customer's saved place, the refused-readings board's own small map. */
  map: CaseMap | null;
  decidedBy: string | null;
  decidedAt: string | null;
  isTest: boolean;
};

const HOLD_SPOT_LABEL = "Where the rep stood";
const HOLD_PLACE_LABEL = "Customer's saved place";
const HOLD_MAP_SIZE = { width: 256, height: 256, padding: 32 };

/** The days of refused attempts the page shows. */
export const FAR_VISIT_HOLDS_DECIDED_DAYS = 14;

/**
 * The far visits kept for the page: those refused in the last 14 days (and any row still waiting from before
 * 9 Dec 2026). Read-only: nothing here changes a row. A hold whose visit never saved (the save failed after the
 * hold was written) names no visit and is left out.
 */
export async function loadFarVisitHolds(viewer: PhoenixCrmViewer): Promise<FarVisitHoldRow[]> {
  if (!canDecideFarVisitHolds(viewer)) throw forbiddenError("Only the SFE Manager or the Super Admin reads the held visits.");
  const supabase = getSupabaseAdmin();
  const since = new Date(Date.now() - FAR_VISIT_HOLDS_DECIDED_DAYS * 24 * 3600 * 1000).toISOString();
  const { data, error } = await supabase
    .from("phoenix_crm_far_visit_holds")
    .select("visit_id, status, basis, seat_id, rep_hr_id, customer_id, place_id, distance_meters, far_meters, tries, spot_lat, spot_lon, visit_date, is_test, held_at, decided_by_hr_id, decided_at")
    .or(`status.eq.sfe_pending,decided_at.gte.${since}`)
    .order("held_at", { ascending: false })
    .limit(300);
  throwIfError(error);
  const holds = (data ?? []) as Row[];
  if (holds.length === 0) return [];
  const visitIds = holds.map((row) => String(row.visit_id));
  const customerIds = [...new Set(holds.map((row) => String(row.customer_id)))];
  const placeIds = [...new Set(holds.map((row) => (row.place_id ? String(row.place_id) : null)).filter((id): id is string => id !== null))];
  // 🔴 CHUNKED, NEVER ONE `.in()` (review, 23 Dec 2026). Up to 300 holds are read above, and three hundred ids in
  // one request pass the size at which the read comes back empty or fails as a network fault. An empty answer made
  // every hold read as "its visit never saved", each row below was skipped, and the page read as no held visits.
  // `selectByIds` keeps each ask small, pages it, and throws on a read that failed.
  const [visitRows, customerRows, placeRows, people] = await Promise.all([
    selectByIds<Row>("phoenix_crm_visits", "id", "id", visitIds, (query) => query.is("imported_from_ireports360_at", null)),
    selectByIds<Row>("phoenix_crm_customers", "id, name", "id", customerIds),
    selectByIds<Row>("phoenix_crm_places", "id, lat, lon, address", "id", placeIds),
    loadPeopleNames([
      ...holds.map((row) => String(row.rep_hr_id)),
      ...holds.map((row) => (row.decided_by_hr_id ? String(row.decided_by_hr_id) : "")).filter((hrId) => hrId !== "" && hrId !== FAR_VISIT_REFUSED_BY_RULE_ACTOR),
    ]),
  ]);
  const saved = new Set(visitRows.map((row) => String(row.id)));
  const customerName = new Map(customerRows.map((row) => [String(row.id), String(row.name ?? "")]));
  const placeById = new Map(placeRows.map((row) => [String(row.id), row]));
  const out: FarVisitHoldRow[] = [];
  for (const row of holds) {
    const visitId = String(row.visit_id);
    if (!saved.has(visitId)) continue;
    const status = parseFarVisitHoldStatus(row.status);
    if (!status) continue;
    const seatId = String(row.seat_id);
    const seat = viewer.org.seats.get(seatId);
    const placeRow = row.place_id ? placeById.get(String(row.place_id)) : undefined;
    const placeLat = placeRow ? numberOrNull(placeRow.lat) : null;
    const placeLon = placeRow ? numberOrNull(placeRow.lon) : null;
    const spotLat = numberOrNull(row.spot_lat);
    const spotLon = numberOrNull(row.spot_lon);
    const spot = spotLat !== null && spotLon !== null ? { lat: spotLat, lon: spotLon, accuracyMeters: null } : null;
    const place = placeLat !== null && placeLon !== null ? { lat: placeLat, lon: placeLon, address: typeof placeRow?.address === "string" ? placeRow.address : null } : null;
    const map = spot
      ? buildCaseMap(
          [
            { label: HOLD_SPOT_LABEL, lat: spot.lat, lon: spot.lon, accuracyMeters: null },
            ...(place ? [{ label: HOLD_PLACE_LABEL, lat: place.lat, lon: place.lon, accuracyMeters: null }] : []),
          ],
          HOLD_MAP_SIZE,
        )
      : null;
    out.push({
      visitId,
      status,
      basis: parseFarVisitHoldBasis(row.basis),
      seatId,
      territory: seat ? territoryName(seat) : "A territory no longer on the team",
      repName: nameOf(people, String(row.rep_hr_id), "A rep"),
      customerName: customerName.get(String(row.customer_id)) || "A customer",
      visitDate: String(row.visit_date),
      heldAt: String(row.held_at),
      tries: Number(row.tries) || 0,
      distanceMeters: numberOrNull(row.distance_meters),
      farMeters: Number(row.far_meters) || 0,
      placeId: row.place_id ? String(row.place_id) : null,
      spot,
      place,
      map,
      // A row the rule refused names no person: the page reads "By rule".
      decidedBy: !row.decided_by_hr_id
        ? null
        : String(row.decided_by_hr_id) === FAR_VISIT_REFUSED_BY_RULE_ACTOR
          ? FAR_VISIT_REFUSED_BY_RULE_LABEL
          : nameOf(people, String(row.decided_by_hr_id)) || null,
      decidedAt: typeof row.decided_at === "string" ? row.decided_at : null,
      isTest: row.is_test === true,
    });
  }
  return out;
}

// ── The rep's own rejected visit (owner, 28 Nov 2026) ─────────────────────────────────────────────

/** What the rep reads on his own visit the SFE refused: the word, the sentence, and the read-only map. */
export type FarVisitRejection = {
  label: string;
  note: string;
  /** 1 where he submitted the visit, 2 the customer's saved place, 3 the place's photo reading. Null with no reading. */
  map: CaseMap | null;
  points: Array<{ index: number; label: string; lat: number; lon: number }>;
};

const REJECTED_MAP_SIZE = { width: 256, height: 256, padding: 32 };

/**
 * The refused far visits of one territory's visit day, each with its map (owner, 28 Nov 2026: "show him what I am
 * seeing … the map … read only"). The place drawn is the customer's ACTIVE place nearest the visit — the one
 * the rule measures today — and the hold's own place when the customer has none left. Throws on a failed
 * read; the day page leaves the map out rather than failing (`loadVisitDay`).
 */
export async function loadFarVisitRejections(day: { seatId: string; date: string }): Promise<Map<string, FarVisitRejection>> {
  const out = new Map<string, FarVisitRejection>();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day.date)) return out;
  const supabase = getSupabaseAdmin();
  const holds = await supabase
    .from("phoenix_crm_far_visit_holds")
    .select("visit_id, customer_id, place_id")
    .eq("seat_id", day.seatId)
    .eq("visit_date", day.date)
    .eq("status", "refused");
  throwIfError(holds.error);
  const holdRows = (holds.data ?? []) as Row[];
  if (holdRows.length === 0) return out;
  // A hold is only ever the rep's own entry, never a copied iReports360 visit — the mark says so in the read.
  const visits = await supabase.from("phoenix_crm_visits").select("id, lat, lon").in("id", holdRows.map((row) => String(row.visit_id))).is("imported_from_ireports360_at", null);
  throwIfError(visits.error);
  const customerIds = [...new Set(holdRows.map((row) => String(row.customer_id)))];
  const holdPlaceIds = [...new Set(holdRows.map((row) => (row.place_id ? String(row.place_id) : null)).filter((id): id is string => id !== null))];
  const placeColumns = "id, customer_id, status, retired_at, lat, lon, pin_lat, pin_lon, photo_lat, photo_lon";
  const [active, held] = await Promise.all([
    supabase.from("phoenix_crm_places").select(placeColumns).in("customer_id", customerIds).eq("status", "active").is("retired_at", null),
    holdPlaceIds.length > 0 ? supabase.from("phoenix_crm_places").select(placeColumns).in("id", holdPlaceIds) : Promise.resolve({ data: [], error: null }),
  ]);
  throwIfError(active.error);
  throwIfError(held.error);
  const visitById = new Map(((visits.data ?? []) as Row[]).map((row) => [String(row.id), row]));
  const heldById = new Map(((held.data ?? []) as Row[]).map((row) => [String(row.id), row]));
  const activeByCustomer = new Map<string, Row[]>();
  for (const row of (active.data ?? []) as Row[]) {
    const key = String(row.customer_id);
    activeByCustomer.set(key, [...(activeByCustomer.get(key) ?? []), row]);
  }
  const pointOf = (lat: unknown, lon: unknown): { lat: number; lon: number } | null => {
    const a = numberOrNull(lat);
    const b = numberOrNull(lon);
    return a !== null && b !== null && isUsableFix(a, b) ? { lat: a, lon: b } : null;
  };
  const pinOf = (place: Row) => pointOf(place.pin_lat, place.pin_lon) ?? pointOf(place.lat, place.lon);
  for (const hold of holdRows) {
    const visitId = String(hold.visit_id);
    const visit = visitById.get(visitId);
    const submitted = visit ? pointOf(visit.lat, visit.lon) : null;
    const candidates = activeByCustomer.get(String(hold.customer_id)) ?? [];
    let place: Row | undefined = candidates[0];
    if (submitted && candidates.length > 1) {
      let best = Number.POSITIVE_INFINITY;
      for (const candidate of candidates) {
        const near = [pinOf(candidate), pointOf(candidate.photo_lat, candidate.photo_lon)]
          .filter((point): point is { lat: number; lon: number } => point !== null)
          .map((point) => distanceMeters(submitted, point));
        const metres = near.length > 0 ? Math.min(...near) : Number.POSITIVE_INFINITY;
        if (metres < best) {
          best = metres;
          place = candidate;
        }
      }
    }
    if (!place && hold.place_id) place = heldById.get(String(hold.place_id));
    const pin = place ? pinOf(place) : null;
    const photo = place ? pointOf(place.photo_lat, place.photo_lon) : null;
    const labelled: Array<{ label: string; lat: number; lon: number }> = [];
    if (submitted) labelled.push({ label: FAR_VISIT_REJECTED_POINT_LABELS.submitted, lat: submitted.lat, lon: submitted.lon });
    if (pin) labelled.push({ label: FAR_VISIT_REJECTED_POINT_LABELS.place, lat: pin.lat, lon: pin.lon });
    if (photo) labelled.push({ label: FAR_VISIT_REJECTED_POINT_LABELS.photo, lat: photo.lat, lon: photo.lon });
    const map = submitted
      ? buildCaseMap(
          labelled.map((point) => ({ ...point, accuracyMeters: null })),
          REJECTED_MAP_SIZE,
        )
      : null;
    out.set(visitId, {
      label: FAR_VISIT_REJECTED_LABEL,
      note: FAR_VISIT_REJECTED_NOTE,
      map,
      points: labelled.map((point, index) => ({ index: index + 1, ...point })),
    });
  }
  return out;
}

/**
 * May this viewer have the streets drawn behind his own rejected visit's map? A rep (or a manager who entered
 * the visit) with at least one refused far visit of his own. The picture route asks it after the boards' own
 * readers, so the Google account is spent only on a visit somebody was refused for.
 */
export async function hasOwnFarVisitRejection(viewer: PhoenixCrmViewer): Promise<boolean> {
  const { count, error } = await getSupabaseAdmin()
    .from("phoenix_crm_far_visit_holds")
    .select("visit_id", { count: "exact", head: true })
    .eq("status", "refused")
    .eq("rep_hr_id", viewer.hrId.toUpperCase());
  if (error) return false;
  return (count ?? 0) > 0;
}
