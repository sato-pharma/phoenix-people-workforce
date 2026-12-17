import { EGYPT_GOVERNORATES } from "@/lib/geo/egypt-locations";
import { isMedicalRepJobTitle } from "@/lib/crm/medical-rep";
import type { OfferStatus } from "@/lib/offers/types";

/**
 * The candidate's joining form — the page the offer email's Accept button opens (owner,
 * 2026-10-08). PURE: what the form asks, how an answer is checked, and when the form may be filled.
 * The I/O is in ./joining-form-service.ts.
 *
 * ── Submit IS the acceptance ──
 * "The acceptance is considered acceptance when he filled the data and submit." Opening the link
 * changes nothing (a mail scanner opens every link), and a half-filled form is not a yes. Pressing
 * Submit with every field valid creates the employee record and marks the offer accepted, in that
 * order, once.
 *
 * ── What he types, and what he only reads ──
 * He READS what the offer and its seat already settle: name, HR ID, job, department, line, area,
 * region, manager, hiring date, contract type, Sato email and the salary lines. He TYPES only what
 * nobody at the company can know: mobile, private email, national ID, date of birth, education and
 * where he lives. Declining is not on the page at all — the email tells him to reply.
 *
 * ── Gender is READ from the national ID, never asked (owner, 2026-12-09) ──
 * The 13th digit of an Egyptian ID is odd for a man and even for a woman, so the form no longer asks.
 * It decides which hiring documents are required: a man also uploads his military service certificate.
 *
 * ── The hiring documents, the postponement and the insurance answer (owner, 2026-12-09) ──
 * Every joiner uploads his original qualification certificate, birth certificate, both sides of the
 * national ID and his work record (كعب العمل); a man also his military service certificate. The rest
 * of `JOINING_FORM_DOCUMENTS` is optional. A joiner missing a required one still submits, but chooses
 * himself how long to postpone his hire (2 days, 5 days, a week, or a number he types) and is NOT
 * hired until the last one arrives. Last, he answers whether he wants the medical insurance.
 */

/** Sales offers must name their organogram seat (owner, 2026-10-08: "for sales team only, medical reps or district managers, seat is required"). */
const DISTRICT_MANAGER_TITLE = /\bdistrict\s+(sales\s+)?manager\b|\bdsm\b|\bdistrict\s+manager\b/i;

/** A District Manager's offer (District Sales Manager, DSM): his seat is a district, not an area. */
export function isDistrictManagerOfferTitle(title: string | null | undefined): boolean {
  return DISTRICT_MANAGER_TITLE.test(String(title ?? "").trim());
}

export function offerRequiresSeat(title: string | null | undefined): boolean {
  const value = String(title ?? "").trim();
  if (!value) return false;
  return isMedicalRepJobTitle(value) || DISTRICT_MANAGER_TITLE.test(value);
}

/**
 * Payment mode is fixed by title (owner, 2026-10-08): the field force — Medical Representatives and
 * District Managers, Senior included — is paid in two parts, every other title in one part. Without
 * this the record took Add Employee's "two parts" default, wrong for every office joiner.
 */
export function joiningFormPaymentMode(title: string | null | undefined): "one_part" | "two_parts" {
  return offerRequiresSeat(title) ? "two_parts" : "one_part";
}

export const OFFER_SEAT_REQUIRED_MESSAGE =
  "A Medical Representative or District Manager offer must name its seat in the organogram before it is sent, so the joining form can place the new hire in it.";

/**
 * Every offer leaves with a start date (owner, 2026-10-08, after one went out without one and its
 * joining-form button could only say "being confirmed"). The joining form records it as the new
 * hire's first day and refuses to make a record without it, so a letter with no date would hand the
 * candidate a button that can never work.
 */
export const OFFER_START_DATE_REQUIRED_MESSAGE =
  "An offer must have a start date before it is sent, so the joining form can record the new hire's first day.";

export type JoiningFormState =
  | "open"
  | "submitted"
  | "withdrawn"
  | "declined"
  | "not_sent"
  | "being_updated"
  | "seat_unavailable"
  | "seat_unread"
  | "start_date_pending"
  /** Submitted, but a required hiring document is still missing: no record until it arrives (owner, 2026-12-09). */
  | "awaiting_documents";

/**
 * Whether the form may be filled. The token only says the link is genuine; this is the authority.
 * An offer HR already marked accepted by hand (a candidate who replied "yes") still takes the form,
 * until a record has been made from it.
 */
