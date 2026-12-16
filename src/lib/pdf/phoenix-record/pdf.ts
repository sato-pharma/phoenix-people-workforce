/**
 * The Phoenix record as a PDF.
 *
 * Every picture and typeface is inlined, because `setContent` gives the page no origin and a
 * root-relative address would print as a hole. Each path is written out in full so the build's file
 * tracer can follow it (see `hiring-pack/paper-artwork.ts`). The faces are open licence and travel
 * with the repository, so the server sets the same page a Windows machine does.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { withChromiumPage } from "@/lib/pdf/chromium";

import {
  buildPhoenixRecordDocument,
  PHOENIX_RECORD_SETTLE_SCRIPT,
  type PhoenixRecord,
  type PhoenixRecordAssets,
} from "./document";

const uri = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString("base64")}`;

const face = (family: string, weight: string, bytes: Buffer, range = "") =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};src:url("${uri("font/woff2", bytes)}") format("woff2");${range}}`;

/** Cairo is asked only for Arabic, so a Latin name never falls into it. */
const ARABIC_RANGE = "unicode-range:U+0600-06FF,U+0750-077F,U+08A0-08FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC;";

let cached: PhoenixRecordAssets | null = null;

export function loadPhoenixRecordAssets(): PhoenixRecordAssets {
  cached ??= {
    fontCss: [
      face("Phoenix Voice", "400", readFileSync(join(process.cwd(), "public", "fonts", "source-serif-4-display-400.woff2"))),
      face("Phoenix Numeral", "400", readFileSync(join(process.cwd(), "public", "fonts", "phoenix-numeral.woff2"))),
      face("Phoenix Record", "500", readFileSync(join(process.cwd(), "public", "fonts", "barlow-semi-condensed-500.woff2"))),
      face("Phoenix Record", "600", readFileSync(join(process.cwd(), "public", "fonts", "barlow-semi-condensed-600.woff2"))),
      // Inter and Cairo are fixed weights cut from their variable files: Chromium prints a variable face as Type 3 outlines.
      face("Phoenix Reading", "400", readFileSync(join(process.cwd(), "public", "fonts", "inter-latin-400.woff2"))),
      face("Phoenix Reading", "600", readFileSync(join(process.cwd(), "public", "fonts", "inter-latin-600.woff2"))),
      face("Phoenix Arabic", "400", readFileSync(join(process.cwd(), "public", "fonts", "cairo-arabic-400.woff2")), ARABIC_RANGE),
      face("Phoenix Arabic", "600", readFileSync(join(process.cwd(), "public", "fonts", "cairo-arabic-600.woff2")), ARABIC_RANGE),
    ].join(""),
    emblemSrc: uri("image/png", readFileSync(join(process.cwd(), "public", "brand", "phoenix-login-emblem.png"))),
    watermarkSrc: uri("image/svg+xml", readFileSync(join(process.cwd(), "public", "brand", "phoenix-record-watermark.svg"))),
    featherSrc: uri("image/svg+xml", readFileSync(join(process.cwd(), "public", "brand", "phoenix-record-feather.svg"))),
    plateSrc: uri("image/svg+xml", readFileSync(join(process.cwd(), "public", "brand", "phoenix-record-plate.svg"))),
    companyMarkSrc: uri("image/svg+xml", readFileSync(join(process.cwd(), "public", "brand", "sato-pharma-logo-on-light.svg"))),
  };
  return cached;
}

/** A block too tall for a sheet would be cut off at the title block, so nothing is printed at all. */
export class PhoenixRecordOverflowError extends Error {
  constructor(blocks: number) {
    super(`${blocks} block${blocks === 1 ? " is" : "s are"} taller than one page, so this report was not printed.`);
    this.name = "PhoenixRecordOverflowError";
  }
}

export async function renderPhoenixRecordPdf(record: PhoenixRecord): Promise<{ pdf: Uint8Array; pages: number }> {
  const html = buildPhoenixRecordDocument(record, loadPhoenixRecordAssets());
  const result = await withChromiumPage(async (page) => {
    await page.setContent(html, { waitUntil: "load" });
    await page.emulateMediaType("print");
    const laid = (await page.evaluate(PHOENIX_RECORD_SETTLE_SCRIPT)) as { pages: number; overflow: number };
    if (laid.overflow > 0) return { ...laid, pdf: null };
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    return { ...laid, pdf };
  });
  // Thrown out here because withChromiumPage reports anything thrown inside it as a missing browser.
  if (!result.pdf) throw new PhoenixRecordOverflowError(result.overflow);
  return { pdf: result.pdf, pages: result.pages };
}
