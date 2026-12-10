// ─────────────────────────────────────────────────────────────────────────────────────────────
// The document reader: the hiring papers a joiner (or HR) files are read, and what the employee record still lacks is
// filled from them (owner, 10 Dec 2026: "add an ocr to read and extract data and put in employee records what's
// needed and the docs itself in hiring docs of the employee").
//
// WHAT IT READS, AND WHERE EACH VALUE GOES — every slot is found by its `joining_form_upload` key, never its name:
//   • graduation_certificate → qualification, university_name, college_major, senior_year (graduation year)
//   • birth_certificate      → birth_place; its national ID and birth date are CHECKED against the record
//   • work_record            → kaab_elamaal_number, kaab_elamaal_issuer, kaab_elamaal_issue_date
//   • insurance_print        → social_insurance_number; its national ID is CHECKED against the record
//   • military_status        → the status (completed / exempted / postponed), kept on the read only
//   • criminal_record        → issue date and whether it is clear, kept on the read only
// The national ID card is not read here: `id-card-name.ts` already reads its name.
//
// THREE RULES.
//   1. A BLANK FIELD ONLY. A value already on the record — typed by the candidate, by HR or by an import — is never
//      replaced. A paper that disagrees with the record about the national ID or the birth date names the field as a
//      mismatch for HR to look at; it corrects nothing.
//   2. THE READ IS KEPT, PER FILE, in public.employee_document_reads, so the same file is never read (or billed) twice
//      and the employee's Hiring Documents card shows what came from the papers. The national ID and the birth date
//      are never stored there: only whether they matched.
//   3. NOTHING HERE THROWS. A paper that cannot be read leaves an `unreadable` row and the field blank for HR, exactly as
//      before. An AI outage leaves no row, so the next filing reads it.
//
// The read goes through the one AI door (createOpenAiResponseText). The write names "document-reader" as the actor, so
// the employee change log says where the value came from.
// ─────────────────────────────────────────────────────────────────────────────────────────────

import { createOpenAiResponseText, hasAiApiKey, OPENAI_ROUTE_BUDGET_MS } from "@/lib/ai/openai-client";
import { parseAiJson } from "@/lib/ai/parse-ai-json";
import { downloadHiringDocumentFile } from "@/lib/hiring-documents/file-storage";
import { parseEgyptianNationalId } from "@/lib/hiring-pack/national-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** The slots the reader understands, by their `hiring_document_definitions.joining_form_upload` key. */
export const READABLE_DOCUMENT_SLOTS = [
  "graduation_certificate",
  "birth_certificate",
  "work_record",
  "insurance_print",
  "military_status",
  "criminal_record",
] as const;
export type ReadableDocumentSlot = (typeof READABLE_DOCUMENT_SLOTS)[number];

export function isReadableDocumentSlot(value: unknown): value is ReadableDocumentSlot {
  return typeof value === "string" && (READABLE_DOCUMENT_SLOTS as readonly string[]).includes(value);
}

export const DOCUMENT_SLOT_LABELS: Record<ReadableDocumentSlot, string> = {
  birth_certificate: "Birth certificate",
  criminal_record: "Criminal record",
  graduation_certificate: "Graduation certificate",
  insurance_print: "Insurance print",
  military_status: "Military certificate",
  work_record: "Kaab Elamaal (work record)",
};

export const QUALIFICATIONS = ["Bachelor", "License", "Diploma", "Master", "Doctorate"] as const;
export const MILITARY_STATUSES = ["completed", "exempted", "postponed"] as const;
export type MilitaryStatus = (typeof MILITARY_STATUSES)[number];

/** What one paper said, cleaned. Every field is optional; only the ones its slot owns are ever kept. */
export type DocumentFields = {
  birthDate?: string;
  birthPlace?: string;
  collegeMajor?: string;
  criminalRecordClear?: boolean;
  graduationYear?: string;
  issueDate?: string;
  kaabIssueDate?: string;
  kaabIssuer?: string;
  kaabNumber?: string;
  militaryStatus?: MilitaryStatus;
  nationalId?: string;
  qualification?: string;
  socialInsuranceNumber?: string;
  universityName?: string;
};

