// The Christmas card as a picture to send or a page to print, through the one Chromium helper (src/lib/pdf/chromium.ts).

import { withChromiumPage } from "@/lib/pdf/chromium";

import { CARD_HEIGHT, CARD_LAYOUT_SCRIPT, CARD_WIDTH, christmasCardHtml, type ChristmasCardData } from "./card";

export type ChristmasCardFormat = "jpg" | "pdf";

/** One and a half dots a pixel: 1800 by 2700, sharp letters after WhatsApp has pressed the picture again. */
const SHARPNESS = 1.5;

export async function renderChristmasCard(data: ChristmasCardData, format: ChristmasCardFormat): Promise<Uint8Array> {
  return withChromiumPage(async (page) => {
    await page.setViewport({ deviceScaleFactor: SHARPNESS, height: CARD_HEIGHT, width: CARD_WIDTH });
    await page.setContent(christmasCardHtml(data), { waitUntil: "load" });
    const report = (await page.evaluate(CARD_LAYOUT_SCRIPT)) as { sizes?: unknown } | null;
    if (!Array.isArray(report?.sizes) || report.sizes.length === 0) {
      throw new Error("The Christmas card's letters were never fitted, so it was not handed out.");
    }
    if (format === "jpg") {
      await page.emulateMediaType("screen");
      return page.screenshot({ quality: 90, type: "jpeg" });
    }
    await page.emulateMediaType("print");
    // The browser's 1200 pixels are 317.5 mm on paper: brought down to the photograph it is, 10 by 15 cm.
    return page.pdf({
      height: "150mm",
      margin: { bottom: "0", left: "0", right: "0", top: "0" },
      printBackground: true,
      scale: 100 / 317.5,
      width: "100mm",
    });
  });
}