export function joiningFormState(input: {
  /** A pending joining waits for its hiring documents (`offer_joining_pending`, not completed). */
  awaitingDocuments?: boolean;
  employeeHrId: string | null;
  requiresSeat: boolean;
  /** Above 0 once HR has updated the offer (owner, 2026-11-10). Absent reads as never updated. */
  revision?: number;
  seatOpen: boolean;
  /**
   * The open seats could not be read just now (REC-034, 14 Nov 2026). Not the same as a closed seat:
   * nothing is lost, he is asked to try again, and HR is not told the seat was filled. Checked for
   * EVERY title, because a non-sales offer that names a seat would otherwise go through without it
   * and leave the vacancy open with the hire unseated.
   */
  seatUnread?: boolean;
  status: OfferStatus;
}): JoiningFormState {
  if (input.employeeHrId) return "submitted";
  if (input.status === "withdrawn") return "withdrawn";
  if (input.status === "declined") return "declined";
  // Waiting for the HR Manager is not sent either (owner, 2026-11-10): nothing reached the candidate.
  // An offer HR is UPDATING went out once, so the candidate holds a link: it says the offer is being
  // updated, and the old terms cannot be accepted while new ones are being written.
  if (input.status === "draft" || input.status === "pending_approval") {
    return input.revision && input.revision > 0 ? "being_updated" : "not_sent";
  }
  if (input.seatUnread) return "seat_unread";
  if (input.requiresSeat && !input.seatOpen) return "seat_unavailable";
  return input.awaitingDocuments ? "awaiting_documents" : "open";
}

export const JOINING_FORM_STATE_MESSAGE: Record<Exclude<JoiningFormState, "open">, { body: string; title: string }> = {
  // Shown where the documents page cannot be (a second Submit): the page itself lists what is missing.
  awaiting_documents: {
    body: "Your joining form is received. Your hiring will be completed as soon as the remaining hiring documents are uploaded on this page.",
    title: "Your hiring documents are still needed",
  },
  declined: {
    body: "This offer was recorded as declined. If that is not right, please reply to the offer email and our HR team will help.",
    title: "This offer was declined",
  },
  not_sent: {
    body: "This offer has not been issued yet. Please use the link in the offer email you receive.",
    title: "This offer is not open yet",
  },
  being_updated: {
    body: "Our HR team is updating your offer. You will receive the updated offer by email shortly; please use the button in that email.",
    title: "Your offer is being updated",
  },
  seat_unavailable: {
    body: "Our HR team needs to confirm your position before you can complete this form. They will contact you shortly — you can also reply to the offer email.",
    title: "Your position is being confirmed",
  },
  // The seats could not be read (REC-034): a passing fault, never "your position is being confirmed".
  seat_unread: {
    body: "We could not finish checking your position just now. Please try again in a few minutes. If this keeps happening, reply to the offer email and our HR team will help.",
    title: "Please try again in a few minutes",
  },
  // An offer sent before a start date was required: no first day, so no record can be made yet.
  start_date_pending: {
    body: "Our HR team needs to confirm your start date before you can complete this form. They will contact you shortly — you can also reply to the offer email.",
    title: "Your start date is being confirmed",
  },
  submitted: {
    body: "Your joining form has been received and your employee record is ready. Our HR team will be in touch before your first day.",
    title: "You have already completed this form",
  },
  withdrawn: {
    body: "This offer is no longer open. If you have questions, please reply to the offer email.",
    title: "This offer has been withdrawn",
  },
};

export const JOINING_FORM_EDUCATION_OPTIONS = [
  "Pharmacy",
  "Science",
  "Veterinary Medicine",
  "Medicine",
  "Dentistry",
  "Commerce",
  "Business Administration",
  "Arts",
  "Law",
  "Engineering",
  "Other",
] as const;

export const JOINING_FORM_GENDER_OPTIONS = [
  { label: "Male", value: "male" },
  { label: "Female", value: "female" },
] as const;

/** The 27 governorates. `value` is the Arabic spelling the Employee Master stores in residence_city. */
export const JOINING_FORM_GOVERNORATES = EGYPT_GOVERNORATES.map((g) => ({ label: `${g.name} · ${g.arabic}`, value: g.arabic }));

