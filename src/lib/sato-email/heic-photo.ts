/**
 * Sato composer — an iPhone photo of a document, turned into a JPEG on the sender's own screen.
 *
 * Owner, 19 December 2026, gap 3 of the document import: an iPhone's camera saves HEIC, and the
 * composer refused it, so a sender holding a photo of a circular had to find a converter first. The
 * model reads JPEG, PNG and WebP, not HEIC, so the photo is decoded HERE, in the browser, and goes
 * up as the JPEG it shows. Nothing changes on the server: it receives an ordinary picture.
 *
 * BROWSER ONLY. `heic-to` is about 3 MB and loaded on the first HEIC alone, and its `csp` build is
 * the one used because the admin pages carry no 'unsafe-eval' — the same choice as the joining
 * form's photo step (`joining-form-page.tsx`).
 */

import { isHeicName } from "@/lib/sato-email/source-document";

/** The long side a converted page is drawn at: past what the model reads, short of a 10 MB upload. */
const LONG_SIDE = 2_400;

/** By its label, its name, or — for a photo shared with neither — its first twelve bytes. */
export async function looksLikeHeicPhoto(file: File): Promise<boolean> {
  if (isHeicName(file.type, file.name)) return true;
  if (file.type && file.type !== "application/octet-stream") return false;
  try {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(String.fromCharCode(...head.subarray(4, 12)));
  } catch {
    return false;
  }
}

/**
 * The same photo as a JPEG named after the original (`circular.heic` → `circular.jpg`), or null when
 * this browser cannot decode it — the caller says so in plain words instead of uploading a file the
 * server would refuse.
 */
export async function heicPhotoAsJpeg(file: File): Promise<File | null> {
  try {
    const { heicTo } = await import("heic-to/csp");
    const bitmap = await heicTo({ blob: file, type: "bitmap" });
    try {
      const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      // 0.9, not the joining form's 0.85: this is a page of small print, and every figure on it is
      // read by the model and checked by the sender.
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) return null;
      const base = (file.name || "photo").replace(/\.[^.]+$/, "") || "photo";
      return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}
