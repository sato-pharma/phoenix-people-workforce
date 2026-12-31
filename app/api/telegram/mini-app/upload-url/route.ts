import crypto from "node:crypto";

import { assertPermission } from "@/lib/auth/permissions";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { liveMiniAppDeps } from "@/lib/notifications/telegram-mini-app/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { buildPendingVacationAttachmentPath, isPendingVacationAttachmentKind } from "@/lib/vacation/attachment-transport";
import { vacationAttachmentBucket } from "@/lib/vacation/service";

import { miniAppJson, miniAppPersonLimit, miniAppViewerFor } from "@/app/api/telegram/mini-app/_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One upload slot for a sick note or an event photo picked inside Telegram: the twin of
 * /api/vacations/attachments/upload-url, for the person Telegram's signature names. The slot is minted
 * under THEIR HR ID, and the ask route files nothing from any other slot.
 */
export async function POST(request: Request) {
  const gate = await miniAppViewerFor(request, "telegram-mini-app-upload", liveMiniAppDeps());
  if ("response" in gate) return gate.response;
  const { access } = gate.viewer;
  const limited = await miniAppPersonLimit(request, "telegram-mini-app-upload-person", gate.viewer, 24);
  if (limited) return limited;
  try {
    await assertPermission(access, "leave", "create");
  } catch (error) {
    return miniAppJson({ message: clientSafeErrorMessage(error, "You cannot send leave requests.").replace(/^Forbidden:\s*/i, ""), ok: false }, 403);
  }
  const kind = isPendingVacationAttachmentKind(gate.body.uploadKind) ? gate.body.uploadKind : null;
  if (!kind) return miniAppJson({ message: "This file could not be attached. Try again.", ok: false }, 400);
  const path = buildPendingVacationAttachmentPath({
    fileName: typeof gate.body.fileName === "string" ? gate.body.fileName : null,
    hrId: access.hrId,
    kind,
    uploadId: crypto.randomUUID(),
  });
  try {
    const { data, error } = await getSupabaseAdmin().storage.from(vacationAttachmentBucket).createSignedUploadUrl(path);
    if (error || !data) throw error ?? new Error("The upload could not be started. Try again.");
    return miniAppJson({ ok: true, path, signedUrl: data.signedUrl });
  } catch (error) {
    return miniAppJson({ message: clientSafeErrorMessage(error, "The upload could not be started. Try again."), ok: false }, 500);
  }
}
