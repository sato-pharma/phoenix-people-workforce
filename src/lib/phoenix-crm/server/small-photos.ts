/**
 * Phoenix CRM — a small copy of every photo, for the lists (owner, 26 Dec 2026, "imgproxy").
 *
 * A list drew the photo as it was taken: 337 KB on average behind a tile a few centimetres wide, so a page
 * of forty customers asked a phone for about 13 MB. The copy is 640 px on its long side, 17 to 30 KB, and
 * the photo itself is asked for only when somebody opens it (`components/phoenix-crm/photo.tsx`).
 *
 * WHY NO IMAGE SERVER. imgproxy is a second program that has to be up for a photo to show at all. The app
 * already carries `sharp`, and a clinic photo never changes, so one copy made once does the same work.
 *
 * 🔴 THE COPY IS A CONVENIENCE AND THE PHOTO IS THE RECORD. Copies live in a bucket of their own, so the
 * hourly off-site copy (which never deletes) does not keep them, and nothing that judges a photo reads one:
 * the sign reader, the fingerprints and the stamp all open the original. A copy that is missing, late or
 * could not be made shows the photo itself, exactly as before.
 *
 * 🔴 THE REACH CHECK STAYS `signPhotoPaths`' ALONE. A copy is only ever looked up for a path that function
 * has just signed for this viewer, and its bucket is opened nowhere else.
 */

import { downloadPhoto, SIGNED_LINK_MIN_LEFT_MS, SIGNED_URL_SECONDS, signPhotoPaths } from "@/lib/phoenix-crm/server/photos";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { createSignedLinkMemo } from "@/lib/phoenix-crm/server/signed-link-memo";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const PHOENIX_CRM_SMALL_PHOTO_BUCKET = "phoenix-crm-photos-small";

/** Enough for the tallest tile (320 px) on a sharp screen; a stored photo is about 1,080 by 1,920. */
export const SMALL_PHOTO_LONG_SIDE = 640;
const SMALL_PHOTO_QUALITY = 72;

const smallLinks = createSignedLinkMemo({ max: 5_000, minLeftMs: SIGNED_LINK_MIN_LEFT_MS });

/**
 * The small copy's bytes, or null when the photo cannot be read. `rotate()` first, so a photo that carries
 * its turn as a note keeps it: the copy has no such note. `sharp` is imported inside, as in photo-dupes.ts.
 */
export async function smallPhotoOf(bytes: Uint8Array): Promise<Buffer | null> {
  try {
    const { default: sharp } = await import("sharp");
    return await sharp(Buffer.from(bytes))
      .rotate()
      .resize(SMALL_PHOTO_LONG_SIDE, SMALL_PHOTO_LONG_SIDE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ mozjpeg: true, quality: SMALL_PHOTO_QUALITY })
      .toBuffer();
  } catch {
    return null;
  }
}

/** Makes and stores one copy. False, never a throw: a photo without a copy is only a slower photo. */
export async function saveSmallPhoto(path: string, bytes: Uint8Array): Promise<boolean> {
  const small = await smallPhotoOf(bytes);
  if (!small) return false;
  try {
    const { error } = await getSupabaseAdmin()
      .storage.from(PHOENIX_CRM_SMALL_PHOTO_BUCKET)
      .upload(path, small, { cacheControl: "31536000", contentType: "image/jpeg", upsert: false });
    // Another request made the same copy first: the copy is there, which is all that was wanted.
    return !error || /already exists|duplicate/i.test(error.message);
  } catch {
    return false;
  }
}

/** Two at a time in the whole server, and a dozen after one request: each holds a whole photo in memory. */
const MADE_AT_ONCE = 2;
const MADE_PER_REQUEST = 12;
/** Paths being made now, or that could not be made since this server started: never asked for in a loop. */
const triedPaths = new Set<string>();
const TRIED_MAX = 5_000;
let making = false;

/**
 * Makes the copies a screen just asked for and did not find: a photo taken today, before the night's pass
 * (`photo-dupes.ts`). Runs after the answer has gone. One batch at a time; a screen that comes while one is
 * running simply finds the next copies missing and asks again when it is opened next.
 */
export async function makeMissingSmallPhotos(
  paths: readonly string[],
  io: { read: typeof downloadPhoto; save: typeof saveSmallPhoto } = { read: downloadPhoto, save: saveSmallPhoto },
): Promise<number> {
  if (making) return 0;
  const wanted = [...new Set(paths)].filter((path) => !triedPaths.has(path)).slice(0, MADE_PER_REQUEST);
  if (wanted.length === 0) return 0;
  making = true;
  try {
    if (triedPaths.size + wanted.length > TRIED_MAX) triedPaths.clear();
    const made = await mapWithConcurrency(wanted, MADE_AT_ONCE, async (path) => {
      triedPaths.add(path);
      const bytes = await io.read(path).catch(() => null);
      return bytes !== null && bytes.length > 0 && (await io.save(path, bytes));
    });
    return made.filter(Boolean).length;
  } finally {
    making = false;
  }
}

export type SignedPhotos = {
  /** The photo itself, by path. */
  urls: Record<string, string>;
  /** Its small copy, for the paths that have one. */
  small: Record<string, string>;
  /** Photos shown without a copy, for `makeMissingSmallPhotos` once the answer has gone. */
  missing: string[];
};

/**
 * The display links a screen asks for: the photo, and its small copy where there is one.
 *
 * `signPhotoPaths` runs FIRST and throws for a path outside this viewer's reach, so a copy is never looked
 * up for a photo he may not see. A failure on the copies' side costs the copies and nothing else.
 */
export async function signPhotosForScreen(viewer: PhoenixCrmViewer, rawPaths: unknown): Promise<SignedPhotos> {
  const urls = await signPhotoPaths(viewer, rawPaths);
  const paths = Object.keys(urls);
  if (paths.length === 0) return { missing: [], small: {}, urls };

  const now = Date.now();
  const { reused, toSign } = smallLinks.take(paths, now);
  if (toSign.length === 0) return { missing: [], small: reused, urls };

  const small: Record<string, string> = { ...reused };
  const missing: string[] = [];
  try {
    const { data, error } = await getSupabaseAdmin().storage.from(PHOENIX_CRM_SMALL_PHOTO_BUCKET).createSignedUrls(toSign, SIGNED_URL_SECONDS);
    if (error) return { missing: [], small, urls };
    const expiresAt = now + SIGNED_URL_SECONDS * 1000;
    for (const entry of data ?? []) {
      if (!entry.path) continue;
      if (entry.signedUrl && !entry.error) {
        small[entry.path] = entry.signedUrl;
        smallLinks.remember(entry.path, entry.signedUrl, expiresAt);
      } else {
        missing.push(entry.path);
      }
    }
  } catch {
    return { missing: [], small, urls };
  }
  return { missing, small, urls };
}
