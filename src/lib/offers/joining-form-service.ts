import { createHmac, randomUUID } from "node:crypto";

import { systemAccessContext } from "@/lib/auth/permissions";
import { provisionNewHireAccess } from "@/lib/employees/access-provisioning";
import { loginProvisioningFailure, mailboxTaskFailure, startHireHandoff } from "@/lib/employees/hire-handoff";
import {
  getEmployeeDirectoryRows,
  isActiveLifecycleStatus,
  upsertEmployee,
  type EmployeeMutationInput,
} from "@/lib/employees/employee-directory";
import { uploadEmployeePhoto } from "@/lib/employees/employee-photo";
import { generateNextHrIdForLine } from "@/lib/employees/hr-id-helper";
import { regionTeamIdFor } from "@/lib/employees/region-team";
import { resolveGovernorate } from "@/lib/geo/egypt-locations";
import {
  downloadHiringDocumentFile,
  removeHiringDocumentFiles,
  uploadHiringDocumentFile,
} from "@/lib/hiring-documents/file-storage";
import { readAndApplyHiringDocuments } from "@/lib/hiring-documents/document-reader";
import { attachHiringDocumentFiles, updateHiringDocumentStatus } from "@/lib/hiring-documents/service";
import { canonicalHrIdForDisplay } from "@/lib/hr-id";
import { joiningFormMailboxAddress } from "@/lib/new-hire-mailbox/address";
import { openAndAnnounceNewHireMailboxes } from "@/lib/new-hire-mailbox/notify";
import { logError, logInfo } from "@/lib/observability/log";
import { readAndSaveIdCardName } from "@/lib/employees/id-card-name";
import { readOfferAcceptToken } from "@/lib/offers/accept-token";
import { announceJoiningFormBlocked } from "@/lib/offers/accepted-offer-alert";
import { toLetterDate } from "@/lib/offers/dates";
import { buildOfferHireDraft } from "@/lib/offers/hire-draft";
import { announceNewJoinerToHeadOffice } from "@/lib/offers/new-joiner-announcement";
import { afterResponse } from "@/lib/http/after-response";
import {
  JOINING_DOCUMENT_LABELS,
  JOINING_FORM_DOCUMENTS,
  JOINING_FORM_GOVERNORATES,
  JOINING_FORM_STATE_MESSAGE,
  JOINING_WORK_RECORD_FIELD,
  addCalendarDays,
  documentsHoldingHire,
  isJoiningDocumentField,
  joiningHireDateAfterDocuments,
  missingRequiredDocuments,
  validateJoiningDocument,
  validateJoiningPostponement,
  validateWorkRecordDate,
  workRecordDateWindow,
  joiningFormPaymentMode,
  joiningFormState,
  offerRequiresSeat,
  sameJoinerName,
  validateJoiningFacePhoto,
  validateJoiningForm,
  validateJoiningIdPhotos,
  type JoiningDocumentField,
  type JoiningFormClean,
  type JoiningFormField,
  type JoiningFormPhotoField,
  type JoiningFormState,
  type JoiningFormUploadField,
  type WorkRecordDateWindow,
} from "@/lib/offers/joining-form";
import {
  claimOfferForJoiningForm,
  getOffer,
  isOfferNotFound,
  releaseOfferJoiningClaim,
  stampOfferAcceptedByJoiningForm,
  stampOfferAwaitingJoiningDocuments,
} from "@/lib/offers/service";
import { pickReportsToManager, reportsToChoicesForTitle } from "@/lib/offers/reports-to-choices";
import { pendingJoiningStandsFor } from "@/lib/offers/revision-rules";
import type { OfferRecord, OfferVacancyOption } from "@/lib/offers/types";
import { checkOfferVacancy } from "@/lib/offers/vacancies";
import { resolveStandardSalaryAllowances } from "@/lib/payroll/allowance-policy";
import { deriveSalaryFromNet, statutoryConfigForSalary } from "@/lib/payroll/salary-autofill";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { quotedOrClause } from "@/lib/supabase/search-filter";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { todayInCairo } from "@/lib/date-only";

/**
 * The joining form's I/O — the read behind the page and the write behind Submit (owner, 2026-10-08).
 * The rules themselves are pure, in ./joining-form.ts.
 *
 * ── THE HIRE GOES THROUGH THE SAME CHAIN AS HR'S ADD EMPLOYEE, in the same order ──
 * `app/api/employees/route.ts` POST: `upsertEmployee` (HR ID, seat trigger, vacancy close,
 * replacement ownership) → `provisionNewHireAccess` → `openAndAnnounceNewHireMailboxes`. A joiner
 * who filled the form is the same hire HR would have typed, so he must land in exactly the same
 * state; `tests/offer-joining-form.test.ts` pins that both doors call all three. (The iReports360
 * account-setup notice that sat third in this chain was retired on 2026-11-07 with the vendor CRM.) The money is the hire bridge's (`buildOfferHireDraft` hands over the
 * NET) run through `deriveSalaryFromNet`, the Employee Master's own chain — nothing here derives a
 * salary of its own, and `src/lib/payroll/policy.ts` is untouched.
 *
 * ── No login, so every input is a stranger's ──
 * The token is checked, the offer state is re-read, every answer is validated server-side whatever
 * the page did, and only the fields the candidate is allowed to set reach the record — everything
 * else comes from the offer and the seat.
 */

/** The seat-side facts the page shows and the record is written from. */
type JoiningFormSeat = {
  areaCode: string | null;
  areaId: number | null;
  areaName: string | null;
  departmentId: number | null;
  departmentName: string | null;
  lineId: number | null;
  lineName: string | null;
  managerHrId: string | null;
  managerName: string | null;
  positionId: number | null;
  positionTitle: string | null;
  regionName: string | null;
};

export type JoiningFormView =
  | { kind: "invalid" }
  | { body: string; kind: "closed"; state: Exclude<JoiningFormState, "open">; title: string }
  | {
      kind: "open";
      offer: {
        candidateEmail: string;
        candidateName: string;
        reference: string;
        salutationName: string;
      };
      job: {
        contractType: string;
        departmentName: string | null;
        hireDate: string;
        hrIdPreview: string | null;
        jobTitle: string;
        lineName: string | null;
        areaName: string | null;
        regionName: string | null;
        managerHrId: string | null;
        managerName: string | null;
        satoEmail: string | null;
        satoEmailReason: string | null;
      };
      pay: {
        baseSalary: number;
        basicSalary: number;
        extraCostOfLiving: number;
        fuelAllowance: number;
        grossSalary: number;
        netSalary: number;
      } | null;
      residence: {
        areaOptions: string[];
        defaultCity: string | null;
        /** Per area option, the governorate it pre-selects (Arabic value) when one is recognised. */
        cityByArea: Record<string, string>;
      };
      /** The hiring documents already uploaded from this link (owner, 2026-12-09), so a reload keeps them. */
      documents: { uploaded: JoiningUploadedDocument[] };
      /** The days he may choose to upload his work record on (owner, 2026-12-17), or null when there are none. */
      workRecordWindow: WorkRecordDateWindow | null;
    }
  | {
      /** Hired on a day he gave for his work record: the link takes that one document, nothing else (owner, 2026-12-17). */
      kind: "work_record";
      dueDate: string;
      jobTitle: string;
      reference: string;
      salutationName: string;
    }
  | {
      /** Submitted with a required hiring document missing: the page lists what is left (owner, 2026-12-09). */
      kind: "documents";
      candidateName: string;
      gender: "female" | "male";
      jobTitle: string;
      missing: JoiningDocumentField[];
      postponedUntil: string;
      reference: string;
      salutationName: string;
      uploaded: JoiningUploadedDocument[];
      /** The day he gave for his work record at Submit, while it can still be kept. */
      workRecordDate: string | null;
      workRecordWindow: WorkRecordDateWindow | null;
    };

export type JoiningUploadedDocument = { field: JoiningDocumentField; fileName: string };

/** Full time unless the offer says otherwise — the only contract type the master holds today. */
const DEFAULT_CONTRACT_TYPE = "full time";

function contractTypeLabel(value: string): string {
  return value.replace(/\b\w/g, (c) => c.toUpperCase());
}

function governorateValue(english: string | null): string | null {
  if (!english) return null;
  const match = JOINING_FORM_GOVERNORATES.find((g) => g.label.startsWith(`${english} ·`));
  return match?.value ?? null;
}

/**
 * The seat with the offer's CHOSEN reporting line applied. A Product Manager's offer names the
 * Marketing Manager or the Group Product Manager (`reports-to-choices.ts`); the record and the new
 * joiner announcement must name that person, not the vacancy's default manager. Every other offer,
 * a title held by nobody or by several, and a failed read all keep the vacancy's manager.
 */
