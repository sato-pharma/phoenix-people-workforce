// ─────────────────────────────────────────────────────────────────────────────────────────────────
// THE APPOINTMENT-DOCUMENTS RECEIPT PRINTS ITS BOXES FROM HIRING DOCUMENTS.
//
// The owner, 2026-12-17, on «إيصال استلام مسوغات التعيين»: the papers the joiner handed in are
// already uploaded and ticked in Hiring Documents, so the receipt he signs should print ready —
// "howa raf3 eh, ttb3 gahza" (what did he upload; print it ready).
//
// Until now every verdict box printed blank, because Phoenix held no register of which papers were
// handed over. Hiring Documents IS that register now: a file in the slot, or the checklist's own
// submitted / missing answer for the person. So each line of the receipt is tied to ONE checklist
// slot by the slot's stable `joining_form_upload` key — never by its free-text name, which an admin
// can retitle — and its box is ticked from that slot alone:
//
//   a file on file, or the checklist says submitted   → متوفر
//   the checklist says missing (and no file)          → غير متوفر
//   military status for a woman                       → لا ينطبق
//   anything else (pending, no answer, no slot)       → blank, completed at the desk with the paper
//
// A LINE WITH NO SLOT STAYS BLANK. Five of the twelve have none today: the insurance stamp (the
// insurance PRINT slot is a different paper), the driving licence, the syndicate card and the
// health certificate. Ticking them from a guess would assert on a signed form that a paper was seen.
//
// Pure and browser-safe: the screen preview and the print both draw the paper through it, and
// `testTheChecklistBoxesAreAlwaysEmpty` in `tests/hr-forms-house-papers.test.ts` pins it.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The receipt this applies to. An archived version would keep printing as it was signed. */
export const APPOINTMENT_RECEIPT_TEMPLATE_ID = "appointment-docs-receipt-v1";

/**
 * The receipt's line numbers, each tied to the Hiring Documents slot holding that paper, by the
 * slot's `joining_form_upload` key. Lines not listed have no slot and print blank.
 */
export const APPOINTMENT_RECEIPT_ROW_UPLOADS: Readonly<Record<string, string>> = {
  "1": "graduation_certificate", // أصل المؤهل الدراسي
  "2": "birth_certificate", // أصل شهادة الميلاد
  "3": "military_status", // أصل الموقف من التجنيد
  "4": "national_id", // صورة بطاقة الرقم القومي
  "6": "criminal_record", // صحيفة الحالة الجنائية
  "7": "photo", // صور شخصية حديثة
  "8": "work_record", // كعب العمل
  "9": "medical_check", // نموذج 111 كشف طبي
};

/** Where one checklist slot stands for one person. */
export type AppointmentPaperStanding = {
  /** The checklist's answer for this person, or null when nobody has answered. */
  status: "pending" | "submitted" | "missing" | null;
  /** How many files are uploaded in the slot for this person. */
  files: number;
};

/** Every slot with a `joining_form_upload` key, by that key, for one person. */
export type AppointmentPapers = Readonly<Record<string, AppointmentPaperStanding>>;

/** The receipt's three columns, in the paper's own order: متوفر · غير متوفر · لا ينطبق. */
export type ReceiptVerdict = 0 | 1 | 2;

/**
 * The column to tick on one line of the receipt, or null to leave the line blank.
 *
 * `papers` null means the register could not be read: every box prints blank, as it always did,
 * rather than claiming a paper is missing because a read failed.
 */
export function appointmentReceiptVerdict(
  rowNumber: string,
  papers: AppointmentPapers | null | undefined,
  gender: string | null | undefined,
): ReceiptVerdict | null {
  if (!papers) return null;
  const key = APPOINTMENT_RECEIPT_ROW_UPLOADS[rowNumber];
  if (!key) return null;
  const standing = papers[key];
  if (standing && (standing.files > 0 || standing.status === "submitted")) return 0;
  // Military service is a man's obligation in Egypt; for a woman the line does not apply, whatever
  // the checklist says, unless she handed something in (above).
  if (key === "military_status" && (gender ?? "").trim().toLowerCase() === "female") return 2;
  if (standing?.status === "missing") return 1;
  return null;
}

/** Every line's verdict, by line number, for the receipt template; empty for any other paper. */
export function appointmentReceiptVerdicts(
  templateId: string,
  rowNumbers: readonly string[],
  papers: AppointmentPapers | null | undefined,
  gender: string | null | undefined,
): Record<string, ReceiptVerdict> {
  const verdicts: Record<string, ReceiptVerdict> = {};
  if (templateId !== APPOINTMENT_RECEIPT_TEMPLATE_ID) return verdicts;
  for (const row of rowNumbers) {
    const verdict = appointmentReceiptVerdict(row, papers, gender);
    if (verdict !== null) verdicts[row] = verdict;
  }
  return verdicts;
}