export type DocumentRead =
  | { fields: DocumentFields; status: "read" }
  | { status: "unreadable" }
  | { status: "wrong_document" }
  | { status: "unavailable" };

/** Which fields each slot owns — a value the model volunteers from the wrong paper is dropped. */
const SLOT_FIELDS: Record<ReadableDocumentSlot, ReadonlyArray<keyof DocumentFields>> = {
  birth_certificate: ["birthPlace", "birthDate", "nationalId"],
  criminal_record: ["issueDate", "criminalRecordClear", "nationalId"],
  graduation_certificate: ["qualification", "universityName", "collegeMajor", "graduationYear"],
  insurance_print: ["socialInsuranceNumber", "nationalId"],
  military_status: ["militaryStatus", "issueDate", "nationalId"],
  work_record: ["kaabNumber", "kaabIssuer", "kaabIssueDate", "nationalId"],
};

/** The employee column each field fills, when that column is blank. */
const EMPLOYEE_COLUMN: Partial<Record<keyof DocumentFields, string>> = {
  birthPlace: "birth_place",
  collegeMajor: "college_major",
  graduationYear: "senior_year",
  kaabIssueDate: "kaab_elamaal_issue_date",
  kaabIssuer: "kaab_elamaal_issuer",
  kaabNumber: "kaab_elamaal_number",
  qualification: "qualification",
  socialInsuranceNumber: "social_insurance_number",
  universityName: "university_name",
};

/** Spelled out as one literal: a select built at runtime loses its type (memory: a-runtime-built-postgrest-select-loses-its-type). */
const EMPLOYEE_COLUMNS_SELECT =
  "national_id,birth_date,birth_place,college_major,senior_year,kaab_elamaal_issue_date,kaab_elamaal_issuer,kaab_elamaal_number,qualification,social_insurance_number,university_name";

// ── The read ─────────────────────────────────────────────────────────────────────────────────────

const SLOT_INSTRUCTIONS: Record<ReadableDocumentSlot, string> = {
  birth_certificate:
    "This should be an Egyptian birth certificate (شهادة ميلاد / قيد ميلاد). Read: birth_place = the place of birth as printed, in Arabic — the governorate (محافظة), then ' - ' and the district (قسم or مركز) when one is printed, e.g. 'الدقهلية - مركز دكرنس'; birth_date; national_id = the person's own 14-digit national number when printed.",
  criminal_record:
    "This should be an Egyptian criminal record certificate (صحيفة الحالة الجنائية / فيش وتشبيه). Read: issue_date = the date it was issued; criminal_record_clear = true when it states there is no record (لا توجد أحكام / لا يوجد), false when it lists any judgement; national_id when printed.",
  graduation_certificate:
    "This should be a university graduation certificate (شهادة تخرج / بيان نجاح / شهادة مؤقتة). Read: qualification = Bachelor (بكالوريوس), License (ليسانس), Diploma (دبلوم), Master (ماجستير) or Doctorate (دكتوراه); university_name in English as the university calls itself, e.g. 'Cairo University', 'Mansoura University'; college_major in English = the faculty's field and the department or specialisation when printed, e.g. 'Pharmaceutical Sciences', 'Veterinary medical sciences', 'Chemistry - Biochemistry'; graduation_year = the four-digit year of graduation (دور / سنة التخرج).",
  insurance_print:
    "This should be an Egyptian social insurance print (برنت التأمينات / بيان الاشتراك) from the National Organization for Social Insurance. Read: social_insurance_number = the insured person's insurance number (الرقم التأميني), digits only; national_id = the person's 14-digit national number when printed.",
  military_status:
    "This should be an Egyptian military status certificate (شهادة الموقف من التجنيد / شهادة أداء الخدمة / شهادة الإعفاء / شهادة التأجيل). Read: military_status = completed (أدى الخدمة), exempted (إعفاء نهائي أو مؤقت) or postponed (تأجيل); issue_date; national_id when printed.",
  work_record:
    "This should be an Egyptian work record (كعب العمل / شهادة قيد) from a labour office. Read: kaab_number = the record's own number as printed (رقم الكعب / رقم القيد), digits and letters only; kaab_issuer = the issuing office as printed, in Arabic, e.g. 'مديرية العمل بالدقهلية - مكتب تشغيل دكرنس'; kaab_issue_date = the date it was issued; national_id when printed.",
};