async function withOfferReportsTo(seat: JoiningFormSeat | null, offer: OfferRecord): Promise<JoiningFormSeat | null> {
  if (!seat) return null;
  const wanted = String(offer.reportsTo ?? "").trim().toLowerCase();
  if (!wanted || !reportsToChoicesForTitle(offer.title).some((choice) => choice.toLowerCase() === wanted)) return seat;
  try {
    const { getEmployeeDirectoryRows, isActiveLifecycleStatus } = await import("@/lib/employees/employee-directory");
    const rows = await getEmployeeDirectoryRows();
    const manager = pickReportsToManager({
      offerTitle: offer.title,
      people: rows.map((row) => ({
        active: isActiveLifecycleStatus(row.employmentStatus),
        hrId: row.hrId,
        jobTitle: row.jobTitle,
        lineId: row.lineId,
        name: row.displayName || row.fullName,
      })),
      reportsTo: offer.reportsTo,
      seatLineId: seat.lineId,
    });
    return manager ? { ...seat, managerHrId: manager.hrId, managerName: manager.name } : seat;
  } catch (error) {
    logError("The joining form could not read who holds the offer's reporting line; the vacancy's manager stays", {
      context: { offerId: offer.id },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_reports_to_unread" },
    });
    return seat;
  }
}

