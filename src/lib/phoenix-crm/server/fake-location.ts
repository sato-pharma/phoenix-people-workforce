/**
 * Phoenix CRM — refusing a capture whose position no phone can measure, saying so openly, and telling the people above.
 *
 * Owner, 25 Dec 2026: *"REFUSE IT AND SENT ME A NOTIFICATION AND EMAIL AND IN APP ALL DETAILS"*. The signs and
 * their numbers are pure and live in `@/lib/phoenix-crm/fake-location-rules`; this file reads the history three of
 * them need, files the refusal and sends the notices.
 *
 * THREE RULES GOVERN IT.
 *
 *   1. 🔴 IT FAILS OPEN. A history that cannot be read judges on the reading alone, so a slow database never
 *      refuses anybody: only the signs that need no history can still fire.
 *   2. 🔴 THE PERSON REFUSED IS TOLD, IN ARABIC: THE APP'S NAME, THAT NOTHING WAS SAVED, AND WHO WAS TOLD (owner, 26 Dec
 *      2026, replacing "he alone is told" of the day before). The first try goes to HR alone, the second to the direct
 *      manager too, the third to the National Sales Manager too (fake-location-attempts.ts). Every other check of a
 *      position stays silent, and the SFE Manager is neither told nor shown.
 *   3. AN ORDINARY SAVE PAYS FOR ONE SMALL READ: "has this person sent this exact point on another day?", by the
 *      latitude index. The whole history is read only when that answers yes, or when the phone claims exactly 1 m.
 *
 * A TEST account is never asked (`entryChecksWaived` at the callers; owner, 13 Dec 2026), and neither is a test entry.
 */

