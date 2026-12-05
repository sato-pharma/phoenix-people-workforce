/**
 * Private calendar — the visits an accepted review request NAMES, entered on the person's own Phoenix CRM record.
 *
 * Owner, 5 Dec 2026: "Whenever anyone submit doctors in calendar disputes, and they can be, you find them in their
 * list, add them, count them as visits, instead of me then taking them manual doing." When the Super Admin
 * accepts a request about an empty day, its words are read (`named-visits.ts`, pure) against the person's own list
 * on that day, and every customer found is entered through the Super Admin's OWN missed-record doors —
 * `enterMissedVisit` for a rep, `enterManagerMissedVisit` for a manager — so every rule those doors keep still
 * holds: one visit a customer a day, a day after the rep left is refused, an unopened line is refused, the visit
 * carries no location and reads "Entered by the Super Admin".
 *
 * 🔴 PLANNED, SO IT COUNTS AT ONCE. The Super Admin already ruled on the day by accepting it, so the visit asks
 *    nobody's approval (an unplanned entry would wait on the manager and SFE). A customer carried over and not
 *    validated yet counts once he is, exactly as the rep's own visit would.
 * 🔴 NOTHING IS SENT TO ANYONE. The person was already told the request was accepted; the doors send nothing for a
 *    planned rep visit or for a manager's own visit.
 * 🔴 ONLY WHAT IS FOUND ON HIS OWN LIST, ONCE. A name that is nobody, or two people, is left out and written in the
 *    record; a customer already visited that day keeps the visit he has.
 * 🔴 A MANAGER'S DOUBLE VISIT IS NOT ENTERED. Riding with a rep is the rep's visit to log naming him (the manager
 *    plan's own rule), so only "Something else" enters a manager's own single visits.
 * 🔴 THE SAME ID EVERY RUN (`namedVisitId`). A second accept, the backfill job and a retry write nothing twice, and a
 *    rejection after a reopen takes back exactly the visits this request put there (`takeBackNamedVisits`) — never a
 *    visit the person or anyone else entered.
 *
 * It never throws: the decision it follows is already saved, so a failure is written into the outcome and the log.
 */

import { writeAuditLog } from "@/lib/admin/audit";
import { normalizeHrId, type AccessContext } from "@/lib/auth/permissions";
import { loadExplanationsByCase } from "@/lib/dispute-center/explanations.ts";
import type { DisputeExplanation } from "@/lib/dispute-center/explain-reasons.ts";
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
} from "@/lib/private-calendar/named-visits";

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

