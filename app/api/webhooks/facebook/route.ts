import { NextResponse } from "next/server";

import { logError, logWarning } from "@/lib/observability/log";
import { facebookLeadsConfig, parseFacebookLeadDelivery } from "@/lib/recruitment/inbound/facebook-lead-parse";
import { enqueueInbound } from "@/lib/recruitment/inbound/intake-queue";
import { verifyWhatsAppWebhookHandshake, verifyWhatsAppWebhookSignature } from "@/lib/recruitment/inbound/whatsapp-webhook-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 256 * 1024;

// Facebook lead forms (owner, 22 Dec 2026: "someone who taps a hiring ad becomes a candidate at once").
// Meta calls here the moment somebody sends a lead form on our Page. The call carries ids only, never the
// answers, and this route only QUEUES them: the intake worker reads the answers and makes the candidate.
// With the connection not set up, nothing is read.

function notConnected(): NextResponse {
  logWarning("Facebook webhook received but the lead forms are not connected", {
    labels: { event: "webhook_misconfigured", webhook: "facebook" },
  });
  return NextResponse.json({ message: "Facebook lead forms are not connected." }, { status: 503 });
}

/** Meta's one-time handshake: it proves this address is ours by the token we chose. */
export async function GET(request: Request) {
  const verifyToken = facebookLeadsConfig()?.verifyToken;
  if (!verifyToken) return notConnected();
  const url = new URL(request.url);
  const challenge = verifyWhatsAppWebhookHandshake({
    challenge: url.searchParams.get("hub.challenge"),
    mode: url.searchParams.get("hub.mode"),
    token: url.searchParams.get("hub.verify_token"),
    verifyToken,
  });
  if (challenge === null) {
    logWarning("Rejected Facebook webhook verification handshake", {
      labels: { event: "webhook_handshake_invalid", webhook: "facebook" },
    });
    return NextResponse.json({ message: "Verification failed." }, { status: 403 });
  }
  return new NextResponse(challenge, { headers: { "Content-Type": "text/plain" }, status: 200 });
}

export async function POST(request: Request) {
  const config = facebookLeadsConfig();
  if (!config?.appSecret) return notConnected();

  // Refused on what the caller says it sends, before a byte of it is read; then on what really arrived.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ message: "Payload too large." }, { status: 413 });
  }
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return NextResponse.json({ message: "Payload too large." }, { status: 413 });
  if (!verifyWhatsAppWebhookSignature({ body, header: request.headers.get("x-hub-signature-256"), secret: config.appSecret })) {
    logWarning("Rejected Facebook webhook with an invalid signature", {
      labels: { event: "webhook_signature_invalid", webhook: "facebook" },
    });
    return NextResponse.json({ message: "Invalid Facebook webhook signature." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ message: "Invalid Facebook webhook JSON." }, { status: 400 });
  }

  const { ignored, notices } = parseFacebookLeadDelivery(payload, config.pageId);
  try {
    let queued = 0;
    for (const notice of notices) {
      const { enqueued } = await enqueueInbound({
        channel: "facebook",
        payload: { ...notice, kind: "facebook" },
        providerMessageId: notice.leadId,
        source: "facebook-webhook",
      });
      if (enqueued) queued += 1;
    }
    return NextResponse.json({ ignored, ok: true, queued });
  } catch (error) {
    // Not queued, so not acknowledged: Meta sends it again, and the regular check would find it too.
    logError("A Facebook lead could not be queued", {
      error,
      labels: { event: "facebook_lead_enqueue_failed", webhook: "facebook" },
    });
    return NextResponse.json({ message: "Temporary error queueing the lead." }, { status: 500 });
  }
}