async function loadSeat(vacancy: OfferVacancyOption | null): Promise<JoiningFormSeat | null> {
  if (!vacancy) return null;
  const db = getSupabaseAdmin();
  const [area, department] = await Promise.all([
    vacancy.areaId
      ? db.from("areas").select("code,name").eq("id", vacancy.areaId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    vacancy.departmentId
      ? db.from("departments").select("name").eq("id", vacancy.departmentId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  // A failed read throws: "no department" would work the joiner's pay out with the wrong allowances.
  if (area.error) throw new Error(`The seat's area could not be read: ${area.error.message}`);
  if (department.error) throw new Error(`The seat's department could not be read: ${department.error.message}`);
  const areaRow = (area.data ?? null) as { code?: string | null; name?: string | null } | null;
  const departmentRow = (department.data ?? null) as { name?: string | null } | null;
  return {
    areaCode: areaRow?.code ?? null,
    areaId: vacancy.areaId,
    areaName: vacancy.areaName ?? areaRow?.name ?? null,
    departmentId: vacancy.departmentId,
    departmentName: departmentRow?.name ?? null,
    lineId: vacancy.lineId,
    lineName: vacancy.lineName,
    managerHrId: vacancy.managerHrId,
    managerName: vacancy.managerName,
    positionId: vacancy.positionId,
    positionTitle: vacancy.positionTitle,
    regionName: vacancy.regionName,
  };
}

/**
 * The team of the seat he is hired into (owner, 2026-12-31: "Fix the joining form"). The form left it empty on
 * everybody it hired, and HR's Add Employee has a person picking it. Never stops a hire: with no single answer, or
 * when the teams cannot be read, the record is made without one and the error log says so.
 */
export async function joiningFormTeamId(seat: Pick<JoiningFormSeat, "areaId" | "lineId" | "regionName"> | null, offerId: string): Promise<number | null> {
  if (!seat?.areaId) return null;
  try {
    const teamId = await regionTeamIdFor(seat);
    if (teamId === null) throw new Error("No single active team on the seat's area carries its region's name.");
    return teamId;
  } catch (error) {
    logError("The joining form could not work out the new hire's team, so the record was made without one", {
      context: { areaId: seat.areaId, offerId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_team_unset" },
    });
    return null;
  }
}

/**
 * The neighbourhoods (sales bricks) of the seat's own area — "make it cascading based on the area
 * the job offer is sent to him". A district manager's seat sits on a district code that carries no
 * bricks, and a non-sales seat has no area at all; both get an empty list, and the page then asks
 * him to type the area instead.
 */
async function residenceAreaOptions(areaCode: string | null): Promise<string[]> {
  if (!areaCode) return [];
  // Every active brick of the area, paged (brick_id is the primary key): a fixed row count would
  // leave neighbourhoods out of the list he picks his residence from, with nothing to say so.
  let bricks: Array<{ brick_name: string | null }>;
  try {
    bricks = await fetchAllRows<{ brick_name: string | null }>(
      () =>
        getSupabaseAdmin()
          .from("source_of_sales_bricks")
          .select("brick_name")
          .eq("area_code", areaCode)
          .eq("active", true),
      "brick_id",
    );
  } catch {
    return [];
  }
  const names = new Set<string>();
  for (const row of bricks) {
    const name = String(row.brick_name ?? "").replace(/\s+/g, " ").trim();
    if (name) names.add(name);
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b, "ar"));
}

/** Every company address in use or already queued — a generated address must not be one of them. */
async function takenCompanyAddresses(): Promise<Set<string>> {
  const taken = new Set<string>();
  const rows = await getEmployeeDirectoryRows({ includeInactive: true });
  for (const row of rows) {
    const address = String(row.workEmail ?? "").trim().toLowerCase();
    if (address) taken.add(address);
  }
  // Every queued address, paged (id is the tiebreak): a fixed row count would let a generated
  // address collide with one past the cut. A failed read still adds nothing, as it always did.
  let tasks: Array<{ email_address: string | null; status: string | null }> = [];
  try {
    tasks = await fetchAllRows<{ email_address: string | null; status: string | null }>(
      () =>
        getSupabaseAdmin()
          .from("new_hire_mailbox_tasks")
          .select("email_address,status")
          .not("email_address", "is", null),
      "id",
    );
  } catch {
    tasks = [];
  }
  for (const task of tasks) {
    if (task.status !== "not_needed" && task.email_address) taken.add(task.email_address.trim().toLowerCase());
  }
  return taken;
}

/** A joining form submitted with a required hiring document missing (`offer_joining_pending`). */
type PendingJoining = {
  answers: JoiningFormClean & { workRecordDate?: string | null };
  completedAt: string | null;
  postponeDays: number;
  postponedUntil: string;
  submittedAt: string | null;
};

type Loaded = {
  offer: OfferRecord;
  pending: PendingJoining | null;
  requiresSeat: boolean;
  seat: JoiningFormSeat | null;
  state: JoiningFormState;
  vacancy: OfferVacancyOption | null;
};

async function loadOffer(token: string): Promise<Loaded | null> {
  const offerId = readOfferAcceptToken(token);
  if (!offerId) return null;
  let offer: OfferRecord;
  try {
    offer = await getOffer(offerId);
  } catch (error) {
    if (isOfferNotFound(error)) return null;
    throw error;
  }
  const requiresSeat = offerRequiresSeat(offer.title);
  // Three answers, not two (REC-034): a seat that could not be READ is never a seat that was filled.
  const seatCheck = offer.employeeHrId ? null : await checkOfferVacancy(offer.vacancyId);
  const vacancy = seatCheck?.status === "open" ? seatCheck.vacancy : null;
  const kept = offer.employeeHrId ? null : await readPendingJoining(offer.id);
  // A form kept before the offer's latest send answered an earlier version of the letter (an update
  // was sent since). It is ignored, so the form opens and he accepts the new terms by submitting again.
  const pending = kept && pendingJoiningStandsFor(kept.submittedAt, offer.sentAt) ? kept : null;
  const state = joiningFormState({
    awaitingDocuments: Boolean(pending && !pending.completedAt),
    employeeHrId: offer.employeeHrId ?? null,
    requiresSeat,
    revision: offer.revision ?? 0,
    seatOpen: Boolean(vacancy),
    seatUnread: seatCheck?.status === "unread",
    status: offer.status,
  });
  const seat = state === "open" || state === "awaiting_documents" ? await withOfferReportsTo(await loadSeat(vacancy), offer) : null;
  return { offer, pending, requiresSeat, seat, state, vacancy };
}

/** The pending joining of an offer, or null. A failed read throws: "no pending row" would re-open the form. */
async function readPendingJoining(offerId: string): Promise<PendingJoining | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("offer_joining_pending")
    .select("answers,completed_at,postpone_days,postponed_until,submitted_at")
    .eq("offer_id", offerId)
    .maybeSingle();
  if (error) throw new Error(`The pending joining form could not be read: ${error.message}`);
  if (!data) return null;
  const row = data as { answers: PendingJoining["answers"]; completed_at: string | null; postpone_days: number; postponed_until: string; submitted_at: string | null };
  return {
    answers: row.answers,
    completedAt: row.completed_at,
    postponeDays: Number(row.postpone_days),
    postponedUntil: String(row.postponed_until).slice(0, 10),
    submittedAt: row.submitted_at,
  };
}

// ── The hiring documents, held until the record exists (owner, 2026-12-09) ──────────────────────────
// Each one is uploaded on its own (POST …/documents) into the PRIVATE hiring-documents bucket under
// `joining-form/<offer>/<field>/…`, with a row in `offer_joining_documents`. A re-upload of the same
// field replaces the row and removes the old object. Once the record exists each is filed into the
// slot its `joining_form_upload` marks, and the staged copy is removed.

type StagedDocument = {
  contentType: string;
  field: string;
  fileName: string;
  sizeBytes: number;
  storagePath: string;
};

/** Every file staged for an offer. A failed read throws — "nothing uploaded" would postpone a ready hire. */
async function readStagedDocuments(offerId: string): Promise<StagedDocument[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("offer_joining_documents")
    .select("field,storage_path,content_type,size_bytes,file_name")
    .eq("offer_id", offerId);
  if (error) throw new Error(`The joining form's documents could not be read: ${error.message}`);
  return ((data ?? []) as Array<{ content_type: string; field: string; file_name: string; size_bytes: number; storage_path: string }>).map((row) => ({
    contentType: row.content_type,
    field: row.field,
    fileName: row.file_name,
    sizeBytes: Number(row.size_bytes),
    storagePath: row.storage_path,
  }));
}

function uploadedDocuments(staged: StagedDocument[]): JoiningUploadedDocument[] {
  const order = JOINING_FORM_DOCUMENTS.map((d) => d.field as string);
  return staged
    .filter((doc): doc is StagedDocument & { field: JoiningDocumentField } => isJoiningDocumentField(doc.field))
    .sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field))
    .map((doc) => ({ field: doc.field, fileName: doc.fileName }));
}

/**
 * The work record a joiner was hired without (owner, 2026-12-17): the slot is marked missing WITH a
 * deadline on Hiring Documents, which is the one place the day is kept. HR moving the deadline moves
 * it for him too, and HR receiving the paper closes the link. Null when nothing is owed; a failed read
 * throws, because "nothing owed" would tell him he is finished.
 */
async function readOwedWorkRecord(employeeHrId: string): Promise<{ documentId: string; dueDate: string } | null> {
  const hrId = canonicalHrIdForDisplay(employeeHrId);
  const documentId = await readWorkRecordSlot();
  if (!hrId || !documentId) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("hiring_document_statuses")
    .select("due_date,status")
    .eq("employee_hr_id", hrId)
    .eq("document_id", documentId)
    .maybeSingle();
  if (error) throw new Error(`The work record's status could not be read: ${error.message}`);
  const row = data as { due_date: string | null; status: string } | null;
  return row?.status === "missing" && row.due_date ? { documentId, dueDate: String(row.due_date).slice(0, 10) } : null;
}

/** The Hiring Documents slot the work record is filed in, by its mark and never by its admin-editable name. */
async function readWorkRecordSlot(): Promise<string | null> {
  const mark = JOINING_FORM_DOCUMENTS.find((doc) => doc.field === JOINING_WORK_RECORD_FIELD)?.slot ?? "";
  const { data, error } = await getSupabaseAdmin()
    .from("hiring_document_definitions")
    .select("id")
    .eq("joining_form_upload", mark)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new Error(`The work record's slot could not be read: ${error.message}`);
  return String((data as { id?: string } | null)?.id ?? "").trim() || null;
}

/** Put the day he gave on his Hiring Documents. Runs after the record exists, so it never throws. */
async function recordWorkRecordDeadline(hrId: string, dueDate: string): Promise<boolean> {
  try {
    const documentId = await readWorkRecordSlot();
    if (!documentId) throw new Error("No active Hiring Documents slot is marked for the joining form's work record.");
    await updateHiringDocumentStatus(
      { ...systemAccessContext, loginId: "joining-form" },
      { documentId, dueDate, employeeHrId: hrId, status: "missing" },
    );
    return true;
  } catch (error) {
    logError("The joining form created the record but could not set the work record's deadline", {
      context: { dueDate, hrId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_work_record_deadline_failed" },
    });
    return false;
  }
}

function extensionFor(contentType: string): string {
  return contentType === "application/pdf" ? "pdf" : contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
}

/** A file name safe to store and show: his own name kept readable, its extension the type's. */
function cleanFileName(raw: string | null | undefined, contentType: string, fallback: string): string {
  const stem = String(raw ?? "")
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${stem || fallback}.${extensionFor(contentType)}`;
}

/** Store one file for an offer's field, replacing what was there. Throws on any failure, leaving the old one. */
async function stageJoiningFile(
  offerId: string,
  field: string,
  file: { bytes: Buffer; contentType: string; fileName: string },
): Promise<StagedDocument> {
  const db = getSupabaseAdmin();
  const contentType = file.contentType.trim().toLowerCase();
  const safeSegment = file.fileName.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || `${field}.${extensionFor(contentType)}`;
  const storagePath = `joining-form/${offerId}/${field}/${randomUUID()}-${safeSegment}`;
  const previous = await db.from("offer_joining_documents").select("storage_path").eq("offer_id", offerId).eq("field", field).maybeSingle();
  if (previous.error) throw new Error(previous.error.message);
  await uploadHiringDocumentFile({ bytes: file.bytes, contentType, path: storagePath });
  const row = {
    content_type: contentType,
    field,
    file_name: file.fileName,
    offer_id: offerId,
    size_bytes: file.bytes.length,
    storage_path: storagePath,
    uploaded_at: new Date().toISOString(),
  };
  const { error } = await db.from("offer_joining_documents").upsert(row, { onConflict: "offer_id,field" });
  if (error) {
    await removeHiringDocumentFiles([storagePath]);
    throw new Error(error.message);
  }
  const oldPath = String((previous.data as { storage_path?: string } | null)?.storage_path ?? "");
  if (oldPath && oldPath !== storagePath) await removeHiringDocumentFiles([oldPath]);
  return { contentType, field, fileName: file.fileName, sizeBytes: file.bytes.length, storagePath };
}

/** Drop staged copies once their file is filed on the record. Best effort: a leftover is a stray object, never a lie. */
async function clearStaged(offerId: string, docs: StagedDocument[]): Promise<void> {
  if (docs.length === 0) return;
  await removeHiringDocumentFiles(docs.map((doc) => doc.storagePath));
  await getSupabaseAdmin().from("offer_joining_documents").delete().eq("offer_id", offerId).in("field", docs.map((doc) => doc.field));
}

/**
 * The record's salary lines, from the offer's NET.
 *
 * 🔴 THE ALLOWANCES ARE PAYROLL'S OWN, NOT THE TITLE TABLE'S. Payroll pays the stored base plus the
 * cost of living and fuel IT resolves for the record's title, position, department and line
 * (`resolveStandardSalaryAllowances`, read by automated payroll). The Employee Master's title table
 * matches titles exactly and falls back to 1,500, so for a "District Manager", a "Product Manager -
 * CNS" or a "Training Specialist" it subtracted 1,500 too little and payroll would have paid up to
 * 1,500 EGP a month over the agreed net, with nobody looking (risk review, 2026-10-08). Handing
 * payroll's figures to `deriveSalaryFromNet` as the allowances makes base + payroll's allowances =
 * the offer's net exactly. Base and basic still come from policy.ts through that chain.
 */
function payFor(offer: OfferRecord, jobTitle: string, seat: JoiningFormSeat | null, hireDate: string) {
  const when = /^\d{4}-\d{2}-\d{2}$/.test(hireDate) ? hireDate : todayInCairo();
  const payroll = resolveStandardSalaryAllowances({
    departmentName: seat?.departmentName ?? null,
    jobTitle,
    lineName: seat?.lineName ?? null,
    month: Number(when.slice(5, 7)),
    positionTitle: seat?.positionTitle ?? null,
    year: Number(when.slice(0, 4)),
  });
  const derived = deriveSalaryFromNet({
    extraCostOfLiving: payroll.extraCostOfLiving,
    fuelAllowance: payroll.fuelAllowance,
    jobTitle,
    netSalary: offer.totalMonthly,
  }, statutoryConfigForSalary(hireDate));
  if (!derived) return null;
  return {
    baseSalary: derived.baseSalary,
    basicSalary: derived.basicSalary,
    extraCostOfLiving: derived.extraCostOfLiving,
    fuelAllowance: derived.fuelAllowance,
    grossSalary: derived.grossSalary,
    insuranceWage: derived.insuranceWage,
    netSalary: derived.netSalary,
    socialInsurance: derived.socialInsurance,
    taxes: derived.taxes,
  };
}

/** What the page renders for a token. Never throws for a bad link — that is the "invalid" view. */
export async function loadJoiningForm(token: string): Promise<JoiningFormView> {
  const loaded = await loadOffer(token);
  if (!loaded) return { kind: "invalid" };
  const { offer, pending, seat, state, vacancy } = loaded;
  if (state === "awaiting_documents" && pending) {
    const staged = await readStagedDocuments(offer.id);
    const awaitingDraft = buildOfferHireDraft({ offer, vacancy });
    const today = todayInCairo();
    // Hired today, were he to finish now, or on the letter's start date when that is later.
    const workRecordWindow = workRecordDateWindow(awaitingDraft.hireDate ? joiningHireDateAfterDocuments(awaitingDraft.hireDate, today) : null, today);
    return {
      candidateName: offer.candidateName,
      gender: pending.answers.gender,
      jobTitle: awaitingDraft.jobTitle,
      kind: "documents",
      missing: missingRequiredDocuments(pending.answers.gender, staged.map((doc) => doc.field)),
      postponedUntil: pending.postponedUntil,
      reference: offer.reference,
      salutationName: offer.salutationName || offer.candidateName,
      uploaded: uploadedDocuments(staged),
      workRecordDate: validateWorkRecordDate(pending.answers.workRecordDate, workRecordWindow).date,
      workRecordWindow,
    };
  }
  if (state === "submitted" && offer.employeeHrId) {
    const owed = await readOwedWorkRecord(offer.employeeHrId);
    if (owed) {
      return {
        dueDate: owed.dueDate,
        jobTitle: offer.title,
        kind: "work_record",
        reference: offer.reference,
        salutationName: offer.salutationName || offer.candidateName,
      };
    }
  }
  if (state !== "open") return { ...JOINING_FORM_STATE_MESSAGE[state], kind: "closed", state };

  const draft = buildOfferHireDraft({ offer, vacancy });
  // No readable start date → no record: an active hire with a blank hire date is paid a full,
  // unprorated month. HR confirms the date first (the submit alerts them).
  if (!draft.hireDate) return { ...JOINING_FORM_STATE_MESSAGE.start_date_pending, kind: "closed", state: "start_date_pending" };
  const pay = payFor(offer, draft.jobTitle, seat, draft.hireDate);

  let hrIdPreview: string | null = null;
  try {
    hrIdPreview = await generateNextHrIdForLine(seat?.lineId ?? null);
  } catch {
    hrIdPreview = null;
  }

  let satoEmail: string | null = null;
  let satoEmailReason: string | null = null;
  try {
    const proposal = joiningFormMailboxAddress(offer.candidateName, await takenCompanyAddresses());
    satoEmail = proposal.address;
    satoEmailReason = proposal.reason;
  } catch {
    // The page then reads plainly "HR will send it to you" — no reason worth showing him.
    satoEmailReason = null;
  }

  const areaOptions = await residenceAreaOptions(seat?.areaCode ?? null);
  // A failed read of what he already uploaded must not take the whole form down: he sees empty slots
  // and uploads again (an upload overwrites its slot). The documents page and Submit still fail closed.
  let staged: StagedDocument[] = [];
  try {
    staged = await readStagedDocuments(offer.id);
  } catch (error) {
    logError("The joining form could not read the hiring documents already uploaded", {
      context: { offerId: offer.id },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_staged_read_failed" },
    });
  }
  const defaultCity = governorateValue(resolveGovernorate(seat?.areaName ?? null) ?? resolveGovernorate(offer.territory));
  const cityByArea: Record<string, string> = {};
  for (const name of areaOptions) {
    const value = governorateValue(resolveGovernorate(name));
    if (value) cityByArea[name] = value;
  }

  return {
    job: {
      areaName: seat?.areaName ?? null,
      contractType: contractTypeLabel(DEFAULT_CONTRACT_TYPE),
      departmentName: seat?.departmentName ?? null,
      hireDate: draft.hireDate,
      hrIdPreview,
      jobTitle: draft.jobTitle,
      lineName: seat?.lineName ?? null,
      managerHrId: seat?.managerHrId ?? null,
      managerName: seat?.managerName ?? null,
      regionName: seat?.regionName ?? null,
      satoEmail,
      satoEmailReason,
    },
    kind: "open",
    offer: {
      candidateEmail: offer.candidateEmail,
      candidateName: offer.candidateName,
      reference: offer.reference,
      salutationName: offer.salutationName || offer.candidateName,
    },
    pay: pay
      ? {
          baseSalary: pay.baseSalary,
          basicSalary: pay.basicSalary,
          extraCostOfLiving: pay.extraCostOfLiving,
          fuelAllowance: pay.fuelAllowance,
          grossSalary: pay.grossSalary,
          netSalary: pay.netSalary,
        }
      : null,
    residence: { areaOptions, cityByArea, defaultCity },
    documents: { uploaded: uploadedDocuments(staged) },
    workRecordWindow: workRecordDateWindow(draft.hireDate, todayInCairo()),
  };
}

export type JoiningFormSubmitResult =
  | { ok: true; hrId: string; offerId: string; pending?: undefined; satoEmail: string | null; satoEmailReason: string | null; workRecordDue: string | null }
  /** Accepted with a required hiring document missing: no record until it arrives (owner, 2026-12-09). */
  | { missing: JoiningDocumentField[]; ok: true; offerId: string; pending: true; postponedUntil: string }
  | { errors: Partial<Record<JoiningFormField | JoiningFormUploadField, string>>; ok: false; status: 400 }
  | { message: string; ok: false; status: 404 | 409 | 500 };

/** Keyed, so the stored value cannot be reversed by hashing every IPv4 address. */
function ipHash(ip: string | null): string | null {
  const value = String(ip ?? "").trim();
  const secret = process.env.PHOENIX_AUTH_SECRET?.trim();
  if (!value || !secret) return null;
  return createHmac("sha256", secret).update(`offer-joining-form.ip.v1\n${value}`).digest("hex");
}

const HR_WILL_CONTACT = "Our HR team has been told and will contact you shortly. You can also reply to the offer email.";

type ExistingHire = { kind: "none" } | { kind: "found"; reason: string } | { kind: "unknown" };

/**
 * Is this person already on the Employee Master? (risk review, 2026-10-08)
 *
 * The same email tells him to press Accept while HR may already have hired him through Add
 * Employee from this offer — a door that never sets `offers.employee_hr_id` and does not require a
 * national ID. So the match is wider than the ID: the national ID or the mobile on a CURRENT record,
 * or a record made SINCE THE OFFER WENT OUT whose name is his. A read that fails is "unknown" and
 * blocks the submit — a duplicate employee is paid, a delayed one is not.
 *
 * A record whose employment has ended does not count (owner, 2026-11-01): someone who resigned and
 * returns on a new offer is a NEW employee with a new record, and the old one stays as it is.
 * employees has no unique index on either column, so one person can hold several records, which is
 * why the read below takes no limit: with limit(1) a leaver's row could hide a current employee's.
 */
export async function findExistingHire(
  offer: Pick<OfferRecord, "candidateName" | "sentAt">,
  answers: { fullName: string; mobileNumber: string; nationalId: string },
  db: ReturnType<typeof getSupabaseAdmin> = getSupabaseAdmin(),
): Promise<ExistingHire> {
  const identity = await db
    .from("employees")
    .select("hr_id,employment_status")
    // Both values are typed by the CANDIDATE into the joining form, so they are the widest untrusted
    // input any `.or(...)` in this repo receives: a comma or a parenthesis in either one used to end
    // its arm early, and the duplicate-hire check then asked PostgREST a question nobody wrote —
    // which, because a failed read is "unknown" and a false negative is "no duplicate", is the
    // direction that pays a man twice. Quoted, both match literally (AGENTS.md MR-B04).
    .or(
      [
        quotedOrClause("national_id", "eq", answers.nationalId),
        quotedOrClause("mobile_number", "eq", answers.mobileNumber),
      ].join(","),
    );
  if (identity.error) return { kind: "unknown" };
  const holders = (identity.data ?? []) as Array<{ employment_status: string | null }>;
  if (holders.some((row) => isActiveLifecycleStatus(row.employment_status))) {
    return { kind: "found", reason: "the national ID or mobile typed is on a current Employee Master record." };
  }
  const since = offer.sentAt ?? new Date(Date.now() - 120 * 86_400_000).toISOString();
  // Every record made since the offer went out, paged (hr_id is the tiebreak): a fixed row count
  // here could cut off the very record being looked for, and a duplicate employee is paid.
  let recent: Array<{ full_name: string | null }>;
  try {
    recent = await fetchAllRows<{ full_name: string | null }>(
      () => db.from("employees").select("hr_id,full_name").gte("created_at", since),
      "hr_id",
    );
  } catch {
    return { kind: "unknown" };
  }
  for (const row of recent) {
    if (sameJoinerName(row.full_name, offer.candidateName) || sameJoinerName(row.full_name, answers.fullName)) {
      return { kind: "found", reason: "a record with this candidate's name was created after the offer was sent." };
    }
  }
  return { kind: "none" };
}

/**
 * The record this submit's own write left behind, when a later step of that write threw. Asked by the
 * HR ID minted for it, never by the national ID alone: a returning leaver's old record holds the same
 * ID, and the offer would be stamped with it. The national ID stays in the filter so that an HR ID
 * taken by somebody else in the same moment is not mistaken for his.
 */
export async function findRecordJustWritten(
  hrId: string,
  nationalId: string,
  db: ReturnType<typeof getSupabaseAdmin> = getSupabaseAdmin(),
): Promise<string> {
  const written = await db.from("employees").select("hr_id").eq("hr_id", hrId).eq("national_id", nationalId).limit(1);
  return String((written.data?.[0] as { hr_id?: string } | undefined)?.hr_id ?? "").trim();
}

/** One uploaded national ID photo, as the route read it off the request. */
export type JoiningFormPhoto = { bytes: Buffer; contentType: string };

/**
 * File the two national ID photos into the new record's "National ID copy" slot on Hiring Documents
 * (owner, 2026-10-08), through the store's own attach — the same rows, bucket, size and type checks
 * and checklist tick as HR's own upload, with the joiner named as the uploader.
 *
 * The slot is the one `hiring_document_definitions.joining_form_upload = 'national_id'` marks — never
 * matched on its admin-editable name. Runs AFTER the record exists, so it never throws: a refusal is
 * reported to HR in the acceptance alert, and the acceptance stands.
 */
async function fileJoiningIdPhotos(hrId: string, photos: Record<JoiningFormPhotoField, JoiningFormPhoto>): Promise<boolean> {
  try {
    const slot = await getSupabaseAdmin()
      .from("hiring_document_definitions")
      .select("id")
      .eq("joining_form_upload", "national_id")
      .eq("is_active", true)
      .maybeSingle();
    if (slot.error) throw new Error(slot.error.message);
    const documentId = String((slot.data as { id?: string } | null)?.id ?? "").trim();
    if (!documentId) throw new Error("No active Hiring Documents slot is marked for the joining form's national ID photos.");
    const extension = (contentType: string) => (contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg");
    await attachHiringDocumentFiles(
      { ...systemAccessContext, loginId: "joining-form" },
      {
        documentId,
        employeeHrId: hrId,
        mode: "upload",
        pages: [
          { bytes: photos.idFront.bytes, contentType: photos.idFront.contentType, fileName: `national-id-front.${extension(photos.idFront.contentType)}` },
          { bytes: photos.idBack.bytes, contentType: photos.idBack.contentType, fileName: `national-id-back.${extension(photos.idBack.contentType)}` },
        ],
        uploadedByHrId: hrId,
      },
    );
    return true;
  } catch (error) {
    logError("The joining form created the record but could not file the national ID photos", {
      context: { hrId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_id_photos_failed" },
    });
    return false;
  }
}

/**
 * The optional photo (owner, 2026-10-08): it becomes the new record's Phoenix profile photo, AND is
 * filed on Hiring Documents into the slot `joining_form_upload = 'photo'` marks ("(6) personal
 * photos") WITHOUT ticking it — that slot is six prints for the paper file, and HR still collects
 * them (his ruling). The two halves are independent: either can land without the other. Runs AFTER
 * the record exists and never throws — a photo that does not land costs the acceptance nothing.
 */
async function fileJoiningFacePhoto(hrId: string, photo: JoiningFormPhoto): Promise<{ filed: boolean; profile: boolean }> {
  const outcome = { filed: false, profile: false };
  try {
    await uploadEmployeePhoto(hrId, photo.bytes, photo.contentType);
    outcome.profile = true;
  } catch (error) {
    logError("The joining form created the record but could not set the profile photo", {
      context: { hrId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_profile_photo_failed" },
    });
  }
  try {
    const slot = await getSupabaseAdmin()
      .from("hiring_document_definitions")
      .select("id")
      .eq("joining_form_upload", "photo")
      .eq("is_active", true)
      .maybeSingle();
    if (slot.error) throw new Error(slot.error.message);
    const documentId = String((slot.data as { id?: string } | null)?.id ?? "").trim();
    if (!documentId) throw new Error("No active Hiring Documents slot is marked for the joining form's photo.");
    const extension = photo.contentType === "image/png" ? "png" : photo.contentType === "image/webp" ? "webp" : "jpg";
    await attachHiringDocumentFiles(
      { ...systemAccessContext, loginId: "joining-form" },
      {
        documentId,
        employeeHrId: hrId,
        markSubmitted: false,
        mode: "upload",
        pages: [{ bytes: photo.bytes, contentType: photo.contentType, fileName: `photo.${extension}` }],
        uploadedByHrId: hrId,
      },
    );
    outcome.filed = true;
  } catch (error) {
    logError("The joining form created the record but could not file the photo on Hiring Documents", {
      context: { hrId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_photo_filing_failed" },
    });
  }
  return outcome;
}

/**
 * Submit — the acceptance. In order: the link, the offer's state, every answer, the seat still open,
 * the ID not already on file, the claim on the offer row, the record through HR's own chain, then the
 * offer stamped accepted and the audit row. Any failure before the record exists gives the claim
 * back, so he can simply try again.
 */
export async function submitJoiningForm(
  token: string,
  answers: Partial<Record<JoiningFormField, unknown>>,
  photos: Partial<Record<JoiningFormUploadField, JoiningFormPhoto | null>>,
  meta: { ip: string | null; userAgent: string | null },
): Promise<JoiningFormSubmitResult> {
  const loaded = await loadOffer(token);
  if (!loaded) return { message: "This link is not valid any more. Please reply to the offer email.", ok: false, status: 404 };
  const { offer, seat, state, vacancy } = loaded;
  if (state !== "open") {
    // Only a seat that is really gone is HR's to settle. A failed read (seat_unread) tells nobody:
    // he is asked to try again, and the read failure is logged as offer_vacancy_read_failed.
    if (state === "seat_unavailable") {
      await announceJoiningFormBlocked(offer, "the seat on the offer is no longer open in the organogram.");
    }
    return { message: JOINING_FORM_STATE_MESSAGE[state].body, ok: false, status: 409 };
  }

  // The answers and the ID photos are judged together, so he sees every problem at once — and both
  // BEFORE the claim, so a missing photo never costs him a record.
  const areaOptions = await residenceAreaOptions(seat?.areaCode ?? null);
  const { errors, value } = validateJoiningForm(answers, { residenceAreaOptions: areaOptions, todayIso: todayInCairo() });
  const photoErrors: Partial<Record<JoiningFormUploadField, string>> = validateJoiningIdPhotos({
    idBack: photos.idBack ? { contentType: photos.idBack.contentType, size: photos.idBack.bytes.length } : null,
    idFront: photos.idFront ? { contentType: photos.idFront.contentType, size: photos.idFront.bytes.length } : null,
  });
  const facePhotoError = validateJoiningFacePhoto(
    photos.photo ? { contentType: photos.photo.contentType, size: photos.photo.bytes.length } : null,
  );
  if (facePhotoError) photoErrors.photo = facePhotoError;

  // The hiring documents (owner, 2026-12-09): each was uploaded on its own before Submit. Which are
  // still missing follows the gender the national ID gives — a man also owes his military certificate.
  // Something missing is not an error: he chooses how long to postpone his hire, and that answer is
  // judged here with the rest, before the claim.
  let staged: StagedDocument[];
  try {
    staged = await readStagedDocuments(offer.id);
  } catch (error) {
    logError("The joining form could not read the hiring documents uploaded for an offer", {
      context: { offerId: offer.id },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_documents_unread" },
    });
    return { message: "We could not complete your joining form right now. Please try again in a few minutes.", ok: false, status: 500 };
  }
  const draft = buildOfferHireDraft({ offer, vacancy });
  const absent = missingRequiredDocuments(value?.gender ?? null, staged.map((doc) => doc.field));
  // The work record alone may be given a day instead (owner, 2026-12-17): up to 15 days after the hiring
  // date, and it then no longer holds the hire. Every other missing document still does.
  const workRecord: { date: string | null; error?: string } = absent.includes(JOINING_WORK_RECORD_FIELD)
    ? validateWorkRecordDate(answers.workRecordDate, workRecordDateWindow(draft.hireDate, todayInCairo()))
    : { date: null };
  const missing = documentsHoldingHire(absent, workRecord.date);
  const postponement = validateJoiningPostponement(answers, missing.length);
  if (!value || workRecord.error || Object.keys(photoErrors).length > 0 || Object.keys(postponement.errors).length > 0) {
    const workRecordError = workRecord.error ? { workRecordDate: workRecord.error } : {};
    return { errors: { ...errors, ...photoErrors, ...workRecordError, ...postponement.errors }, ok: false, status: 400 };
  }
  const idPhotos = { idBack: photos.idBack as JoiningFormPhoto, idFront: photos.idFront as JoiningFormPhoto };
  const facePhoto = photos.photo && photos.photo.bytes.length > 0 ? photos.photo : null;

  if (!draft.hireDate) {
    await announceJoiningFormBlocked(offer, "the offer has no readable start date, so no record was made.");
    return { message: JOINING_FORM_STATE_MESSAGE.start_date_pending.body, ok: false, status: 409 };
  }

  const existing = await findExistingHire(offer, value);
  if (existing.kind === "unknown") {
    return { message: "We could not complete your joining form right now. Please try again in a few minutes.", ok: false, status: 500 };
  }
  if (existing.kind === "found") {
    await announceJoiningFormBlocked(offer, existing.reason);
    return { message: `You are already registered with us. ${HR_WILL_CONTACT}`, ok: false, status: 409 };
  }

  if (!(await claimOfferForJoiningForm(offer.id))) {
    return {
      message: "This form is already being submitted, or was submitted a moment ago. Please refresh the page.",
      ok: false,
      status: 409,
    };
  }

  // A required document is missing: the offer is accepted, NO record is made, and he is hired when the
  // last one arrives (owner, 2026-12-09: "he is not hired until he uploads those documents").
  if (missing.length > 0) {
    return await postponeJoiningForm({ days: postponement.days ?? 0, draft, facePhoto, idPhotos, meta, missing, offer, value, workRecordDate: workRecord.date });
  }

  return await hireFromJoiningForm({ draft, facePhoto, hireDate: draft.hireDate, idPhotos, meta, offer, seat, staged, value, workRecordDue: workRecord.date });
}

/**
 * Submit with a required hiring document missing (owner, 2026-12-09). His answers and photos are kept
 * (`offer_joining_pending`, `offer_joining_documents`), the offer is stamped accepted with no record,
 * HR is told who, until when and what is missing, and the claim is given back. His hire date becomes
 * the day he chose: that many days after his start date, or after today when the start has passed.
 */
async function postponeJoiningForm(input: {
  days: number;
  draft: ReturnType<typeof buildOfferHireDraft>;
  facePhoto: JoiningFormPhoto | null;
  idPhotos: Record<JoiningFormPhotoField, JoiningFormPhoto>;
  meta: { ip: string | null; userAgent: string | null };
  missing: JoiningDocumentField[];
  offer: OfferRecord;
  value: JoiningFormClean;
  /** The day he gave for his work record, kept so the documents page opens with it. */
  workRecordDate: string | null;
}): Promise<JoiningFormSubmitResult> {
  const { days, draft, facePhoto, idPhotos, meta, missing, offer, value, workRecordDate } = input;
  const today = todayInCairo();
  const from = draft.hireDate && draft.hireDate > today ? draft.hireDate : today;
  const postponedUntil = addCalendarDays(from, days);
  try {
    await stageJoiningFile(offer.id, "idFront", { ...idPhotos.idFront, fileName: `national-id-front.${extensionFor(idPhotos.idFront.contentType)}` });
    await stageJoiningFile(offer.id, "idBack", { ...idPhotos.idBack, fileName: `national-id-back.${extensionFor(idPhotos.idBack.contentType)}` });
    if (facePhoto) await stageJoiningFile(offer.id, "photo", { ...facePhoto, fileName: `photo.${extensionFor(facePhoto.contentType)}` });
    const { error } = await getSupabaseAdmin().from("offer_joining_pending").upsert(
      {
        answers: { ...value, workRecordDate },
        completed_at: null,
        employee_hr_id: null,
        ip_hash: ipHash(meta.ip),
        medical_insurance: value.medicalInsurance,
        offer_id: offer.id,
        postpone_days: days,
        postponed_until: postponedUntil,
        submitted_at: new Date().toISOString(),
      },
      { onConflict: "offer_id" },
    );
    if (error) throw new Error(error.message);
  } catch (error) {
    await releaseOfferJoiningClaim(offer.id);
    logError("The joining form could not keep a submit that waits for its hiring documents", {
      context: { offerId: offer.id },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_postpone_failed" },
    });
    return { message: "We could not complete your joining form right now. Please try again in a few minutes.", ok: false, status: 500 };
  }

  try {
    await stampOfferAwaitingJoiningDocuments(offer, {
      missing: missing.map((field) => JOINING_DOCUMENT_LABELS[field]),
      postponedUntil: toLetterDate(postponedUntil),
    });
  } catch (error) {
    // A pending row with the offer still "sent" would hold him on the documents page while HR's screen
    // shows an offer nobody answered, and no Telegram reached HR. Undo the row and let him submit again;
    // the staged files stay and the next submit overwrites them.
    const { error: undoError } = await getSupabaseAdmin().from("offer_joining_pending").delete().eq("offer_id", offer.id);
    await releaseOfferJoiningClaim(offer.id);
    logError("The joining form could not stamp a postponed submit accepted, so it was undone", {
      context: { offerId: offer.id, undone: !undoError },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_postpone_stamp_failed" },
    });
    return { message: "We could not complete your joining form right now. Please try again in a few minutes.", ok: false, status: 500 };
  }
  await releaseOfferJoiningClaim(offer.id);

  logInfo("Offer accepted through the joining form, hiring postponed for missing documents", {
    context: { days, missing: missing.join(","), offerId: offer.id, postponedUntil },
    labels: { event: "offer_joining_form_postponed" },
  });
  return { missing, offerId: offer.id, ok: true, pending: true, postponedUntil };
}

export type JoiningDocumentUploadResult =
  | { field: JoiningDocumentField; fileName: string; missing: JoiningDocumentField[] | null; ok: true }
  | { message: string; ok: false; status: 400 | 404 | 409 | 500 };

/**
 * One hiring document, uploaded the moment he picks it (owner, 2026-12-09) — while the form is open,
 * or after a postponed Submit. The offer is re-read on every call; the field must be one of the
 * form's own documents; the type and size are checked before anything is stored.
 */
export async function uploadJoiningDocument(
  token: string,
  field: unknown,
  file: { bytes: Buffer; contentType: string; fileName: string | null } | null,
): Promise<JoiningDocumentUploadResult> {
  const loaded = await loadOffer(token);
  if (!loaded) return { message: "This link is not valid any more. Please reply to the offer email.", ok: false, status: 404 };
  const { offer, pending, state } = loaded;
  // Hired on a day he gave for his work record: the same link takes that one document (owner, 2026-12-17).
  if (state === "submitted" && field === JOINING_WORK_RECORD_FIELD && offer.employeeHrId) {
    const owed = await readOwedWorkRecord(offer.employeeHrId);
    if (owed) return await fileOwedWorkRecord(offer.employeeHrId, owed.documentId, file);
  }
  if (state !== "open" && state !== "awaiting_documents") {
    return { message: JOINING_FORM_STATE_MESSAGE[state].body, ok: false, status: 409 };
  }
  if (!isJoiningDocumentField(field)) {
    return { message: "This document is not one the joining form asks for.", ok: false, status: 400 };
  }
  const problem = validateJoiningDocument(file ? { contentType: file.contentType, size: file.bytes.length } : null);
  if (problem || !file) return { message: problem ?? "Please choose a file to upload.", ok: false, status: 400 };

  const contentType = file.contentType.trim().toLowerCase();
  const fileName = cleanFileName(file.fileName, contentType, field);
  try {
    await stageJoiningFile(offer.id, field, { bytes: file.bytes, contentType, fileName });
  } catch (error) {
    logError("The joining form could not store a hiring document", {
      context: { field, offerId: offer.id },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_document_failed" },
    });
    return { message: "We could not upload this file just now. Please try again.", ok: false, status: 500 };
  }

  let missing: JoiningDocumentField[] | null = null;
  if (pending) {
    try {
      missing = missingRequiredDocuments(pending.answers.gender, (await readStagedDocuments(offer.id)).map((doc) => doc.field));
    } catch {
      missing = null;
    }
  }
  return { field, fileName, missing, ok: true };
}

/** The work record that came after the hire, filed straight into its slot, which ticks it and clears the deadline. */
async function fileOwedWorkRecord(
  hrId: string,
  documentId: string,
  file: { bytes: Buffer; contentType: string; fileName: string | null } | null,
): Promise<JoiningDocumentUploadResult> {
  const field = JOINING_WORK_RECORD_FIELD;
  const problem = validateJoiningDocument(file ? { contentType: file.contentType, size: file.bytes.length } : null);
  if (problem || !file) return { message: problem ?? "Please choose a file to upload.", ok: false, status: 400 };
  const contentType = file.contentType.trim().toLowerCase();
  const fileName = cleanFileName(file.fileName, contentType, field);
  try {
    await attachHiringDocumentFiles(
      { ...systemAccessContext, loginId: "joining-form" },
      { documentId, employeeHrId: hrId, mode: "upload", pages: [{ bytes: file.bytes, contentType, fileName }], uploadedByHrId: hrId },
    );
  } catch (error) {
    logError("The joining form could not file a work record that came after the hire", {
      context: { hrId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_late_work_record_failed" },
    });
    return { message: "We could not upload this file just now. Please try again.", ok: false, status: 500 };
  }
  await afterResponse("joining_form_document_reads", () => readAndApplyHiringDocuments(hrId, "joining-form"));
  return { field, fileName, missing: [], ok: true };
}

/**
 * Finish — the hire of a joiner who postponed it, once the last required document is in (owner,
 * 2026-12-09). The same gates as Submit, in the same order: the offer's state, every required document
 * present, a start date, nobody already on file, the claim; then the record through the same chain,
 * from the answers he gave at Submit. His first day — and the day his salary counts from — is the day
 * the last document arrived, never before the letter's start date (owner, 2026-12-09).
 */
export async function completeJoiningDocuments(
  token: string,
  meta: { ip: string | null; userAgent: string | null },
  choice: { workRecordDate?: unknown } = {},
): Promise<JoiningFormSubmitResult & { missing?: JoiningDocumentField[] }> {
  const loaded = await loadOffer(token);
  if (!loaded) return { message: "This link is not valid any more. Please reply to the offer email.", ok: false, status: 404 };
  const { offer, pending, seat, state, vacancy } = loaded;
  if (state !== "awaiting_documents" || !pending) {
    if (state === "seat_unavailable") {
      await announceJoiningFormBlocked(offer, "the seat on the offer is no longer open in the organogram.");
    }
    const message = state === "open"
      ? "This form has not been submitted yet. Please complete it and press Submit."
      : JOINING_FORM_STATE_MESSAGE[state].body;
    return { message, ok: false, status: 409 };
  }
  const value = pending.answers;

  let staged: StagedDocument[];
  try {
    staged = await readStagedDocuments(offer.id);
  } catch {
    return { message: "We could not complete your joining form right now. Please try again in a few minutes.", ok: false, status: 500 };
  }
  const draft = buildOfferHireDraft({ offer, vacancy });
  const absent = missingRequiredDocuments(value.gender, staged.map((doc) => doc.field));
  // The work record alone may be given a day instead, counted from the day this hire will carry.
  const today = todayInCairo();
  const workRecord: { date: string | null; error?: string } = absent.includes(JOINING_WORK_RECORD_FIELD)
    ? validateWorkRecordDate(choice.workRecordDate, workRecordDateWindow(draft.hireDate ? joiningHireDateAfterDocuments(draft.hireDate, today) : null, today))
    : { date: null };
  if (workRecord.error) return { message: workRecord.error, missing: absent, ok: false, status: 409 };
  const missing = documentsHoldingHire(absent, workRecord.date);
  if (missing.length > 0) {
    return { message: "Some required hiring documents are still missing. Please upload them first.", missing, ok: false, status: 409 };
  }

  // The national ID photos he sent with Submit, read back from where they were kept.
  let idPhotos: Record<JoiningFormPhotoField, JoiningFormPhoto>;
  let facePhoto: JoiningFormPhoto | null = null;
  try {
    const front = staged.find((doc) => doc.field === "idFront");
    const back = staged.find((doc) => doc.field === "idBack");
    if (!front || !back) throw new Error("The national ID photos kept at Submit are missing.");
    idPhotos = {
      idBack: { bytes: await downloadHiringDocumentFile(back.storagePath), contentType: back.contentType },
      idFront: { bytes: await downloadHiringDocumentFile(front.storagePath), contentType: front.contentType },
    };
    const face = staged.find((doc) => doc.field === "photo");
    if (face) facePhoto = { bytes: await downloadHiringDocumentFile(face.storagePath), contentType: face.contentType };
  } catch (error) {
    logError("The joining form could not read back the photos kept for a postponed hire", {
      context: { offerId: offer.id },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_kept_photos_unread" },
    });
    await announceJoiningFormBlocked(offer, "the national ID photos kept at Submit could not be read back, so no record was made.");
    return { message: `We could not complete your joining form right now. ${HR_WILL_CONTACT}`, ok: false, status: 500 };
  }

  if (!draft.hireDate) {
    await announceJoiningFormBlocked(offer, "the offer has no readable start date, so no record was made.");
    return { message: JOINING_FORM_STATE_MESSAGE.start_date_pending.body, ok: false, status: 409 };
  }
  const existing = await findExistingHire(offer, value);
  if (existing.kind === "unknown") {
    return { message: "We could not complete your joining form right now. Please try again in a few minutes.", ok: false, status: 500 };
  }
  if (existing.kind === "found") {
    await announceJoiningFormBlocked(offer, existing.reason);
    return { message: `You are already registered with us. ${HR_WILL_CONTACT}`, ok: false, status: 409 };
  }
  if (!(await claimOfferForJoiningForm(offer.id))) {
    return {
      message: "This form is already being submitted, or was submitted a moment ago. Please refresh the page.",
      ok: false,
      status: 409,
    };
  }

  const hireDate = joiningHireDateAfterDocuments(draft.hireDate, todayInCairo());
  const result = await hireFromJoiningForm({
    acceptedAt: offer.acceptedAt ?? null,
    draft,
    facePhoto,
    hireDate,
    idPhotos,
    meta,
    offer,
    postponement: { days: pending.postponeDays, postponedUntil: pending.postponedUntil },
    seat,
    staged,
    value,
    workRecordDue: workRecord.date,
  });
  if (result.ok && !result.pending) {
    const { error } = await getSupabaseAdmin()
      .from("offer_joining_pending")
      .update({ completed_at: new Date().toISOString(), employee_hr_id: result.hrId })
      .eq("offer_id", offer.id);
    if (error) {
      // The offer now names the record, so the page reads "already completed" either way.
      logError("The postponed hire was made but its pending row could not be closed", {
        context: { hrId: result.hrId, offerId: offer.id },
        error: new Error(error.message),
        labels: { event: "offer_joining_form_pending_close_failed" },
      });
    }
  }
  return result;
}

/**
 * The hiring documents, filed into the new record's Hiring Documents slots (owner, 2026-12-09) — each
 * into the slot whose `joining_form_upload` marks it, never matched on its admin-editable name —
 * through the store's own attach, which ticks the slot. Runs after the record exists and never throws.
 */
async function fileJoiningDocuments(
  offerId: string,
  hrId: string,
  staged: StagedDocument[],
): Promise<{ failed: JoiningDocumentField[]; filed: JoiningDocumentField[] }> {
  const outcome = { failed: [] as JoiningDocumentField[], filed: [] as JoiningDocumentField[] };
  const documents = staged.filter((doc): doc is StagedDocument & { field: JoiningDocumentField } => isJoiningDocumentField(doc.field));
  if (documents.length === 0) return outcome;
  const slotOf = new Map<string, string>(JOINING_FORM_DOCUMENTS.map((d) => [d.field as string, d.slot as string]));
  let slots = new Map<string, string>();
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("hiring_document_definitions")
      .select("id,joining_form_upload")
      .in("joining_form_upload", [...slotOf.values()])
      .eq("is_active", true);
    if (error) throw new Error(error.message);
    slots = new Map(((data ?? []) as Array<{ id: string; joining_form_upload: string }>).map((row) => [row.joining_form_upload, row.id]));
  } catch (error) {
    logError("The joining form created the record but could not read the Hiring Documents slots", {
      context: { hrId },
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_document_slots_unread" },
    });
  }
  const done: StagedDocument[] = [];
  for (const doc of documents) {
    try {
      const documentId = slots.get(slotOf.get(doc.field) ?? "");
      if (!documentId) throw new Error(`No active Hiring Documents slot is marked for the joining form's ${doc.field}.`);
      const bytes = await downloadHiringDocumentFile(doc.storagePath);
      await attachHiringDocumentFiles(
        { ...systemAccessContext, loginId: "joining-form" },
        {
          documentId,
          employeeHrId: hrId,
          mode: "upload",
          pages: [{ bytes, contentType: doc.contentType, fileName: doc.fileName }],
          uploadedByHrId: hrId,
        },
      );
      outcome.filed.push(doc.field);
      done.push(doc);
    } catch (error) {
      outcome.failed.push(doc.field);
      logError("The joining form created the record but could not file a hiring document", {
        context: { field: doc.field, hrId },
        error: error instanceof Error ? error : new Error(String(error)),
        labels: { event: "offer_joining_form_document_filing_failed" },
      });
    }
  }
  try {
    await clearStaged(offerId, done);
  } catch {
    // A staged copy left behind is a stray object in a private bucket, never a wrong record.
  }
  return outcome;
}

