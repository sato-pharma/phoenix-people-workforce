// Support-request attachments — the rules, with no server import, so the Request Support form and
// the server judge a file by the same words.
//
// Until 7 Dec 2026 the form kept the chosen files in the browser and sent only their names, so HR
// received a list of file names and never a file. A file now goes straight from the browser to the
// private `support-request-attachments` bucket through a one-time upload slot the server mints, and
// the request stores where it landed. The bucket itself refuses anything over 10 MB or of another
// type (migration 20261207092717), so these limits are enforced three times: here in the form, by
// the route that mints the slot, and by storage.

import { hrIdsMatch, normalizeHrIdForAccess } from "@/lib/hr-id";

export const SUPPORT_ATTACHMENT_BUCKET = "support-request-attachments";
/** 10 MB, what the form has always promised ("Max 10 MB each"). Equal to the bucket's file_size_limit. */
export const SUPPORT_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
/** Up to 10 files on one request, what the form has always promised. */
export const SUPPORT_ATTACHMENT_MAX_FILES = 10;
/** PDF, PNG and JPG, what the form has always promised. Equal to the bucket's allowed_mime_types. */
export const SUPPORT_ATTACHMENT_TYPES = ["application/pdf", "image/png", "image/jpeg"] as const;
export type SupportAttachmentType = (typeof SUPPORT_ATTACHMENT_TYPES)[number];

const EXTENSION_TYPES: Record<string, SupportAttachmentType> = {
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  pdf: "application/pdf",
  png: "image/png",
};

const TYPE_EXTENSIONS: Record<SupportAttachmentType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).trim().toLowerCase();
}

/**
 * The type a file is stored under, or null when it is not one of the three. A phone can report a PDF
 * with an empty type, or a JPEG as `image/jpg`, so an empty or near-miss type falls back to the
 * file's extension. A type the browser named that is not on the list is never overruled by the name.
 */
export function supportAttachmentContentType(name: string, type: string | null | undefined): SupportAttachmentType | null {
  const reported = String(type ?? "").trim().toLowerCase();
  if ((SUPPORT_ATTACHMENT_TYPES as readonly string[]).includes(reported)) return reported as SupportAttachmentType;
  if (reported === "image/jpg" || reported === "image/pjpeg") return "image/jpeg";
  if (reported && reported !== "application/octet-stream") return null;
  return EXTENSION_TYPES[extensionOf(name)] ?? null;
}

