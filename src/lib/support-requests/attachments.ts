/**
 * Support-request attachments — the server half: the upload slot, the check a request makes of every
 * file it is given, and the signed link that opens one file.
 *
 * Who may open a file is decided in ONE place, `assertCanOpenSupportRequestAttachment`: the employee
 * who sent the request, or HR (`support_requests:read`, which only the HR authority seats hold — every
 * other role holds `create` alone). The route asks it before it signs anything, and the signing
 * function asks it again, so a later caller cannot sign a link without the check.
 */

import crypto from "node:crypto";

import { assertPermission, type AccessContext } from "@/lib/auth/permissions";
import { isUuid } from "@/lib/http/uuid";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  SUPPORT_ATTACHMENT_BUCKET,
  SUPPORT_ATTACHMENT_MAX_FILES,
  buildSupportAttachmentPath,
  isOwnSupportAttachmentPath,
  isSupportRequestRequester,
  parseSupportAttachmentPath,
  storedSupportAttachment,
  supportAttachmentContentType,
  supportAttachmentProblem,
  type StoredSupportAttachment,
  type SupportAttachmentType,
} from "@/lib/support-requests/attachment-rules";
import type { SupportRequestAttachmentUpload } from "@/lib/support-requests/types";

/** A refusal the employee can act on (a 400), as opposed to storage being unreachable. */
export class SupportAttachmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupportAttachmentError";
  }
}

export function isSupportAttachmentError(error: unknown): error is SupportAttachmentError {
  return error instanceof SupportAttachmentError;
}

/** A signed link lives five minutes, the same as every other private file here. */
const SIGNED_READ_SECONDS = 5 * 60;
const TABLE = "employee_support_requests";

/**
 * Reserve one upload slot in the caller's own folder and return the one-time address the browser
 * sends the file to. The file never passes through the app server, so no request body limit applies.
 */
export async function createSupportAttachmentUploadSlot(
  access: AccessContext,
  file: { name: string; size: number; type: string | null | undefined },
): Promise<{ contentType: SupportAttachmentType; fileId: string; path: string; signedUrl: string; token: string }> {
  await assertPermission(access, "support_requests", "create");
  const problem = supportAttachmentProblem(file);
  if (problem) throw new SupportAttachmentError(problem);
  const contentType = supportAttachmentContentType(file.name, file.type) as SupportAttachmentType;
  const fileId = crypto.randomUUID();
  let path: string;
  try {
    path = buildSupportAttachmentPath({ fileId, fileName: file.name, ownerHrId: access.hrId, type: contentType });
  } catch (error) {
    throw new SupportAttachmentError(error instanceof Error ? error.message : "This file cannot be attached.");
  }

  const { data, error } = await getSupabaseAdmin().storage.from(SUPPORT_ATTACHMENT_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) {
    throw new Error(`Could not start the upload: ${error?.message ?? "no upload address was returned"}`);
  }
  return { contentType, fileId, path, signedUrl: data.signedUrl, token: data.token };
}

/**
 * Check every file a new request names, before the request is written: each must be a slot in the
 * caller's own folder, really present in storage, and inside the limits by what STORAGE recorded —
 * never by what the browser claims. Returns the entries the request row keeps. One bad file refuses
 * the whole request with its name, so nothing is saved that claims a file HR cannot open.
 */
export async function resolveSupportAttachmentUploads(
  access: AccessContext,
  uploads: SupportRequestAttachmentUpload[],
): Promise<StoredSupportAttachment[]> {
  const unique = Array.from(new Map(uploads.map((upload) => [upload.path, upload])).values());
  if (unique.length === 0) return [];
  if (unique.length > SUPPORT_ATTACHMENT_MAX_FILES) {
    throw new SupportAttachmentError(`Attach at most ${SUPPORT_ATTACHMENT_MAX_FILES} files to one request.`);
  }

  const storage = getSupabaseAdmin().storage.from(SUPPORT_ATTACHMENT_BUCKET);
  const stored: StoredSupportAttachment[] = [];
  for (const upload of unique) {
    const name = String(upload.name ?? "").trim().slice(0, 200);
    const parsed = parseSupportAttachmentPath(upload.path);
    if (!parsed || !isOwnSupportAttachmentPath({ hrId: access.hrId, path: upload.path })) {
      throw new SupportAttachmentError(`${name || "One of the files"} could not be found. Attach it again.`);
    }

    const { data, error } = await storage.list(`${parsed.owner}/${parsed.fileId}`, { limit: 10, search: parsed.objectName });
    if (error) throw new Error(`Could not check the attached files: ${error.message}`);
    const object = (data ?? []).find((entry) => entry.name === parsed.objectName);
    if (!object) {
      throw new SupportAttachmentError(`${name || parsed.objectName} did not finish uploading. Attach it again.`);
    }

    const metadata = (object.metadata ?? {}) as { mimetype?: unknown; size?: unknown };
    const size = Number(metadata.size ?? 0);
    const reportedType = typeof metadata.mimetype === "string" ? metadata.mimetype : null;
    const problem = supportAttachmentProblem({ name: name || parsed.objectName, size, type: reportedType });
    if (problem) throw new SupportAttachmentError(problem);

    stored.push({
      fileId: parsed.fileId,
      name: name || parsed.objectName,
      path: upload.path,
      size,
      type: supportAttachmentContentType(parsed.objectName, reportedType) as SupportAttachmentType,
    });
  }
  return stored;
}

/**
 * The employee who sent the request may open its files; anyone else must hold `support_requests:read`
 * (HR). Throws the ordinary `Forbidden:` refusal otherwise.
 */
export async function assertCanOpenSupportRequestAttachment(access: AccessContext, requesterHrId: string): Promise<void> {
  if (isSupportRequestRequester(access.hrId, requesterHrId)) return;
  await assertPermission(access, "support_requests", "read");
}

/** One stored file of one request, and whose request it is — or null when either does not exist. */
export async function findSupportRequestAttachment(
  requestId: string,
  fileId: string,
): Promise<{ file: StoredSupportAttachment; requesterHrId: string } | null> {
  // A malformed id is answered exactly like an absent one, so the route cannot be used to probe ids.
  if (!isUuid(requestId) || !isUuid(fileId)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("id,hr_id,attachments")
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the support request: ${error.message}`);
  if (!data) return null;

  const row = data as { attachments?: unknown; hr_id?: string | null };
  const entries = Array.isArray(row.attachments) ? row.attachments : [];
  const file = entries.map(storedSupportAttachment).find((entry) => entry?.fileId === fileId.toLowerCase()) ?? null;
  if (!file || !row.hr_id) return null;
  return { file, requesterHrId: row.hr_id };
}

/** A five-minute link to one stored file, signed only after the access check passes again. */
export async function signSupportRequestAttachment(
  access: AccessContext,
  target: { file: StoredSupportAttachment; requesterHrId: string },
): Promise<string> {
  await assertCanOpenSupportRequestAttachment(access, target.requesterHrId);
  const { data, error } = await getSupabaseAdmin()
    .storage.from(SUPPORT_ATTACHMENT_BUCKET)
    .createSignedUrl(target.file.path, SIGNED_READ_SECONDS);
  if (error || !data?.signedUrl) {
    throw new Error(`Could not open the file: ${error?.message ?? "no link was returned"}`);
  }
  return data.signedUrl;
}
