/**
 * Phoenix CRM — the rep fills in his OWN saved visit's detail: the reading and the saving.
 *
 * Owner, 2026-10-15 — a rep walks from door to door and has no time between two of them for the
 * company's full report, so the visit is logged in one tap and the detail is written afterwards. The
 * rules are pure and live in `@/lib/phoenix-crm/visit-detail-edit-rules`; this file is their I/O.
 *
 * 🔴 THE GATE IS HIS OWN SEAT, NEVER THE DAY. `territoryForRepWrite` — the gate the rep's own
 * commitments read already uses — admits the territory's own rep and refuses the Super Admin by name.
 * It is NOT `territoryForVisitEdit`, which is the Super Admin alone and belongs to his separate
 * correction door (`server/visit-edit.ts`, owner 2026-10-06). There is no deadline: the owner was
 * asked and answered "any time", so nothing here reads a visit day.
 *
 * 🔴 THE READ NAMES NO MEASUREMENT AT ALL. `VISIT_COLUMNS` below simply never selects
 * `distance_meters`, `accuracy_meters`, `location_flag`, `capture_source` or `device_skew_minutes`,
 * exactly as `loadVisitEditForm` does it — a field the browser receives counts as shown, even where
 * React draws nothing from it (Golden Rule #1, `tests/phoenix-crm-blind-payloads.test.ts`).
 *
 * 🔴 IT NEVER TOUCHES THE EVIDENCE OR THE TWO SETTLED RULINGS: the customer, the day, the time, the
 * location, the photo and the voice note; AM/PM, which is the customer's own list; single/double/chain
 * and who was on it; and the products discussed. `phoenix_crm_edit_visit_detail` updates exactly the
 * six soft things, after keeping what they said before.
 *
 * 🔴 AND IT NOTIFIES NOBODY, in either direction: a rep completing his own report is not a check on
 * him, and his managers simply read the visit as it now stands.
 */

