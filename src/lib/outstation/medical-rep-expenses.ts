import { TICKET_MAX_FILES } from "@/lib/outstation/ticket-attachment-limits";

export type MedicalRepSimpleExpenseAttachment = {
  bytes: Buffer;
  contentType: string;
  fileName: string;
  size: number;
};

export type MedicalRepSimpleExpenseInput = {
  amWorkload?: number;
  /**
   * The trip's photos — AT LEAST TWO, every one a JPG or PNG (owner, 2026-11-11: "make the
   * outstation expense for reps can upload photo or multiple and all required", answered "Minimum
   * two photos"). This replaces the owner's 2026-10-01 instruction that the upload was optional.
   * The rep may add them one at a time or several at once, up to MEDICAL_REP_MAX_PHOTOS; the form
   * shrinks each to a JPEG first so the body fits the proxy's 10 MB. The row still waits for a
   * human exactly as before — the photos are evidence for HR, they approve nothing.
   * With `noTicket` the photos are OPTIONAL (owner, 2026-12-27: "make photos optional for no ticket").
   */
  attachments: MedicalRepSimpleExpenseAttachment[];
  goTicketAmount: number;
  /**
   * True when the rep has no ticket (owner, 2026-12-15). The trip is then paid the fixed train fare a
   * district manager's No-ticket trip is paid, set by the server (medical-rep-no-ticket.ts) — the two
   * typed amounts are never read. Absent or false is the form as it always was.
   */
  noTicket?: boolean;
  notes: string;
  pmWorkload?: number;
  returnTicketAmount: number;
  toLocation: string;
  /**
   * The Google place id behind `toLocation`, when the rep chose a suggestion rather than typing.
   *
   * OPTIONAL, and it must stay optional. This path's whole character is that it refuses nothing:
   * it files a ticket amount with an attachment and sends the row to a human. Making a place id
   * mandatory would reject a real claim because a lookup was slow or the key was down — the same
   * shape of failure as the Maps outage that silently blanked residences in August.
   */
  toPlaceId?: string | null;
  tripEndDate: string;
  tripStartDate: string;
};

/** The fewest photos a medical rep's traveling expense may carry WITH a ticket (owner, 2026-11-11). */
export const MEDICAL_REP_MIN_PHOTOS = 2;

/** The most photos one claim may carry — six shrunk JPEGs stay well inside the proxy's 10 MB. */
export const MEDICAL_REP_MAX_PHOTOS = 6;

/** The photo types the server stores (car-evidence-storage.ts accepts these two images). */
const MEDICAL_REP_PHOTO_CONTENT_TYPES = new Set(["image/jpeg", "image/png"]);

/**
 * Whether a set of photos is enough to submit, in words the rep can act on — ONE answer for the
 * form's Submit button and the server's refusal, so the screen never lets through what the server
 * then refuses.
 *
 * A No-ticket trip needs none (owner, 2026-12-27: "make photos optional for no ticket"); a photo that is
 * added anyway still meets the most-allowed and the image-type rules.
 */
export function medicalRepPhotoProblem(
  photos: ReadonlyArray<{ contentType: string }>,
  { noTicket }: { noTicket: boolean },
): string | null {
  if (!noTicket && photos.length < MEDICAL_REP_MIN_PHOTOS) {
    const missing = MEDICAL_REP_MIN_PHOTOS - photos.length;
    return photos.length === 0
      ? `At least ${MEDICAL_REP_MIN_PHOTOS} photos are required.`
      : `At least ${MEDICAL_REP_MIN_PHOTOS} photos are required — add ${missing} more.`;
  }
  if (photos.length > MEDICAL_REP_MAX_PHOTOS) {
    return `Photos must be ${MEDICAL_REP_MAX_PHOTOS} or fewer — remove ${photos.length - MEDICAL_REP_MAX_PHOTOS}.`;
  }
  if (photos.some((photo) => !MEDICAL_REP_PHOTO_CONTENT_TYPES.has(photo.contentType))) {
    return "Every attachment must be a photo (JPG or PNG).";
  }
  return null;
}