/**
 * The record, through HR's own chain — shared by Submit and by Finish. The caller has already judged
 * every answer and holds the claim; any failure before the record exists gives the claim back.
 */
async function hireFromJoiningForm(input: {
  acceptedAt?: string | null;
  draft: ReturnType<typeof buildOfferHireDraft>;
  facePhoto: JoiningFormPhoto | null;
  hireDate: string;
  idPhotos: Record<JoiningFormPhotoField, JoiningFormPhoto>;
  meta: { ip: string | null; userAgent: string | null };
  offer: OfferRecord;
  postponement?: { days: number; postponedUntil: string } | null;
  seat: JoiningFormSeat | null;
  staged: StagedDocument[];
  value: JoiningFormClean;
  /** The day he will upload his work record, when he is hired without it (owner, 2026-12-17). */
  workRecordDue: string | null;
}): Promise<JoiningFormSubmitResult> {
  const { draft, facePhoto, hireDate, idPhotos, meta, offer, seat, staged, value, workRecordDue } = input;
  const db = getSupabaseAdmin();
  const pay = payFor(offer, draft.jobTitle, seat, hireDate);
  // No pay can be worked out from the offer's total (it is zero or not a number): never write a record
  // with no salary on it for payroll to find weeks later. No record, the claim given back, HR told —
  // the same way a missing start date stops the hire.
  if (!pay) {
    await releaseOfferJoiningClaim(offer.id);
    logError("The joining form could not work out pay from the offer's total, so no record was made", {
      context: { offerId: offer.id },
      error: new Error("deriveSalaryFromNet returned no figures for the offer's total package"),
      labels: { event: "offer_joining_form_pay_unreadable" },
    });
    await announceJoiningFormBlocked(offer, "no salary could be worked out from the offer's total package, so no record was made.");
    return { message: `We could not complete your joining form right now. ${HR_WILL_CONTACT}`, ok: false, status: 500 };
  }

  let satoEmail: string | null = null;
  let satoEmailReason: string | null = null;
  try {
    // His name as he typed it on the form — the legal spelling — not the letter's salutation.
    const proposal = joiningFormMailboxAddress(value.fullName, await takenCompanyAddresses());
    satoEmail = proposal.address;
    satoEmailReason = proposal.reason;
  } catch {
    satoEmailReason = null;
  }

  const employee: EmployeeMutationInput = {
    areaId: seat?.areaId ?? null,
    birthDate: value.birthDate,
    contractType: DEFAULT_CONTRACT_TYPE,
    departmentId: seat?.departmentId ?? null,
    education: value.education,
    fullName: value.fullName,
    gender: value.gender,
    hireDate,
    jobTitle: draft.jobTitle,
    lineId: seat?.lineId ?? null,
    managerHrId: seat?.managerHrId ?? null,
    mobileNumber: value.mobileNumber,
    // The Arabic name from his own card — the name the hiring papers print, so HR no longer types it.
    nameAr: value.fullNameAr,
    nationalId: value.nationalId,
    personalEmail: value.personalEmail,
    positionId: seat?.positionId ?? null,
    regionName: seat?.regionName ?? null,
    residenceAddress: value.residenceAddress,
    residenceArea: value.residenceArea,
    residenceCity: value.residenceCity,
    salaryPaymentMode: joiningFormPaymentMode(draft.jobTitle),
    workEmail: satoEmail,
    baseSalary: pay.baseSalary,
    basicSalary: pay.basicSalary,
    extraCostOfLiving: pay.extraCostOfLiving,
    fuelAllowance: pay.fuelAllowance,
    grossSalary: pay.grossSalary,
    netSalary: pay.netSalary,
    socialInsurance: pay.socialInsurance,
    socialInsuranceWage: pay.insuranceWage,
    taxes: pay.taxes,
    teamId: await joiningFormTeamId(seat, offer.id),
  };

  let hrId = "";
  let mintedHrId = "";
  let hireError: Error | null = null;
  try {
    mintedHrId = await generateNextHrIdForLine(seat?.lineId ?? null);
    // "joining-form" as the login, so the salary audit trail names the door instead of reading
    // "unattributed" (an out-of-band write in that log's own vocabulary).
    const rows = await upsertEmployee({ ...employee, hrId: mintedHrId }, { actorHrId: null, actorLoginId: "joining-form" });
    hrId = String(rows[0]?.hr_id ?? "").trim();
    if (!hrId) throw new Error("The employee record was written but returned no HR ID.");
  } catch (error) {
    hireError = error instanceof Error ? error : new Error(String(error));
    // upsertEmployee writes the row FIRST, then the residence, the vacancy and ownership. A throw in
    // those later steps leaves a real record — carry on with it rather than tell HR it does not exist.
    const found = mintedHrId ? await findRecordJustWritten(mintedHrId, value.nationalId, db) : "";
    if (found) {
      hrId = found;
      logError("The joining form's record was written but a later step failed — continuing with it", {
        context: { hrId },
        error: hireError,
        labels: { event: "offer_joining_form_hire_partial" },
      });
    }
  }
  if (!hrId) {
    const error = hireError ?? new Error("The employee record could not be created.");
    await releaseOfferJoiningClaim(offer.id);
    logError("The joining form could not create the employee record", {
      error,
      labels: { event: "offer_joining_form_hire_failed" },
    });
    await announceJoiningFormBlocked(offer, `the employee record could not be created (${error.message}).`.slice(0, 300));
    return { message: `We could not complete your joining form right now. ${HR_WILL_CONTACT}`, ok: false, status: 500 };
  }

  // From here the record EXISTS. Nothing below may give the claim back or report a failure to him:
  // file the ID photos and the hiring documents (so the acceptance alert can say whether they landed),
  // record his medical insurance answer, stamp the offer, so a refresh shows "already completed", then
  // the follow-ups — each swallows its own failures exactly as it does on HR's own Add Employee. Until
  // the stamp, the claim turns a second Submit away.
  //
  // THE HAND-OFF LEDGER (REC-027): each step below leaves a row in `hire_handoff_steps`, so one that
  // fails is retried by the hourly `hire-handoff-reconcile` job and, if it keeps failing, reaches the
  // Needs You board by his name. It changes nothing he is shown: every step still swallows and logs
  // its own failure exactly as before (src/lib/employees/hire-handoff.ts).
  const idPhotosFiled = await fileJoiningIdPhotos(hrId, idPhotos);
  const facePhotoOutcome = facePhoto ? await fileJoiningFacePhoto(hrId, facePhoto) : null;
  // The name printed on the card, read once the reply has gone (owner, 27 Nov 2026): Libano-Suisse's Additions sheet
  // takes its first, father and last name from it (src/lib/employees/id-card-name.ts). A card that cannot be read
  // costs the acceptance nothing; the Medical Insurance add list flags him and reads it again.
  if (idPhotosFiled) await afterResponse("joining_form_id_card_name", () => readAndSaveIdCardName(hrId, "joining-form"));
  // The hiring documents he uploaded, each into its own slot (owner, 2026-12-09), then the staged copies
  // of the ID photos a postponed Submit kept — the record now holds them.
  const documentsOutcome = await fileJoiningDocuments(offer.id, hrId, staged);
  // Then each paper is read (owner, 10 Dec 2026): what the record still lacks — birth place, qualification,
  // university, major, graduation year, the Kaab Elamaal and the insurance number — is filled from them, blanks only,
  // once the reply has gone (src/lib/hiring-documents/document-reader.ts). A paper that cannot be read costs nothing.
  if (documentsOutcome.filed.length > 0) {
    await afterResponse("joining_form_document_reads", () => readAndApplyHiringDocuments(hrId, "joining-form"));
  }
  // The day he gave for his work record becomes its deadline on Hiring Documents, where HR sees it and
  // where his own link reads it until the paper arrives.
  const workRecordDueRecorded = workRecordDue ? await recordWorkRecordDeadline(hrId, workRecordDue) : undefined;
  const keptPhotos = staged.filter((doc) => !isJoiningDocumentField(doc.field));
  if (keptPhotos.length > 0 && idPhotosFiled) {
    try {
      await clearStaged(offer.id, keptPhotos);
    } catch {
      // A stray copy in the private bucket, never a wrong record.
    }
  }
  // His medical insurance answer (owner, 2026-12-09): yes leaves him to the add list like every new
  // joiner; no records a keep-off exception, decided by him. Never throws.
  const { recordJoiningFormInsuranceChoice } = await import("@/lib/medical-insurance/service");
  const medicalInsuranceRecorded = await recordJoiningFormInsuranceChoice(hrId, value.medicalInsurance);
  const handoff = startHireHandoff(hrId, "joining_form");
  try {
    const hire = {
      documents: {
        failed: documentsOutcome.failed.map((field) => JOINING_DOCUMENT_LABELS[field]),
        filed: documentsOutcome.filed.map((field) => JOINING_DOCUMENT_LABELS[field]),
      },
      hrId,
      idPhotosFiled,
      medicalInsurance: value.medicalInsurance,
      medicalInsuranceRecorded,
      seated: Boolean(seat?.lineId || seat?.departmentId),
      workEmail: satoEmail,
      ...(workRecordDue ? { workRecordDue, workRecordDueRecorded } : {}),
    };
    const acceptedAt = input.acceptedAt ?? null;
    await handoff.run("offer_stamp", { ...hire, acceptedAt, offerId: offer.id }, () =>
      stampOfferAcceptedByJoiningForm(offer.id, { ...hire, acceptedAt }));
  } catch (error) {
    logError("The joining form created an employee but could not stamp the offer", {
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_stamp_failed" },
    });
  }

  try {
    // The insert's own error used to be dropped unread; it is thrown here so the ledger sees it, and
    // the catch below still only logs it.
    await handoff.run("acceptance_audit", { idPhotosFiled, offerId: offer.id }, async () => {
      const { error: auditError } = await db.from("offer_acceptances").insert({
        employee_hr_id: hrId,
        ip_hash: ipHash(meta.ip),
        offer_id: offer.id,
        payload: {
          ...value,
          documents: documentsOutcome,
          hireDate,
          idPhotosFiled,
          medicalInsuranceRecorded,
          photo: facePhotoOutcome,
          postponement: input.postponement ?? null,
          satoEmail,
          satoEmailReason,
          userAgent: String(meta.userAgent ?? "").slice(0, 300),
          workRecordDue,
        },
      });
      if (auditError) throw new Error(auditError.message);
    });
  } catch (error) {
    logError("The joining form could not write its audit row", {
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_audit_failed" },
    });
  }

  // HR's Add Employee chain, after the record — same order as app/api/employees/route.ts. The
  // portal login goes through the create-only, rank-bounded HR Operations door: it can only ever
  // create a NEW default-rank login for the hr id just written, never change an existing account.
  try {
    await handoff.run("login", { actorRole: "HR Operations" }, async () => await provisionNewHireAccess({
      actor: { loginId: "joining-form", role: "HR Operations" },
      hrIds: [hrId],
      source: "offer joining form",
    }), { failureOf: loginProvisioningFailure });
  } catch (error) {
    logError("The joining form could not provision the new hire's login", {
      error: error instanceof Error ? error : new Error(String(error)),
      labels: { event: "offer_joining_form_access_failed" },
    });
  }
  await handoff.run("mailbox_task", { mailboxSource: "manual_add" }, async () =>
    await openAndAnnounceNewHireMailboxes({ actorId: "joining-form", hrIds: [hrId], source: "manual_add" }), { failureOf: mailboxTaskFailure });
  // Every ledger row of this hire has landed (or was logged as not landing) before he is answered.
  await handoff.flush();

  // The Head Office team hears that a new hire accepted (owner, 2026-11-18): one email, once per
  // offer, past the response — the candidate's answer never waits for it, and it never throws.
  const acceptedOffer = offer;
  await afterResponse("offer.new-joiner-announcement", () =>
    announceNewJoinerToHeadOffice({ hrId, offer: acceptedOffer }));

  logInfo("Offer accepted through the joining form", {
    context: { hrId, offerId: offer.id },
    labels: { event: "offer_joining_form_submitted" },
  });

  return { hrId, offerId: offer.id, ok: true, satoEmail, satoEmailReason: satoEmail ? null : satoEmailReason, workRecordDue };
}
