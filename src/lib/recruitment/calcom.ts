// Cal.com self-booking for interview requests (owner, 14 Dec 2026: "Cal.com", answered "Candidates pick a
// time"). HR copies a Cal.com link for one CV on a request and sends it to the candidate themselves (WhatsApp
// or their own email — Phoenix sends nothing). The candidate picks a slot on HR's Cal.com page; Cal.com tells
// Phoenix through a signed webhook, and that CV is booked on the calendar exactly as if HR had pressed
// "Book time" at that slot (scheduleInterviewRequestItem — same interviewer, same requester link, same notices).
//
// ── Two settings, both the owner's to make ──
//   CALCOM_BOOKING_URL     the public page of the interview event type, e.g. https://cal.com/sato-hr/interview
//   CALCOM_WEBHOOK_SECRET  the secret typed into that event's webhook (Settings → Developer → Webhooks)
// Without the first there is no link to copy; without the second the webhook refuses every call (503).
//
// ── Which CV a booking belongs to ──
// The link carries `metadata[phoenix]=<token>`, an HMAC over {request id, CV id, expiry} signed with
// PHOENIX_AUTH_SECRET and domain-separated ("calcom-item.v1") so no other Phoenix token can be replayed as one.
// Cal.com stores it on the booking and echoes it in the webhook. The token only names the CV; whether it can
// still be booked is read from the request every time (cancelled, already booked → nothing happens).

import { createHmac, timingSafeEqual } from "node:crypto";

import { systemAccessContext } from "@/lib/auth/permissions";
import { previousAuthSecret } from "@/lib/auth/previous-secret";
import { afterResponse } from "@/lib/http/after-response";
import { logError, logWarning } from "@/lib/observability/log";
import { getInterviewBooking, updateInterviewBooking, type InterviewCalendarCaller } from "@/lib/recruitment/interview-calendar";
import { cairoDateKey, cairoMinutesOfDay, isBookableWindow, isDateKey } from "@/lib/recruitment/interview-calendar-week";
import { recruitmentDb, textOrNull } from "@/lib/recruitment/db";
import { notifyInterviewCandidateChange } from "@/lib/recruitment/interview-request-notifications";
import { scheduleInterviewRequestItem } from "@/lib/recruitment/interview-requests";

const TOKEN_DOMAIN = "calcom-item.v1";
/** A link stops working this long after HR copied it. */
export const CALCOM_LINK_DAYS = 30;
const DAY_SECONDS = 24 * 60 * 60;
/** The metadata key the link sets and the webhook reads back. */
export const CALCOM_METADATA_KEY = "phoenix";

type ItemTokenPayload = { v: 1; r: string; i: string; exp: number };