const INSTRUCTIONS = [
  "You read one Egyptian hiring document from a photo or a PDF and return its facts as JSON.",
  "Return null for any field that is not printed or not fully readable. Never guess, never fill a field from another document type, never invent a value.",
  "Write every date as YYYY-MM-DD in the Gregorian calendar, and every number in Western digits (0-9).",
  "is_expected_document is false when the file is clearly not the document described.",
].join(" ");

const NULLABLE_STRING = { type: ["string", "null"] as const };

/**
 * The answer field each cleaned field comes from. The two lists (qualification, military status) are plain
 * nullable strings here, never an `enum`: the allowed words are in the slot's instructions and
 * `normalizeDocumentRead` drops anything else.
 */
const RAW_FIELD: Record<keyof DocumentFields, { key: string; schema: { type: readonly ["string", "null"] | readonly ["boolean", "null"] } }> = {
  birthDate: { key: "birth_date", schema: NULLABLE_STRING },
  birthPlace: { key: "birth_place", schema: NULLABLE_STRING },
  collegeMajor: { key: "college_major", schema: NULLABLE_STRING },
  criminalRecordClear: { key: "criminal_record_clear", schema: { type: ["boolean", "null"] as const } },
  graduationYear: { key: "graduation_year", schema: NULLABLE_STRING },
  issueDate: { key: "issue_date", schema: NULLABLE_STRING },
  kaabIssueDate: { key: "kaab_issue_date", schema: NULLABLE_STRING },
  kaabIssuer: { key: "kaab_issuer", schema: NULLABLE_STRING },
  kaabNumber: { key: "kaab_number", schema: NULLABLE_STRING },
  militaryStatus: { key: "military_status", schema: NULLABLE_STRING },
  nationalId: { key: "national_id", schema: NULLABLE_STRING },
  qualification: { key: "qualification", schema: NULLABLE_STRING },
  socialInsuranceNumber: { key: "social_insurance_number", schema: NULLABLE_STRING },
  universityName: { key: "university_name", schema: NULLABLE_STRING },
};

/**
 * ONE SMALL SCHEMA PER PAPER, never one schema for all six (10 Dec 2026, the first production read). The
 * single 15-field schema was refused by Claude's JSON outputs (too many nullable fields), the fallback resent
 * it as plain text, and Haiku answered both papers by repeating the schema, so nothing was read. Each paper
 * now asks only for its own two to four fields plus `is_expected_document`.
 */
export function textFormatForSlot(slot: ReadableDocumentSlot) {
  const properties: Record<string, unknown> = { is_expected_document: { type: "boolean" as const } };
  for (const field of SLOT_FIELDS[slot]) properties[RAW_FIELD[field].key] = RAW_FIELD[field].schema;
  return {
    format: {
      name: `hiring_document_read_${slot}`,
      schema: { additionalProperties: false, properties, required: Object.keys(properties), type: "object" as const },
      strict: true as const,
      type: "json_schema" as const,
    },
  };
}

// ── Cleaning: everything the model returns is checked before it can reach a record ──────────────────

/** Arabic-Indic and Persian digits to 0-9. */
export function westernDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const clean = westernDigits(value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return clean.length > max ? "" : clean;
}

function digitsOnly(value: unknown): string {
  return typeof value === "string" ? westernDigits(value).replace(/\D/g, "") : "";
}

export function cleanDate(value: unknown, now = new Date()): string {
  const raw = text(value, 20);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return "";
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  if (year < 1940 || date.getTime() > now.getTime() + 24 * 3600 * 1000) return "";
  return raw;
}

/**
 * A national ID only when it can be a real one: a real birth date and a real governorate code, by the app's own parser.
 * A paper read can swap two digits (Hassan Mohamed's criminal record came back with governorate "61" for "16"), and a
 * read that no Egyptian ID could carry is a misread to drop, never a disagreement to flag.
 */