import { notFoundError, validationError } from "@/lib/http/api-errors";
import type { ProductAvailability } from "@/lib/phoenix-crm/entry-rules";
import { parsePharmacyPin } from "@/lib/phoenix-crm/entry-rules";
import { linkedPharmaciesNote, linkNamedPharmacies, type ListedPharmacy } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { parsePharmacyCodes, pharmacyDetailsProblem, type PharmacyOnFile } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { isSampleMaterial, narrowSamplesToLine, type SamplesGiven } from "@/lib/phoenix-crm/samples";
import { readTestFlag, territoryForRepWrite, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { callPhoenixCrm, textOrNull, throwIfError } from "@/lib/phoenix-crm/server/db";
import { loadListedPharmacies, resolvePharmacyPinPayload } from "@/lib/phoenix-crm/server/list";
import { filePharmacyDetails, loadPharmaciesOnFile, pharmacyDetailsSent, pharmacyHoldingDetails } from "@/lib/phoenix-crm/server/pharmacy-details";
import { lineProductsByFamily, type LineProductFamily } from "@/lib/phoenix-crm/server/products";
import { loadSeatPharmacies } from "@/lib/phoenix-crm/server/visits";
import {
  addedStockAnswers,
  detailBagSent,
  detailBagToSave,
  parseVisitDetailEdit,
  pharmacyNameAddable,
  visitDetailEditable,
} from "@/lib/phoenix-crm/visit-detail-edit-rules";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

function record(raw: unknown): Row {
  return (raw && typeof raw === "object" ? raw : {}) as Row;
}

// ── The form ────────────────────────────────────────────────────────────────────────────────────────

export type VisitDetailForm = {
  visitId: string;
  customerName: string;
  visitDate: string;
  capturedAt: string;
  /** False when this visit's detail is not his to fill in, with the one sentence that says why. */
  editable: boolean;
  blockedReason: string | null;
  /** What he wrote at the door, read aloud above the box and never editable here. */
  doorComment: string;
  detailComment: string;
  nextStep: string | null;
  nextStepOn: string | null;
  objection: string | null;
  objectionNote: string | null;
  samples: SamplesGiven;
  availability: Record<string, ProductAvailability>;
  /** The line's products grouped by family: the samples list, and the per-product stock check. */
  productFamilies: LineProductFamily[];
  /** The pharmacy already named on the visit. Shown, never editable — the name is add-only. */
  pharmacyName: string | null;
  /** False when no name may be added, with the sentence that says why. */
  pharmacyAddable: boolean;
  pharmacyBlockedReason: string | null;
  /** Names to suggest as he types. Empty whenever no name may be added. */
  pharmacies: string[];
  /**
   * His pharmacies with what each already has on file, so a name he adds is asked for its code and its
   * location only where they are missing (owner, 6 Dec 2026). Empty whenever no name may be added.
   */
  pharmaciesOnFile: PharmacyOnFile[];
  /** When he last changed the detail, for the "Edited · <date and time>" line. */
  detailEditedAt: string | null;
};

export type SavedVisitDetail = {
  visitId: string;
  changed: boolean;
  detailEditedAt: string | null;
  /** What became of a pharmacy he just named, in his own reading. Null when he named none. */
  pharmacyNote: string | null;
};

/**
 * Deliberately narrow, and the narrowness IS the blindness: every measurement on the row is absent
 * because it is never asked for. Add a column here only after asking whether the rep may see it.
 */
const VISIT_COLUMNS =
  "id, seat_id, is_test, visit_date, captured_at, list_type, rep_hr_id, linked_from_visit_id, imported_from_ireports360_at, " +
  "comment, detail_comment, detail_edited_at, pharmacy_name, product_availability, samples_given, " +
  "next_step, next_step_on, objection, objection_note, customer:phoenix_crm_customers!customer_id(name)";

async function readVisit(seatId: string, visitId: unknown, isTest: boolean): Promise<Row> {
  if (!isUuid(visitId)) throw validationError("Reload the page and try again.");
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_visits")
    .select(VISIT_COLUMNS)
    .eq("id", String(visitId).toLowerCase())
    .eq("seat_id", seatId)
    .eq("is_test", isTest)
    .maybeSingle();
  throwIfError(error);
  if (!data) throw notFoundError("This visit is no longer there. Reload the page.");
  return record(data);
}

function availabilityOf(raw: unknown): Record<string, ProductAvailability> {
  const out: Record<string, ProductAvailability> = {};
  for (const [product, answer] of Object.entries(record(raw))) {
    if (answer === "has" || answer === "missing") out[product] = answer;
  }
  return out;
}

function samplesOf(raw: unknown): SamplesGiven {
  const out: SamplesGiven = {};
  for (const [item, count] of Object.entries(record(raw))) {
    if (typeof count === "number" && Number.isFinite(count) && count > 0) out[item] = Math.round(count);
  }
  return out;
}

export async function loadVisitDetailForm(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; visitId: unknown; test: unknown },
): Promise<VisitDetailForm> {
  const { seat, isTest } = territoryForRepWrite(viewer, raw.seatId, readTestFlag(raw.test));
  const visit = await readVisit(seat.seatId, raw.visitId, isTest);

  const editable = visitDetailEditable({
    repHrId: textOrNull(visit.rep_hr_id),
    linkedFromVisitId: textOrNull(visit.linked_from_visit_id),
    actorHrId: viewer.hrId,
    importedAt: textOrNull(visit.imported_from_ireports360_at),
  });
  const pharmacy = pharmacyNameAddable({
    listType: String(visit.list_type ?? ""),
    pharmacyName: textOrNull(visit.pharmacy_name),
  });

  // The suggestions are read only when there is a name to add, so an edit of the stock answers alone
  // costs no extra query.
  const namable = editable.editable && pharmacy.addable;
  const pharmaciesOnFileRead = namable ? loadPharmaciesOnFile(seat.seatId, isTest) : Promise.resolve([] as PharmacyOnFile[]);
  const [productFamilies, pharmacies, pharmaciesOnFile] = await Promise.all([
    lineProductsByFamily(seat.lineName),
    namable ? loadSeatPharmacies(seat.seatId, isTest, pharmaciesOnFileRead) : Promise.resolve([] as string[]),
    pharmaciesOnFileRead,
  ]);

  return {
    visitId: String(visit.id),
    customerName: textOrNull(record(visit.customer).name) ?? "Customer",
    visitDate: String(visit.visit_date),
    capturedAt: String(visit.captured_at),
    editable: editable.editable,
    blockedReason: editable.editable ? null : editable.reason,
    doorComment: textOrNull(visit.comment) ?? "",
    detailComment: textOrNull(visit.detail_comment) ?? "",
    nextStep: textOrNull(visit.next_step),
    nextStepOn: textOrNull(visit.next_step_on),
    objection: textOrNull(visit.objection),
    objectionNote: textOrNull(visit.objection_note),
    samples: samplesOf(visit.samples_given),
    availability: availabilityOf(visit.product_availability),
    productFamilies,
    pharmacyName: textOrNull(visit.pharmacy_name),
    pharmacyAddable: pharmacy.addable,
    pharmacyBlockedReason: pharmacy.addable ? null : pharmacy.reason,
    pharmacies,
    pharmaciesOnFile,
    detailEditedAt: textOrNull(visit.detail_edited_at),
  };
}

