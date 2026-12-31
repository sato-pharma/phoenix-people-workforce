/**
 * Private calendar — the visits a review request NAMES, offered to the Super Admin, and entered only when he ticks them.
 *
 * Owner, 5 Dec 2026: "Whenever anyone submit doctors in calendar disputes, and they can be, you find them in their
 * list, add them, count them as visits" — and the same evening, "to avoid false visits and violation, there must be
 * confirmation first". He chose "You tick each one": ACCEPTING A REQUEST ENTERS NOTHING. The request's words are
 * read (`named-visits.ts`, pure) against the person's own list on that day, and the case shows him what was found
 * — each doctor marked on that day's plan or not, already visited, not validated yet — plus every name that was
 * nobody or two people. Only the ones he ticks and confirms are entered, through the Super Admin's OWN
 * missed-record doors — `enterMissedVisit` for a rep, `enterManagerMissedVisit` for a manager — so every rule those
 * doors keep still holds: one visit a customer a day, a day after the rep left is refused, an unopened line is
 * refused, the visit carries no location and reads "Entered by the Super Admin".
 *
 * 🔴 NOTHING IS ENTERED WITHOUT HIS TICK. No accept hook, no job and no bulk path enters a visit; the owner-ops
 *    runner lists proposals and enters only the customers named on its own command line.
 * 🔴 ONLY AN ACCEPTED REQUEST TAKES TICKS. The list shows on a pending request too, so he can read it before he
 *    decides the day, but the server refuses an entry until the day is accepted.
 * 🔴 A TICK IS CHECKED AGAIN ON THE SERVER. The match is read afresh when he confirms; a key that is not among the
 *    customers this request's words find on his list today is refused and nothing is entered.
 * 🔴 PLANNED, SO IT COUNTS AT ONCE. He ruled on the day and ticked the doctor himself, so the visit asks nobody's
 *    approval. A customer not validated yet counts once he is, exactly as the rep's own visit would.
 * 🔴 NOTHING IS SENT TO ANYONE. The doors send nothing for a planned rep visit or for a manager's own visit.
 * 🔴 A MANAGER'S DOUBLE VISIT IS NOT OFFERED. Riding with a rep is the rep's visit to log naming him (the manager
 *    plan's own rule), so only "Something else" offers a manager's own single visits.
 * 🔴 THE SAME ID EVERY TIME (`namedVisitId`). A second confirm writes nothing twice, and a rejection after a reopen
 *    takes back exactly the visits this request put there (`takeBackNamedVisits`) — never a visit the person or
 *    anyone else entered.
 */

