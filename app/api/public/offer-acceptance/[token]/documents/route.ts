import { NextResponse } from "next/server";

import { logError } from "@/lib/observability/log";
import { completeJoiningDocuments, uploadJoiningDocument } from "@/lib/offers/joining-form-service";
import { recordHireFromOfferLetter } from "@/lib/recruitment/offer-outcome-sync";
import { runHandoffStep, syncOutcomeFailure } from "@/lib/employees/hire-handoff";
import { ApiRateLimitError, assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";
import { clientAddress } from "@/lib/security/client-address";
import { errorMessageOf } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOUR = 60 * 60 * 1000;
const PROXY_BODY_LIMIT = 10 * 1024 * 1024;

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
    status,
  });
}

/**
 * POST /api/public/offer-acceptance/[token]/documents — the joining form's hiring documents (owner,
 * 2026-12-09). Two calls share it, both multipart:
 *   • `field` + `file` — one document, stored the moment he picks it, while the form is open or after
 *     a Submit postponed for a missing document;
 *   • `action=complete` — Finish: the hire postponed for missing documents is made, once every
 *     required one is in, through the same chain as Submit, then the offer link exactly as there.
 *     `workRecordDate` beside it is the day he will upload his work record, the one document that may
 *     come after the hire (owner, 2026-12-17); `field=workRecord` is then taken after it too.
 * No session: the signed token is the credential and the service re-reads the offer on every call.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }): Promise<NextResponse> {
  const { token } = await params;

  try {
    await assertApiRateLimit({ identifier: rateLimitIdentity({ request, token }), limit: 60, scope: "offer_joining_documents_link", windowMs: HOUR });
    await assertApiRateLimit({ identifier: rateLimitIdentity({ request }), limit: 120, scope: "offer_joining_documents_ip", windowMs: HOUR });
  } catch (error) {
    if (error instanceof ApiRateLimitError) {
      return json({ message: "Too many attempts. Please wait a few minutes and try again.", ok: false }, 429);
    }
    throw error;
  }

  if (Number(request.headers.get("content-length") ?? 0) > PROXY_BODY_LIMIT) {
    return json({ message: "This file is larger than 5 MB. Please choose a smaller one.", ok: false }, 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ message: "The form could not be read. Please try again.", ok: false }, 400);
  }

  try {
    if (form.get("action") === "complete") {
      const result = await completeJoiningDocuments(token, {
        ip: clientAddress(request),
        userAgent: request.headers.get("user-agent"),
      }, { workRecordDate: form.get("workRecordDate") });
      if (result.ok && !result.pending) {
        // As on Submit: the candidate behind this letter joined. Recorded in the hire hand-off ledger
        // (REC-027), so a link that fails is retried hourly. The offer id stays on the server.
        const { offerId, ...visible } = result;
        await runHandoffStep(result.hrId, "joining_form", "offer_link", { offerId }, () =>
          recordHireFromOfferLetter({ actorHrId: null, hrId: result.hrId, offerId }), { failureOf: syncOutcomeFailure });
        return json(visible);
      }
      if (result.ok) return json({ missing: result.missing, ok: true, pending: true, postponedUntil: result.postponedUntil });
      if ("errors" in result) {
        return json({ errors: result.errors, message: "Please check the highlighted fields and try again.", ok: false }, result.status);
      }
      return json({ message: result.message, missing: result.missing ?? undefined, ok: false }, result.status);
    }

    const entry = form.get("file");
    const file = entry instanceof File && entry.size > 0
      ? { bytes: Buffer.from(await entry.arrayBuffer()), contentType: (entry.type || "application/octet-stream").toLowerCase(), fileName: entry.name || null }
      : null;
    const result = await uploadJoiningDocument(token, form.get("field"), file);
    if (!result.ok) return json({ message: result.message, ok: false }, result.status);
    return json(result);
  } catch (error) {
    logError("The joining form's hiring documents failed unexpectedly", {
      error: error instanceof Error ? error : new Error(errorMessageOf(error)),
      labels: { event: "offer_joining_documents_unexpected" },
    });
    return json({ message: "We could not complete your joining form right now. Please try again shortly, or reply to the offer email.", ok: false }, 500);
  }
}
