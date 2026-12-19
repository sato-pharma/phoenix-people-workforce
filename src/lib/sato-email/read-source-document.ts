/**
 * Sato composer — reading the document the sender uploaded.
 *
 * The server half of `source-document.ts`: this is where pdf-parse, mammoth and word-extractor are
 * allowed to live. It reads the words out of a file and answers with them; it decides nothing about
 * the email, writes nothing, stores nothing, and the bytes never leave the request.
 *
 * Written here rather than reusing `extractRawTextFromFile` from the recruitment module, which does
 * the same two library calls: that file also top-level-imports the OpenAI client and the Supabase
 * admin client, and its errors are worded for a CV inbox ("This CV file type isn't supported"). The
 * pure decisions the two paths genuinely share — file kind, the text-layer threshold, the readable
 * character count — ARE shared, from `source-document.ts` and `cv-text-layer.ts`.
 */

import JSZip from "jszip";
import * as mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import WordExtractor from "word-extractor";

import { isLegacyDocBytes } from "@/lib/recruitment/cv-file-kind";
import {
  documentHtmlText,
  isPresentationPart,
  isWorkbookPart,
  presentationText,
  workbookText,
} from "@/lib/sato-email/office-text";
import {
  capSourceText,
  chooseSourceRoute,
  detectSatoSourceKind,
  htmlDocumentBody,
  htmlDocumentSubject,
  SATO_EMAIL_DOCUMENT_MAX_BYTES,
  type SatoAssistSource,
  type SatoSourceKind,
  tidySourceText,
} from "@/lib/sato-email/source-document";

export class SatoSourceDocumentError extends Error {
  code: "document_empty" | "document_too_large" | "document_unreadable" | "document_unsupported";

  constructor(code: SatoSourceDocumentError["code"], message: string) {
    super(message);
    this.name = "SatoSourceDocumentError";
    this.code = code;
  }
}

export type SatoSourceRead = {
  characters: number;
  kind: SatoSourceKind;
  source: SatoAssistSource;
  truncated: boolean;
};

async function pdfText(bytes: Buffer): Promise<string> {
  const parser = new PDFParse({ data: bytes });
  try {
    // parseHyperlinks for the same reason the CV path turns it on: a policy's own links live in the
    // PDF's annotations, not in its text layer, and an address the sender's document carries is an
    // address the assistant is allowed to keep. Without this they are dropped, and a draft that
    // reproduced one would be refused as a minted link.
    const result = await parser.getText({ parseHyperlinks: true });
    return result.text ?? "";
  } finally {
    await parser.destroy();
  }
}

async function wordText(bytes: Buffer): Promise<string> {
  // The bytes decide, never the label — a Word 97-2003 binary handed to mammoth dies with an
  // unreadable unzip error, and this corpus has files labelled both ways round.
  if (isLegacyDocBytes(bytes)) {
    const document = await new WordExtractor().extract(bytes);
    return document.getBody() ?? "";
  }
  // 🔴 HTML, NOT RAW TEXT (owner, 19 December 2026, gap 1). `extractRawText` put every table cell
  // on a line of its own, so a four-column rate card reached the assistant as forty loose figures,
  // and it dropped every link's address. The HTML keeps the rows and the addresses, and
  // `documentHtmlText` reads it back as lines and `| a | b |` rows. Pictures are left out at the
  // source: an inline logo is not words, and base64 of it would only be carried to be thrown away.
  const result = await mammoth.convertToHtml(
    { buffer: bytes },
    { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) },
  );
  return documentHtmlText(result.value ?? "");
}

/**
 * Unpacked, a workbook or a deck is many times its zipped size, and a crafted file can claim
 * gigabytes behind a few kilobytes. The parts read are counted BEFORE any is inflated, and a file
 * whose words would come to more than this is refused as damaged rather than unpacked.
 */
const MAX_UNZIPPED_BYTES = 60 * 1024 * 1024;

async function zipParts(bytes: Buffer, wanted: (name: string) => boolean): Promise<Map<string, string>> {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir && wanted(name));
  // `_data.uncompressedSize` is what the zip's own directory declares; jszip keeps it on a private
  // field, and it is the only figure available before inflating.
  const declared = names.reduce(
    (total, name) =>
      total + Number((zip.files[name] as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0),
    0,
  );
  if (declared > MAX_UNZIPPED_BYTES) throw new Error("too large unzipped");
  const parts = new Map<string, string>();
  let inflated = 0;
  for (const name of names) {
    const xml = await zip.files[name].async("string");
    inflated += xml.length;
    if (inflated > MAX_UNZIPPED_BYTES) throw new Error("too large unzipped");
    parts.set(name, xml);
  }
  return parts;
}