import { writeAuditLog } from "@/lib/admin/audit";
import { normalizeHrId, type AccessContext } from "@/lib/auth/permissions";
import { loadExplanationsByCase } from "@/lib/dispute-center/explanations.ts";
import type { DisputeExplanation } from "@/lib/dispute-center/explain-reasons.ts";
import { validationError } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { adminDeleteRecord } from "@/lib/phoenix-crm/server/admin-delete";
import { resolvePhoenixCrmViewer, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { enterManagerMissedVisit, loadManagerNamedVisitList } from "@/lib/phoenix-crm/server/manager-missed-records";
import { managerPlanWriterFor } from "@/lib/phoenix-crm/server/manager-plan-reach";
import { enterMissedVisit, loadAdminEnteredVisitsOn, loadMissedRecordForm, removeMissedVisit } from "@/lib/phoenix-crm/server/missed-records";
import { isPharmacyListType } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { managersInScope, ownTerritories, personKey, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { productManagerRowKey } from "@/lib/phoenix-crm/team-calendar";
import {
  matchNamedVisits,
  namedVisitComment,
  namedVisitId,
  namedVisitRequestSkip,
  NAMED_VISIT_SKIP_TEXT,
  type NamedVisitCustomer,
  type NamedVisitItemState,
  type NamedVisitOutcome,
  type NamedVisitProposal,
  type NamedVisitProposalItem,
} from "@/lib/private-calendar/named-visits";
import { plural } from "@/lib/format/plural";

export type { NamedVisitItemState, NamedVisitOutcome, NamedVisitProposal, NamedVisitProposalItem };

/** The request, as the calendar's own dispute row carries it. */
export type NamedVisitRequest = {
  id: string;
  employeeHrId: string;
  employeeName: string | null;
  disputeDate: string;
  itemSource: string | null;
  status: string;
  explanation?: DisputeExplanation | null;
};

export type NamedVisitTakeBack = {
  disputeId: string;
  employeeHrId: string;
  date: string;
  removed: number;
  failed: Array<{ visitId: string; error: string }>;
  why: string | null;
};

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return String(error);
}

function codeOf(error: unknown): string | null {
  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : null;
  return typeof code === "string" ? code : null;
}

/** The rep territories the person holds as the seat's own rep — a second occupant's seat is the other rep's. */
export function ownRepSeats(viewer: PhoenixCrmViewer, hrId: string): OrgSeat[] {
  const key = personKey(hrId);
  return ownTerritories(viewer.org, hrId).filter((seat) => personKey(seat.occupantHrId) === key);
}

/** The key the manager door takes: his manager seat, or his product-manager row. */
function managerKeyOf(viewer: PhoenixCrmViewer, hrId: string): string {
  const key = personKey(hrId);
  const seat = managersInScope(viewer.org, viewer.hrId, viewer.basis).find((member) => personKey(member.hrId) === key)?.seat.seatId;
  return seat ?? productManagerRowKey(hrId);
}

async function explanationsFor(requests: readonly NamedVisitRequest[]): Promise<Map<string, DisputeExplanation>> {
  const missing = requests.filter((request) => request.explanation === undefined).map((request) => request.id);
  const loaded = missing.length > 0 ? await loadExplanationsByCase("calendar", missing) : new Map<string, DisputeExplanation>();
  const out = new Map<string, DisputeExplanation>();
  for (const request of requests) {
    const explanation = request.explanation === undefined ? loaded.get(request.id) : request.explanation;
    if (explanation) out.set(request.id, explanation);
  }
  return out;
}

async function explanationOf(request: NamedVisitRequest): Promise<DisputeExplanation | null> {
  if (request.explanation !== undefined) return request.explanation;
  return (await loadExplanationsByCase("calendar", [request.id])).get(request.id) ?? null;
}

/** One customer the request's words found on his list, with the one door that enters him. */
type FoundCustomer = Omit<NamedVisitProposalItem, "phrase" | "state"> & {
  visited: boolean;
  enteredHere: boolean;
  needsAddress: boolean;
  enter: () => Promise<{ duplicate: boolean }>;
};

type FoundList =
  | { skip: string }
  | { matched: Array<{ phrase: string; customer: FoundCustomer }>; ambiguous: Array<{ phrase: string; names: string[] }>; notOnList: string[] };

async function readRepList(viewer: PhoenixCrmViewer, request: NamedVisitRequest, explanation: DisputeExplanation, seats: OrgSeat[]): Promise<FoundList> {
  const date = request.disputeDate;
  type RepCandidate = NamedVisitCustomer & { seatId: string; visited: boolean; pending: boolean; onPlan: boolean };
  const candidates: RepCandidate[] = [];
  const chainOf = new Map<string, string[]>();
  const ours = new Set<string>();
  for (const seat of seats) {
    const [form, entered] = await Promise.all([
      loadMissedRecordForm(viewer, { seatId: seat.seatId, test: false, date }),
      loadAdminEnteredVisitsOn(seat.seatId, date),
    ]);
    if (form.blockedReason) throw new Error(form.blockedReason);
    chainOf.set(seat.seatId, form.chain.map((person) => person.hrId));
    for (const visit of entered) ours.add(visit.visitId);
    for (const customer of form.customers) {
      candidates.push({
        key: customer.customerId,
        name: customer.name,
        speciality: customer.speciality,
        isPharmacy: isPharmacyListType(customer.listType),
        tier: 0,
        seatId: seat.seatId,
        visited: customer.visited,
        pending: customer.pending,
        onPlan: customer.onSentPlan,
      });
    }
  }

  const match = matchNamedVisits(explanation.detailText, candidates);
  // On a double visit the person who confirmed it is the one who was on it — named on the visit when his own
  // form offers him, else it is entered as his single visit and the visit still counts for him.
  const confirmer = personKey(explanation.confirmerHrId);
  return {
    ambiguous: match.ambiguous,
    notOnList: match.notOnList,
    matched: match.matched.map(({ phrase, customer }) => {
      const id = namedVisitId(request.id, customer.key);
      const companion =
        explanation.reasonCode === "double_visit" && confirmer
          ? ((chainOf.get(customer.seatId) ?? []).find((hrId) => personKey(hrId) === confirmer) ?? null)
          : null;
      return {
        phrase,
        customer: {
          key: customer.key,
          name: customer.name,
          speciality: customer.speciality,
          isPharmacy: customer.isPharmacy,
          onPlan: customer.onPlan,
          pending: customer.pending,
          visited: customer.visited,
          enteredHere: ours.has(id),
          needsAddress: false,
          enter: () =>
            enterMissedVisit(viewer, {
              seatId: customer.seatId,
              test: false,
              id,
              customerId: customer.key,
              visitDate: date,
              visitTime: "",
              planned: true,
              kind: companion ? "double" : "single",
              picked: companion ? [companion] : [],
              products: [],
              comment: namedVisitComment(date),
              reason: "",
            }),
        },
      };
    }),
  };
}

async function readManagerList(viewer: PhoenixCrmViewer, request: NamedVisitRequest, explanation: DisputeExplanation): Promise<FoundList> {
  const date = request.disputeDate;
  const list = await loadManagerNamedVisitList(viewer, managerKeyOf(viewer, request.employeeHrId), date);
  const ours = new Set(list.adminEntered.map((visit) => visit.enteredId));
  const match = matchNamedVisits(explanation.detailText, list.customers);
  return {
    ambiguous: match.ambiguous,
    notOnList: match.notOnList,
    matched: match.matched.map(({ phrase, customer }) => {
      const id = namedVisitId(request.id, customer.key);
      return {
        phrase,
        customer: {
          key: customer.key,
          name: customer.name,
          speciality: customer.speciality,
          isPharmacy: customer.isPharmacy,
          onPlan: customer.planned,
          pending: false,
          visited: customer.visited,
          enteredHere: ours.has(id),
          needsAddress: customer.vacant && !customer.knownAddress,
          enter: () =>
            enterManagerMissedVisit(viewer, {
              manager: list.managerKey,
              id,
              customerId: customer.customerId,
              managerCustomerId: customer.managerCustomerId,
              visitDate: date,
              visitTime: "",
              products: [],
              comment: namedVisitComment(date),
              address: customer.knownAddress,
            }),
        },
      };
    }),
  };
}

/**
 * Read the request's words against the person's own list. The status is not judged here — the proposal shows on a
 * pending request too — so the skip is asked as if accepted, and only the reasons that name no visit stop it.
 */
async function readFoundList(viewer: PhoenixCrmViewer, request: NamedVisitRequest, explanation: DisputeExplanation): Promise<FoundList> {
  const seats = ownRepSeats(viewer, request.employeeHrId);
  if (seats.length > 0) return readRepList(viewer, request, explanation, seats);
  if (!managerPlanWriterFor(viewer, request.employeeHrId)) {
    return { skip: "This person keeps no Phoenix CRM list, so there is nobody to find the names on." };
  }
  if (explanation.reasonCode === "double_visit") return { skip: "A manager's double visit is the rep's visit to log, naming the manager." };
  return readManagerList(viewer, request, explanation);
}

function stateOf(customer: FoundCustomer): NamedVisitItemState {
  if (customer.visited) return customer.enteredHere ? "entered" : "already_visited";
  if (customer.needsAddress) return "needs_address";
  return "can_enter";
}

function emptyProposal(request: NamedVisitRequest): NamedVisitProposal {
  return {
    disputeId: request.id,
    employeeHrId: request.employeeHrId,
    employeeName: request.employeeName,
    date: request.disputeDate,
    status: "ready",
    why: null,
    canEnter: request.status === "accepted",
    detailText: null,
    items: [],
    ambiguous: [],
    notOnList: [],
  };
}

/**
 * What the request's words find on the person's own list that day — for the Super Admin to read and tick. Reads
 * only; it never throws, a failed read is the proposal's own `failed` status.
 */
export async function previewNamedVisits(access: AccessContext, request: NamedVisitRequest): Promise<NamedVisitProposal> {
  const proposal = emptyProposal(request);
  try {
    const explanation = await explanationOf(request);
    proposal.detailText = explanation?.detailText ?? null;
    const skip = namedVisitRequestSkip({ status: "accepted", itemSource: request.itemSource, explanation });
    if (skip) return { ...proposal, status: "skipped", why: NAMED_VISIT_SKIP_TEXT[skip], canEnter: false };
    const found = await readFoundList(await resolvePhoenixCrmViewer(access), request, explanation as DisputeExplanation);
    if ("skip" in found) return { ...proposal, status: "skipped", why: found.skip, canEnter: false };
    proposal.ambiguous = found.ambiguous;
    proposal.notOnList = found.notOnList;
    proposal.items = found.matched.map(({ phrase, customer }) => ({
      key: customer.key,
      name: customer.name,
      speciality: customer.speciality,
      isPharmacy: customer.isPharmacy,
      phrase,
      onPlan: customer.onPlan,
      pending: customer.pending,
      state: stateOf(customer),
    }));
    return proposal;
  } catch (error) {
    logError("Named visits: the request's names could not be read against the list", {
      labels: { event: "private_calendar_named_visits_failed", disputeId: request.id },
      error,
    });
    return { ...proposal, status: "failed", why: messageOf(error), canEnter: false };
  }
}

/**
 * Enter the visits the Super Admin TICKED — nothing else. The request must be accepted, and every key must be a
 * customer this request's words find on his list now (read afresh here); otherwise it is refused and nothing is
 * entered. One outcome; each customer's failure is written into it rather than thrown, and the whole is audited.
 */
export async function enterTickedNamedVisits(access: AccessContext, request: NamedVisitRequest, keys: readonly string[]): Promise<NamedVisitOutcome> {
  const ticked = [...new Set(keys.map((key) => key.trim().toLowerCase()).filter(Boolean))];
  if (ticked.length === 0) throw validationError("Tick at least one visit to enter.");
  if (request.status !== "accepted") throw validationError("Accept the request first — a visit is entered only for a day you accepted.");
  const explanation = await explanationOf(request);
  const skip = namedVisitRequestSkip({ status: request.status, itemSource: request.itemSource, explanation });
  if (skip) throw validationError(NAMED_VISIT_SKIP_TEXT[skip]);
  const viewer = await resolvePhoenixCrmViewer(access);
  const found = await readFoundList(viewer, request, explanation as DisputeExplanation);
  if ("skip" in found) throw validationError(found.skip);

  const byKey = new Map(found.matched.map(({ customer }) => [customer.key.toLowerCase(), customer]));
  const unknown = ticked.filter((key) => !byKey.has(key));
  if (unknown.length > 0) {
    throw validationError("A ticked visit is no longer among the names this request finds on the list. Reload the list and tick again.");
  }

  const outcome: NamedVisitOutcome = {
    disputeId: request.id,
    employeeHrId: request.employeeHrId,
    employeeName: request.employeeName,
    date: request.disputeDate,
    entered: [],
    enteredEarlier: [],
    alreadyVisited: [],
    needsAddress: [],
    failed: [],
  };
  for (const key of ticked) {
    const customer = byKey.get(key) as FoundCustomer;
    const state = stateOf(customer);
    if (state === "entered") outcome.enteredEarlier.push(customer.name);
    else if (state === "already_visited") outcome.alreadyVisited.push(customer.name);
    else if (state === "needs_address") outcome.needsAddress.push(customer.name);
    if (state !== "can_enter") continue;
    try {
      const saved = await customer.enter();
      if (saved.duplicate) outcome.enteredEarlier.push(customer.name);
      else outcome.entered.push({ name: customer.name, pending: customer.pending });
    } catch (error) {
      if (codeOf(error) === "already_visited") outcome.alreadyVisited.push(customer.name);
      else outcome.failed.push({ name: customer.name, error: messageOf(error) });
    }
  }

  await writeAuditLog({
    actorLoginId: access.loginId ?? normalizeHrId(access.hrId) ?? "system",
    entityId: request.id,
    entityType: "private_calendar_named_visits",
    newValues: {
      date: outcome.date,
      employeeHrId: outcome.employeeHrId,
      ticked: ticked.map((key) => byKey.get(key)?.name ?? key),
      entered: outcome.entered.map((entry) => entry.name),
      enteredEarlier: outcome.enteredEarlier,
      alreadyVisited: outcome.alreadyVisited,
      needsAddress: outcome.needsAddress,
      failed: outcome.failed,
    },
    summary: `${outcome.entered.length} ticked ${plural(outcome.entered.length, "visit")} entered from the calendar review request for ${outcome.date}`,
  });
  if (outcome.failed.length > 0) {
    logError("Named visits: a ticked visit could not be entered", {
      labels: { event: "private_calendar_named_visits_failed", disputeId: request.id },
      context: { failed: outcome.failed },
    });
  }
  return outcome;
}

/**
 * A request rejected after it was accepted (reopened, then decided again) takes back the visits it entered — and
 * only those: an admin-entered visit that day whose id is the one this request gave that customer.
 */
export async function takeBackNamedVisits(access: AccessContext, requests: readonly NamedVisitRequest[]): Promise<NamedVisitTakeBack[]> {
  const out: NamedVisitTakeBack[] = [];
  let explanations: Map<string, DisputeExplanation>;
  let viewer: PhoenixCrmViewer | null = null;
  try {
    explanations = await explanationsFor(requests);
  } catch (error) {
    logError("Named visits: the explanations could not be read to take visits back", { labels: { event: "private_calendar_named_visits_failed" }, error });
    return [];
  }

  for (const request of requests) {
    const result: NamedVisitTakeBack = { disputeId: request.id, employeeHrId: request.employeeHrId, date: request.disputeDate, removed: 0, failed: [], why: null };
    out.push(result);
    const explanation = explanations.get(request.id) ?? null;
    const skip = namedVisitRequestSkip({ status: "accepted", itemSource: request.itemSource, explanation });
    // A visit approved from "Visits I did not log on Phoenix" (`visit-claims.ts`) carries the same id, so it is
    // taken back exactly as a ticked one is.
    if (skip && skip !== "picked_from_list") continue;
    try {
      viewer ??= await resolvePhoenixCrmViewer(access);
      const seats = ownRepSeats(viewer, request.employeeHrId);
      if (seats.length > 0) {
        for (const seat of seats) {
          for (const visit of await loadAdminEnteredVisitsOn(seat.seatId, request.disputeDate)) {
            if (visit.visitId !== namedVisitId(request.id, visit.customerId)) continue;
            try {
              await removeMissedVisit(viewer, { seatId: seat.seatId, test: false, visitId: visit.visitId });
              result.removed += 1;
            } catch (error) {
              result.failed.push({ visitId: visit.visitId, error: messageOf(error) });
            }
          }
        }
      } else if (
        skip !== "picked_from_list" &&
        managerPlanWriterFor(viewer, request.employeeHrId) &&
        (explanation as DisputeExplanation).reasonCode !== "double_visit"
      ) {
        const list = await loadManagerNamedVisitList(viewer, managerKeyOf(viewer, request.employeeHrId), request.disputeDate);
        for (const visit of list.adminEntered) {
          if (visit.enteredId !== namedVisitId(request.id, visit.key)) continue;
          try {
            await adminDeleteRecord(viewer, { kind: "manager_visit", id: visit.rowId, test: false });
            result.removed += 1;
          } catch (error) {
            result.failed.push({ visitId: visit.rowId, error: messageOf(error) });
          }
        }
      }
    } catch (error) {
      result.why = messageOf(error);
    }

    if (result.removed > 0 || result.failed.length > 0 || result.why) {
      await writeAuditLog({
        actorLoginId: access.loginId ?? normalizeHrId(access.hrId) ?? "system",
        entityId: request.id,
        entityType: "private_calendar_named_visits",
        newValues: { date: result.date, employeeHrId: result.employeeHrId, removed: result.removed, failed: result.failed, why: result.why },
        summary: `${result.removed} ${plural(result.removed, "visit")} taken back: the calendar review request for ${result.date} was rejected`,
      });
    }
    if (result.failed.length > 0 || result.why) {
      logError("Named visits: a rejected request's visits could not all be taken back", {
        labels: { event: "private_calendar_named_visits_failed", disputeId: request.id },
        context: { why: result.why, failed: result.failed },
      });
    }
  }
  return out;
}