export function cleanNationalId(value: unknown): string {
  const digits = digitsOnly(value);
  return parseEgyptianNationalId(digits) ? digits : "";
}

function hasArabic(value: string): boolean {
  return /[؀-ۿ]/.test(value);
}

function hasLatin(value: string): boolean {
  return /[A-Za-z]/.test(value);
}

/** The model's answer for one slot, cleaned: only that slot's fields, each in its stored shape. */
export function normalizeDocumentRead(slot: ReadableDocumentSlot, raw: unknown, now = new Date()): DocumentRead {
  if (!raw || typeof raw !== "object") return { status: "unreadable" };
  const value = raw as Record<string, unknown>;
  if (value.is_expected_document === false) return { status: "wrong_document" };

  const all: DocumentFields = {};
  const birthPlace = text(value.birth_place, 80);
  if (birthPlace && hasArabic(birthPlace)) all.birthPlace = birthPlace;
  const birthDate = cleanDate(value.birth_date, now);
  if (birthDate) all.birthDate = birthDate;
  const nationalId = cleanNationalId(value.national_id);
  if (nationalId) all.nationalId = nationalId;
  if (typeof value.qualification === "string" && (QUALIFICATIONS as readonly string[]).includes(value.qualification)) all.qualification = value.qualification;
  const university = text(value.university_name, 120);
  if (university && hasLatin(university)) all.universityName = university;
  const major = text(value.college_major, 120);
  if (major && (hasLatin(major) || hasArabic(major))) all.collegeMajor = major;
  const year = digitsOnly(value.graduation_year);
  if (/^\d{4}$/.test(year) && Number(year) >= 1960 && Number(year) <= now.getUTCFullYear() + 1) all.graduationYear = year;
  const kaabNumber = text(value.kaab_number, 40).replace(/[^0-9A-Za-z/-]/g, "");
  if (kaabNumber.length >= 3 && /\d/.test(kaabNumber)) all.kaabNumber = kaabNumber;
  const kaabIssuer = text(value.kaab_issuer, 160);
  if (kaabIssuer && hasArabic(kaabIssuer)) all.kaabIssuer = kaabIssuer;
  const kaabIssueDate = cleanDate(value.kaab_issue_date, now);
  if (kaabIssueDate) all.kaabIssueDate = kaabIssueDate;
  const insurance = digitsOnly(value.social_insurance_number);
  if (/^\d{7,11}$/.test(insurance)) all.socialInsuranceNumber = insurance;
  if (typeof value.military_status === "string" && (MILITARY_STATUSES as readonly string[]).includes(value.military_status)) {
    all.militaryStatus = value.military_status as MilitaryStatus;
  }
  const issueDate = cleanDate(value.issue_date, now);
  if (issueDate) all.issueDate = issueDate;
  if (typeof value.criminal_record_clear === "boolean") all.criminalRecordClear = value.criminal_record_clear;

  const fields: DocumentFields = {};
  for (const key of SLOT_FIELDS[slot]) {
    if (all[key] !== undefined) (fields as Record<string, unknown>)[key] = all[key];
  }
  return Object.keys(fields).length > 0 ? { fields, status: "read" } : { status: "unreadable" };
}

// ── The plan: what to fill, what to flag ─────────────────────────────────────────────────────────

export type EmployeeDocumentFacts = Record<string, string | null | undefined>;

export type DocumentFillPlan = {
  /** Employee columns to write: only those blank on the record. */
  fill: Record<string, string>;
  /** Fields where the paper disagrees with the record, or a paper says something HR must see. */
  mismatches: string[];
};

/** Blank means NULL — exactly what the write's own `is null` guard admits, so the plan and the write never disagree. */
function blank(value: string | null | undefined): boolean {
  return value === null || value === undefined;
}

