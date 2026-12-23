import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimApiError, satoslimProblem, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { tryComment } from "@/lib/satoslim-orders/comments/readings";
import type { CommentSettingsPatch } from "@/lib/satoslim-orders/comments/rules";
import { commentSwitchProblem, previewSatoslimComments } from "@/lib/satoslim-orders/comments/run";
import { loadCommentSettings, saveCommentSettings } from "@/lib/satoslim-orders/comments/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Facebook's own limit. Instagram's is shorter. */
const LONGEST_COMMENT = 8000;

/**
 * The private replies to Facebook and Instagram comments: the switch, the two channels and the wording. Super Admin
 * only, the same gate as the WhatsApp bot, because it changes what the public is sent. Sends nothing itself.
 *
 * `{ "check": true }` reads the last 24 hours on Meta and answers what Phoenix would do with each comment; it saves and
 * sends nothing. Turning the switch ON asks Meta the same first, and is refused when Meta does not answer.
 * `{ "try": "…" }` answers what Phoenix would do with that one comment, the two readings included; it keeps nothing.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;

    const body = await readJsonBody(request);
    if (body.check === true) return NextResponse.json({ preview: await previewSatoslimComments() });
    if (typeof body.try === "string") {
      if (body.try.length > LONGEST_COMMENT) return satoslimProblem(`That is longer than any comment Facebook takes (${LONGEST_COMMENT} letters).`, 400);
      return NextResponse.json({ trial: await tryComment(body.try) });
    }

    const patch: CommentSettingsPatch = {
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      facebookOn: typeof body.facebookOn === "boolean" ? body.facebookOn : undefined,
      instagramOn: typeof body.instagramOn === "boolean" ? body.instagramOn : undefined,
      replyBody: typeof body.replyBody === "string" ? body.replyBody : undefined,
    };
    const before = await loadCommentSettings();
    if (patch.enabled === true && !before.enabled) {
      const problem = await commentSwitchProblem(before);
      if (problem) return satoslimProblem(problem, 409);
    }
    const settings = await saveCommentSettings(patch, access.hrId ?? null);
    await writeAuditLog({
      actorLoginId: satoslimActor(access),
      entityId: "settings",
      entityType: "satoslim_comment_replies",
      newValues: { enabled: settings.enabled, facebookOn: settings.facebookOn, instagramOn: settings.instagramOn, replyBody: settings.replyBody },
      oldValues: { enabled: before.enabled, facebookOn: before.facebookOn, instagramOn: before.instagramOn, replyBody: before.replyBody },
      summary:
        before.enabled !== settings.enabled
          ? `Turned the private replies to Satoslim's Facebook and Instagram comments ${settings.enabled ? "ON" : "OFF"}.`
          : "Changed the private replies to Satoslim's Facebook and Instagram comments.",
    });
    return NextResponse.json({ settings });
  } catch (error) {
    return satoslimApiError(error, "The comment reply settings could not be saved.");
  }
}
