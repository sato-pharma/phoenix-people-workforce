"use client";

import * as React from "react";

/** A scan put in the wrong tray can be a whole booklet. The first pages are enough to say whose paper it is. */
const PAGES_SHOWN = 10;
/** Pixels across a drawn page: sharp enough to read a stamp or an ID number, light enough for a phone. */
const PAGE_WIDTH = 1400;
const PAPER_CLASS = "mx-auto block h-auto w-full max-w-3xl border border-phx-line bg-white";

/**
 * pdf.js, library and worker, as the static files under public/pdfjs/ (see template-studio.tsx for why it is never
 * bundled). `wasmUrl` is what draws a scan stored as JBIG2, CCITT or JPEG 2000; without it such a page comes out blank.
 */
async function startReadingPdf(data: Uint8Array) {
  const pdfjsUrl = "/pdfjs/pdf.min.mjs";
  const pdfjsLib = (await import(/* webpackIgnore: true */ pdfjsUrl)) as typeof import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  return pdfjsLib.getDocument({ data, wasmUrl: "/pdfjs/wasm/" });
}

/**
 * One scan, drawn beside its question. Never a new tab: a browser set to download PDFs would save the file and show
 * nothing (cv-preview-modal.tsx met this in production), and the answer is chosen while looking at the paper.
 * It reads the file on this computer; nothing is sent anywhere.
 */
export function ScanPaperView({ file }: { file: File }) {
  const holderRef = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<"failed" | "loading" | "ready">("loading");
  const [pageCount, setPageCount] = React.useState(1);

  React.useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    let stopped = false;
    let letGo = () => {};

    async function draw(into: HTMLDivElement) {
      if (file.type !== "application/pdf") {
        const url = URL.createObjectURL(file);
        letGo = () => URL.revokeObjectURL(url);
        const picture = new Image();
        picture.alt = "The scanned paper";
        picture.className = PAPER_CLASS;
        picture.src = url;
        await picture.decode();
        if (!stopped) into.append(picture);
        return;
      }
      const task = await startReadingPdf(new Uint8Array(await file.arrayBuffer()));
      letGo = () => void task.destroy();
      if (stopped) return letGo();
      const pdf = await task.promise;
      if (stopped) return;
      setPageCount(pdf.numPages);
      for (let number = 1; number <= Math.min(pdf.numPages, PAGES_SHOWN) && !stopped; number += 1) {
        const page = await pdf.getPage(number);
        const viewport = page.getViewport({ scale: PAGE_WIDTH / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.className = PAPER_CLASS;
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `Page ${number} of ${pdf.numPages}`);
        await page.render({ canvas, viewport }).promise;
        if (stopped) return;
        into.append(canvas);
        setState("ready");
      }
    }

    draw(holder).then(
      () => !stopped && setState("ready"),
      () => !stopped && setState("failed"),
    );
    return () => {
      stopped = true;
      letGo();
      holder.replaceChildren();
    };
  }, [file]);

  return (
    <div
      aria-label={`The paper: ${file.name}`}
      className="mt-3 max-h-[70vh] overflow-y-auto border border-phx-line bg-phx-paper p-3"
      role="region"
      tabIndex={0}
    >
      {state === "loading" ? <p className="text-sm font-bold text-phx-ink-soft">Opening the paper</p> : null}
      {state === "failed" ? (
        <p className="text-sm font-bold text-phx-warn">Phoenix cannot show this file. It may be damaged, so scan the paper again.</p>
      ) : null}
      <div className="space-y-3" ref={holderRef} />
      {state === "ready" && pageCount > PAGES_SHOWN ? (
        <p className="mt-3 text-sm font-bold text-phx-ink-soft">
          The first {PAGES_SHOWN} of {pageCount} pages. The whole file is filed.
        </p>
      ) : null}
    </div>
  );
}
