// ─────────────────────────────────────────────────────────────────────────────────────────────
// The office scanner's inbox, the reading half: one scanned file in, whose paper it is and which paper it is out.
// It goes through the one AI door like every other hiring paper (`document-reader.ts`), and asks only what filing
// needs: the paper, the person's name and national ID, whether it is signed, and whether the file holds one paper.
// Pay, addresses and every other fact on the paper are never asked for. Nothing here throws.
// ─────────────────────────────────────────────────────────────────────────────────────────────

import { PDFDocument } from "pdf-lib";

import { createOpenAiResponseText, hasAiApiKey, OPENAI_ROUTE_BUDGET_MS } from "@/lib/ai/openai-client";
import { parseAiJson } from "@/lib/ai/parse-ai-json";
import { cleanNationalId } from "@/lib/hiring-documents/document-reader";
import { SCAN_MAX_READ_PAGES, type ScanRead } from "@/lib/hiring-documents/scan-match";
import { containsArabicLetter } from "@/lib/text/arabic-fold";

/** One checklist slot as the reader is told about it. */
export type ScanReaderSlot = {
  description: string | null;
  hiringPackDocument: string | null;
  id: string;
  joiningFormUpload: string | null;
  name: string;
};

/**
 * What each paper is called on the paper itself, by the slot's own key and never by its name, which HR can edit.
 * A slot with no key here is described by its name and description alone.
 */
const PAPER_TITLES: Record<string, string> = {
  birth_certificate: "شهادة ميلاد / قيد ميلاد",
  clearanceCompany: "إخلاء طرف شركة — the EMPLOYEE declares having received the final settlement and releases the company",
  clearanceEmployee: "إخلاء طرف موظف — the COMPANY's departments sign that the employee is clear",
  contract: "عقد عمل — an employment contract between Sato Pharma and the employee",
  criminal_record: "صحيفة الحالة الجنائية / فيش وتشبيه",
  form1: "نموذج 1 تأمينات — طلب اشتراك مؤمن عليه / إخطار ببدء الاشتراك",
  form6: "نموذج 6 تأمينات — إخطار بانتهاء اشتراك مؤمن عليه, filed by Sato Pharma for its own leaver",
  graduation_certificate: "شهادة تخرج / شهادة مؤقتة / بيان نجاح",
  insurance_print: "برنت التأمينات / بيان الاشتراكات from the National Organization for Social Insurance",
  medical_check: "كشف طبي / نموذج 111 تأمين صحي",
  military_status: "شهادة أداء الخدمة العسكرية / إعفاء / تأجيل / موقف من التجنيد",
  mutualTermination: "نموذج إنهاء علاقة العمل بالتوافق بين الطرفين",
  national_id: "بطاقة تحقيق الشخصية — the national ID card, front or back, or a copy of both",
  nda: "إقرار وتعهد بعدم إفشاء المعلومات والأسرار التجارية",
  photo: "personal photographs, with no document around them",
  previous_employer_clearance: "إخلاء طرف or نموذج 6 issued by a company OTHER than Sato Pharma, the previous employer",
  resignation: "طلب استقالة",
  work_record: "كعب العمل / شهادة قيد from a labour office",
};

const INSTRUCTIONS = [
  "You sort scanned personnel papers of Sato Pharma (ساتو فارما), an Egyptian company, so each one is filed under the right employee.",
  "You are given one scanned file and the list of paper types the company files. Answer as JSON.",
  "paper: the code of the one type this file is, or null when none fits. paper_certain: true only when the paper's own title or layout shows which type it is.",
  "person_name_ar / person_name_en: the full name of the EMPLOYEE the paper is about, exactly as printed or written, in Arabic and in English; null for a spelling that is not on the paper.",
  "On a contract the employee is the SECOND party (الطرف الثاني). Never return the company's representative, a manager, a witness, an official, a doctor, a parent or a previous employer.",
  "On a birth certificate the person is the child, never the father or the mother.",
  "national_id: that same person's 14-digit national number (الرقم القومي) in Western digits, or null when it is not printed in full. Never another person's number, and never guess a digit.",
  "signed: true only when there is a handwritten signature or fingerprint on it. A printed name or an empty signature line is not a signature.",
  "several_papers: true when the file holds papers of more than one type, or papers of more than one person. The two sides of a card, and all pages of one form or contract, are ONE paper.",
].join(" ");