import { tellAdministratorOfHolds } from "@/lib/approvals/fake-location-holds";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { readAccuracyInput } from "@/lib/geo/coordinate-input";
import { afterResponse } from "@/lib/http/after-response";
import { RecordedRefusalError, validationError } from "@/lib/http/api-errors";
import { phoenixCrmChannels } from "@/lib/notifications/phoenix-crm-channel-guard";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { addDaysIso } from "@/lib/crm/dates";
import { cairoBusinessDay } from "@/lib/phoenix-crm/calendar";
import {
  canJudgeRepeats,
  FAKE_LOCATION_SIGNS,
  isLongAndroidPoint,
  judgeFakeLocation,
  LONG_POINT_ORDINARY_SAVES,
  LONG_POINT_OTHER_PEOPLE,
  needsOneMetreHistory,
  parseFakeLocationSigns,
  pointKey,
  REPEATED_POINTS_LOOKBACK_DAYS,
  type EarlierReading,
  type FakeLocationReading,
  type FakeLocationSign,
} from "@/lib/phoenix-crm/fake-location-rules";
import { fakeLocationNotice, phoneInWords, type FakeLocationFacts } from "@/lib/phoenix-crm/fake-location-notice";
import { parseDeviceInstallId } from "@/lib/phoenix-crm/entry-rules";
import { distanceMeters } from "@/lib/phoenix-crm/geo";
import { personKey, territoryName, territoryReviewer, type OrgIndex, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { requestAddress, requestUserAgent } from "@/lib/phoenix-crm/server/capture-provenance";
import { isOwnHomeLine } from "@/lib/phoenix-crm/server/location-patterns";
import { parseReadingMarks } from "@/lib/phoenix-crm/reading-marks";
import { type RefusedSubject } from "@/lib/phoenix-crm/refused-readings-rules";
import { numberOrNull } from "@/lib/phoenix-crm/server/db";
import { PHOENIX_CRM_NOTIFICATION_CATEGORY, PHOENIX_CRM_NOTIFICATION_MODULE } from "@/lib/phoenix-crm/server/notifications";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { loadFakeLocationAudience, managersToldAt, NATIONAL_MANAGER_ATTEMPT, readFakeLocationAttempt } from "@/lib/phoenix-crm/server/fake-location-attempts";
import { attemptInWords, FAKE_LOCATION_SIGN_TEXT, fakeAppName, fakeLocationRefusalText } from "@/lib/phoenix-crm/server/fake-location-words";
import { recordFakeLocationRefusal } from "@/lib/phoenix-crm/server/refused-readings";
import { SUSPICIOUS_VISITS_PATHS } from "@/lib/phoenix-crm/suspicious-paths";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** Half of the last digit two readings must share. Wider than any rounding, far narrower than any real movement. */
const SAME_POINT_BAND = 1e-9;
/** One person's own readings inside the look-back: about 17 a day at the most. */
const HISTORY_LIMIT = 1_500;

export type FakeLocationCapture = {
  subjectKind: RefusedSubject;
  /** The body the phone sent, for the figure it claimed BEFORE rounding: 0.04 m is not 0. */
  raw: Row;
  fix: { lat: number; lon: number; deviceMocked: boolean | null; readerReplaced?: boolean | null };
  /**
   * The photo's own reading, on a place: the server fixes the place on it (`placePoint`), so judging the pin alone
   * would let a fake photo reading become the customer's place. The two are judged apart; either refuses.
   */
  photoReading?: { lat: number; lon: number; accuracyMeters: number | null } | null;
  /** The visit's own id. A press sent again after it was saved is answered with that visit, never refused. */
  visitId?: string | null;
  isTest: boolean;
  org: OrgIndex;
  seat: OrgSeat;
  /** Whose phone sent it: the rep, or the manager entering for him. */
  senderHrId: string;
  customerId: string | null;
  /** The customer's name when the phone sent one for a customer with no row yet. */
  customerName?: string | null;
  photoPath?: string | null;
  deviceCapturedAt?: string | null;
  /** How long the phone kept it for want of signal (parseQueuedSeconds). Null or absent when it was sent at once. */
  queuedSeconds?: number | null;
  /** What was being saved, for the notice. All optional: a validation has none of it. */
  visit?: { kind: string; companionHrIds: readonly (string | null)[]; products: readonly string[]; comment: string | null };
};

/** A place's photo reading as the check takes it; null when the photo carried none. */
export function photoReadingOf(place: { photoLat: number | null; photoLon: number | null; photoAccuracyMeters: number | null }): FakeLocationCapture["photoReading"] {
  return place.photoLat !== null && place.photoLon !== null ? { lat: place.photoLat, lon: place.photoLon, accuracyMeters: place.photoAccuracyMeters } : null;
}

function readingOf(capture: Pick<FakeLocationCapture, "raw" | "fix">): FakeLocationReading {
  const marks = parseReadingMarks(capture.raw.readingMarks);
  return {
    lat: capture.fix.lat,
    lon: capture.fix.lon,
    // The page rounds what it sends to a tenth of a metre; the marks carry the phone's own figure.
    accuracyMeters: marks?.accuracy ?? readAccuracyInput(capture.raw.accuracyMeters),
    deviceMocked: capture.fix.deviceMocked,
    readerReplaced: capture.fix.readerReplaced ?? null,
    marks,
  };
}

function toEarlier(row: Row, day: unknown, refusedAsFake: boolean): EarlierReading | null {
  const lat = numberOrNull(row.lat);
  const lon = numberOrNull(row.lon);
  if (lat === null || lon === null || typeof day !== "string") return null;
  return { lat, lon, accuracyMeters: numberOrNull(row.accuracy_meters), day, customerId: row.customer_id ? String(row.customer_id) : null, refusedAsFake };
}

/** This person's own readings since `since`: the visits their phone saved, and the captures this rule refused. */
async function loadEarlier(senderHrId: string, since: string, at: { lat: number; lon: number } | null): Promise<EarlierReading[]> {
  const supabase = getSupabaseAdmin();
  const senders = [...new Set([senderHrId, senderHrId.toUpperCase()])];
  let visits = supabase
    .from("phoenix_crm_visits")
    .select("lat, lon, accuracy_meters, visit_date, customer_id")
    .in("entered_by_hr_id", senders)
    .eq("is_test", false)
    .is("imported_from_ireports360_at", null)
    // A pharmacy filed with its visit copies the visit's own point: the same reading, never a second one.
    .is("linked_from_visit_id", null)
    .gte("visit_date", since)
    .not("lat", "is", null);
  let refused = supabase
    .from("phoenix_crm_refused_readings")
    .select("lat, lon, accuracy_meters, visit_date, customer_id, fake_signs")
    .eq("rep_hr_id", senderHrId.toUpperCase())
    .eq("reason", "fake_location")
    .eq("is_test", false)
    .gte("visit_date", since)
    .not("lat", "is", null);
  if (at) {
    visits = visits.gte("lat", at.lat - SAME_POINT_BAND).lte("lat", at.lat + SAME_POINT_BAND).gte("lon", at.lon - SAME_POINT_BAND).lte("lon", at.lon + SAME_POINT_BAND);
    refused = refused.gte("lat", at.lat - SAME_POINT_BAND).lte("lat", at.lat + SAME_POINT_BAND).gte("lon", at.lon - SAME_POINT_BAND).lte("lon", at.lon + SAME_POINT_BAND);
  }
  const [saved, turnedAway] = await Promise.all([
    visits.order("visit_date", { ascending: false }).limit(HISTORY_LIMIT),
    refused.order("visit_date", { ascending: false }).limit(HISTORY_LIMIT),
  ]);
  if (saved.error || turnedAway.error) throw new Error(saved.error?.message ?? turnedAway.error?.message ?? "history not read");
  return [
    ...((saved.data ?? []) as Row[]).map((row) => toEarlier(row, row.visit_date, false)),
    ...((turnedAway.data ?? []) as Row[]).map((row) => toEarlier(row, row.visit_date, parseFakeLocationSigns(row.fake_signs).includes("one_metre_habit"))),
  ].filter((entry): entry is EarlierReading => entry !== null);
}

/** The signs this reading carries. Reads only what a sign needs, and never throws. */
export async function fakeLocationSignsOf(senderHrId: string, reading: FakeLocationReading, today: string): Promise<FakeLocationSign[]> {
  const alone = judgeFakeLocation(reading, today);
  try {
    const since = addDaysIso(today, -REPEATED_POINTS_LOOKBACK_DAYS);
    let whole = needsOneMetreHistory(reading);
    if (!whole && canJudgeRepeats(reading)) {
      const here = await loadEarlier(senderHrId, since, reading);
      whole = here.some((entry) => entry.day !== today && pointKey(entry) === pointKey(reading));
    }
    if (!whole) return alone.signs;
    return judgeFakeLocation(reading, today, await loadEarlier(senderHrId, since, null)).signs;
  } catch (error) {
    logError("Phoenix CRM fake-location history not read; judged on the reading alone", {
      error,
      labels: { event: "phoenix_crm_fake_location_history_unread" },
    });
    return alone.signs;
  }
}

/**
 * Is this position longer than this very phone writes? Two counts, asked only when a long one arrives from Chrome on Android:
 * the ordinary positions this phone has saved, and how many other people's phones have just begun to write long ones.
 *
 * 🔴 THE SECOND COUNT IS THE BRAKE. The length is Google's to change, and the day it does every phone in the field would be
 * refused at once. Then the visits are saved, the sign stands down for everybody, and the log says so. Unread is "no".
 */
async function isLongForThisPhone(capture: Pick<FakeLocationCapture, "raw" | "senderHrId">, reading: FakeLocationReading, now: Date): Promise<boolean> {
  const install = parseDeviceInstallId(capture.raw.deviceInstallId);
  if (!install || !isLongAndroidPoint(reading, await requestUserAgent())) return false;
  try {
    const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_long_point_facts", { p_install: install, p_hr_id: capture.senderHrId.toUpperCase(), p_at: now.toISOString() });
    const facts = ((data ?? []) as Row[])[0];
    const ordinary = numberOrNull(facts?.ordinary_saves);
    const others = numberOrNull(facts?.other_people);
    if (error || ordinary === null || others === null) throw new Error(error?.message ?? "no answer");
    if (ordinary < LONG_POINT_ORDINARY_SAVES) return false;
    if (others < LONG_POINT_OTHER_PEOPLE) return true;
    logError("Phoenix CRM long positions come from many phones at once; the sign stands down", {
      error: new Error(`${others} other people in three days`),
      labels: { event: "phoenix_crm_long_point_stands_down" },
    });
  } catch (error) {
    logError("Phoenix CRM long position not looked up; judged without it", { error, labels: { event: "phoenix_crm_long_point_unread" } });
  }
  return false;
}

/** Is this visit already on file? Asked only of a capture about to be refused. Unread is "no": the save answers next. */
async function alreadySaved(visitId: string): Promise<boolean> {
  try {
    const { data } = await getSupabaseAdmin().from("phoenix_crm_visits").select("id").eq("id", visitId).is("imported_from_ireports360_at", null).maybeSingle();
    return data !== null;
  } catch {
    return false;
  }
}

/**
 * The signs a whole capture carries: its reading, and on a place the photo's own beside it. Started early, beside a
 * save's other reads, so an honest visit waits for nothing extra.
 *
 * 🔴 A PRESS SENT AGAIN IS NOT A SECOND VISIT. A phone that lost the reply sends the same visit once more, and by then
 * its own saved row is in the history: judged against it, an honest press became the habit it is measured by.
 */
export async function readFakeLocationSigns(
  capture: Pick<FakeLocationCapture, "raw" | "fix" | "senderHrId" | "photoReading" | "visitId" | "isTest">,
  now: Date = new Date(),
): Promise<FakeLocationSign[]> {
  if (capture.isTest) return [];
  const today = cairoBusinessDay(now);
  const photo = capture.photoReading;
  const reading = readingOf(capture);
  const found = await Promise.all([
    isLongForThisPhone(capture, reading, now).then((longForThisPhone) => fakeLocationSignsOf(capture.senderHrId, { ...reading, longForThisPhone }, today)),
    photo ? fakeLocationSignsOf(capture.senderHrId, { ...photo, deviceMocked: null, readerReplaced: null, marks: null }, today) : Promise.resolve([]),
  ]);
  const signs = FAKE_LOCATION_SIGNS.filter((sign) => found.some((each) => each.includes(sign)));
  return signs.length > 0 && capture.visitId && (await alreadySaved(capture.visitId)) ? [] : signs;
}

/**
 * Refuse this capture when its position is one no phone can measure. Asked before anything is written, so a refused
 * visit leaves no visit and no claimed recording: only the refusal, filed with its number, and the notices, sent after
 * the reply has gone. `read` is the answer of `readFakeLocationSigns` when the caller already asked.
 */
export async function refuseFakeLocation(capture: FakeLocationCapture, read?: FakeLocationSign[], now: Date = new Date()): Promise<void> {
  const today = cairoBusinessDay(now);
  const reading = readingOf(capture);
  const signs = read ?? (await readFakeLocationSigns(capture, now));
  if (signs.length === 0) return;
  const [userAgent, networkAddress, attempt, audience] = await Promise.all([
    requestUserAgent(),
    requestAddress(),
    readFakeLocationAttempt(
      capture.senderHrId,
      { lat: reading.lat, lon: reading.lon, deviceCapturedAt: capture.deviceCapturedAt ?? null },
      new Date(now.getTime() - (capture.queuedSeconds ?? 0) * 1000),
    ),
    loadFakeLocationAudience(capture.org, capture.seat, capture.senderHrId),
  ]);
  let refusalId = attempt.refusalId;
  // The same press sent again by a phone that lost the reply is answered as before: filed once, told once.
  if (!attempt.repeat) {
    const told = managersToldAt(attempt.number, audience);
    refusalId = await recordFakeLocationRefusal({
      subjectKind: capture.subjectKind,
      signs,
      seatId: capture.seat.seatId,
      senderHrId: capture.senderHrId,
      customerId: capture.customerId,
      lat: reading.lat,
      lon: reading.lon,
      accuracyMeters: reading.accuracyMeters,
      photoPath: capture.photoPath ?? null,
      deviceCapturedAt: capture.deviceCapturedAt ?? null,
      deviceMocked: reading.deviceMocked,
      readingMarks: reading.marks ?? null,
      userAgent,
      networkAddress,
      attempt: attempt.number,
      toldHrIds: told,
      now,
    });
    const filedAs = refusalId;
    await afterResponse("phoenix-crm fake location: tell the people above", () =>
      tellThePeopleAbove({ capture, reading, signs, userAgent, networkAddress, today, now, attempt: attempt.number, told, refusalId: filedAs }),
    );
    // Filing it put this customer's requests in approval on hold (fake_location_request_holds): the administrator is told.
    await afterResponse("phoenix-crm fake location: requests now on hold", tellAdministratorOfHolds);
  }
  const text = fakeLocationRefusalText({ subjectKind: capture.subjectKind, signs, attempt: attempt.number, direct: audience.direct !== null, national: audience.national !== null });
  // The id goes out with the refusal, so the page's own picture of this screen is filed with it (screen-capture.ts).
  throw refusalId ? new RecordedRefusalError(text, refusalId) : validationError(text);
}

/** The last position this phone sent that looked like a phone's own, inside a day: where it really was. */
async function lastOrdinaryReading(senderHrId: string, reading: FakeLocationReading, now: Date): Promise<FakeLocationFacts["lastOrdinary"]> {
  const since = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
  const supabase = getSupabaseAdmin();
  const [visits, tries] = await Promise.all([
    supabase
      .from("phoenix_crm_visits")
      .select("lat, lon, accuracy_meters, captured_at")
      .in("entered_by_hr_id", [...new Set([senderHrId, senderHrId.toUpperCase()])])
      .eq("is_test", false)
      .is("imported_from_ireports360_at", null)
      .is("linked_from_visit_id", null)
      .gte("captured_at", since)
      .gt("accuracy_meters", 1)
      .not("lat", "is", null)
      .order("captured_at", { ascending: false })
      .limit(1),
    // A visit refused for being far is the phone telling the truth: on 5 December one was refused at 33 km, and
    // twenty-seven seconds later the same phone was "at the door".
    supabase
      .from("phoenix_crm_refused_readings")
      .select("lat, lon, accuracy_meters, refused_at")
      .eq("rep_hr_id", senderHrId.toUpperCase())
      .eq("reason", "far_from_place")
      .eq("is_test", false)
      .gte("refused_at", since)
      .gt("accuracy_meters", 1)
      .not("lat", "is", null)
      .order("refused_at", { ascending: false })
      .limit(1),
  ]);
  const found = [
    ...((visits.data ?? []) as Row[]).map((row) => ({ row, at: String(row.captured_at) })),
    ...((tries.data ?? []) as Row[]).map((row) => ({ row, at: String(row.refused_at) })),
  ].sort((left, right) => Date.parse(right.at) - Date.parse(left.at))[0];
  if (!found) return null;
  const lat = numberOrNull(found.row.lat);
  const lon = numberOrNull(found.row.lon);
  if (lat === null || lon === null) return null;
  return { at: cairoDateTime12h(found.at), minutesBefore: Math.round((now.getTime() - Date.parse(found.at)) / 60_000), metresAway: Math.round(distanceMeters({ lat, lon }, reading)), lat, lon };
}

/** One refusal on its way to the people told: what was sent, which try it was, and which managers read it. */
type Refusal = {
  capture: FakeLocationCapture;
  reading: FakeLocationReading;
  signs: readonly FakeLocationSign[];
  userAgent: string | null;
  networkAddress: string | null;
  today: string;
  now: Date;
  attempt: number | null;
  told: readonly string[];
  /** The row it was filed as, or null when the insert failed: the notices still go. */
  refusalId: string | null;
};

/** Everything the notice states, each piece left out rather than guessed when it cannot be read. */
async function gatherFacts({ capture, reading, signs, userAgent, networkAddress, now, attempt, told }: Refusal): Promise<FakeLocationFacts> {
  const supabase = getSupabaseAdmin();
  const manager = territoryReviewer(capture.org, capture.seat.seatId)?.hrId ?? null;
  const companions = (capture.visit?.companionHrIds ?? []).filter((hrId): hrId is string => Boolean(hrId));
  const [names, customer, places, lastOrdinary, fromHome] = await Promise.all([
    loadPeopleNames([capture.senderHrId, ...(manager ? [manager] : []), ...companions, ...told]),
    capture.customerId ? supabase.from("phoenix_crm_customers").select("name, list_type").eq("id", capture.customerId).maybeSingle() : Promise.resolve({ data: null }),
    capture.customerId
      ? supabase.from("phoenix_crm_places").select("lat, lon").eq("customer_id", capture.customerId).eq("status", "active").eq("is_test", false)
      : Promise.resolve({ data: [] }),
    lastOrdinaryReading(capture.senderHrId, reading, now).catch(() => null),
    // A try kept without signal arrives from wherever the phone is later, so its address says nothing about the press.
    networkAddress && (capture.queuedSeconds ?? 0) <= 120 ? isOwnHomeLine(capture.senderHrId, networkAddress) : false,
  ]);
  const row = (customer.data ?? null) as Row | null;
  const metres = ((places.data ?? []) as Row[])
    .map((place) => ({ lat: numberOrNull(place.lat), lon: numberOrNull(place.lon) }))
    .filter((place): place is { lat: number; lon: number } => place.lat !== null && place.lon !== null)
    .map((place) => distanceMeters(place, reading));
  return {
    subjectKind: capture.subjectKind,
    person: nameOf(names, capture.senderHrId, "Someone"),
    territory: territoryName(capture.seat),
    manager: manager && personKey(manager) !== personKey(capture.senderHrId) ? nameOf(names, manager) || null : null,
    customer: typeof row?.name === "string" ? row.name : (capture.customerName ?? null),
    customerList: typeof row?.list_type === "string" ? row.list_type : null,
    visitKind: capture.visit?.kind ?? null,
    companions: companions.map((hrId) => nameOf(names, hrId)).filter((name) => name !== ""),
    products: [...(capture.visit?.products ?? [])],
    comment: capture.visit?.comment ?? null,
    at: cairoDateTime12h(now.toISOString()),
    lat: reading.lat,
    lon: reading.lon,
    accuracyMeters: reading.accuracyMeters,
    marks: reading.marks ?? null,
    metresFromPlace: metres.length > 0 ? Math.round(Math.min(...metres)) : null,
    phone: phoneInWords(userAgent),
    fromHome,
    lastOrdinary,
    attempt: attempt === null ? null : attemptInWords(attempt),
    app: fakeAppName(signs),
    toldManagers: told.map((hrId) => nameOf(names, hrId)).filter((name) => name !== ""),
    reasons: signs.map((sign) => FAKE_LOCATION_SIGN_TEXT[sign]),
  };
}

/** Keep every detail with the refusal, so the Suspicious report shows what the notice said and never re-reads it. */
async function keepDetails(refusalId: string, rows: ReadonlyArray<{ label: string; value: string }>): Promise<void> {
  const { error } = await getSupabaseAdmin().from("phoenix_crm_refused_readings").update({ fake_details: rows }).eq("id", refusalId);
  if (error) logError("Phoenix CRM fake-location details not kept", { error, labels: { event: "phoenix_crm_fake_location_details_unwritten" } });
}

/**
 * The notices. HR (the Super Admin) reads every one, in-app, by email, on Telegram and on the phone: the module's one
 * emailed notice, on his own word (phoenix-crm-channel-guard.ts). A manager's copy is in-app, Telegram and the phone,
 * never an email. 🔴 HR IS TOLD EVERY TRY, AT ONCE, HOWEVER MANY (owner, 26 Dec 2026: "at once a visit is tried to be
 * logged by those apps immediately I receive a telegram"). A manager is told each of the first three and then one a
 * customer a day; every try is on the Suspicious report. Never throws.
 */
async function tellThePeopleAbove(refusal: Refusal): Promise<void> {
  const { capture, attempt, told, today, refusalId } = refusal;
  try {
    const [admins, facts] = await Promise.all([resolveHrIdsForRole("Super Admin", "Phoenix CRM — a fake location was refused"), gatherFacts(refusal)]);
    // Kept whole with the refusal; a manager's own copy leaves out who was said to be with him (HR_ONLY_DETAILS).
    const forHr = fakeLocationNotice(facts, "hr");
    const forManagers = fakeLocationNotice(facts, "manager");
    if (refusalId) await keepDetails(refusalId, forHr.rows);
    // A customer with no row yet is told apart by the name typed for him, else by the moment of the capture. A start of
    // work has no customer, and is one a day.
    const about = `${capture.subjectKind}:${capture.customerId ?? capture.customerName?.trim() ?? (capture.subjectKind === "day_start" ? null : capture.deviceCapturedAt) ?? "new"}`;
    // The moment of the tap is in it: two different presses can carry one number, when they land together or the first was not filed.
    const thisPress = `${attempt === null ? "uncounted" : `attempt-${attempt}`}:${capture.deviceCapturedAt ?? refusalId ?? about}`;
    const forAManager = attempt !== null && attempt <= NATIONAL_MANAGER_ATTEMPT ? thisPress : `${about}:${today}`;
    const send = async (eventType: "fake_location_refused" | "suspicious_visit", path: string, recipients: string[]) => {
      if (recipients.length === 0) return;
      const notice = eventType === "fake_location_refused" ? forHr : forManagers;
      await createSystemNotificationForRecipients(
        {
          actionUrl: path,
          category: PHOENIX_CRM_NOTIFICATION_CATEGORY,
          channels: phoenixCrmChannels(eventType),
          // Its own template, because the general one draws no details table and would drop every row in silence.
          ...(eventType === "fake_location_refused" ? { email: { ctaLabel: "Open Suspicious", metrics: notice.rows, summary: notice.summary, templateKey: "fake_location_refused" as const } } : {}),
          eventType,
          message: notice.message,
          // 🔴 NO `subjectHrId`: a notice that names whom it is about lets the email path look up that person's manager
          // to copy (enrichRecipientsWithManagerCc). The person is in the words, for the readers this try goes to.
          metadata: { aboutHrId: personKey(capture.senderHrId), idempotencyKey: `phoenix_crm:${eventType}:${personKey(capture.senderHrId)}:${eventType === "fake_location_refused" ? thisPress : forAManager}`, seatId: capture.seat.seatId },
          module: PHOENIX_CRM_NOTIFICATION_MODULE,
          priority: "high",
          recordId: capture.customerId,
          telegram: { ctaLabel: "Open Suspicious", ctaUrl: path },
          title: notice.title,
        },
        recipients,
      );
    };
    const hr = admins.hrIds.filter((hrId) => !hrId.startsWith("TEST-"));
    await send("fake_location_refused", SUSPICIOUS_VISITS_PATHS.admin, hr);
    await send("suspicious_visit", SUSPICIOUS_VISITS_PATHS.portal, told.filter((hrId) => !hr.includes(hrId)));
  } catch (error) {
    logError("Phoenix CRM fake-location alert failed", { error, labels: { event: "phoenix_crm_fake_location_notify_failed" } });
  }
}
