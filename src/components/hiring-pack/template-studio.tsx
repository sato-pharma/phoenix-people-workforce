"use client";

// COMPANY TEMPLATES — upload a document, give it a name and say who it is for, and it becomes a
// paper this system prints.
//
// The owner's instruction, 2026-09-03: "I am able to upload any document and give it a name and a
// role. And after that, it's in the system. So to add another template, any other workflow, is done
// inside the system UI instead of giving it to you and you making it from the code."
//
// ─────────────────────────────────────────────────────────────────────────────────────────────
// A PDF IS RASTERISED HERE, IN THE BROWSER, and that is the load-bearing decision. `renderSheet`
// puts a document's artwork in an `<img src>`, so every page has to become an image before it can be
// a template. Doing it on the server would mean a native image dependency in the server bundle, and
// this repository has already been taken down once by a top-level `import sharp` 500ing a whole page
// when its `.so` was missing. The browser has canvas already, and pdf.js is already shipped here for
// the CV preview.
//
// THE PAGE SIZE COMES FROM THE PDF ITSELF, in points, off its own page box — never guessed and never
// derived from the pixel size. Every coordinate in the field layer is in points; a page size that is
// out by a few percent is not a visible error, it is a signature box that lands slightly over a
// printed rule on four hundred documents. An image has no page box, so an image gets a size picker
// with the aspect-matched preset preselected and the number visible before it is saved.
// ─────────────────────────────────────────────────────────────────────────────────────────────

import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileImage,
  FileUp,
  Loader2,
  PencilLine,
  Printer,
  RefreshCw,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";

import { AdminCallout, AdminTableShell } from "@/components/admin/admin-design-system";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CompanyTemplates, StoredTemplate } from "@/components/hiring-pack/use-company-templates";
import { asPrintableDocument, type PrintableDocument } from "@/lib/hiring-pack/document-registry";
import {
  CUSTOM_TEMPLATE_GROUP_LABELS,
  CUSTOM_TEMPLATE_GROUP_NOTES,
  CUSTOM_TEMPLATE_GROUPS,
  CUSTOM_TEMPLATE_MAX_COPIES,
  CUSTOM_TEMPLATE_MAX_PAGES,
  CUSTOM_TEMPLATE_PAGE_PRESETS,
  CUSTOM_TEMPLATE_PRINT_SIDES,
  CUSTOM_TEMPLATE_PRINT_SIDES_LABELS,
  CUSTOM_TEMPLATE_PRINT_SIDES_NOTES,
  describePrintInstruction,
  pagePresetFor,
  roundPoints,
  type CustomTemplateContentType,
  type CustomTemplateGroup,
  type CustomTemplatePrintSides,
} from "@/lib/hiring-pack/custom-templates";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";

const inputClassName =
  "h-10 rounded-xl border-phx-line bg-white/95 text-sm shadow-sm focus:border-phx-accent-line focus:ring-phx-accent/15";
const labelClassName =
  "mb-1.5 block text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft";

/**
 * What the browser draws a PDF page at, in dots to the inch.
 *
 * TWO HUNDRED, chosen against the two failures on either side of it. Below about 150 a scanned
 * form's printed rules go soft and the paper looks photocopied; above 300 a single A4 page is
 * several megabytes and a four-page form stops fitting in one request. Two hundred puts an A4 page
 * at 1654 × 2339, which prints indistinguishably from the original at arm's length.
 */
const RASTER_DPI = 200;

/** The fallback if the whole template is too large at 200 — still legible, roughly half the bytes. */
const RASTER_DPI_FALLBACK = 140;

/** Matches the route's own cap. Both exist so the refusal is a sentence, not a 413. */
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;

/** Never draw a page larger than this on its long edge, whatever the dpi arithmetic asks for. */
const MAX_RASTER_EDGE_PX = 4000;

