import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  buildCalcomBookingLink,
  calcomNoteAfterMove,
  isCalcomConfigured,
  issueCalcomItemToken,
  parseCalcomBookingChange,
  parseCalcomBookingCreated,
  platformFromCalcomLocation,
  readCalcomItemToken,
  recordCalcomBooking,
  recordCalcomBookingChange,
  verifyCalcomSignature,
} from "../src/lib/recruitment/calcom.ts";
import { withPostgrestStandIn, writesTo } from "./support/postgrest-stand-in.ts";

/**
 * Cal.com self-booking (owner, 14 Dec 2026: "Candidates pick a time"). HR copies a link for one CV on an
 * interview request; the candidate's pick comes back through a signed webhook and books that CV. These pin
 * the parts that need no database: the link token, the webhook signature, the payload reading, and every
 * path that must place NOTHING on the calendar.
 */
export async function runCalcomSelfBookingTests() {
  const saved = {
    auth: process.env.PHOENIX_AUTH_SECRET,
    url: process.env.CALCOM_BOOKING_URL,
    webhook: process.env.CALCOM_WEBHOOK_SECRET,
  };
  const restore = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  try {
    process.env.PHOENIX_AUTH_SECRET = "test-auth-secret-for-calcom-tokens-0123456789";

    // --- the token names one CV, and nothing else reads as one ------------------------------------
    const now = 1_800_000_000;
    const token = issueCalcomItemToken({ itemId: "item-1", nowSeconds: now, requestId: "req-1" });
    assert.deepEqual(readCalcomItemToken(token, now + 60), { itemId: "item-1", requestId: "req-1" });
    assert.equal(readCalcomItemToken(token, now + 31 * 24 * 60 * 60), null, "a link older than 30 days books nothing");
    const [encoded, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ exp: now + 999, i: "someone-else", r: "req-1", v: 1 })).toString("base64url");
    assert.equal(readCalcomItemToken(`${forged}.${signature}`, now), null, "an altered CV id fails the signature");
    assert.equal(readCalcomItemToken(`${encoded}.${signature}x`, now), null, "an altered signature is refused");
    assert.equal(readCalcomItemToken(`${encoded}.${signature}.extra`, now), null, "an extra part is refused");
    assert.equal(readCalcomItemToken("", now), null);
    assert.equal(readCalcomItemToken(42, now), null);
    const offerShaped = createHmac("sha256", process.env.PHOENIX_AUTH_SECRET).update(`offer-accept.v1\n${encoded}`).digest("base64url");
    assert.equal(readCalcomItemToken(`${encoded}.${offerShaped}`, now), null, "an offer-acceptance signature can never be replayed as a booking link");
    process.env.PHOENIX_AUTH_SECRET = "a-rotated-secret-that-did-not-sign-it-000000";
    assert.equal(readCalcomItemToken(token, now + 60), null, "a token from another secret is refused");
    process.env.PHOENIX_AUTH_SECRET = "test-auth-secret-for-calcom-tokens-0123456789";

    // --- the link: Cal.com's own page, prefilled, opened on the requested day --------------------
    const link = new URL(
      buildCalcomBookingLink({
        baseUrl: "https://cal.com/sato-hr/interview",
        email: "dr.mona@example.com",
        name: "Mona Adel",
        requestedDay: "2026-12-20",
        token,
      }),
    );
    assert.equal(link.origin + link.pathname, "https://cal.com/sato-hr/interview");
    assert.equal(link.searchParams.get("name"), "Mona Adel");
    assert.equal(link.searchParams.get("email"), "dr.mona@example.com");
    assert.equal(link.searchParams.get("date"), "2026-12-20", "it opens on the day the requester asked for");
    assert.equal(link.searchParams.get("month"), "2026-12");
    assert.equal(link.searchParams.get("metadata[phoenix]"), token, "the token rides in the booking's metadata");

    // --- configured only with BOTH settings, and only an https page ------------------------------
    delete process.env.CALCOM_BOOKING_URL;
    process.env.CALCOM_WEBHOOK_SECRET = "whsec";
    assert.equal(isCalcomConfigured(), false, "no page, no button");
    process.env.CALCOM_BOOKING_URL = "http://cal.com/sato-hr/interview";
    assert.equal(isCalcomConfigured(), false, "a plain-http page is never handed to a candidate");
    process.env.CALCOM_BOOKING_URL = "https://cal.com/sato-hr/interview";
    assert.equal(isCalcomConfigured(), true);
    delete process.env.CALCOM_WEBHOOK_SECRET;
    assert.equal(isCalcomConfigured(), false, "no webhook secret, no button — the pick could never come back");

    // --- the webhook signature: hex HMAC-SHA256 of the raw body -----------------------------------
    const body = JSON.stringify({ payload: {}, triggerEvent: "PING" });
    const good = createHmac("sha256", "whsec-test").update(body).digest("hex");
    assert.equal(verifyCalcomSignature(body, good, "whsec-test"), true);
    assert.equal(verifyCalcomSignature(body, good.toUpperCase(), "whsec-test"), true, "the hex is read case-blind");
    assert.equal(verifyCalcomSignature(`${body} `, good, "whsec-test"), false, "one changed byte is refused");
    assert.equal(verifyCalcomSignature(body, good, "another-secret"), false);
    assert.equal(verifyCalcomSignature(body, null, "whsec-test"), false, "no header is refused");
    assert.equal(verifyCalcomSignature(body, "abc", "whsec-test"), false);

    // --- reading BOOKING_CREATED -----------------------------------------------------------------
    assert.equal(parseCalcomBookingCreated({ payload: {}, triggerEvent: "PING" }), null, "Cal.com's test ping is not a booking");
    assert.equal(parseCalcomBookingCreated({ payload: { startTime: "x" }, triggerEvent: "BOOKING_CANCELLED" }), null);
    assert.equal(parseCalcomBookingCreated({ payload: { endTime: "nope", startTime: "nope" }, triggerEvent: "BOOKING_CREATED" }), null);
    const parsed = parseCalcomBookingCreated({
      payload: {
        endTime: "2026-12-20T08:20:00.000Z",
        location: "integrations:zoom",
        metadata: { phoenix: token },
        startTime: "2026-12-20T08:00:00.000Z",
        uid: "cal-uid-1",
      },
      triggerEvent: "BOOKING_CREATED",
    });
    assert.ok(parsed);
    assert.equal(parsed.token, token);
    assert.equal(parsed.uid, "cal-uid-1");
    assert.equal(parsed.durationMinutes, 30, "a 20-minute event lands as 30 — the calendar's 15-minute steps, never shorter");
    assert.equal(parsed.startsAt.toISOString(), "2026-12-20T08:00:00.000Z");
    assert.equal(platformFromCalcomLocation("integrations:zoom"), "zoom");
    assert.equal(platformFromCalcomLocation("Zoom Video"), "zoom");
    assert.equal(platformFromCalcomLocation("Sato Pharma, Cairo"), "in_office");
    assert.equal(platformFromCalcomLocation(null), "in_office");

    // --- a time the candidate moved or cancelled on Cal.com ---------------------------------------
    assert.equal(parseCalcomBookingChange({ payload: {}, triggerEvent: "PING" }), null);
    assert.equal(parseCalcomBookingChange({ payload: { uid: "cal-uid-1" }, triggerEvent: "BOOKING_CREATED" }), null, "a first pick is not a change");
    const moved = parseCalcomBookingChange({
      payload: {
        endTime: "2026-12-24T12:20:00.000Z",
        rescheduleUid: "cal-uid-1",
        startTime: "2026-12-24T12:00:00.000Z",
        uid: "cal-uid-2",
      },
      triggerEvent: "BOOKING_RESCHEDULED",
    });
    assert.ok(moved);
    assert.equal(moved.kind, "rescheduled");
    assert.equal(moved.previousUid, "cal-uid-1", "the interview is found by the booking the candidate first made");
    assert.equal(moved.uid, "cal-uid-2");
    assert.equal(moved.startsAt?.toISOString(), "2026-12-24T12:00:00.000Z");
    assert.equal(moved.durationMinutes, 30, "the same 15-minute steps as a first pick");
    const unreadable = parseCalcomBookingChange({ payload: { rescheduleUid: "cal-uid-1", startTime: "nope" }, triggerEvent: "BOOKING_RESCHEDULED" });
    assert.equal(unreadable?.startsAt, null, "an unreadable time is still a change HR must hear about, never a silent drop");
    const cancelled = parseCalcomBookingChange({ payload: { cancellationReason: "busy", uid: "cal-uid-2" }, triggerEvent: "BOOKING_CANCELLED" });
    assert.deepEqual(cancelled, { durationMinutes: null, kind: "cancelled", previousUid: "cal-uid-2", startsAt: null, token: null, uid: "cal-uid-2" });
    assert.equal(
      calcomNoteAfterMove("The candidate picked this time on Cal.com (booking cal-uid-1).", "cal-uid-1", "cal-uid-2"),
      "The candidate picked this time on Cal.com (booking cal-uid-2).",
      "the note names the booking as it stands now, so a second change still finds the interview",
    );
    assert.equal(calcomNoteAfterMove("HR's own note", "cal-uid-1", "cal-uid-2"), "HR's own note The candidate moved this time on Cal.com (booking cal-uid-2).");
    assert.deepEqual(await recordCalcomBookingChange(null), { kind: "ignored", why: "not_a_booking" });

    // The real functions against the in-memory database: a reschedule that matches no interview moves
    // nothing, and a cancellation never removes the interview it names.
    const calendar = {
      tables: {
        ats_interview_bookings: [
          { id: "booking-1", notes: "The candidate picked this time on Cal.com (booking cal-uid-2).", starts_at: "2026-12-24T12:00:00.000Z" },
        ] as Array<Record<string, unknown>>,
      },
    };
    await withPostgrestStandIn(calendar, async (seen) => {
      assert.deepEqual(
        await recordCalcomBookingChange({ ...moved, previousUid: "cal-uid-unknown" }),
        { kind: "ignored", why: "no_phoenix_link" },
        "a booking Phoenix never placed is not Phoenix's to move",
      );
      const flagged = await recordCalcomBookingChange(cancelled);
      assert.equal(flagged.kind, "flagged", "a cancellation is put in front of HR");
      assert.equal(writesTo(seen, "ats_interview_bookings").length, 0, "and neither path wrote to the calendar");
      assert.equal(calendar.tables.ats_interview_bookings.length, 1, "the interview is still there for HR to decide");
    });

    // --- nothing is placed for a booking that is not ours -----------------------------------------
    assert.deepEqual(await recordCalcomBooking(null), { kind: "ignored", why: "not_a_booking" });
    assert.deepEqual(
      await recordCalcomBooking({ ...parsed, token: null }),
      { kind: "ignored", why: "no_phoenix_link" },
      "a booking made straight on the Cal.com page is not Phoenix's to place",
    );
    assert.deepEqual(
      await recordCalcomBooking({ ...parsed, token: `${forged}.${signature}` }),
      { kind: "ignored", why: "bad_link" },
      "a forged link books nothing",
    );
  } finally {
    restore("PHOENIX_AUTH_SECRET", saved.auth);
    restore("CALCOM_BOOKING_URL", saved.url);
    restore("CALCOM_WEBHOOK_SECRET", saved.webhook);
  }

  // --- the webhook route: secret first, signature before anything is read ------------------------
  const route = readFileSync(new URL("../app/api/webhooks/calcom/route.ts", import.meta.url), "utf8");
  const secretAt = route.indexOf("CALCOM_WEBHOOK_SECRET?.trim()");
  const verifyAt = route.indexOf("verifyCalcomSignature(");
  const parseAt = route.indexOf("JSON.parse(");
  assert.ok(secretAt > 0 && secretAt < verifyAt && verifyAt < parseAt, "the route checks the secret, then the signature, and only then reads the body");
  assert.match(route, /status: 503/, "an unset secret refuses");
  const proxy = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
  assert.match(proxy, /pathname === "\/api\/webhooks\/calcom"/, "Cal.com posts with no Origin, so the webhook is CSRF-exempt like the other provider webhooks");

  // --- the copy-link route is behind book rights and the Talent Acquisition fence -------------------
  const linkRoute = readFileSync(new URL("../app/api/recruitment/interview-calendar/requests/[id]/calcom-link/route.ts", import.meta.url), "utf8");
  assert.match(linkRoute, /requireCalendarAccess\(caller, "book", "any"\)/, "only people who may book may hand out a booking link");
  assert.match(linkRoute, /assertInterviewRequestItemVisible\(/, "the Talent Acquisition fence applies as it does to Book time");
  assert.match(linkRoute, /assertSameOriginMutation\(/);
}
