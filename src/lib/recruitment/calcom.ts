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
import { logError, logWarning } from "@/lib/observability/log";
import type { InterviewCalendarCaller } from "@/lib/recruitment/interview-calendar";
import { cairoDateKey, cairoMinutesOfDay, isBookableWindow, isDateKey } from "@/lib/recruitment/interview-calendar-week";
import { recruitmentDb, textOrNull } from "@/lib/recruitment/db";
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
  if (!isBookableWindow(startMinutes, booking.durationMinutes)) return { kind: "ignored", why: "outside_day" };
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