export type JoiningFormAnswers = {
  birthDate: string;
  education: string;
  educationOther: string;
  fullName: string;
  fullNameAr: string;
  /** No longer asked (owner, 2026-12-09): read from the national ID. Kept so an old page's answer still parses. */
  gender: string;
  /** "yes" or "no" — the medical insurance question, the form's last. */
  medicalInsurance: string;
  mobileNumber: string;
  nationalId: string;
  personalEmail: string;
  /** Only when a required hiring document is missing: "2", "5", "7" or "other". */
  postponeChoice: string;
  /** The days he typed for "other", 8 to 60. */
  postponeDaysOther: string;
  residenceAddress: string;
  residenceArea: string;
  residenceAreaOther: string;
  residenceCity: string;
  /** The day he will upload his work record, when it is the one he does not have yet. Optional. */
  workRecordDate: string;
};

export type JoiningFormField = keyof JoiningFormAnswers;

export type JoiningFormClean = {
  birthDate: string;
  education: string;
  fullName: string;
  /** The name in Arabic as the national ID writes it — the name every hiring paper prints. */
  fullNameAr: string;
  gender: "female" | "male";
  /** Yes: he stays on the Add list of the policy. No: he is kept off it (`recordJoiningFormInsuranceChoice`). */
  medicalInsurance: boolean;
  mobileNumber: string;
  nationalId: string;
  personalEmail: string;
  residenceAddress: string;
  residenceArea: string;
  residenceCity: string;
};

export const JOINING_FORM_OTHER_AREA = "__other__";

const ARABIC_LETTER = /[ء-ي]/u;
const LATIN_LETTER = /[A-Za-z]/;

function text(value: unknown, max = 200): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Arabic-Indic and Persian digits → ASCII, so a number typed on an Arabic keyboard still reads. */
function asciiDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * What an Egyptian national ID says about its holder, or null when it is not a well-formed one.
 *
 * 14 digits: century (2 = 1900s, 3 = 2000s), YYMMDD, a two-digit governorate of birth, a serial
 * whose last digit is odd for a man and even for a woman, and a check digit. The Employee Master
 * already treats birth_date as derived from the ID (`employees-null-columns-that-are-not-gaps`), so
 * the form pre-fills both and refuses an answer that contradicts the ID he typed.
 */
export function readEgyptianNationalId(raw: string): { birthDate: string; gender: "female" | "male" } | null {
  const id = asciiDigits(String(raw ?? "")).replace(/\D/g, "");
  if (!/^[23]\d{13}$/.test(id)) return null;
  const century = id[0] === "2" ? 1900 : 2000;
  const year = century + Number(id.slice(1, 3));
  const month = Number(id.slice(3, 5));
  const day = Number(id.slice(5, 7));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const birthDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const gender = Number(id[12]) % 2 === 1 ? "male" : "female";
  return { birthDate, gender };
}

/** An Egyptian mobile in its dialable 11-digit form (`01XXXXXXXXX`), or null. */
export function normalizeEgyptianMobile(raw: string): string | null {
  let digits = asciiDigits(String(raw ?? "")).replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (digits.startsWith("20") && digits.length === 12) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("1")) digits = `0${digits}`;
  return /^01[0125]\d{8}$/.test(digits) ? digits : null;
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Age in whole years on a given day — a joiner under 18 or over 70 is a typo, not a hire. */
function ageOn(birthIso: string, onIso: string): number | null {
  const birth = Date.parse(`${birthIso}T00:00:00Z`);
  const on = Date.parse(`${onIso}T00:00:00Z`);
  if (!Number.isFinite(birth) || !Number.isFinite(on)) return null;
  const b = new Date(birth);
  const o = new Date(on);
  let age = o.getUTCFullYear() - b.getUTCFullYear();
  if (o.getUTCMonth() < b.getUTCMonth() || (o.getUTCMonth() === b.getUTCMonth() && o.getUTCDate() < b.getUTCDate())) age -= 1;
  return age;
}

/**
 * Check every answer, and say what is wrong next to the field it belongs to. Server-side this is
 * the gate; the page runs the same function so the candidate sees the same sentence before he
 * presses Submit.
 */
