import { SalesWorkflowError } from "@/lib/sales/contracts";

// The Source Normalizer's seven upload routes read their sheets through this one door.
//
// WHY. Those routes used to sit behind proxy.ts, and Next cuts a body the proxy matches at 10 MB
// (`proxyClientMaxBodySize`). The Normalizer takes up to 12 sheets of one distributor in one upload, so
// a big sheet, or several together, arrived cut off: `request.formData()` threw and the screen showed
// the platform's own words, "Failed to parse body as FormData." (owner, 12 Dec 2026, on /sales/normalizer).
// The routes are now out of the proxy matcher by exact path (tests/proxy-upload-body-limit.test.ts), so
// this door holds the ceiling instead, AFTER the route has checked same-origin and the admin account.

/** The most one Normalizer upload may weigh, all its sheets together. */
export const NORMALIZER_UPLOAD_MAX_BYTES = 100 * 1024 * 1024;

const MEGABYTE = 1024 * 1024;

/** A refusal in words when the request says it is over the ceiling, before a byte of it is read. */
export function normalizerUploadLengthRefusal(contentLength: string | null): SalesWorkflowError | null {
  const declared = Number(contentLength ?? "");
  if (!Number.isFinite(declared) || declared <= NORMALIZER_UPLOAD_MAX_BYTES) return null;
  const sizeMb = Math.ceil(declared / MEGABYTE);
  return new SalesWorkflowError(
    "upload_too_large",
    `These files come to ${sizeMb} MB together, and one upload can take up to ${NORMALIZER_UPLOAD_MAX_BYTES / MEGABYTE} MB. Choose fewer sheets at a time.`,
    413,
  );
}

/**
 * The upload's form, or a refusal the person can act on. A body that does not parse (cut off on the
 * way, or not a form at all) is said in plain words, never as the platform's own error text.
 */
export async function readNormalizerUploadForm(request: Request): Promise<FormData> {
  const refusal = normalizerUploadLengthRefusal(request.headers.get("content-length"));
  if (refusal) throw refusal;
  try {
    return await request.formData();
  } catch {
    throw new SalesWorkflowError(
      "upload_unreadable",
      "The files did not arrive whole, so nothing was read. Choose them again and send once more.",
      400,
    );
  }
}