export function planEmployeeFill(fields: DocumentFields, employee: EmployeeDocumentFacts): DocumentFillPlan {
  const fill: Record<string, string> = {};
  for (const [key, column] of Object.entries(EMPLOYEE_COLUMN) as Array<[keyof DocumentFields, string]>) {
    const value = fields[key];
    if (typeof value === "string" && value && blank(employee[column])) fill[column] = value;
  }
  const mismatches: string[] = [];
  const recordId = cleanNationalId(employee.national_id ?? "");
  if (fields.nationalId && recordId && fields.nationalId !== recordId) mismatches.push("national_id");
  const recordBirth = String(employee.birth_date ?? "").slice(0, 10);
  if (fields.birthDate && recordBirth && fields.birthDate !== recordBirth) mismatches.push("birth_date");
  if (fields.criminalRecordClear === false) mismatches.push("criminal_record_not_clear");
  return { fill, mismatches };
}

/** What is stored on the read row: never the national ID or the birth date, only whether they matched. */
export function storableFields(fields: DocumentFields): Omit<DocumentFields, "birthDate" | "nationalId"> {
  const rest: DocumentFields = { ...fields };
  delete rest.birthDate;
  delete rest.nationalId;
  return rest;
}

// ── The AI call ──────────────────────────────────────────────────────────────────────────────────

/** Files the model can see: a photo or a PDF. Anything else is not read. */
const READABLE_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
/** A bigger file is not sent: an inline data URL that large costs more than the field it fills. */
export const MAX_READ_BYTES = 15 * 1024 * 1024;

/** Reads one paper. Never throws. */
export async function readHiringDocument(slot: ReadableDocumentSlot, file: { bytes: Buffer; contentType: string }): Promise<DocumentRead> {
  if (!hasAiApiKey()) return { status: "unavailable" };
  const contentType = file.contentType.toLowerCase();
  if (!READABLE_TYPES.has(contentType) || file.bytes.length === 0 || file.bytes.length > MAX_READ_BYTES) return { status: "unreadable" };
  const dataUrl = `data:${contentType};base64,${file.bytes.toString("base64")}`;
  const part =
    contentType === "application/pdf"
      ? { file_data: dataUrl, filename: "document.pdf", type: "input_file" as const }
      : { detail: "high" as const, image_url: dataUrl, type: "input_image" as const };
  try {
    const response = await createOpenAiResponseText({
      input: [{ content: [{ text: SLOT_INSTRUCTIONS[slot], type: "input_text" as const }, part], role: "user" as const }],
      instructions: INSTRUCTIONS,
      maxOutputTokens: 2_000,
      purpose: "hiring-document-read",
      reasoning: { effort: "low" },
      text: textFormatForSlot(slot),
      timeoutMs: OPENAI_ROUTE_BUDGET_MS,
    });
    return normalizeDocumentRead(slot, parseAiJson(response.outputText));
  } catch {
    return { status: "unavailable" };
  }
}

// ── Read, keep, fill ─────────────────────────────────────────────────────────────────────────────

export const DOCUMENT_READER_ACTOR = "document-reader";

type FileRow = { content_type: string | null; document_id: string; id: string; storage_path: string; uploaded_at: string | null };

export type DocumentReaderOutcome = { filled: string[]; mismatches: string[]; read: number };

/**
 * Reads every readable paper filed for one employee that has not been read yet — the newest file in each slot — keeps
 * each read, and fills the blank employee fields. `documentId` narrows it to one slot (HR's own upload). Never throws.
 */