export function validateJoiningForm(
  raw: Partial<Record<JoiningFormField, unknown>>,
  context: { residenceAreaOptions: readonly string[]; todayIso: string },
): { errors: Partial<Record<JoiningFormField, string>>; value: JoiningFormClean | null } {
  const errors: Partial<Record<JoiningFormField, string>> = {};

  const fullName = text(raw.fullName, 120);
  if (fullName.split(" ").filter(Boolean).length < 2) errors.fullName = "Please write your full name, at least your first and second name.";

  // The Arabic name is the one every hiring paper prints — the contract, Form 1 and the rest refuse
  // to print without it — and nobody at the company can type it more reliably than he can from his
  // own card. Three names at least, because an Egyptian ID always carries his, his father's and his
  // grandfather's; Arabic letters only, so the English name cannot be pasted in twice.
  const fullNameAr = text(raw.fullNameAr, 160);
  if (!fullNameAr || !ARABIC_LETTER.test(fullNameAr) || LATIN_LETTER.test(fullNameAr)) {
    errors.fullNameAr = "Please write your full name in Arabic letters, exactly as it is on your national ID card.";
  } else if (fullNameAr.split(" ").filter(Boolean).length < 3) {
    errors.fullNameAr = "Please write your full Arabic name as on your card — at least your name, your father's and your grandfather's.";
  }

  const mobileNumber = normalizeEgyptianMobile(text(raw.mobileNumber, 40));
  if (!mobileNumber) errors.mobileNumber = "Please write an Egyptian mobile number, 11 digits starting with 01.";

  const personalEmail = text(raw.personalEmail, 160).toLowerCase();
  if (!EMAIL_SHAPE.test(personalEmail)) errors.personalEmail = "Please write a valid email address.";
  else if (personalEmail.endsWith("@satopharma.com")) errors.personalEmail = "Please write your own private email, not a Sato Pharma address.";

  const nationalIdDigits = asciiDigits(text(raw.nationalId, 40)).replace(/\D/g, "");
  const fromId = readEgyptianNationalId(nationalIdDigits);
  if (!fromId) errors.nationalId = "Please write your 14-digit national ID number exactly as it is on your card.";

  // Gender is the ID's, whatever an old page sent (owner, 2026-12-09: "detect male or female from the
  // national ID"). A bad ID already carries its own message, so there is nothing to say here.
  const gender = fromId?.gender ?? null;

  const birthDate = text(raw.birthDate, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || !Number.isFinite(Date.parse(`${birthDate}T00:00:00Z`))) {
    errors.birthDate = "Please choose your date of birth.";
  } else if (fromId && fromId.birthDate !== birthDate) {
    errors.birthDate = "This does not match your national ID number. Please check both.";
  } else {
    const age = ageOn(birthDate, context.todayIso);
    if (age === null || age < 18 || age > 70) errors.birthDate = "Please check your date of birth.";
  }

  const educationChoice = text(raw.education, 60);
  const educationOther = text(raw.educationOther, 120);
  let education = "";
  if (!educationChoice || !(JOINING_FORM_EDUCATION_OPTIONS as readonly string[]).includes(educationChoice)) {
    errors.education = "Please choose your education.";
  } else if (educationChoice === "Other") {
    if (educationOther.length < 2) errors.educationOther = "Please write your faculty or degree.";
    education = educationOther;
  } else {
    education = educationChoice;
  }

  const areaChoice = text(raw.residenceArea, 120);
  const areaOther = text(raw.residenceAreaOther, 120);
  let residenceArea = "";
  if (context.residenceAreaOptions.length > 0 && areaChoice !== JOINING_FORM_OTHER_AREA) {
    if (!context.residenceAreaOptions.includes(areaChoice)) errors.residenceArea = "Please choose the area you live in.";
    else residenceArea = areaChoice;
  } else {
    const typed = context.residenceAreaOptions.length > 0 ? areaOther : areaChoice || areaOther;
    if (typed.length < 2) {
      if (context.residenceAreaOptions.length > 0) errors.residenceAreaOther = "Please write the area you live in.";
      else errors.residenceArea = "Please write the area you live in.";
    }
    residenceArea = typed;
  }

  const residenceCity = text(raw.residenceCity, 60);
  if (!JOINING_FORM_GOVERNORATES.some((g) => g.value === residenceCity)) errors.residenceCity = "Please choose the city (governorate) you live in.";

  const residenceAddress = text(raw.residenceAddress, 300);
  if (residenceAddress.length < 5) errors.residenceAddress = "Please write your home address.";

  const insurance = text(raw.medicalInsurance, 5).toLowerCase();
  if (insurance !== "yes" && insurance !== "no") errors.medicalInsurance = "Please choose whether you want the medical insurance.";

  if (Object.keys(errors).length > 0 || !gender) return { errors, value: null };
  return {
    errors,
    value: {
      birthDate,
      education,
      fullName,
      fullNameAr,
      gender,
      medicalInsurance: insurance === "yes",
      mobileNumber: mobileNumber as string,
      nationalId: nationalIdDigits,
      personalEmail,
      residenceAddress,
      residenceArea,
      residenceCity,
    },
  };
}