type RasterPage = {
  blob: Blob;
  contentType: CustomTemplateContentType;
  widthPx: number;
  heightPx: number;
  /** For the thumbnail. Revoked when the draft is cleared — see the effect below. */
  previewUrl: string;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A page size in points, said the way somebody holding the paper would check it. */
function describePageSize(widthPt: number, heightPt: number): string {
  const preset = pagePresetFor(widthPt, heightPt);
  const named = preset ? CUSTOM_TEMPLATE_PAGE_PRESETS.find((entry) => entry.id === preset) : null;
  const mm = `${Math.round((widthPt / 72) * 25.4)} × ${Math.round((heightPt / 72) * 25.4)} mm`;
  return named ? `${named.label.split(" — ")[0]} · ${mm}` : `${widthPt} × ${heightPt} pt · ${mm}`;
}

/**
 * Draw every page of a PDF to a PNG, and read the page size off the PDF's own page box.
 *
 * pdf.js — the library AND its worker — is loaded as a plain static asset from `public/pdfjs/`
 * through a NATIVE dynamic import, with `webpackIgnore` stopping the bundler from touching it. That
 * is not incidental: `pdfjs-dist` ships as a prebuilt ESM bundle with its own internal module
 * system, and letting this app's webpack re-bundle it throws `TypeError: Object.defineProperty
 * called on non-object` during evaluation. `wasmUrl` points at the decoders pdf.js 6 keeps outside
 * its JS bundle — JBIG2/CCITTFax, JPEG2000, ICC — without which a scanned page rasterises blank.
 * All of this is the CV preview's hard-won configuration, reused verbatim — see
 * `cv-preview-modal.tsx` for the full account, including why `isEvalSupported` is gone.
 */
async function rasterisePdf(
  file: File,
  dpi: number,
): Promise<{ pages: RasterPage[]; widthPt: number; heightPt: number }> {
  const pdfjsUrl = "/pdfjs/pdf.min.mjs";
  const pdfjsLib = (await import(/* webpackIgnore: true */ pdfjsUrl)) as typeof import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data: bytes, wasmUrl: "/pdfjs/wasm/" }).promise;

  if (doc.numPages > CUSTOM_TEMPLATE_MAX_PAGES) {
    throw new Error(
      `That PDF has ${doc.numPages} pages. A template can have at most ${CUSTOM_TEMPLATE_MAX_PAGES}.`,
    );
  }

  const pages: RasterPage[] = [];
  let widthPt = 0;
  let heightPt = 0;

  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);

    // Scale 1 is the PDF's own units, which ARE points. This is the page box, read rather than
    // guessed — the whole reason a PDF is the better thing to upload.
    const natural = page.getViewport({ scale: 1 });
    if (pageNumber === 1) {
      widthPt = roundPoints(natural.width);
      heightPt = roundPoints(natural.height);
    }

    const wanted = dpi / 72;
    const longest = Math.max(natural.width, natural.height) * wanted;
    const scale = longest > MAX_RASTER_EDGE_PX ? (MAX_RASTER_EDGE_PX / Math.max(natural.width, natural.height)) : wanted;

    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    // `intent: "print"` IS THE FIX FOR A TAB NOBODY IS LOOKING AT, and it was measured rather
    // than guessed. pdf.js schedules the continuation of a DISPLAY render through
    // `requestAnimationFrame` (`InternalRenderTask._scheduleNext`), and a browser stops calling
    // rAF entirely in a tab that is not painting. So somebody who starts a large scan uploading
    // and then switches windows — the ordinary thing to do while waiting — gets "Reading the
    // document…" forever, with no error to explain it. With rAF stubbed out in a live page, a
    // display render did not finish in 6 seconds; the same page at print intent finished in 79ms.
    // Print intent is also what this actually is: artwork for a paper the company prints.
    await page.render({ canvas, intent: "print", viewport }).promise;

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/png");
    });
    if (!blob) throw new Error(`Page ${pageNumber} could not be converted to an image.`);

    pages.push({
      blob,
      contentType: "image/png",
      heightPx: canvas.height,
      previewUrl: URL.createObjectURL(blob),
      widthPx: canvas.width,
    });
  }

  return { heightPt, pages, widthPt };
}

/** One image file as a single-page template. Its intrinsic pixel size is read, not assumed. */
async function readImageFile(file: File): Promise<RasterPage> {
  const contentType = file.type.toLowerCase();
  if (contentType !== "image/png" && contentType !== "image/jpeg" && contentType !== "image/webp") {
    throw new Error("Upload a PDF, or a PNG, JPG or WEBP image.");
  }

  const previewUrl = URL.createObjectURL(file);
  const size = await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ height: image.naturalHeight, width: image.naturalWidth });
    image.onerror = () => reject(new Error("That image could not be read."));
    image.src = previewUrl;
  });

  return {
    blob: file,
    contentType: contentType as CustomTemplateContentType,
    heightPx: size.height,
    previewUrl,
    widthPx: size.width,
  };
}

/**
 * The preset an image's shape is closest to, so the picker opens on the right answer.
 *
 * By ASPECT RATIO, because that is all an image tells us. A 2480 × 3508 scan is A4 at 300dpi and a
 * 2550 × 3300 scan is US Letter at 300dpi, and the only difference visible from the pixels is the
 * ratio — 1.414 against 1.294.
 */