export type NamedVisitOutcome = {
  disputeId: string;
  employeeHrId: string;
  employeeName: string | null;
  date: string;
  /** False on a dry run: `entered` then lists what WOULD be entered, and nothing was written. */
  applied: boolean;
  status: "entered" | "nothing_to_enter" | "skipped" | "failed";
  /** Why the request's words were not read, or why it failed, in one sentence. */
  why: string | null;
  entered: Array<{ name: string; pending: boolean }>;
  /** Entered from this request before — a second accept or a re-run writes nothing. */
  enteredEarlier: string[];
  /** He already has a visit to this customer that day, so it stands as it is. */
  alreadyVisited: string[];
  /** A vacant territory's customer with no address on file: a manager's visit there needs one. */
  needsAddress: string[];
  ambiguous: Array<{ phrase: string; names: string[] }>;
  notOnList: string[];
  failed: Array<{ name: string; error: string }>;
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

function emptyOutcome(request: NamedVisitRequest, applied: boolean): NamedVisitOutcome {
  return {
    disputeId: request.id,
    employeeHrId: request.employeeHrId,
    employeeName: request.employeeName,
    date: request.disputeDate,
    applied,
    status: "nothing_to_enter",
    why: null,
    entered: [],
    enteredEarlier: [],
    alreadyVisited: [],
    needsAddress: [],
    ambiguous: [],
    notOnList: [],
    failed: [],
  };
}

/** The rep territories the person holds as the seat's own rep — a second occupant's seat is the other rep's. */
function ownRepSeats(viewer: PhoenixCrmViewer, hrId: string): OrgSeat[] {
  const key = personKey(hrId);
  return ownTerritories(viewer.org, hrId).filter((seat) => personKey(seat.occupantHrId) === key);
}

/** The key the manager door takes: his manager seat, or his product-manager row (`late-visits.ts`'s rule). */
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

type RepCandidate = NamedVisitCustomer & { seatId: string; visited: boolean; pending: boolean };

async function enterForRep(
  viewer: PhoenixCrmViewer,
  request: NamedVisitRequest,
  explanation: DisputeExplanation,
  seats: OrgSeat[],
  outcome: NamedVisitOutcome,
): Promise<void> {
  const date = request.disputeDate;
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
      });
    }
  }

  const match = matchNamedVisits(explanation.detailText, candidates);
  outcome.ambiguous = match.ambiguous;
  outcome.notOnList = match.notOnList;
  // On a double visit the person who confirmed it is the one who was on it — named on the visit when his own
  // form offers him, else it is entered as his single visit and the visit still counts for him.
  const confirmer = personKey(explanation.confirmerHrId);
  for (const { customer } of match.matched) {
    const id = namedVisitId(request.id, customer.key);
    if (customer.visited) {
      (ours.has(id) ? outcome.enteredEarlier : outcome.alreadyVisited).push(customer.name);
      continue;
    }
    if (!outcome.applied) {
      outcome.entered.push({ name: customer.name, pending: customer.pending });
      continue;
    }
    const companion =
      explanation.reasonCode === "double_visit" && confirmer
        ? ((chainOf.get(customer.seatId) ?? []).find((hrId) => personKey(hrId) === confirmer) ?? null)
        : null;
    try {
      const saved = await enterMissedVisit(viewer, {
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
      });
      if (saved.duplicate) outcome.enteredEarlier.push(customer.name);
      else outcome.entered.push({ name: customer.name, pending: customer.pending });
    } catch (error) {
      if (codeOf(error) === "already_visited") outcome.alreadyVisited.push(customer.name);
      else outcome.failed.push({ name: customer.name, error: messageOf(error) });
    }
  }
}

async function enterForManager(
  viewer: PhoenixCrmViewer,
  request: NamedVisitRequest,
  explanation: DisputeExplanation,
  outcome: NamedVisitOutcome,
): Promise<void> {
  const date = request.disputeDate;
  const list = await loadManagerNamedVisitList(viewer, managerKeyOf(viewer, request.employeeHrId), date);
  const ours = new Set(list.adminEntered.map((visit) => visit.enteredId));
  const match = matchNamedVisits(explanation.detailText, list.customers);
  outcome.ambiguous = match.ambiguous;
  outcome.notOnList = match.notOnList;
  for (const { customer } of match.matched) {
    const id = namedVisitId(request.id, customer.key);
    if (customer.visited) {
      (ours.has(id) ? outcome.enteredEarlier : outcome.alreadyVisited).push(customer.name);
      continue;
    }
    if (customer.vacant && !customer.knownAddress) {
      outcome.needsAddress.push(customer.name);
      continue;
    }
    if (!outcome.applied) {
      outcome.entered.push({ name: customer.name, pending: false });
      continue;
    }
    try {
      const saved = await enterManagerMissedVisit(viewer, {
        manager: list.managerKey,
        id,
        customerId: customer.customerId,
        managerCustomerId: customer.managerCustomerId,
        visitDate: date,
        visitTime: "",
        products: [],
        comment: namedVisitComment(date),
        address: customer.knownAddress,
      });
      if (saved.duplicate) outcome.enteredEarlier.push(customer.name);
      else outcome.entered.push({ name: customer.name, pending: false });
    } catch (error) {
      if (codeOf(error) === "already_visited") outcome.alreadyVisited.push(customer.name);
      else outcome.failed.push({ name: customer.name, error: messageOf(error) });
    }
  }
}