async function sheetText(bytes: Buffer): Promise<string> {
  return workbookText(await zipParts(bytes, isWorkbookPart));
}

async function slidesText(bytes: Buffer): Promise<string> {
  return presentationText(await zipParts(bytes, isPresentationPart));
}

/**
 * Reads one uploaded file and hands back what the assistant will work from.
 *
 * A PDF with no text layer is not an error: it becomes the picture route, where the file itself
 * goes to the model. The only genuine refusals are a file type that cannot be read at all, a file
 * bigger than the ceiling, and a file that is empty or holds nothing but whitespace.
 */
export async function readSatoSourceDocument(input: {
  bytes: Buffer;
  contentType: string;
  fileName: string;
}): Promise<SatoSourceRead> {
  const { bytes, contentType, fileName } = input;
  if (bytes.length === 0) {
    throw new SatoSourceDocumentError("document_empty", "That file is empty.");
  }
  if (bytes.length > SATO_EMAIL_DOCUMENT_MAX_BYTES) {
    throw new SatoSourceDocumentError(
      "document_too_large",
      `That file is larger than ${Math.round(SATO_EMAIL_DOCUMENT_MAX_BYTES / (1024 * 1024))} MB.`,
    );
  }

  const kind = detectSatoSourceKind(contentType, fileName);
  if (kind === "unsupported") {
    throw new SatoSourceDocumentError(
      "document_unsupported",
      "That file cannot be read. Upload a PDF, a Word, Excel or PowerPoint file, a web page, a text or CSV file, or a picture of the document.",
    );
  }
  if (kind === "heic") {
    // The composer converts an iPhone photo to JPEG before it leaves the sender's screen, so one
    // that arrives here as HEIC is one that browser could not open. The model cannot read HEIC.
    throw new SatoSourceDocumentError(
      "document_unsupported",
      "That iPhone photo could not be opened on this screen. Take a screenshot of it, or share it as a JPEG, and upload that.",
    );
  }

  // 🔴 HTML never joins the extraction below, and never meets `tidySourceText` or `capSourceText`.
  // Both of those are written for WORDS: one collapses runs of whitespace and strips direction
  // characters, the other cuts the text at a newline — and a cut inside a tag is a broken email.
  // An HTML file goes into the editor as it stands (owner, 2026-09-23: "i want to make as as it is
  // exactly"), so the file ceiling above is the only limit on it, and nothing here reads its words.
  if (kind === "html") {
    const raw = bytes.toString("utf8");
    const body = htmlDocumentBody(raw);
    if (!body.trim()) {
      throw new SatoSourceDocumentError("document_unreadable", "There is nothing in that page.");
    }
    const subject = htmlDocumentSubject(raw);
    return {
      characters: body.length,
      kind,
      source: {
        fileName: fileName.trim() || "document",
        route: chooseSourceRoute({ kind, text: body }),
        text: body,
        ...(subject ? { subject } : {}),
      },
      truncated: false,
    };
  }

  let extracted = "";
  if (kind === "pdf" || kind === "word" || kind === "sheet" || kind === "slides" || kind === "text") {
    try {
      extracted =
        kind === "pdf"
          ? await pdfText(bytes)
          : kind === "word"
            ? await wordText(bytes)
            : kind === "sheet"
              ? await sheetText(bytes)
              : kind === "slides"
                ? await slidesText(bytes)
                : bytes.toString("utf8");
    } catch {
      // A PDF that will not parse still has a page to look at, so it falls through to the picture
      // route rather than being refused. A Word or text file that will not open has nothing left.
      if (kind !== "pdf") {
        throw new SatoSourceDocumentError(
          "document_unreadable",
          "That file could not be opened. Save it again, or upload it as a PDF.",
        );
      }
    }
  }

  const { text, truncated } = capSourceText(tidySourceText(extracted));
  const route = chooseSourceRoute({ kind, text });

  if (route === "text" && !text) {
    throw new SatoSourceDocumentError("document_unreadable", "There are no words in that file.");
  }

  return {
    characters: route === "text" ? text.length : 0,
    kind,
    source: {
      fileName: fileName.trim() || "document",
      route,
      text: route === "text" ? text : "",
      ...(route === "picture"
        ? {
            file: {
              // The model picks its reader from the type, so a picture that arrived with no label
              // at all is handed over as the PDF or the JPEG the extension says it is.
              contentType: contentType?.trim() || (kind === "pdf" ? "application/pdf" : "image/jpeg"),
              data: bytes.toString("base64"),
            },
          }
        : {}),
    },
    truncated: route === "text" && truncated,
  };
}
