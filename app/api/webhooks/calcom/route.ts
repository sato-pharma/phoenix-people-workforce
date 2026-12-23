import { NextResponse } from "next/server";

import { logWarning } from "@/lib/observability/log";
import {
  parseCalcomBookingChange,
  parseCalcomBookingCreated,
  recordCalcomBooking,
  recordCalcomBookingChange,
  verifyCalcomSignature,
} from "@/lib/recruitment/calcom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cal.com's webhook (owner, 14 Dec 2026: "Candidates pick a time"). A candidate who picked a slot from a
// Phoenix link is booked on the interview calendar (src/lib/recruitment/calcom.ts). Every call must carry
// X-Cal-Signature-256 over the raw body with CALCOM_WEBHOOK_SECRET; with the secret unset NOTHING is read.
// A BOOKING_RESCHEDULED moves that interview to the new time and a BOOKING_CANCELLED is logged for HR,
// never removed. Anything else (Cal.com's PING test, a booking made straight on the page) is acknowledged
// and left alone.
export async function POST(request: Request) {
  const secret = process.env.CALCOM_WEBHOOK_SECRET?.trim();
  if (!secret) {
    logWarning("Cal.com webhook received but CALCOM_WEBHOOK_SECRET is not configured", {
      labels: { event: "webhook_misconfigured", webhook: "calcom" },
    });
    return NextResponse.json({ message: "CALCOM_WEBHOOK_SECRET is not configured." }, { status: 503 });
  }

  const body = await request.text();
  if (body.length > 256 * 1024) return NextResponse.json({ message: "Payload too large." }, { status: 413 });
  if (!verifyCalcomSignature(body, request.headers.get("x-cal-signature-256"), secret)) {
    logWarning("Rejected Cal.com webhook with an invalid signature", {
      labels: { event: "webhook_signature_invalid", webhook: "calcom" },
    });
    return NextResponse.json({ message: "Invalid Cal.com webhook signature." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ message: "Invalid Cal.com webhook JSON." }, { status: 400 });
  }

  try {
    // A time the candidate moved or cancelled on Cal.com is its own event: a reschedule moves the
    // interview that booking placed, a cancellation is put in front of HR and removes nothing.
    const change = parseCalcomBookingChange(payload);
    const outcome = change ? await recordCalcomBookingChange(change) : await recordCalcomBooking(parseCalcomBookingCreated(payload));
    return NextResponse.json({ ok: true, outcome: outcome.kind });
  } catch (error) {
    // A database outage before the booking was attempted: 503 so Cal.com tries again.
    console.error(error, { tags: { component: "recruitment", webhook: "calcom" } });
    return NextResponse.json({ message: "Temporary error recording the booking." }, { status: 503 });
  }
}