// ── Saving the detail ───────────────────────────────────────────────────────────────────────────────

export async function saveVisitDetail(viewer: PhoenixCrmViewer, raw: unknown): Promise<SavedVisitDetail> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  const parsed = parseVisitDetailEdit(body);
  if (!parsed.ok) throw validationError(parsed.error);
  const entry = parsed.value;

  const visit = await readVisit(seat.seatId, entry.visitId, isTest);

  const editable = visitDetailEditable({
    repHrId: textOrNull(visit.rep_hr_id),
    linkedFromVisitId: textOrNull(visit.linked_from_visit_id),
    actorHrId: viewer.hrId,
    importedAt: textOrNull(visit.imported_from_ireports360_at),
  });
  if (!editable.editable) throw validationError(editable.reason);

  // ADD-ONLY (owner, 2026-10-15). Answered with a sentence rather than a silent drop: he would
  // otherwise believe he had changed the pharmacy his visit is filed against.
  const pharmacy = pharmacyNameAddable({
    listType: String(visit.list_type ?? ""),
    pharmacyName: textOrNull(visit.pharmacy_name),
  });
  if (entry.pharmacyName && !pharmacy.addable) throw validationError(pharmacy.reason);

  // Narrowed to the line's own products, exactly as `saveVisit` narrows them, and for the same reason:
  // a product dropped from the line since the panel loaded is quietly left out rather than blocking the
  // save. The stock answers are per PRODUCT (concentration), the samples per product or material.
  const productFamilies = await lineProductsByFamily(seat.lineName);
  const allowedProducts = new Set(productFamilies.flatMap((family) => family.products));
  const editedAvailability: Record<string, ProductAvailability> = {};
  for (const [product, answer] of Object.entries(entry.productAvailability)) {
    if (allowedProducts.has(product)) editedAvailability[product] = answer;
  }
  const storedAvailability = availabilityOf(visit.product_availability);

  // 🔴 A PHARMACY HE NAMES HERE NEEDS ITS CODE AND ITS LOCATION, EXACTLY AS AT THE DOOR (owner, 6 Dec
  // 2026: "if will enter its data must enter all what I said"). Asked when he ADDS a name — and when he
  // adds a STOCK ANSWER to a visit that names no pharmacy, because that answer is the pharmacy's data
  // and would otherwise belong to nobody. A visit that already names a pharmacy is never held up: its
  // answers may date from before the rule (`addedStockAnswers`). Refused here, before anything is
  // written. Null from a screen with no such boxes (`pharmacyDetailsSent`), which saves as it did.
  const stockAdded = pharmacy.addable ? addedStockAnswers(storedAvailability, editedAvailability) : 0;
  const pharmacyDetails = entry.pharmacyName || stockAdded > 0 ? pharmacyDetailsSent(body) : null;
  const pharmacyPin = parsePharmacyPin(pharmacyDetails?.pin, { required: true });
  if (!pharmacyPin.ok) throw validationError(pharmacyPin.error);
  const pharmaciesOnFile = pharmacyDetails && entry.pharmacyName ? await loadPharmaciesOnFile(seat.seatId, isTest) : [];
  if (pharmacyDetails) {
    const pharmacyProblem = pharmacyDetailsProblem(
      { name: entry.pharmacyName, stockAnswers: stockAdded, codes: pharmacyDetails.codes, pinCaptured: pharmacyPin.value !== null },
      pharmaciesOnFile,
    );
    if (pharmacyProblem) throw validationError(pharmacyProblem);
  }

  // 🔴 WHAT THE VISIT ALREADY HOLDS FOR A PRODUCT THE LINE NO LONGER SELLS STAYS, AND A REQUEST WITH NO BAG
  // CHANGES NOTHING (`detailBagToSave`): the function replaces each bag whole, so narrowing to today's line
  // erased the retired product's answer and sample the first time he added a comment.
  const productAvailability = detailBagToSave({
    sent: detailBagSent(body.productAvailability),
    edited: editedAvailability,
    stored: storedAvailability,
    onLine: (product) => allowedProducts.has(product),
  });
  const samplesGiven = detailBagToSave({
    sent: detailBagSent(body.samplesGiven),
    edited: narrowSamplesToLine(entry.samplesGiven, allowedProducts),
    stored: samplesOf(visit.samples_given),
    onLine: (item) => isSampleMaterial(item) || allowedProducts.has(item),
  });

  // The pharmacy he just named is a visit to that pharmacy too (owner, 2026-10-03): his list's
  // pharmacies decide WHICH, one box can name several, and each is matched on its own and sent in
  // `linked_pharmacies` — the same contract `saveVisit` already uses.
  const listedPharmacies: ListedPharmacy[] = pharmacyDetails
    ? pharmaciesOnFile
    : entry.pharmacyName
      ? await loadListedPharmacies(seat.seatId, isTest)
      : [];
  const pharmacyLinks = linkNamedPharmacies(entry.pharmacyName, listedPharmacies);

  const result = await callPhoenixCrm<Row>("phoenix_crm_edit_visit_detail", {
    p: {
      visit_id: entry.visitId,
      seat_id: seat.seatId,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      detail_comment: entry.detailComment,
      next_step: entry.outcome.nextStep,
      next_step_on: entry.outcome.nextStepOn,
      objection: entry.outcome.objection,
      objection_note: entry.outcome.objectionNote,
      samples_given: samplesGiven,
      product_availability: productAvailability,
      pharmacy_name: entry.pharmacyName,
      linked_pharmacies: pharmacyLinks.map(({ name, link }) => ({
        name,
        id: link.kind === "existing" ? link.customerId : null,
        new: link.kind === "new",
      })),
    },
  });

  // Its code and its location, filed on the pharmacy the name is — after the detail is saved, and never
  // costing it: a failure here is logged and the write-up he just made stands.
  if (pharmacyDetails && entry.pharmacyName) {
    const codes = parsePharmacyCodes(pharmacyDetails.codes);
    if (codes.ok && (codes.value.length > 0 || pharmacyPin.value)) {
      try {
        const customerId = await pharmacyHoldingDetails({
          seatId: seat.seatId,
          isTest,
          name: entry.pharmacyName,
          listed: pharmaciesOnFile,
          linkedPharmacies: result.linked_pharmacies,
        });
        if (customerId) {
          await filePharmacyDetails({
            seatId: seat.seatId,
            actorHrId: viewer.hrId,
            isTest,
            customerId,
            source: "visit_detail",
            visitId: entry.visitId,
            codes: codes.value,
            pin: pharmacyPin.value ? await resolvePharmacyPinPayload(pharmacyPin.value, seat) : null,
          });
        }
      } catch (error) {
        console.error("[phoenix-crm] pharmacy details not filed on the write-up", error);
      }
    }
  }

  const filed = (Array.isArray(result.linked_pharmacies) ? result.linked_pharmacies : [])
    .filter((linked): linked is Row => Boolean(linked) && typeof linked === "object" && textOrNull((linked as Row).visit_id) !== null)
    .map((linked) => ({ name: textOrNull(linked.name) ?? "The pharmacy", created: linked.created === true }));

  return {
    visitId: String(result.visit_id),
    changed: result.changed === true,
    detailEditedAt: textOrNull(result.detail_edited_at),
    pharmacyNote: linkedPharmaciesNote(filed),
  };
}