function nameWords(value: string | null | undefined): string[] {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z؀-ۿ\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1);
}

/** Two names are one person when every word of the shorter is in the longer, and they share two or more. */
export function sameJoinerName(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = nameWords(a);
  const right = nameWords(b);
  if (left.length < 2 || right.length < 2) return false;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  const pool = new Set(long);
  return short.every((word) => pool.has(word));
}

// ── The national ID photos (owner, 2026-10-08: "make in the form also required to upload a photo of
// his national ID") ──────────────────────────────────────────────────────────────────────────────
// Front AND back: the back carries the address, profession and marital status HR's copy is for, and
// the Hiring Documents store already expects an ID to arrive as two photographs.
//
// THE LIMIT IS THE PROXY'S, NOT THE BUCKET'S. This public route stays behind the proxy, which cuts any
// body at 10 MB (proxy.ts, `proxyClientMaxBodySize`). Three photos (the two ID sides and the optional
// photo) at 3 MB plus the answers stay under it; the page shrinks each photo on the phone first, so a
// real one arrives well below. Images only — the page asks for a photograph, and the buckets take JPG,
// PNG and WEBP.

export const JOINING_FORM_PHOTO_FIELDS = ["idFront", "idBack"] as const;

export type JoiningFormPhotoField = (typeof JOINING_FORM_PHOTO_FIELDS)[number];

/**
 * The candidate's photo (owner, 2026-10-08: "upload a photo for him", OPTIONAL by his ruling). It
 * becomes the new record's Phoenix profile photo and is filed on Hiring Documents under the
 * "(6) personal photos" slot WITHOUT ticking it — that slot asks for six prints, and HR still
 * collects them. Called just "Photo" on the page, never "personal photo" (his words).
 */
export const JOINING_FORM_FACE_PHOTO_FIELD = "photo" as const;

export type JoiningFormUploadField = JoiningFormPhotoField | typeof JOINING_FORM_FACE_PHOTO_FIELD;

export const JOINING_FORM_PHOTO_MAX_BYTES = 3 * 1024 * 1024;

export const JOINING_FORM_PHOTO_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp"];

/**
 * What the page says when a phone hands it a photo it cannot open at all — not even after trying it as
 * HEIC (6 Nov 2026: a candidate's gallery photo of the card's back reached the page as a broken tile
 * and "Please choose a photo — a JPG, PNG or WEBP image", which told her nothing she could act on).
 * The camera always gives the page a JPEG, so that is the way out it names.
 */
export const JOINING_FORM_PHOTO_UNREADABLE = "This photo could not be opened on this phone. Please take the photo again with the camera.";

const PHOTO_MISSING: Record<JoiningFormPhotoField, string> = {
  idBack: "Please add a photo of the back of your national ID card.",
  idFront: "Please add a photo of the front of your national ID card.",
};

type PhotoFacts = { contentType: string; size: number };

/** A photograph, and small enough to pass the proxy — or what is wrong with it. */
function photoProblem(photo: PhotoFacts): string | undefined {
  if (!JOINING_FORM_PHOTO_TYPES.includes(photo.contentType.trim().toLowerCase())) {
    return "Please choose a photo — a JPG, PNG or WEBP image.";
  }
  if (photo.size > JOINING_FORM_PHOTO_MAX_BYTES) {
    return "This photo is too large. Please take it again, or choose a smaller one.";
  }
  return undefined;
}

/** Present, a photograph, and small enough to pass the proxy. Keyed by field, like the answers. */
export function validateJoiningIdPhotos(
  photos: Partial<Record<JoiningFormPhotoField, PhotoFacts | null | undefined>>,
): Partial<Record<JoiningFormPhotoField, string>> {
  const errors: Partial<Record<JoiningFormPhotoField, string>> = {};
  for (const field of JOINING_FORM_PHOTO_FIELDS) {
    const photo = photos[field];
    const problem = !photo || photo.size <= 0 ? PHOTO_MISSING[field] : photoProblem(photo);
    if (problem) errors[field] = problem;
  }
  return errors;
}