/**
 * Whether two files are the same one, judged by CONTENT and never by name (owner, 2026-12-15: "refuse
 * the same photo twice"): a phone gives one photo a new name each time it is picked, and two different
 * camera shots can share one.
 */
export function isSameMedicalRepFile(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

/**
 * The refusal when one claim carries the same file twice, or null. Without it one photo added twice
 * passed the two-photo minimum. The words contain "must be", which the route answers as a 400.
 */
export function medicalRepRepeatedFileProblem(
  files: ReadonlyArray<{ bytes: Uint8Array }>,
  noun: "file" | "photo",
): string | null {
  const repeated = files.some((file, index) =>
    files.slice(0, index).some((earlier) => isSameMedicalRepFile(earlier.bytes, file.bytes)),
  );
  return repeated ? `The same ${noun} is attached twice — every ${noun} must be a different one.` : null;
}

export type NormalizedMedicalRepSimpleExpenseInput = {
  attachments: MedicalRepSimpleExpenseAttachment[];
  /** With `noTicket`, 0 here: the server's fixed fare is the only figure. */
  goTicketAmount: number;
  noTicket: boolean;
  notes: string;
  returnTicketAmount: number;
  ticketAmount: number;
  toLocation: string;
  /** Null when nothing was chosen — never an empty string, so the column reads as absent. */
  toPlaceId: string | null;
  tripEndDate: string;
  tripStartDate: string;
};

function text(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function numberValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundMoney(value: number) {
  return Number(value.toFixed(2));
}

function parseRequiredDate(value: unknown, fieldLabel: string) {
  const raw = text(value);
  if (!raw) {
    throw new Error(`${fieldLabel} is required.`);
  }

  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${fieldLabel} is invalid.`);
  }

  return date.toISOString();
}

export function validateMedicalRepSimpleExpenseInput(
  input: MedicalRepSimpleExpenseInput,
): NormalizedMedicalRepSimpleExpenseInput {
  const toLocation = text(input.toLocation);
  if (!toLocation) {
    throw new Error("Destination is required.");
  }

  const notes = text(input.notes);
  if (!notes) {
    throw new Error("Expense note is required.");
  }

  const tripStartDate = parseRequiredDate(input.tripStartDate, "From date");
  const tripEndDate = parseRequiredDate(input.tripEndDate, "To date");
  if (new Date(tripEndDate).getTime() < new Date(tripStartDate).getTime()) {
    throw new Error("To date must be after from date.");
  }

  // No ticket: whatever amounts the form sent are dropped here, so none can reach the claim.
  const noTicket = input.noTicket === true;
  const goTicketAmount = noTicket ? 0 : roundMoney(numberValue(input.goTicketAmount));
  const returnTicketAmount = noTicket ? 0 : roundMoney(numberValue(input.returnTicketAmount));
  if (goTicketAmount < 0 || returnTicketAmount < 0) {
    throw new Error("Ticket amounts cannot be negative.");
  }

  const ticketAmount = roundMoney(goTicketAmount + returnTicketAmount);
  if (!noTicket && ticketAmount <= 0) {
    throw new Error("At least one ticket amount is required.");
  }

  // At least two photos (none owed on a No-ticket trip), all of them images. The words contain "required" or
  // "must be", which the route answers as a 400 the form shows as it is.
  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  const photoProblem = medicalRepPhotoProblem(attachments, { noTicket }) ?? medicalRepRepeatedFileProblem(attachments, "photo");
  if (photoProblem) {
    throw new Error(photoProblem);
  }

  return {
    attachments,
    goTicketAmount,
    noTicket,
    notes,
    returnTicketAmount,
    ticketAmount,
    toLocation,
    // Normalised to null rather than "" so `to_place_id` reads as absent in the database and in
    // every `is null` query, instead of as a present-but-empty value that looks chosen.
    toPlaceId: text(input.toPlaceId) || null,
    tripEndDate,
    tripStartDate,
  };
}

// ─── Other expense ──────────────────────────────────────────────────────────────────────────────
//
// Owner, 2026-11-23: "make it possible to choose either traveling as it is now or other. In other,
// for example, he have an invoice or anything that he paid and need to be paid to him … if other no
// destination will be chosen, only a field for a comment, and it is required, and date, and upload
// PDF or image is required, and make this option to pass by approval or rejection from the system
// administrator."
//
// So an Other claim carries: one date, the amount paid, the rep's comment (required) and the
// invoice — at least one PDF or photo (required). No destination, no tickets, no allowance, no
// distance. It is stored as `expense_type = 'other'` (the column has allowed it since 2026-09-03),
// priced on the typed amount alone, and waits for the Super Admin on Expense Approvals, where a
// non-trip claim is never Ready (approvals/checks.ts reads the invoice as "your call").

/** The two kinds the rep's form offers. Traveling is the form as it was; Other is the invoice claim. */
export type MedicalRepExpenseKind = "traveling" | "other";

export function isMedicalRepExpenseKind(value: unknown): value is MedicalRepExpenseKind {
  return value === "traveling" || value === "other";
}

/** The fewest invoice files an Other claim may carry (owner, 2026-11-23: "upload … is required"). */
export const MEDICAL_REP_OTHER_MIN_FILES = 1;

/** The most — the same cap the main Submit Expense form puts on an invoice or ticket. */
export const MEDICAL_REP_OTHER_MAX_FILES = TICKET_MAX_FILES;

/**
 * The most the files may weigh together. A PDF cannot be shrunk in the browser, and the whole form
 * travels as one body through the proxy, which Next buffers only up to 10 MB.
 */
export const MEDICAL_REP_OTHER_MAX_TOTAL_BYTES = 9 * 1024 * 1024;

/** The invoice types the server stores (car-evidence-storage.ts accepts exactly these three). */
const MEDICAL_REP_OTHER_CONTENT_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);

/**
 * Whether the invoice files are enough to submit, in words the rep can act on — ONE answer for the
 * form's Submit button and the server's refusal. Every sentence carries "required" or "must be",
 * which the route answers as a 400 the form shows as it is.
 */
export function medicalRepOtherFileProblem(
  files: ReadonlyArray<{ contentType: string; size: number }>,
): string | null {
  if (files.length < MEDICAL_REP_OTHER_MIN_FILES) {
    return "The invoice or receipt is required — attach a PDF or a photo.";
  }
  if (files.length > MEDICAL_REP_OTHER_MAX_FILES) {
    return `Files must be ${MEDICAL_REP_OTHER_MAX_FILES} or fewer — remove ${files.length - MEDICAL_REP_OTHER_MAX_FILES}.`;
  }
  if (files.some((file) => !MEDICAL_REP_OTHER_CONTENT_TYPES.has(file.contentType))) {
    return "Every file must be a PDF or a photo (JPG or PNG).";
  }
  const total = files.reduce((sum, file) => sum + (Number.isFinite(file.size) ? file.size : 0), 0);
  if (total > MEDICAL_REP_OTHER_MAX_TOTAL_BYTES) {
    return "The files must be 9 MB or less together — remove one, or attach a smaller PDF.";
  }
  return null;
}

export type MedicalRepOtherExpenseInput = {
  amount: number;
  attachments: MedicalRepSimpleExpenseAttachment[];
  /** The day the rep paid, as the form's date box sends it (YYYY-MM-DD). */
  expenseDate: string;
  notes: string;
};

export type NormalizedMedicalRepOtherExpenseInput = {
  amount: number;
  attachments: MedicalRepSimpleExpenseAttachment[];
  /** Midnight UTC of the chosen day, the same shape the traveling form stores its dates in. */
  expenseDate: string;
  notes: string;
};

/**
 * Checks an Other claim. `today` is Cairo's calendar day (YYYY-MM-DD): an invoice is a cost already
 * paid, so a day after today is refused — the date box on the form stops at today as well.
 */
export function validateMedicalRepOtherExpenseInput(
  input: MedicalRepOtherExpenseInput,
  today: string,
): NormalizedMedicalRepOtherExpenseInput {
  const rawDate = text(input.expenseDate);
  if (!rawDate) {
    throw new Error("Date is required.");
  }
  const day = rawDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(new Date(`${day}T00:00:00Z`).getTime())) {
    throw new Error("Date is invalid.");
  }
  if (today && day > today) {
    throw new Error("Date must be today or earlier.");
  }

  const amount = roundMoney(numberValue(input.amount));
  if (amount <= 0) {
    throw new Error("Invoice amount is required — enter the amount on the invoice.");
  }

  const notes = text(input.notes);
  if (!notes) {
    throw new Error("Comment is required — say what this payment was for.");
  }

  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  const fileProblem = medicalRepOtherFileProblem(attachments) ?? medicalRepRepeatedFileProblem(attachments, "file");
  if (fileProblem) {
    throw new Error(fileProblem);
  }

  return {
    amount,
    attachments,
    expenseDate: new Date(`${day}T00:00:00Z`).toISOString(),
    notes,
  };
}

// ─── What the form still needs ──────────────────────────────────────────────────────────────────
//
// Owner, 2026-12-27: "show what is missing beside the grey Submit Expense button". A rep with no
// photos and an empty note saw a grey button and no reason. The button is DERIVED from these lists —
// it is live exactly when the list is empty — so a new requirement can only be added here, and the
// screen can never grey the button without naming why. Each entry wears its field's own label.

export type MedicalRepTravelingFormState = {
  /** The permission and a home address on file; every trip starts from it. */
  canSubmit: boolean;
  fare: "loading" | "none" | "priced" | "refused";
  noTicket: boolean;
  notes: string;
  photos: ReadonlyArray<{ contentType: string }>;
  ticketTotal: number;
  toLocation: string;
  tripEndDate: string;
  tripStartDate: string;
};

/** What a Traveling claim still needs before it can be sent, in the form's own order; empty = ready. */
export function medicalRepTravelingMissing(form: MedicalRepTravelingFormState): string[] {
  const missing: string[] = [];
  if (!form.canSubmit) missing.push("Your home address (contact HR)");

  const photoProblem = medicalRepPhotoProblem(form.photos, { noTicket: form.noTicket });
  if (photoProblem) {
    const more = MEDICAL_REP_MIN_PHOTOS - form.photos.length;
    missing.push(
      more <= 0 || form.noTicket
        ? photoProblem
        : form.photos.length === 0
          ? `${more} photos`
          : `${more} more ${more === 1 ? "photo" : "photos"}`,
    );
  }

  if (!form.tripStartDate) missing.push("From Date");
  if (!form.tripEndDate) missing.push("To Date");
  else if (form.tripStartDate && form.tripEndDate < form.tripStartDate) missing.push("A To Date on or after the From Date");

  if (!form.noTicket && !(form.ticketTotal > 0)) missing.push("Ticket amount");
  if (!text(form.toLocation)) missing.push("Destination");
  else if (form.noTicket && !(form.ticketTotal > 0)) {
    missing.push(form.fare === "loading" ? "Train fare (being worked out)" : "Train fare");
  }
  if (!text(form.notes)) missing.push("Note");
  return missing;
}

export type MedicalRepOtherFormState = {
  amount: number;
  /** The permission alone: an invoice travels nowhere. */
  canSubmit: boolean;
  expenseDate: string;
  files: ReadonlyArray<{ contentType: string; size: number }>;
  notes: string;
  /** Cairo's calendar day, YYYY-MM-DD. */
  today: string;
};

/** What an Other claim still needs before it can be sent, in the form's own order; empty = ready. */
export function medicalRepOtherMissing(form: MedicalRepOtherFormState): string[] {
  const missing: string[] = [];
  if (!form.canSubmit) missing.push("Permission to submit (contact HR)");
  if (!form.expenseDate) missing.push("Date");
  else if (form.expenseDate > form.today) missing.push("A date that is today or earlier");
  if (!(form.amount > 0)) missing.push("Invoice amount");
  const fileProblem = medicalRepOtherFileProblem(form.files);
  if (fileProblem) missing.push(form.files.length === 0 ? "Invoice (PDF or photo)" : fileProblem);
  if (!text(form.notes)) missing.push("Comment");
  return missing;
}