export function calcomBookingUrl(): string | null {
  const raw = process.env.CALCOM_BOOKING_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Both settings present — the copy button shows only then. */
export function isCalcomConfigured(): boolean {
  return Boolean(calcomBookingUrl() && process.env.CALCOM_WEBHOOK_SECRET?.trim());
}

function signingSecret(): string {
  const secret = process.env.PHOENIX_AUTH_SECRET?.trim();
  if (!secret) throw new Error("PHOENIX_AUTH_SECRET is required to issue a Cal.com booking link.");
  return secret;
}

function sign(encoded: string, secret: string): string {
  return createHmac("sha256", secret).update(`${TOKEN_DOMAIN}\n${encoded}`).digest("base64url");
}

function equalText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function issueCalcomItemToken(input: { requestId: string; itemId: string; nowSeconds?: number }): string {
  const requestId = String(input.requestId ?? "").trim();
  const itemId = String(input.itemId ?? "").trim();
  if (!requestId || !itemId) throw new Error("A Cal.com booking link needs a request and a CV.");
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload: ItemTokenPayload = { exp: now + CALCOM_LINK_DAYS * DAY_SECONDS, i: itemId, r: requestId, v: 1 };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${sign(encoded, signingSecret())}`;
}

/** The request and CV a token names, or null for anything forged, altered, expired or malformed. */
export function readCalcomItemToken(token: unknown, nowSeconds: number = Math.floor(Date.now() / 1000)): { requestId: string; itemId: string } | null {
  const raw = typeof token === "string" ? token.trim() : "";
  if (!raw || raw.length > 600) return null;
  const [encoded, signature, extra] = raw.split(".");
  if (!encoded || !signature || extra !== undefined) return null;
  const secrets = [process.env.PHOENIX_AUTH_SECRET?.trim(), previousAuthSecret()].filter((value): value is string => Boolean(value));
  if (!secrets.some((secret) => equalText(signature, sign(encoded, secret)))) return null;
  let payload: Partial<ItemTokenPayload>;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<ItemTokenPayload>;
  } catch {
    return null;
  }
  if (payload.v !== 1 || typeof payload.r !== "string" || typeof payload.i !== "string" || typeof payload.exp !== "number") return null;
  if (payload.exp <= nowSeconds) return null;
  return { itemId: payload.i, requestId: payload.r };
}

/**
 * The link HR copies for one CV: Cal.com's own page with the candidate's name and email filled in, opened on
 * the requested day, and the token in the booking's metadata.
 */
export function buildCalcomBookingLink(input: {
  baseUrl: string;
  token: string;
  name: string | null;
  email: string | null;
  requestedDay: string | null;
}): string {
  const url = new URL(input.baseUrl);
  if (input.name?.trim()) url.searchParams.set("name", input.name.trim());
  if (input.email?.trim()) url.searchParams.set("email", input.email.trim());
  if (input.requestedDay && isDateKey(input.requestedDay)) {
    url.searchParams.set("date", input.requestedDay);
    url.searchParams.set("month", input.requestedDay.slice(0, 7));
  }
  url.searchParams.set(`metadata[${CALCOM_METADATA_KEY}]`, input.token);
  return url.toString();
}

/** Reads what the link needs from the request and its CV. Throws the words HR sees. */
export async function calcomLinkForRequestItem(requestId: string, itemId: string): Promise<string> {
  const base = calcomBookingUrl();
  if (!base) throw new Error("Cal.com is not connected yet — CALCOM_BOOKING_URL is not set.");
  const db = recruitmentDb();
  const { data: request, error: requestErr } = await db
    .from("ats_interview_requests")
    .select("id,status,requested_day")
    .eq("id", requestId)
    .maybeSingle();
  if (requestErr) throw requestErr;
  if (!request) throw new Error("That request no longer exists.");
  if ((request as { status: string }).status === "cancelled") throw new Error("That request was cancelled.");
  const { data: item, error: itemErr } = await db
    .from("ats_interview_request_items")
    .select("id,candidate_id,external_name,external_email,booking_id")
    .eq("id", itemId)
    .eq("request_id", requestId)
    .maybeSingle();
  if (itemErr) throw itemErr;
  if (!item) throw new Error("That CV is no longer on the request.");
  const row = item as { candidate_id: string | null; external_name: string | null; external_email: string | null; booking_id: string | null };
  if (row.booking_id) throw new Error("That CV already has a time — it is booked.");

  let name = textOrNull(row.external_name);
  let email = textOrNull(row.external_email);
  if (row.candidate_id) {
    const { data: candidate, error: candidateErr } = await db.from("ats_candidates").select("full_name,email").eq("id", row.candidate_id).maybeSingle();
    if (candidateErr) throw candidateErr;
    const person = (candidate ?? {}) as Record<string, unknown>;
    name = textOrNull(person.full_name) ?? name;
    email = textOrNull(person.email) ?? email;
  }
  return buildCalcomBookingLink({
    baseUrl: base,
    email,
    name,
    requestedDay: String((request as { requested_day: string | null }).requested_day ?? "").slice(0, 10) || null,
    token: issueCalcomItemToken({ itemId, requestId }),
  });
}

// ── The webhook ──────────────────────────────────────────────────────────────────────────────────

/** Cal.com signs the raw body: hex HMAC-SHA256 with the webhook's secret, in X-Cal-Signature-256. */
export function verifyCalcomSignature(rawBody: string, header: string | null, secret: string): boolean {
  const received = String(header ?? "").trim().toLowerCase().replace(/^sha256=/, "");
  if (!/^[0-9a-f]{64}$/.test(received)) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return equalText(received, expected);
}

export type CalcomBooking = {
  token: string | null;
  uid: string | null;
  startsAt: Date;
  durationMinutes: number;
  location: string | null;
};

/** BOOKING_CREATED's booking, or null for any other event (PING, cancellations, reschedules…). */
export function parseCalcomBookingCreated(body: unknown): CalcomBooking | null {
  const event = (body ?? {}) as { triggerEvent?: unknown; payload?: Record<string, unknown> };
  if (event.triggerEvent !== "BOOKING_CREATED" || !event.payload) return null;
  const payload = event.payload;
  const startsAt = new Date(String(payload.startTime ?? ""));
  const endsAt = new Date(String(payload.endTime ?? ""));
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return null;
  const metadata = (payload.metadata ?? {}) as Record<string, unknown>;
  const minutes = Math.round((endsAt.getTime() - startsAt.getTime()) / 60000);
  return {
    // Phoenix's calendar books in 15-minute steps; a 20-minute event lands as 30, never shorter than asked.
    durationMinutes: Math.max(15, Math.ceil(minutes / 15) * 15),
    location: textOrNull(payload.location),
    startsAt,
    token: textOrNull(metadata[CALCOM_METADATA_KEY]),
    uid: textOrNull(payload.uid),
  };
}

/** Zoom when the Cal.com event meets on Zoom; otherwise the interview is in the office. */
export function platformFromCalcomLocation(location: string | null): "zoom" | "in_office" {
  return /zoom/i.test(location ?? "") ? "zoom" : "in_office";
}

export type CalcomOutcome =
  | { kind: "booked"; bookingId: string }
  | { kind: "moved"; bookingId: string }
  | { kind: "flagged"; why: string }
  | { kind: "ignored"; why: "not_a_booking" | "no_phoenix_link" | "bad_link" | "outside_day" }
  | { kind: "refused"; why: string };

/** The calendar's own authority, acting for the candidate: a booking made from a link HR handed out. */
function candidateSelfBookingCaller(): InterviewCalendarCaller {
  return { access: systemAccessContext, link: null, own: "owner" };
}

export async function recordCalcomBooking(booking: CalcomBooking | null): Promise<CalcomOutcome> {
  if (!booking) return { kind: "ignored", why: "not_a_booking" };
  // A booking made straight on the Cal.com page, not through a Phoenix link, is not ours to place.
  if (!booking.token) return { kind: "ignored", why: "no_phoenix_link" };
  const target = readCalcomItemToken(booking.token);
  if (!target) {
    logWarning("Cal.com booking carried a Phoenix link that is forged, altered or expired", {
      labels: { event: "calcom_bad_link", uid: booking.uid ?? "" },
    });
    return { kind: "ignored", why: "bad_link" };
  }
  const dateKey = cairoDateKey(booking.startsAt);
  const startMinutes = cairoMinutesOfDay(booking.startsAt);
  if (!isBookableWindow(startMinutes, booking.durationMinutes)) {
    // The candidate holds Cal.com's confirmation for a time the calendar cannot hold (it would run past
    // midnight). Nothing is placed, and HR reads why on the same error feed as every other refusal.
    logError("Cal.com booking runs outside the interview calendar's day, so nothing was placed", {
      error: new Error(`The candidate picked ${dateKey}, ${startMinutes} minutes after midnight, for ${booking.durationMinutes} minutes.`),
      labels: { event: "calcom_booking_refused", item: target.itemId, uid: booking.uid ?? "" },
    });
    return { kind: "ignored", why: "outside_day" };
  }
  try {
    const { booking: created } = await scheduleInterviewRequestItem(candidateSelfBookingCaller(), {
      dateKey,
      durationMinutes: booking.durationMinutes,
      itemId: target.itemId,
      jobTitle: undefined,
      notes: `The candidate picked this time on Cal.com${booking.uid ? ` (booking ${booking.uid})` : ""}.`,
      platform: platformFromCalcomLocation(booking.location),
      requestId: target.requestId,
      sessionId: undefined,
      startMinutes,
    });
    return { bookingId: created.id, kind: "booked" };
  } catch (error) {
    // Already booked, request cancelled, the interviewer busy at that time: the reason is logged for HR to see
    // on the Integrations page's error feed, and Cal.com is answered 200 so it does not retry for ever.
    const why = error instanceof Error ? error.message : String(error);
    logError("Cal.com booking could not be placed on the interview calendar", {
      error,
      labels: { event: "calcom_booking_refused", item: target.itemId, uid: booking.uid ?? "" },
    });
    return { kind: "refused", why };
  }
}

// ── A time the candidate moved or cancelled on Cal.com ────────────────────────────────────────────
// Cal.com's confirmation email offers Reschedule and Cancel. Until 23 Dec 2026 both were acknowledged
// and dropped, so Phoenix kept the old time and the interviewer was reminded for a slot nobody would
// attend. A reschedule now MOVES the interview that booking placed; a cancellation never removes it —
// HR reads it on the error feed and decides whether to cancel or agree another time. Either way whoever
// conducts the interview is told, in-app and on Telegram (owner, 23 Dec 2026: "Tell the interviewer").
//
// Field names are Cal.com's own (its BookingPayloadBuilder, webhook version 2021-10-20): `uid`,
// `startTime`, `endTime` on every booking event; `rescheduleUid` (the ORIGINAL booking) on
// BOOKING_RESCHEDULED. The interview is found by the Cal.com uid its note has carried since the pick
// ("(booking <uid>)"), then by the Phoenix link when Cal.com echoes it.

export type CalcomBookingChange = {
  kind: "rescheduled" | "cancelled";
  /** The Cal.com booking the change is about: the original one for a reschedule, the cancelled one otherwise. */
  previousUid: string | null;
  /** The Cal.com booking as it stands now — a reschedule makes a new one. */
  uid: string | null;
  token: string | null;
  /** A reschedule's new time; null for a cancellation or an unreadable time. */
  startsAt: Date | null;
  durationMinutes: number | null;
};

/** BOOKING_RESCHEDULED's or BOOKING_CANCELLED's change, or null for any other event. */
export function parseCalcomBookingChange(body: unknown): CalcomBookingChange | null {
  const event = (body ?? {}) as { triggerEvent?: unknown; payload?: Record<string, unknown> };
  const rescheduled = event.triggerEvent === "BOOKING_RESCHEDULED";
  if ((!rescheduled && event.triggerEvent !== "BOOKING_CANCELLED") || !event.payload) return null;
  const payload = event.payload;
  const metadata = (payload.metadata ?? {}) as Record<string, unknown>;
  const token = textOrNull(metadata[CALCOM_METADATA_KEY]);
  const uid = textOrNull(payload.uid);
  if (!rescheduled) return { durationMinutes: null, kind: "cancelled", previousUid: uid, startsAt: null, token, uid };
  const startsAt = new Date(String(payload.startTime ?? ""));
  const endsAt = new Date(String(payload.endTime ?? ""));
  const readable = !Number.isNaN(startsAt.getTime()) && !Number.isNaN(endsAt.getTime());
  const minutes = readable ? Math.round((endsAt.getTime() - startsAt.getTime()) / 60000) : 0;
  return {
    // The calendar's 15-minute steps, never shorter than asked — as for a first pick.
    durationMinutes: readable ? Math.max(15, Math.ceil(minutes / 15) * 15) : null,
    kind: "rescheduled",
    previousUid: textOrNull(payload.rescheduleUid),
    startsAt: readable ? startsAt : null,
    token,
    uid,
  };
}

/** The note after a move: it names the Cal.com booking as it stands now, so a later change still finds the interview. */
export function calcomNoteAfterMove(notes: string | null, previousUid: string | null, uid: string | null): string | null {
  if (!uid) return notes;
  const current = notes ?? "";
  const previousMarker = previousUid ? `(booking ${previousUid})` : null;
  if (previousMarker && current.includes(previousMarker)) return current.replace(previousMarker, `(booking ${uid})`);
  return `${current} The candidate moved this time on Cal.com (booking ${uid}).`.trim();
}

/** The interview a Cal.com booking placed, or null when it is not one of Phoenix's. A failed read throws (the route answers 503). */
async function findInterviewForCalcomChange(change: CalcomBookingChange): Promise<{ id: string; notes: string | null; startsAt: string } | null> {
  const db = recruitmentDb();
  // 1. By the Cal.com booking's own uid. Letters, digits and hyphens only, so nothing in it is a LIKE wildcard.
  const uid = change.previousUid;
  if (uid && /^[A-Za-z0-9-]{6,80}$/.test(uid)) {
    const { data, error } = await db.from("ats_interview_bookings").select("id,notes,starts_at").like("notes", `%(booking ${uid})%`).limit(2);
    if (error) throw error;
    const rows = (data ?? []) as Array<{ id: string; notes: string | null; starts_at: string }>;
    if (rows.length === 1) return { id: String(rows[0].id), notes: rows[0].notes, startsAt: rows[0].starts_at };
  }
  // 2. By the Phoenix link, when Cal.com echoes the booking's metadata on the change.
  const target = change.token ? readCalcomItemToken(change.token) : null;
  if (!target) return null;
  const { data: item, error: itemErr } = await db
    .from("ats_interview_request_items")
    .select("booking_id")
    .eq("id", target.itemId)
    .eq("request_id", target.requestId)
    .maybeSingle();
  if (itemErr) throw itemErr;
  const bookingId = textOrNull((item as { booking_id?: unknown } | null)?.booking_id);
  if (!bookingId) return null;
  const { data: booking, error: bookingErr } = await db.from("ats_interview_bookings").select("id,notes,starts_at").eq("id", bookingId).maybeSingle();
  if (bookingErr) throw bookingErr;
  const row = booking as { id: string; notes: string | null; starts_at: string } | null;
  return row ? { id: String(row.id), notes: row.notes, startsAt: row.starts_at } : null;
}

export async function recordCalcomBookingChange(change: CalcomBookingChange | null): Promise<CalcomOutcome> {
  if (!change) return { kind: "ignored", why: "not_a_booking" };
  const interview = await findInterviewForCalcomChange(change);
  if (!interview) {
    // A booking made straight on the Cal.com page, or an interview whose note no longer names it.
    logWarning("Cal.com change could not be matched to an interview on the Phoenix calendar", {
      labels: { event: "calcom_change_unmatched", kind: change.kind, uid: change.previousUid ?? "" },
    });
    return { kind: "ignored", why: "no_phoenix_link" };
  }
  const labels = { booking: interview.id, uid: change.uid ?? change.previousUid ?? "" };
  if (change.kind === "cancelled") {
    logError("A candidate cancelled their interview time on Cal.com; the interview is still on the Phoenix calendar", {
      error: new Error("Cal.com reported the booking cancelled. Cancel the interview on the interview calendar, or agree another time with the candidate."),
      labels: { ...labels, event: "calcom_booking_cancelled" },
    });
    await afterResponse("interview_candidate_change:cancelled", async () =>
      notifyInterviewCandidateChange(await getInterviewBooking(candidateSelfBookingCaller(), interview.id), { calcomUid: change.uid, kind: "cancelled" }),
    );
    return { kind: "flagged", why: "The candidate cancelled on Cal.com; the interview was left on the calendar for HR to decide." };
  }
  if (!change.startsAt || change.durationMinutes === null) {
    logError("Cal.com reschedule carried no readable time, so the interview kept its old time", {
      error: new Error("BOOKING_RESCHEDULED without a readable startTime and endTime."),
      labels: { ...labels, event: "calcom_booking_refused" },
    });
    return { kind: "refused", why: "The new time could not be read." };
  }
  const dateKey = cairoDateKey(change.startsAt);
  const startMinutes = cairoMinutesOfDay(change.startsAt);
  try {
    if (!isBookableWindow(startMinutes, change.durationMinutes)) throw new Error("The new time runs outside the interview calendar's day.");
    const moved = await updateInterviewBooking(candidateSelfBookingCaller(), interview.id, {
      dateKey,
      durationMinutes: change.durationMinutes,
      notes: calcomNoteAfterMove(interview.notes, change.previousUid, change.uid),
      startMinutes,
    });
    await afterResponse("interview_candidate_change:moved", () =>
      notifyInterviewCandidateChange(moved, { calcomUid: change.uid, kind: "moved", previousStartsAt: interview.startsAt }),
    );
    return { bookingId: interview.id, kind: "moved" };
  } catch (error) {
    // The interview keeps its old time, which the candidate no longer holds: HR must see it.
    const why = error instanceof Error ? error.message : String(error);
    logError("Cal.com reschedule could not be applied; the interview kept its old time on the Phoenix calendar", {
      error,
      labels: { ...labels, event: "calcom_booking_refused" },
    });
    return { kind: "refused", why };
  }
}