const NULLABLE_STRING = { type: ["string", "null"] as const };
const PROPERTIES = {
  national_id: NULLABLE_STRING,
  paper: NULLABLE_STRING,
  paper_certain: { type: "boolean" as const },
  person_name_ar: NULLABLE_STRING,
  person_name_en: NULLABLE_STRING,
  several_papers: { type: "boolean" as const },
  signed: { type: "boolean" as const },
};
const TEXT_FORMAT = {
  format: {
    name: "scanned_paper",
    schema: { additionalProperties: false, properties: PROPERTIES, required: Object.keys(PROPERTIES), type: "object" as const },
    strict: true as const,
    type: "json_schema" as const,
  },
};

/** The slots as the reader sees them: short codes, because a model copies "P7" back exactly and a long id it does not. */
export function describeSlots(slots: readonly ScanReaderSlot[]): { idOf: Map<string, string>; text: string } {
  const idOf = new Map<string, string>();
  const lines = slots.map((slot, index) => {
    const code = `P${index + 1}`;
    idOf.set(code, slot.id);
    const title = PAPER_TITLES[slot.hiringPackDocument ?? ""] ?? PAPER_TITLES[slot.joiningFormUpload ?? ""];
    return `${code} = ${[slot.name.trim(), title, title ? null : slot.description?.trim()].filter(Boolean).join(" — ")}`;
  });
  return { idOf, text: lines.join("\n") };
}

function name(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return clean.length >= 3 && clean.length <= 120 ? clean : null;
}

/** The model's answer, cleaned. Null when it is not an answer at all. */
export function normalizeScanRead(raw: unknown, idOf: ReadonlyMap<string, string>): ScanRead | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const documentId = typeof value.paper === "string" ? (idOf.get(value.paper.trim().toUpperCase()) ?? null) : null;
  const nameAr = name(value.person_name_ar);
  return {
    documentCertain: value.paper_certain === true,
    documentId,
    nameAr: nameAr && containsArabicLetter(nameAr) ? nameAr : null,
    nameEn: name(value.person_name_en),
    nationalId: cleanNationalId(value.national_id) || null,
    // Only a clear "no" lets a file through as one paper.
    severalPapers: value.several_papers !== false,
    signed: value.signed === true,
  };
}

/** The pages to read. A long file is cut to its opening pages, and `decideScan` never files one of those alone. */
export async function openScan(file: { bytes: Buffer; contentType: string }): Promise<{ bytes: Buffer; pageCount: number }> {
  if (file.contentType !== "application/pdf") return { bytes: file.bytes, pageCount: 1 };
  const source = await PDFDocument.load(file.bytes);
  const pageCount = source.getPageCount();
  if (pageCount <= SCAN_MAX_READ_PAGES) return { bytes: file.bytes, pageCount };
  const opening = await PDFDocument.create();
  for (const page of await opening.copyPages(source, [0, 1])) opening.addPage(page);
  return { bytes: Buffer.from(await opening.save()), pageCount };
}

/** Reads one scanned file. Null when it could not be read. Never throws. */
export async function readScan(file: { bytes: Buffer; contentType: string }, slots: readonly ScanReaderSlot[]): Promise<ScanRead | null> {
  if (!hasAiApiKey() || slots.length === 0) return null;
  const { idOf, text } = describeSlots(slots);
  const dataUrl = `data:${file.contentType};base64,${file.bytes.toString("base64")}`;
  const part =
    file.contentType === "application/pdf"
      ? { file_data: dataUrl, filename: "scan.pdf", type: "input_file" as const }
      : { detail: "high" as const, image_url: dataUrl, type: "input_image" as const };
  try {
    const response = await createOpenAiResponseText({
      input: [{ content: [{ text: `The paper types:\n${text}`, type: "input_text" as const }, part], role: "user" as const }],
      instructions: INSTRUCTIONS,
      maxOutputTokens: 2_000,
      purpose: "hiring-scan-inbox",
      reasoning: { effort: "low" },
      text: TEXT_FORMAT,
      timeoutMs: OPENAI_ROUTE_BUDGET_MS,
    });
    return normalizeScanRead(parseAiJson(response.outputText), idOf);
  } catch {
    return null; // The AI door records its own failure; the screen asks for the person and the paper.
  }
}