/** Why this file cannot be attached, in the words the employee reads, or null when it can. */
export function supportAttachmentProblem(file: { name: string; size: number; type: string | null | undefined }): string | null {
  const name = String(file.name ?? "").trim() || "This file";
  if (!supportAttachmentContentType(name, file.type)) return `${name} is not a PDF, PNG or JPG file.`;
  if (!Number.isFinite(file.size) || file.size <= 0) return `${name} is empty.`;
  if (file.size > SUPPORT_ATTACHMENT_MAX_BYTES) return `${name} is larger than 10 MB.`;
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OWNER_SEGMENT = /^[a-z0-9]+$/;
const FILE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The owner's folder: the HR id as letters and digits only (`MR-41` → `mr41`), or null with no HR id. */
export function supportAttachmentOwnerSegment(hrId: string | null | undefined): string | null {
  const owner = normalizeHrIdForAccess(hrId);
  return owner && OWNER_SEGMENT.test(owner) ? owner : null;
}

/** The object's own name: the file's name in safe characters, always ending in its type's extension. */
export function supportAttachmentObjectName(fileName: string, type: SupportAttachmentType): string {
  const extension = TYPE_EXTENSIONS[type];
  const base = String(fileName ?? "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .replace(/[-.]+$/, "")
    .slice(0, 80);
  return `${base || "attachment"}.${extension}`;
}

/**
 * Where an upload slot lives: `<owner>/<file id>/<object name>`. The route that mints a slot builds
 * exactly this, and a request accepts nothing else, so the shape is defined once.
 */
export function buildSupportAttachmentPath(input: { fileId: string; fileName: string; ownerHrId: string | null | undefined; type: SupportAttachmentType }): string {
  const owner = supportAttachmentOwnerSegment(input.ownerHrId);
  if (!owner) throw new Error("An HR ID is required to attach a file.");
  if (!UUID.test(input.fileId)) throw new Error("A file id must be a uuid.");
  return [owner, input.fileId.toLowerCase(), supportAttachmentObjectName(input.fileName, input.type)].join("/");
}

/** The parts of an upload slot's path, or null for any path that is not exactly one. */
export function parseSupportAttachmentPath(path: string | null | undefined): { fileId: string; objectName: string; owner: string } | null {
  const segments = String(path ?? "").split("/");
  if (segments.length !== 3) return null;
  const [owner, fileId, objectName] = segments;
  if (!OWNER_SEGMENT.test(owner) || !UUID.test(fileId) || fileId !== fileId.toLowerCase()) return null;
  if (!FILE_SEGMENT.test(objectName) || objectName.includes("..")) return null;
  return { fileId, objectName, owner };
}

/**
 * True only for a slot in the caller's OWN folder. The request stores the path and HR later opens it,
 * so an unchecked path would let one employee attach another employee's file to their own request and
 * read it back. Asked before any storage call.
 */
export function isOwnSupportAttachmentPath(input: { hrId: string | null | undefined; path: string | null | undefined }): boolean {
  const parsed = parseSupportAttachmentPath(input.path);
  const owner = supportAttachmentOwnerSegment(input.hrId);
  return parsed !== null && owner !== null && parsed.owner === owner;
}

/** Whether the viewer is the employee who sent the request. */
export function isSupportRequestRequester(viewerHrId: string | null | undefined, requesterHrId: string | null | undefined): boolean {
  return Boolean(viewerHrId && requesterHrId && hrIdsMatch(viewerHrId, requesterHrId));
}

/** The address that opens one stored file: the route signs a five-minute link after its access check. */
export function supportAttachmentHref(requestId: string, fileId: string): string {
  return `/api/support/requests/${encodeURIComponent(requestId)}/attachments/${encodeURIComponent(fileId)}`;
}

/** One file as the request row keeps it. `path` never leaves the server. */
export type StoredSupportAttachment = {
  fileId: string;
  name: string;
  path: string;
  size: number;
  type: SupportAttachmentType;
};

function cleanName(value: unknown): string {
  return String(value ?? "").trim().slice(0, 200);
}

/** A stored entry whose path is a real slot for its own file id, or null (a name-only entry from before 7 Dec 2026). */
export function storedSupportAttachment(raw: unknown): StoredSupportAttachment | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const parsed = parseSupportAttachmentPath(typeof item.path === "string" ? item.path : null);
  const type = supportAttachmentContentType(cleanName(item.name), typeof item.type === "string" ? item.type : null);
  if (!parsed || !type || item.fileId !== parsed.fileId) return null;
  return {
    fileId: parsed.fileId,
    name: cleanName(item.name) || parsed.objectName,
    path: item.path as string,
    size: Number(item.size ?? 0) || 0,
    type,
  };
}

/**
 * What a page is told about a request's files: the name, size and type, and the file id that opens it
 * — null for an entry that holds a name only, which the page shows as never uploaded. The storage path
 * is left out: the browser opens a file through its route, never the bucket.
 */
export function supportAttachmentViews(raw: unknown): Array<{ fileId: string | null; name: string; size: number; type: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => {
      const stored = storedSupportAttachment(item);
      return {
        fileId: stored?.fileId ?? null,
        name: stored?.name ?? cleanName(item.name),
        size: stored?.size ?? (Number(item.size ?? 0) || 0),
        type: stored?.type ?? cleanName(item.type),
      };
    })
    .filter((item) => item.name.length > 0);
}

/** "2.4 MB", "310 KB" — the size the form and the request lists print beside a file's name. */
export function formatSupportAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