/**
 * Enter the visits each accepted request names (the accept button, after the reply; the backfill job). One
 * outcome per request, in the order given. `apply: false` reads everything and writes nothing.
 */
export async function enterNamedVisitsForRequests(
  access: AccessContext,
  requests: readonly NamedVisitRequest[],
  options: { apply?: boolean } = {},
): Promise<NamedVisitOutcome[]> {
  const applied = options.apply !== false;
  const outcomes: NamedVisitOutcome[] = [];
  let explanations: Map<string, DisputeExplanation>;
  let viewer: PhoenixCrmViewer | null = null;
  try {
    explanations = await explanationsFor(requests);
  } catch (error) {
    logError("Named visits: the explanations could not be read", { labels: { event: "private_calendar_named_visits_failed" }, error });
    return requests.map((request) => ({ ...emptyOutcome(request, applied), status: "failed", why: messageOf(error) }));
  }

  for (const request of requests) {
    const outcome = emptyOutcome(request, applied);
    outcomes.push(outcome);
    const explanation = explanations.get(request.id) ?? null;
    const skip = namedVisitRequestSkip({ status: request.status, itemSource: request.itemSource, explanation });
    if (skip) {
      outcome.status = "skipped";
      outcome.why = NAMED_VISIT_SKIP_TEXT[skip];
      continue;
    }
    try {
      viewer ??= await resolvePhoenixCrmViewer(access);
      const seats = ownRepSeats(viewer, request.employeeHrId);
      if (seats.length > 0) {
        await enterForRep(viewer, request, explanation as DisputeExplanation, seats, outcome);
      } else if (!managerPlanWriterFor(viewer, request.employeeHrId)) {
        outcome.status = "skipped";
        outcome.why = "This person keeps no Phoenix CRM list, so there is nobody to find the names on.";
        continue;
      } else if ((explanation as DisputeExplanation).reasonCode === "double_visit") {
        outcome.status = "skipped";
        outcome.why = "A manager's double visit is the rep's visit to log, naming the manager.";
        continue;
      } else {
        await enterForManager(viewer, request, explanation as DisputeExplanation, outcome);
      }
      outcome.status = outcome.failed.length > 0 ? "failed" : outcome.entered.length > 0 ? "entered" : "nothing_to_enter";
    } catch (error) {
      outcome.status = "failed";
      outcome.why = messageOf(error);
    }

    if (applied && (outcome.entered.length > 0 || outcome.status === "failed")) {
      await writeAuditLog({
        actorLoginId: access.loginId ?? normalizeHrId(access.hrId) ?? "system",
        entityId: request.id,
        entityType: "private_calendar_named_visits",
        newValues: {
          date: outcome.date,
          employeeHrId: outcome.employeeHrId,
          entered: outcome.entered.map((entry) => entry.name),
          enteredEarlier: outcome.enteredEarlier,
          alreadyVisited: outcome.alreadyVisited,
          needsAddress: outcome.needsAddress,
          ambiguous: outcome.ambiguous,
          notOnList: outcome.notOnList,
          failed: outcome.failed,
          why: outcome.why,
        },
        summary: `${outcome.entered.length} visit(s) entered from the calendar review request for ${outcome.date}`,
      });
    }
    if (outcome.status === "failed") {
      logError("Named visits: a request's visits could not all be entered", {
        labels: { event: "private_calendar_named_visits_failed", disputeId: request.id },
        context: { why: outcome.why, failed: outcome.failed },
      });
    }
  }
  return outcomes;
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
    if (skip) continue;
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
      } else if (managerPlanWriterFor(viewer, request.employeeHrId) && (explanation as DisputeExplanation).reasonCode !== "double_visit") {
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
        summary: `${result.removed} visit(s) taken back: the calendar review request for ${result.date} was rejected`,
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