/** The optional photo: nothing to say when there is none, the same checks as the ID when there is. */
export function validateJoiningFacePhoto(photo: PhotoFacts | null | undefined): string | undefined {
  return !photo || photo.size <= 0 ? undefined : photoProblem(photo);
}

// ── The hiring documents (owner, 2026-12-09) ───────────────────────────────────────────────────────
// "Every candidate, male or female, must upload: the original qualification certificate, the birth
// certificate, the national ID photo and the work record; a man also his military service
// certificate. Everything else is optional, if he has it." The national ID is the two photos above.
//
// Each document is uploaded ON ITS OWN, the moment it is chosen (POST …/documents): a PDF cannot be
// shrunk on the phone, and five of them in one Submit would pass the proxy's 10 MB cut. They wait in
// `offer_joining_documents` and are filed into the new record's Hiring Documents slot — the one whose
// `joining_form_upload` names `slot`, never matched on its admin-editable name — once the record exists.

export const JOINING_FORM_DOCUMENTS = [
  { field: "graduation", required: "all", slot: "graduation_certificate" },
  { field: "birthCertificate", required: "all", slot: "birth_certificate" },
  { field: "workRecord", required: "all", slot: "work_record" },
  // Required from everyone since 10 Dec 2026 (owner: "Criminal record certificate required").
  { field: "criminalRecord", required: "all", slot: "criminal_record" },
  { field: "military", required: "male", slot: "military_status" },
  { field: "previousEmployerClearance", required: "optional", slot: "previous_employer_clearance" },
  { field: "insurancePrint", required: "optional", slot: "insurance_print" },
  { field: "medicalCheck", required: "optional", slot: "medical_check" },
] as const;

export type JoiningDocumentField = (typeof JOINING_FORM_DOCUMENTS)[number]["field"];

/** The names HR reads in the alerts and the audit row. The page carries its own English and Arabic. */
export const JOINING_DOCUMENT_LABELS: Record<JoiningDocumentField, string> = {
  birthCertificate: "Birth certificate",
  criminalRecord: "Criminal record",
  graduation: "Original qualification certificate",
  insurancePrint: "Social insurance print",
  medicalCheck: "Medical check (S 111)",
  military: "Military service certificate",
  previousEmployerClearance: "Clearance from the last employer (S6)",
  workRecord: "Work record (Kaab El Amal)",
};

export const JOINING_DOCUMENT_FIELDS: readonly JoiningDocumentField[] = JOINING_FORM_DOCUMENTS.map((d) => d.field);

export function isJoiningDocumentField(value: unknown): value is JoiningDocumentField {
  return typeof value === "string" && (JOINING_DOCUMENT_FIELDS as readonly string[]).includes(value);
}

/** The documents he must upload — the military certificate for a man only. Unknown gender asks for it too. */
export function requiredJoiningDocuments(gender: "female" | "male" | null): JoiningDocumentField[] {
  return JOINING_FORM_DOCUMENTS.filter((d) => d.required === "all" || (d.required === "male" && gender !== "female")).map((d) => d.field);
}

/** The required documents not uploaded yet, in the page's order. */
export function missingRequiredDocuments(gender: "female" | "male" | null, uploaded: Iterable<string>): JoiningDocumentField[] {
  const have = new Set(uploaded);
  return requiredJoiningDocuments(gender).filter((field) => !have.has(field));
}

// ── The work record's own date (owner, 2026-12-17) ───────────────────────────────────────────────
// "For Kaab El Amal only: it is required, but only in it I can choose a day, maximum 15 days from the
// hiring date; that is the date I will upload it, and choosing the day lets him submit." ONE document,
// by name: every other required document still holds the hire until it is uploaded. He is hired without
// the paper, the day becomes the deadline on his Hiring Documents, and the same link takes the upload.

export const JOINING_WORK_RECORD_FIELD = "workRecord" as const satisfies JoiningDocumentField;

export const WORK_RECORD_DATE_MAX_DAYS = 15;

export const WORK_RECORD_DATE_MESSAGE = "Please choose a day for your work record, no later than 15 days after your hiring date.";

export type WorkRecordDateWindow = { max: string; min: string };