function presetForAspect(widthPx: number, heightPx: number) {
  if (widthPx <= 0 || heightPx <= 0) return CUSTOM_TEMPLATE_PAGE_PRESETS[0];
  const ratio = heightPx / widthPx;
  let best: (typeof CUSTOM_TEMPLATE_PAGE_PRESETS)[number] = CUSTOM_TEMPLATE_PAGE_PRESETS[0];
  let bestGap = Number.POSITIVE_INFINITY;
  for (const preset of CUSTOM_TEMPLATE_PAGE_PRESETS) {
    const gap = Math.abs(preset.heightPt / preset.widthPt - ratio);
    if (gap < bestGap) {
      best = preset;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * THE LIST ARRIVES; IT IS NOT FETCHED HERE — see `use-company-templates.ts` for why.
 *
 * An uploaded template now appears in the package tab above as well as in this panel, so the fetch
 * belongs to whatever owns both. Two components reading the same endpoint would be two lists that
 * silently disagree the moment one of them uploads something.
 *
 * WHO MAY ADD ONE IS STILL THE SERVER'S ANSWER, carried on `canManage` in that same reply, rather
 * than a role plumbed down through a component that is only about templates.
 */
type TemplateStudioProps = {
  /** The uploaded templates, and whether this viewer may change them. One fetch, shared. */
  companyTemplates: CompanyTemplates;
  /**
   * Whether an employee is chosen upstairs.
   *
   * A template on its own is a blank form — opening it means filling it WITH somebody, so the two
   * buttons are offered only once there is a somebody. Shown disabled rather than hidden, because a
   * control that vanishes teaches nothing and one that explains itself teaches the next step.
   */
  employeeSelected: boolean;
  onPreview: (document: PrintableDocument, versionId: string) => void;
  onPrint: (document: PrintableDocument, versionId: string) => void;
};

export function TemplateStudio({
  companyTemplates,
  employeeSelected,
  onPreview,
  onPrint,
}: TemplateStudioProps) {
  const { canManage, error: listError, loaded, reload: loadTemplates, templates } = companyTemplates;
  const [open, setOpen] = useState(false);
  /**
   * A row that could not be OPENED, which is not the same as a list that could not be READ.
   *
   * Kept separate from the hook's `error` on purpose: that one is about the fetch and clears when
   * the fetch succeeds, while this one is about one template's own document id and would be wiped
   * by the next successful reload — taking the only explanation of why a button did nothing with
   * it. Both are shown in the same place; only their lifetimes differ.
   */
  const [openError, setOpenError] = useState<string | null>(null);

  /**
   * The template this upload REPLACES, or null when it is a new one.
   *
   * ─────────────────────────────────────────────────────────────────────────────────────────────
   * ONE FORM, TWO JOBS, and that is deliberate rather than lazy. Replacing a paper asks for exactly
   * what adding one asks for — the artwork, the name, the group, how many copies, who may print it —
   * so a second form would be the same fields twice, drifting apart the first time either is edited.
   * What changes is the destination, and this holds it.
   *
   * IT HOLDS THE WHOLE TEMPLATE, not just its key, because the panel has to show WHICH paper is
   * about to be superseded and at what version. "Replacing" with no name on screen is how somebody
   * replaces the wrong document.
   */
  const [replacing, setReplacing] = useState<StoredTemplate | null>(null);

  const [pages, setPages] = useState<RasterPage[]>([]);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [note, setNote] = useState("");
  // "other" is where an unsorted paper honestly belongs, so it is the starting answer rather than a
  // blank that has to be filled in before the button works.
  const [group, setGroup] = useState<CustomTemplateGroup>("other");
  /*
    HOW MANY COPIES, AND ONE SIDE OR TWO — the owner, 2026-09-04.

    Held as a STRING, like every other number on this form. A number input's value is a string while
    it is being typed, and an empty box is a real state a person passes through on the way from 1 to
    2. Storing a number here would force a 0 or a NaN into that moment, which then renders as "0" in
    the box the instant they clear it.
  */
  const [defaultCopies, setDefaultCopies] = useState("1");
  const [printSides, setPrintSides] = useState<CustomTemplatePrintSides>("single");
  const [widthPt, setWidthPt] = useState("");
  const [heightPt, setHeightPt] = useState("");
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  /**
   * Open an uploaded template on the employee chosen upstairs — in the editor, or straight to print.
   *
   * `template.document` arrives from the server as a plain string, so it is NARROWED here rather
   * than cast: `asPrintableDocument` validates the uuid inside it, the same check the print route
   * makes and the same one the database constraint makes. A row that cannot narrow is a row nothing
   * could print, and saying so is better than opening an editor onto a paper that will 404.
   *
   * THE VERSION PASSED IS THE ROW'S OWN ID, never the key. The field layer is scoped to a version,
   * which is what keeps a box placed on v2 off the v1 somebody has already signed.
   */
  const openTemplate = useCallback(
    (template: StoredTemplate, how: "preview" | "print") => {
      const document = asPrintableDocument(template.document);
      if (!document) {
        setOpenError(
          `"${template.name}" cannot be opened — its document id is not one this system recognises.`,
        );
        return;
      }
      setOpenError(null);
      if (how === "print") onPrint(document, template.id);
      else onPreview(document, template.id);
    },
    [onPreview, onPrint],
  );

  /**
   * Show or hide the list.
   *
   * NO LONGER FETCHES ANYTHING. The list is read once by `useCompanyTemplates` above this component
   * and passed in, because the package tabs show the same templates and two fetches would be two
   * lists that disagree after an upload. Opening this panel is now only a disclosure.
   */
  const toggle = useCallback(() => setOpen((current) => !current), []);

  /**
   * Object URLs are revoked when the draft they belong to goes.
   *
   * Each preview holds a blob of a few megabytes alive until it is released, and a person trying
   * three scans before picking one would otherwise leave three whole templates in memory with
   * nothing pointing at them.
   */
  const revokeDraft = useCallback((drafts: RasterPage[]) => {
    for (const page of drafts) URL.revokeObjectURL(page.previewUrl);
  }, []);

  const clearDraft = useCallback(() => {
    setPages((current) => {
      revokeDraft(current);
      return [];
    });
    setSourceName(null);
    setName("");
    setNameAr("");
    setNote("");
    setDefaultCopies("1");
    setPrintSides("single");
    setGroup("other");
    setWidthPt("");
    setHeightPt("");
    setReplacing(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [revokeDraft]);

  /**
   * Start replacing one template's artwork: same form, aimed at an existing paper.
   *
   * EVERYTHING EXCEPT THE ARTWORK IS PRE-FILLED from the version being replaced, because a
   * replacement is the same paper corrected. Blanking the name and the group would mean re-answering
   * questions that already have answers, and the answer most likely to be re-typed slightly
   * differently is the name — which is what everybody reads to tell two templates apart.
   *
   * THE PAGES ARE NOT PRE-FILLED, and cannot be: the whole point is new artwork. `clearDraft` runs
   * first so a half-finished upload for a different document cannot be sent to this one.
   */
  const beginReplace = useCallback(
    (template: StoredTemplate) => {
      clearDraft();
      setReplacing(template);
      setName(template.name);
      setNameAr(template.nameAr ?? "");
      setNote(template.note ?? "");
      setGroup(template.group);
      setDefaultCopies(String(template.defaultCopies));
      setPrintSides(template.printSides);
      setWidthPt(String(roundPoints(template.pageWidthPt)));
      setHeightPt(String(roundPoints(template.pageHeightPt)));
      setError(null);
      setNotice(null);
      setOpen(true);
    },
    [clearDraft],
  );

  const totalBytes = useMemo(
    () => pages.reduce((sum, page) => sum + page.blob.size, 0),
    [pages],
  );

  const onFileChosen = useCallback(
    async (file: File | null) => {
      if (!file) return;
      setError(null);
      setNotice(null);
      setReading(true);
      try {
        setPages((current) => {
          revokeDraft(current);
          return [];
        });

        if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
          let result = await rasterisePdf(file, RASTER_DPI);
          let size = result.pages.reduce((sum, page) => sum + page.blob.size, 0);

          // A second pass at a lower resolution, rather than a refusal. A ten-page scanned form is a
          // real thing to upload, and telling somebody their document is too large without doing the
          // one thing that would fix it is a worse answer than a slightly softer page.
          if (size > MAX_TOTAL_BYTES) {
            revokeDraft(result.pages);
            result = await rasterisePdf(file, RASTER_DPI_FALLBACK);
            size = result.pages.reduce((sum, page) => sum + page.blob.size, 0);
            if (size > MAX_TOTAL_BYTES) {
              revokeDraft(result.pages);
              throw new Error(
                `That document is ${formatBytes(size)} even at reduced resolution — larger than the 32 MB a template may be. Split it into two templates.`,
              );
            }
            setNotice(
              `Converted at ${RASTER_DPI_FALLBACK} dpi instead of ${RASTER_DPI} — the document was too large at full resolution.`,
            );
          }

          setPages(result.pages);
          setWidthPt(String(result.widthPt));
          setHeightPt(String(result.heightPt));
        } else {
          const page = await readImageFile(file);
          const preset = presetForAspect(page.widthPx, page.heightPx);
          setPages([page]);
          setWidthPt(String(preset.widthPt));
          setHeightPt(String(preset.heightPt));
        }

        setSourceName(file.name);
        setName((current) => current || file.name.replace(/\.[^.]+$/, ""));
      } catch (cause) {
        setError(readFailureMessage(cause, "That file could not be read."));
      } finally {
        setReading(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [revokeDraft],
  );

  const save = useCallback(async () => {
    if (pages.length === 0) {
      setError("Choose a document first.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.set(
        "template",
        JSON.stringify({
          group,
          defaultCopies: Number(defaultCopies),
          printSides,
          name,
          nameAr: nameAr.trim() === "" ? null : nameAr,
          note: note.trim() === "" ? null : note,
          pageHeightPt: heightPt,
          pages: pages.map((page, index) => ({
            contentType: page.contentType,
            heightPx: page.heightPx,
            pageIndex: index,
            sizeBytes: page.blob.size,
            widthPx: page.widthPx,
          })),
          pageWidthPt: widthPt,
        }),
      );
      pages.forEach((page, index) => {
        form.append(`page-${index}`, page.blob, `page-${index}.png`);
      });
      // THE STABLE KEY, never the version id. `custom:<key>` is the document, so sending the key is
      // what keeps this the same paper — same print links, same field rules, one more version.
      if (replacing) form.set("replaces", replacing.key);

      const response = await fetch("/api/hiring-pack/custom-templates", {
        body: form,
        method: "POST",
      });
      const body = (await response.json().catch(() => null)) as
        | {
            message?: string;
            replaced?: {
              fieldsCopied?: number;
              fieldsDropped?: number;
              fieldsMessage?: string | null;
              previousVersion?: number;
            };
            template?: StoredTemplate;
          }
        | null;
      if (!response.ok) throw new Error(body?.message ?? `Could not save the template (${response.status}).`);

      const saved = body?.template;
      if (body?.replaced && saved) {
        // WHAT ACTUALLY HAPPENED TO THE FIELDS, said out loud. A replacement that silently loses a
        // layout looks identical to one that kept it until somebody prints the paper and finds it
        // blank, so the count is reported even when it is the boring number.
        const copied = body.replaced.fieldsCopied ?? 0;
        const dropped = body.replaced.fieldsDropped ?? 0;
        const parts = [
          `"${saved.name}" is now version ${saved.version}. Version ${body.replaced.previousVersion ?? saved.version - 1} is archived and still prints.`,
        ];
        if (copied > 0) parts.push(`${copied} field${copied === 1 ? "" : "s"} carried over.`);
        else parts.push("It had no fields to carry over.");
        if (dropped > 0) {
          parts.push(
            `${dropped} field${dropped === 1 ? " was" : "s were"} on a page the new artwork does not have, so ${dropped === 1 ? "it was" : "they were"} left behind.`,
          );
        }
        if (body.replaced.fieldsMessage) parts.push(body.replaced.fieldsMessage);
        setNotice(parts.join(" "));
      } else {
        setNotice(`"${saved?.name ?? name}" is in the system.`);
      }
      clearDraft();
      await loadTemplates();
    } catch (cause) {
      setError(saveFailureMessage(cause, "Could not save the template."));
    } finally {
      setSaving(false);
    }
  }, [
    clearDraft,
    defaultCopies,
    group,
    heightPt,
    loadTemplates,
    name,
    nameAr,
    note,
    pages,
    printSides,
    replacing,
    widthPt,
  ]);

  return (
    <AdminTableShell
      action={
        <Button
          aria-expanded={open}
          className="h-10 gap-2 rounded-xl"
          onClick={toggle}
          type="button"
          variant="outline"
        >
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          {open ? "Hide" : loaded ? `Show ${templates.length}` : "Show"}
        </Button>
      }
      description="A document uploaded here becomes a paper this system prints — no code, no deploy. A PDF is converted to images in your browser and its page size is read from the file itself."
      title="Company templates"
    >
      {!open ? null : (
        <div className="space-y-5 px-5 py-5 sm:px-6">
          {error ? (
            <AdminCallout tone="danger">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </AdminCallout>
          ) : null}
          {notice ? (
            <AdminCallout tone="success">
              <FileImage className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </AdminCallout>
          ) : null}

          {!loaded ? (
            <p className="text-sm text-phx-ink-faint">Reading the company templates…</p>
          ) : canManage ? (
            <div className="rounded-2xl border border-phx-line bg-white/70 p-4 sm:p-5">
              {/*
                WHICH PAPER IS ABOUT TO BE SUPERSEDED, named, before anything is chosen. The form
                looks identical either way, so without this the only difference between adding a
                template and replacing one is invisible — and replacing the wrong document is not
                undoable through this screen.
              */}
              {replacing ? (
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-phx-accent-line bg-phx-accent/5 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-black text-phx-ink">
                      Replacing “{replacing.name}” — version {replacing.version}
                    </p>
                    <p className="mt-1 text-phx-xs text-phx-ink-soft">
                      Choose the corrected document. It becomes version {replacing.version + 1} and
                      prints from then on; version {replacing.version} is archived, keeps its own
                      artwork and still prints for anything already signed against it. The fields you
                      have placed are copied onto the new version.
                    </p>
                  </div>
                  <Button
                    className="h-9 shrink-0 gap-2 rounded-xl"
                    disabled={saving}
                    onClick={clearDraft}
                    type="button"
                    variant="ghost"
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  className="h-10 gap-2 rounded-xl"
                  disabled={reading || saving}
                  onClick={() => fileInputRef.current?.click()}
                  type="button"
                  variant="outline"
                >
                  {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                  {reading ? "Reading the document…" : "Choose a PDF or image"}
                </Button>
                {sourceName ? (
                  <span className="text-sm text-phx-ink-soft">
                    {sourceName} · {pages.length} page{pages.length === 1 ? "" : "s"} ·{" "}
                    {formatBytes(totalBytes)}
                  </span>
                ) : (
                  <span className="text-sm text-phx-ink-faint">Nothing chosen yet.</span>
                )}
                {pages.length > 0 ? (
                  <Button
                    className="h-10 gap-2 rounded-xl"
                    disabled={saving}
                    onClick={clearDraft}
                    type="button"
                    variant="ghost"
                  >
                    <Trash2 className="h-4 w-4" />
                    Discard
                  </Button>
                ) : null}
                <input
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(event) => void onFileChosen(event.target.files?.[0] ?? null)}
                  ref={fileInputRef}
                  type="file"
                />
              </div>

              {pages.length > 0 ? (
                <>
                  {/* The pages, as they will print. Scrolls INSIDE its own strip — the page itself
                      never scrolls sideways (the fits-the-screen rule). */}
                  <div className="mt-4 flex gap-3 overflow-x-auto pb-2">
                    {pages.map((page, index) => (
                      <figure className="shrink-0" key={page.previewUrl}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- a blob: URL from
                            the user's own file; next/image cannot optimise one and would refuse it. */}
                        <img
                          alt={`Page ${index + 1}`}
                          className="h-40 w-auto rounded-lg border border-phx-line bg-white shadow-sm"
                          src={page.previewUrl}
                        />
                        <figcaption className="mt-1 text-center text-xs text-phx-ink-faint">
                          {index + 1} · {page.widthPx} × {page.heightPx} px
                        </figcaption>
                      </figure>
                    ))}
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className={labelClassName} htmlFor="template-name">
                        Name
                      </label>
                      <Input
                        className={inputClassName}
                        id="template-name"
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Medical insurance enrolment form"
                        value={name}
                      />
                    </div>
                    <div>
                      <label className={labelClassName} htmlFor="template-name-ar">
                        Name in Arabic
                      </label>
                      <Input
                        className={inputClassName}
                        dir="auto"
                        id="template-name-ar"
                        onChange={(event) => setNameAr(event.target.value)}
                        placeholder="استمارة الاشتراك في التأمين الطبي"
                        value={nameAr}
                      />
                    </div>
                    <div>
                      <label className={labelClassName} htmlFor="template-width">
                        Page width (points)
                      </label>
                      <Input
                        className={inputClassName}
                        id="template-width"
                        inputMode="decimal"
                        onChange={(event) => setWidthPt(event.target.value)}
                        value={widthPt}
                      />
                    </div>
                    <div>
                      <label className={labelClassName} htmlFor="template-height">
                        Page height (points)
                      </label>
                      <Input
                        className={inputClassName}
                        id="template-height"
                        inputMode="decimal"
                        onChange={(event) => setHeightPt(event.target.value)}
                        value={heightPt}
                      />
                    </div>
                    {/* WHICH PACKAGE THIS PRINTS IN — his request of 2026-09-04, "group documents
                        to hiring or resignation or other".

                        Three buttons rather than a <select>, for two reasons. The page already
                        switches between the New hires package and the Leaver package with a
                        segmented control, and a new control that does the same job should look like
                        the one beside it. And the fits-the-screen rule names a native <select> as
                        the one control that cannot be narrowed — three options each carrying a line
                        of explanation would either overflow a 375px screen or lose the explanation.
                        Buttons wrap.

                        The chosen/unchosen class pair is the exit-route picker's, verbatim
                        (`hiring-pack-manager.tsx`), so the two read as one system. The token is
                        `phx-accent`; there is NO `phx-orange` utility in this repo, so a
                        `border-phx-orange` compiles, ships and renders exactly nothing — which
                        on screen is a picker that appears not to respond to being clicked. */}
                    <div className="sm:col-span-2">
                      <span className={labelClassName}>Which package does this print in?</span>
                      <div className="mt-1 flex flex-wrap gap-2" role="group">
                        {CUSTOM_TEMPLATE_GROUPS.map((option) => {
                          const chosen = option === group;
                          return (
                            <button
                              aria-pressed={chosen}
                              className={[
                                "flex-1 basis-56 rounded-xl border px-3 py-2 text-left transition",
                                chosen
                                  ? "border-phx-accent-line bg-phx-accent/10 text-phx-ink shadow-sm"
                                  : "border-phx-line bg-white/95 text-phx-ink-2 hover:border-phx-accent-line",
                              ].join(" ")}
                              key={option}
                              onClick={() => setGroup(option)}
                              type="button"
                            >
                              <span className="block text-sm font-black">
                                {CUSTOM_TEMPLATE_GROUP_LABELS[option]}
                              </span>
                              <span className="mt-0.5 block text-xs font-semibold text-phx-ink-faint">
                                {CUSTOM_TEMPLATE_GROUP_NOTES[option]}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* HOW MANY COPIES AND HOW IT IS PRINTED — the owner, 2026-09-04: "tell him
                        that it is for example how many copies and it is only or face back".

                        Beside the note rather than inside it. The note has always been able to SAY
                        "two copies, double sided", and saying it did nothing: the template still
                        printed one copy. A note that describes behaviour the system does not have
                        reads as a setting, and the person who trusts it prints the wrong thing.

                        ONE OF THESE TWO IS ENFORCED AND THE OTHER IS AN INSTRUCTION, and the screen
                        says which is which rather than leaving them looking equally powerful. The
                        copy count is real — the print route lays out that many. Nothing in a browser
                        can set a printer to duplex, so the sided answer travels to a person. */}
                    <div>
                      <label className={labelClassName} htmlFor="template-copies">
                        How many copies
                      </label>
                      <Input
                        className={inputClassName}
                        id="template-copies"
                        inputMode="numeric"
                        max={CUSTOM_TEMPLATE_MAX_COPIES}
                        min={1}
                        onChange={(event) => setDefaultCopies(event.target.value)}
                        type="number"
                        value={defaultCopies}
                      />
                      <p className="mt-1 text-xs text-phx-ink-faint">
                        Printed this many times unless somebody types a different number.
                      </p>
                    </div>

                    <div>
                      <span className={labelClassName}>One side or two?</span>
                      <div className="mt-1 flex flex-wrap gap-2" role="group">
                        {CUSTOM_TEMPLATE_PRINT_SIDES.map((option) => {
                          const chosen = option === printSides;
                          return (
                            <button
                              aria-pressed={chosen}
                              className={[
                                "flex-1 basis-40 rounded-xl border px-3 py-2 text-left transition",
                                chosen
                                  ? "border-phx-accent-line bg-phx-accent/10 text-phx-ink shadow-sm"
                                  : "border-phx-line bg-white/95 text-phx-ink-2 hover:border-phx-accent-line",
                              ].join(" ")}
                              key={option}
                              onClick={() => setPrintSides(option)}
                              type="button"
                            >
                              <span className="block text-sm font-black">
                                {CUSTOM_TEMPLATE_PRINT_SIDES_LABELS[option]}
                              </span>
                              <span className="mt-0.5 block text-xs font-semibold text-phx-ink-faint">
                                {CUSTOM_TEMPLATE_PRINT_SIDES_NOTES[option]}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className={labelClassName} htmlFor="template-note">
                        What this paper is, for whoever reads the list next
                      </label>
                      <Input
                        className={inputClassName}
                        id="template-note"
                        onChange={(event) => setNote(event.target.value)}
                        placeholder="Signed at enrolment and filed with the insurer."
                        value={note}
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-phx-ink-faint">
                      {widthPt && heightPt
                        ? describePageSize(Number(widthPt), Number(heightPt))
                        : "Set the page size before saving."}
                    </p>
                    <Button
                      className="h-10 gap-2 rounded-xl"
                      disabled={saving || reading || name.trim() === ""}
                      onClick={() => void save()}
                      type="button"
                    >
                      {saving ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : replacing ? (
                        <RefreshCw className="h-4 w-4" />
                      ) : (
                        <Upload className="h-4 w-4" />
                      )}
                      {/*
                        THE BUTTON SAYS WHICH OF THE TWO THINGS IT DOES. The form is identical either
                        way, so a button reading "Add to the system" while a replacement is armed
                        tells somebody they are adding a paper when they are superseding one — and
                        superseding is not undoable from this screen. The version number is in the
                        label because that is the fact that makes it unmistakable.
                      */}
                      {saving
                        ? replacing
                          ? "Replacing…"
                          : "Saving…"
                        : replacing
                          ? `Replace with version ${replacing.version + 1}`
                          : "Add to the system"}
                    </Button>
                  </div>
                </>
              ) : null}
            </div>
          ) : (
            <AdminCallout>
              <FileImage className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Company templates are listed here. Adding one is a Super Admin action, because it
                changes what the system prints for everybody.
              </span>
            </AdminCallout>
          )}

          {listError ?? openError ? (
            <AdminCallout tone="warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{listError ?? openError}</span>
            </AdminCallout>
          ) : templates.length === 0 && loaded ? (
            <AdminCallout>
              <FileImage className="mt-0.5 h-4 w-4 shrink-0" />
              <span>No company templates yet. The ten documents above are the ones built in.</span>
            </AdminCallout>
          ) : (
            /* GROUPED, IN THE ORDER A CAREER RUNS — joining, leaving, then everything else, which
               is the same order the built-in documents are listed in above. A group with nothing in
               it is not shown: an empty heading reads as a thing that failed to load. */
            <div className="space-y-4">
              {/*
                SAYS WHY THE BUTTONS ARE OFF rather than leaving two dead controls to be puzzled
                over. A template is a blank form — opening one means filling it with somebody — so
                the missing piece is an employee, and naming it is the whole message.
              */}
              {!employeeSelected && templates.length > 0 ? (
                <AdminCallout>
                  <UserRound className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Choose an employee above to open or print a company template with their details.
                  </span>
                </AdminCallout>
              ) : null}
              {CUSTOM_TEMPLATE_GROUPS.filter((option) =>
                templates.some((template) => template.group === option),
              ).map((option) => (
                <section key={option}>
                  <h4 className="mb-1.5 text-phx-xs font-black uppercase tracking-wide text-phx-ink-faint">
                    {CUSTOM_TEMPLATE_GROUP_LABELS[option]}
                  </h4>
                  <ul className="divide-y divide-phx-line rounded-2xl border border-phx-line bg-white/70">
                    {templates.filter((template) => template.group === option).map((template) => (
                      <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start" key={template.id}>
                        {template.pages[0] ? (
                          // Streamed from a private bucket through an authenticated route, so
                          // next/image cannot fetch it. The directive goes on the line ABOVE the
                          // element with nothing between: `eslint-disable-next-line` disables the
                          // very next line, so a second comment line under it disables the COMMENT
                          // and leaves the element reported — which is what happened here.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            alt=""
                            className="h-24 w-auto shrink-0 rounded-lg border border-phx-line bg-white"
                            src={`/api/hiring-pack/template-artwork/${template.pages[0].id}`}
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-black text-phx-ink">{template.name}</span>
                            <Badge size="sm" tone="neutral">
                              v{template.version}
                            </Badge>
                            <Badge size="sm" tone={template.status === "current" ? "ok" : "neutral"}>
                              {template.status === "current" ? "Current" : "Archived"}
                            </Badge>
                          </div>
                          {template.nameAr ? (
                            <p className="mt-0.5 text-sm text-phx-ink-soft" dir="auto">
                              {template.nameAr}
                            </p>
                          ) : null}
                          <p className="mt-1 text-xs text-phx-ink-faint">
                            {template.pages.length} page{template.pages.length === 1 ? "" : "s"} ·{" "}
                            {describePageSize(template.pageWidthPt, template.pageHeightPt)}
                          </p>
                          {/* HOW IT PRINTS, on its own line rather than folded into the one above.
                              The line above describes the PAPER — how many sides it has and how big
                              they are. This one describes the JOB, and a reader scanning for "do I
                              need two of these" should not have to find it inside a size. */}
                          <p className="mt-0.5 text-xs font-semibold text-phx-ink-soft">
                            {describePrintInstruction({
                              defaultCopies: template.defaultCopies,
                              pageCount: template.pages.length,
                              printSides: template.printSides,
                            })}
                          </p>
                          {template.note ? (
                            <p className="mt-1 text-xs text-phx-ink-soft">{template.note}</p>
                          ) : null}
                        </div>
                        {/*
                          WHERE AN UPLOADED TEMPLATE BECOMES A PAPER SOMEBODY CAN USE.

                          Same two actions the built-in papers offer, and deliberately the same two
                          words: Open puts it in the editor, where every field starts unplaced and
                          "Add a box" is how each one reaches the page; Print asks the same route
                          for the same bytes without the preview flag.

                          `wrap` and `sm:ml-auto` rather than a fixed column: the golden rule is
                          that this page never scrolls sideways, so on a narrow screen the pair
                          drops under the name instead of pushing the row wider.
                        */}
                        <div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:shrink-0">
                          <Button
                            className="h-9 gap-1.5 rounded-lg"
                            disabled={!employeeSelected}
                            onClick={() => openTemplate(template, "preview")}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            <PencilLine className="h-3.5 w-3.5" />
                            Open
                          </Button>
                          <Button
                            className="h-9 gap-1.5 rounded-lg"
                            disabled={!employeeSelected}
                            onClick={() => openTemplate(template, "print")}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Print
                          </Button>
                          {/*
                            REPLACE — current versions only, and only for somebody who may upload.
                            An archived version has already been superseded; replacing it would have
                            to un-archive it first, and the honest action there is to replace
                            whatever is current instead. There is no Delete beside it on purpose:
                            the owner's archive rule, enforced by a database trigger, is that a
                            superseded paper is kept.
                          */}
                          {canManage && template.status === "current" ? (
                            <Button
                              className="h-9 gap-1.5 rounded-lg"
                              disabled={saving || reading}
                              onClick={() => beginReplace(template)}
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Replace
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </AdminTableShell>
  );
}