export async function readAndApplyHiringDocuments(hrId: string, readBy: string, options: { documentId?: string } = {}): Promise<DocumentReaderOutcome> {
  const outcome: DocumentReaderOutcome = { filled: [], mismatches: [], read: 0 };
  try {
    if (!hasAiApiKey()) return outcome;
    const db = getSupabaseAdmin();
    let slotsQuery = db.from("hiring_document_definitions").select("id,joining_form_upload").in("joining_form_upload", [...READABLE_DOCUMENT_SLOTS]).eq("is_active", true);
    if (options.documentId) slotsQuery = slotsQuery.eq("id", options.documentId);
    const slots = await slotsQuery;
    if (slots.error) throw new Error(slots.error.message);
    const slotOf = new Map<string, ReadableDocumentSlot>();
    for (const row of (slots.data ?? []) as Array<{ id: string; joining_form_upload: string }>) {
      if (isReadableDocumentSlot(row.joining_form_upload)) slotOf.set(row.id, row.joining_form_upload);
    }
    if (slotOf.size === 0) return outcome;

    const files = await db
      .from("hiring_document_files")
      .select("id,document_id,content_type,storage_path,uploaded_at")
      .eq("employee_hr_id", hrId)
      .in("document_id", [...slotOf.keys()])
      .order("uploaded_at", { ascending: false });
    if (files.error) throw new Error(files.error.message);
    const newest = new Map<string, FileRow>();
    for (const row of (files.data ?? []) as FileRow[]) {
      if (!newest.has(row.document_id)) newest.set(row.document_id, row);
    }
    if (newest.size === 0) return outcome;

    const done = await db.from("employee_document_reads").select("source_file_id").in("source_file_id", [...newest.values()].map((row) => row.id));
    if (done.error) throw new Error(done.error.message);
    const alreadyRead = new Set(((done.data ?? []) as Array<{ source_file_id: string | null }>).map((row) => row.source_file_id));

    for (const [documentId, file] of newest) {
      const slot = slotOf.get(documentId);
      if (!slot || alreadyRead.has(file.id)) continue;
      const bytes = await downloadHiringDocumentFile(file.storage_path);
      const read = await readHiringDocument(slot, { bytes, contentType: file.content_type ?? "" });
      if (read.status === "unavailable") continue; // the next filing reads it

      let filled: string[] = [];
      let mismatches: string[] = [];
      if (read.status === "read") {
        const employee = await db.from("employees").select(EMPLOYEE_COLUMNS_SELECT).eq("hr_id", hrId).maybeSingle();
        if (employee.error) throw new Error(employee.error.message);
        if (!employee.data) return outcome;
        const plan = planEmployeeFill(read.fields, employee.data as unknown as EmployeeDocumentFacts);
        mismatches = plan.mismatches;
        if (Object.keys(plan.fill).length > 0) {
          // Every column spelled out, so the select census can check each one; a key the plan did not fill is
          // undefined and JSON drops it, so only the planned columns are written.
          const fill = plan.fill;
          let update = db
            .from("employees")
            .update({
              birth_place: fill.birth_place,
              college_major: fill.college_major,
              kaab_elamaal_issue_date: fill.kaab_elamaal_issue_date,
              kaab_elamaal_issuer: fill.kaab_elamaal_issuer,
              kaab_elamaal_number: fill.kaab_elamaal_number,
              qualification: fill.qualification,
              senior_year: fill.senior_year,
              social_insurance_number: fill.social_insurance_number,
              university_name: fill.university_name,
            })
            .eq("hr_id", hrId);
          // Only into a field still blank at the moment of the write: an HR save in between wins.
          for (const column of Object.keys(plan.fill)) update = update.is(column, null);
          const written = await update.setHeader("x-phoenix-actor-login-id", DOCUMENT_READER_ACTOR).select("hr_id");
          if (written.error) throw new Error(written.error.message);
          if ((written.data ?? []).length > 0) filled = Object.keys(plan.fill);
        }
      }

      const saved = await db.from("employee_document_reads").insert({
        fields: read.status === "read" ? storableFields(read.fields) : {},
        filled,
        hr_id: hrId,
        mismatches,
        read_by: readBy,
        slot,
        source_file_id: file.id,
        status: read.status,
      });
      // 23505: another filing read the same file at the same moment — its row stands.
      if (saved.error && saved.error.code !== "23505") throw new Error(saved.error.message);
      outcome.read += 1;
      outcome.filled.push(...filled);
      outcome.mismatches.push(...mismatches);
    }

    if (outcome.filled.length > 0) {
      const { invalidateEmployeeDirectoryCache } = await import("@/lib/employees/employee-directory");
      invalidateEmployeeDirectoryCache();
    }
    if (outcome.mismatches.length > 0) {
      logError("A hiring document disagrees with the employee record", {
        context: { hrId, mismatches: outcome.mismatches.join(",") },
        error: new Error("hiring document mismatch"),
        labels: { event: "hiring_document_read_mismatch" },
      });
    }
    return outcome;
  } catch (error) {
    logError("Could not read the employee's hiring documents", {
      context: { hrId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "hiring_document_read_failed" },
    });
    return outcome;
  }
}