/** The days he may choose: from today to 15 days after the hiring date. Null when that has passed. */
export function workRecordDateWindow(hireDate: string | null | undefined, today: string): WorkRecordDateWindow | null {
  if (!hireDate || !/^\d{4}-\d{2}-\d{2}$/.test(hireDate)) return null;
  const max = addCalendarDays(hireDate, WORK_RECORD_DATE_MAX_DAYS);
  return max >= today ? { max, min: today } : null;
}

/** The day he chose, or what is wrong with it. Nothing chosen is not an error: the document is then simply missing. */
export function validateWorkRecordDate(raw: unknown, window: WorkRecordDateWindow | null): { date: string | null; error?: string } {
  const value = text(raw, 10);
  if (!value) return { date: null };
  const real = /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && addCalendarDays(value, 0) === value;
  if (!real || !window || value < window.min || value > window.max) return { date: null, error: WORK_RECORD_DATE_MESSAGE };
  return { date: value };
}

/** The missing documents that still hold the hire: all of them, except a work record he gave a day for. */
export function documentsHoldingHire(missing: readonly JoiningDocumentField[], workRecordDate: string | null): JoiningDocumentField[] {
  return missing.filter((field) => !(field === JOINING_WORK_RECORD_FIELD && workRecordDate));
}

/** Under the proxy's 10 MB body with room to spare, and under the store's own 15 MB. */
export const JOINING_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

export const JOINING_DOCUMENT_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

/** A photo or a PDF, and small enough — or what is wrong with it. */
export function validateJoiningDocument(file: PhotoFacts | null | undefined): string | undefined {
  if (!file || file.size <= 0) return "Please choose a file to upload.";
  if (!JOINING_DOCUMENT_TYPES.includes(file.contentType.trim().toLowerCase())) {
    return "Please choose a photo or a PDF — a JPG, PNG, WEBP or PDF file.";
  }
  if (file.size > JOINING_DOCUMENT_MAX_BYTES) return "This file is larger than 5 MB. Please choose a smaller one.";
  return undefined;
}

// ── The postponement (owner, 2026-12-09) ─────────────────────────────────────────────────────────
// "If any required document is missing, he chooses himself to postpone the hire by 2 days, 5 days, a
// week, or more — and if more, he types how long. He is not hired until he uploads those documents."

export const JOINING_POSTPONE_CHOICES = ["2", "5", "7", "other"] as const;

export const JOINING_POSTPONE_OTHER_MIN = 8;
export const JOINING_POSTPONE_MAX = 60;

/**
 * How many days he postpones his hire, or what is wrong with his answer. Asked only while a required
 * document is missing: with none missing there is nothing to postpone, whatever the page sent.
 */
export function validateJoiningPostponement(
  raw: Partial<Record<JoiningFormField, unknown>>,
  missingCount: number,
): { days: number | null; errors: Partial<Record<JoiningFormField, string>> } {
  const errors: Partial<Record<JoiningFormField, string>> = {};
  if (missingCount <= 0) return { days: null, errors };
  const choice = text(raw.postponeChoice, 10);
  if (!(JOINING_POSTPONE_CHOICES as readonly string[]).includes(choice)) {
    errors.postponeChoice = "Please choose how long to postpone your hiring until the documents are ready.";
    return { days: null, errors };
  }
  if (choice !== "other") return { days: Number(choice), errors };
  const typed = asciiDigits(text(raw.postponeDaysOther, 10));
  const days = /^\d{1,3}$/.test(typed) ? Number(typed) : NaN;
  if (!Number.isInteger(days) || days < JOINING_POSTPONE_OTHER_MIN || days > JOINING_POSTPONE_MAX) {
    errors.postponeDaysOther = "Please write the number of days, from 8 to 60.";
    return { days: null, errors };
  }
  return { days, errors };
}

/** A YYYY-MM-DD date moved on by whole days, read and written as a calendar date (no clock, no zone). */
export function addCalendarDays(iso: string, days: number): string {
  const at = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(at)) return iso;
  return new Date(at + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The first day of a joiner who postponed his hire for missing documents (owner, 2026-12-09: "the
 * hiring date, and the date the salary is calculated from, is the day he fulfils the required hiring
 * documents"). The day the last required document arrived — but never before the offer's own start
 * date: documents in early do not start him before the day the letter gives. The postponed date he
 * chose is only when the hire falls due (the overdue check), never his first day.
 */
export function joiningHireDateAfterDocuments(letterStart: string, completedOn: string): string {
  return completedOn >= letterStart ? completedOn : letterStart;
}
