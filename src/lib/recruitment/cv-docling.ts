// Recruitment / ATS — reading a CV through Docling, when one is running.
//
// Docling (IBM, MIT) turns a PDF or Word file into clean reading-order text: two-column CVs come out one
// column at a time, tables stay rows, headings stay headings. pdf-parse reads a two-column CV across both
// columns line by line, which is where "Experience" and "Education" get interleaved before the screening
// reads them.
//
// DORMANT UNTIL `DOCLING_URL` IS SET — the base address of a docling-serve container
// (`quay.io/docling-project/docling-serve`), e.g. https://docling.example.com. `DOCLING_API_KEY`, when the
// container was started with DOCLING_SERVE_API_KEY, travels in `X-Api-Key`. Nothing else changes when it is
// blank: the bounded local reader (cv-text-isolation.ts) runs exactly as before.
//
// IT CAN ONLY EVER HELP. Any refusal, timeout, empty answer or text too short to be a CV returns null and the
// caller reads the file the old way, so a Docling outage can never cost an applicant their profile.
//
// A CV IS PERSONAL DATA: the address must be https (http only for localhost), so the file never crosses a
// network in the clear, and the container must be one this company runs — never a public demo instance.

import { countReadableCharacters, MIN_PDF_TEXT_LAYER_CHARS } from "@/lib/recruitment/cv-text-layer";
import { logError } from "@/lib/observability/log";

export const DOCLING_TIMEOUT_MS = 25_000;
export const DOCLING_CONVERT_PATH = "/v1/convert/file";

type Env = Record<string, string | undefined>;

/** The convert endpoint, or null when Docling is not set up or the address is not safe to send a CV to. */
export function doclingConvertUrl(env: Env = process.env): string | null {
  const raw = env.DOCLING_URL?.trim();
  if (!raw) return null;
  let base: URL;
  try {
    base = new URL(raw);
  } catch {
    return null;
  }
  const local = base.hostname === "localhost" || base.hostname === "127.0.0.1" || base.hostname === "[::1]";
  if (base.protocol !== "https:" && !(local && base.protocol === "http:")) return null;
  return `${base.origin}${base.pathname.replace(/\/+$/, "")}${DOCLING_CONVERT_PATH}`;
}

/** The text in docling-serve's answer, or null. Markdown keeps links as [text](url), which the rules read. */
export function doclingTextFromAnswer(answer: unknown): string | null {
  if (!answer || typeof answer !== "object") return null;
  const record = answer as { status?: unknown; document?: { md_content?: unknown; text_content?: unknown } };
  if (record.status !== undefined && record.status !== "success") return null;
  const text = record.document?.md_content ?? record.document?.text_content;
  if (typeof text !== "string") return null;
  return countReadableCharacters(text) >= MIN_PDF_TEXT_LAYER_CHARS ? text : null;
}

/** Docling's reading of one PDF or Word CV, or null — never throws. */
export async function readCvTextWithDocling(
  input: { bytes: Buffer; fileName: string; mimeType: string },
  options: { env?: Env; fetchImpl?: typeof fetch } = {},
): Promise<string | null> {
  const env = options.env ?? process.env;
  const url = doclingConvertUrl(env);
  if (!url) return null;
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(input.bytes)], { type: input.mimeType || "application/octet-stream" }), input.fileName || "cv");
  form.append("to_formats", "md");
  form.append("image_export_mode", "placeholder");
  const headers: Record<string, string> = { Accept: "application/json" };
  const key = env.DOCLING_API_KEY?.trim();
  if (key) headers["X-Api-Key"] = key;
  try {
    const res = await (options.fetchImpl ?? fetch)(url, {
      body: form,
      headers,
      method: "POST",
      signal: AbortSignal.timeout(DOCLING_TIMEOUT_MS),
    });
    if (!res.ok) {
      logError("Docling refused a CV", { labels: { event: "docling_refused", status: String(res.status) } });
      return null;
    }
    return doclingTextFromAnswer(await res.json().catch(() => null));
  } catch (error) {
    logError("Docling did not answer", { error, labels: { event: "docling_failed" } });
    return null;
  }
}