// ── What the employee's Hiring Documents card shows ─────────────────────────────────────────────

export type EmployeeDocumentReadView = {
  documentLabel: string;
  fields: Array<{ label: string; value: string }>;
  filled: string[];
  mismatches: string[];
  readAt: string;
  status: "read" | "unreadable" | "wrong_document";
};

const FIELD_LABELS: Record<string, string> = {
  birthPlace: "Birth place",
  collegeMajor: "Major",
  criminalRecordClear: "Record",
  graduationYear: "Graduation year",
  issueDate: "Issued",
  kaabIssueDate: "Kaab Elamaal issued",
  kaabIssuer: "Kaab Elamaal office",
  kaabNumber: "Kaab Elamaal number",
  militaryStatus: "Military status",
  qualification: "Qualification",
  socialInsuranceNumber: "Social insurance number",
  universityName: "University",
};

const COLUMN_LABELS: Record<string, string> = {
  birth_place: "Birth place",
  college_major: "Major",
  kaab_elamaal_issue_date: "Kaab Elamaal issue date",
  kaab_elamaal_issuer: "Kaab Elamaal office",
  kaab_elamaal_number: "Kaab Elamaal number",
  qualification: "Qualification",
  senior_year: "Graduation year",
  social_insurance_number: "Social insurance number",
  university_name: "University",
};

export const MISMATCH_LABELS: Record<string, string> = {
  birth_date: "The birth date on this paper is not the one on the record",
  criminal_record_not_clear: "This criminal record lists a judgement",
  national_id: "The national ID on this paper is not the one on the record",
};

const MILITARY_LABELS: Record<MilitaryStatus, string> = { completed: "Service completed", exempted: "Exempted", postponed: "Postponed" };

function fieldValue(key: string, value: unknown): string {
  if (key === "criminalRecordClear") return value === true ? "Clear" : "Lists a judgement";
  if (key === "militaryStatus") return MILITARY_LABELS[value as MilitaryStatus] ?? String(value);
  return String(value);
}

export function toDocumentReadView(row: { fields: unknown; filled: string[] | null; mismatches: string[] | null; read_at: string; slot: string; status: string }): EmployeeDocumentReadView | null {
  if (!isReadableDocumentSlot(row.slot)) return null;
  if (row.status !== "read" && row.status !== "unreadable" && row.status !== "wrong_document") return null;
  const raw = row.fields && typeof row.fields === "object" ? (row.fields as Record<string, unknown>) : {};
  const fields = Object.entries(raw)
    .filter(([key, value]) => FIELD_LABELS[key] && value !== null && value !== undefined && value !== "")
    .map(([key, value]) => ({ label: FIELD_LABELS[key], value: fieldValue(key, value) }));
  return {
    documentLabel: DOCUMENT_SLOT_LABELS[row.slot],
    fields,
    filled: (row.filled ?? []).map((column) => COLUMN_LABELS[column] ?? column),
    mismatches: (row.mismatches ?? []).map((key) => MISMATCH_LABELS[key] ?? key),
    readAt: row.read_at,
    status: row.status,
  };
}

/** The newest read of each paper for one employee. An unreadable table answers an empty list. */
export async function loadEmployeeDocumentReads(hrId: string): Promise<EmployeeDocumentReadView[]> {
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("employee_document_reads")
      .select("slot,status,fields,filled,mismatches,read_at")
      .eq("hr_id", hrId)
      .order("read_at", { ascending: false });
    if (error) throw new Error(error.message);
    const seen = new Set<string>();
    const views: EmployeeDocumentReadView[] = [];
    for (const row of (data ?? []) as Array<{ fields: unknown; filled: string[] | null; mismatches: string[] | null; read_at: string; slot: string; status: string }>) {
      if (seen.has(row.slot)) continue;
      seen.add(row.slot);
      const view = toDocumentReadView(row);
      if (view) views.push(view);
    }
    return views;
  } catch (error) {
    logError("Could not read the employee's document reads", {
      context: { hrId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "hiring_document_reads_load_failed" },
    });
    return [];
  }
}
