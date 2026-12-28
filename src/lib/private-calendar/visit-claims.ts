/**
 * Private calendar — "Visits I did not log on Phoenix": the person's own list to pick from, the claims checked
 * against it, and the Super Admin's decision on each visit.
 *
 * Owner, 5 Dec 2026 (the answers and their rules: `unlogged-visit-rules.ts`):
 *
 * 🔴 PICKED FROM HIS OWN LIST, NEVER TYPED. The picker reads the territories he holds as their own rep, that day's
 *    list and the plan he had sent; a customer already logged that day is shown and cannot be picked. The server
 *    reads the list again when he sends it and refuses a pick that is not on it.
 * 🔴 THE SUPER ADMIN DECIDES EACH VISIT — several ticked, one press, his reply optional. An approved visit is entered
 *    at once through his own missed-record door (`enterMissedVisit`), PLANNED, so it counts at once (a customer not
 *    validated yet counts once he is), with no location and "Entered by the Super Admin" — every rule that door
 *    keeps still holds. Its id is `namedVisitId(request, customer)`, so a second press writes nothing twice and a
 *    whole-day rejection after a reopen takes back exactly these visits (`takeBackNamedVisits`).
 * 🔴 THE VISITS DECIDE THE DAY. When the last visit is decided the request closes itself — accepted when at least
 *    one visit was approved, rejected when none was — and the day-level Accept and Reject are refused while any
 *    visit still waits.
 * 🔴 NO EMAIL. The person reads each visit's answer on his Disputes page; when the day closes he is told in the app.
 * 🔴 A REP'S LIST ONLY. A manager keeps no rep list to pick from, so the picker says so and he explains the day with
 *    another reason.
 * 🔴 AN APPROVED VISIT WITH NO ENTRY NOTE WAS CUT OFF, AND THE NEXT PRESS FINISHES IT (`finishCutOffApprovals`); what
 *    a press decided before it failed is still audited and still closes its day.
 */

import { writeAuditLog } from "@/lib/admin/audit";
import { cairoTodayIso } from "@/lib/attendance/working-days";
import { assertPermission, normalizeHrId, resolveEmployeeIdentityId, type AccessContext } from "@/lib/auth/permissions";
import { explainDayLabel } from "@/lib/dispute-center/explain-reasons.ts";
import { resolveCaseParticipant } from "@/lib/dispute-center/participants.ts";
import { conflictError, validationError } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { isPharmacyListType } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { isPlanSentForReview } from "@/lib/phoenix-crm/plan-rules";
import { resolvePhoenixCrmViewer, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { ensureReferenceCustomers, loadTerritoryCustomers } from "@/lib/phoenix-crm/server/list";
import { enterMissedVisit, loadAdminEnteredVisitsOn, loadMissedRecordForm } from "@/lib/phoenix-crm/server/missed-records";
import { plannedCustomersOn } from "@/lib/phoenix-crm/server/visits";
import {
  assertDisputeDecisionActor,
  closeCalendarRequestFromVisits,
  getPrivateCalendarDisputeForReviewer,
  type PrivateCalendarDataDispute,
} from "@/lib/private-calendar/disputes";
import { ownRepSeats } from "@/lib/private-calendar/named-visit-entry";
import { namedVisitComment, namedVisitId } from "@/lib/private-calendar/named-visits";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  requestOutcomeFromClaims,
  UNLOGGED_COMMENT_MAX_CHARS,
  validateUnloggedVisitClaims,
  type UnloggedVisitOption,
  type UnloggedVisitOptions,
  type VisitClaim,
  type VisitClaimRequest,
  type VisitClaimsDecision,
  type VisitClaimsForCase,
  type VisitClaimStatus,
} from "./unlogged-visit-rules.ts";
import { loadVisitClaimsByDispute, mapVisitClaimRow, VISIT_CLAIM_COLUMNS, type PreparedVisitClaim } from "./visit-claims-store.ts";
import { plural } from "@/lib/format/plural";

type Row = Record<string, unknown>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NO_REP_LIST =
  "Visits you did not log are picked from a rep's own Phoenix CRM list, and you hold no rep territory. Explain this day with another reason.";

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return String(error);
}

function codeOf(error: unknown): string | null {
  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : null;
  return typeof code === "string" ? code : null;
}

function checkDay(raw: unknown): string {
  const date = typeof raw === "string" ? raw.trim() : "";
  if (!ISO_DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw validationError("Pick a real date.");
  if (date > cairoTodayIso()) throw validationError("A day that has not happened yet cannot be explained.");
  return date;
}

/**
 * The person's own list that day across the territories he holds as their rep: every customer on it (validated or
 * carried over), whether he was on the plan sent for that day, and whether a visit is already logged. The list is
 * minted from the territory's reference first, exactly as his own list page mints it.
 */
async function readOwnListOn(viewer: PhoenixCrmViewer, hrId: string, date: string): Promise<UnloggedVisitOptions> {
  const seats = ownRepSeats(viewer, hrId);
  if (seats.length === 0) return { available: false, date, why: NO_REP_LIST };
  const options = new Map<string, UnloggedVisitOption>();
  for (const seat of seats) {
    await ensureReferenceCustomers(seat, false);
    const [{ customers }, plan, visitedRead] = await Promise.all([
      loadTerritoryCustomers(seat.seatId, false, { onListOnly: true }),
      plannedCustomersOn(seat.seatId, false, date),
      getSupabaseAdmin().from("phoenix_crm_visits").select("customer_id").eq("seat_id", seat.seatId).eq("is_test", false).eq("visit_date", date).eq("far_refused", false),
    ]);
    if (visitedRead.error) throw visitedRead.error;
    // A draft or a returned week is the rep's own to edit and is no authority on who was planned — the line his
    // visit form and the Super Admin's missed record draw (`plannedCustomersOn`).
    const onPlan = new Set(isPlanSentForReview(plan.status) ? plan.customerIds : []);
    const visited = new Set(((visitedRead.data ?? []) as Row[]).map((row) => String(row.customer_id)));
    for (const row of customers) {
      const key = String(row.id);
      options.set(key, {
        isPharmacy: isPharmacyListType(row.list_type),
        key,
        name: String(row.name ?? "").trim() || "Unnamed customer",
        onPlan: onPlan.has(key),
        // A pharmacy needs no validation (owner, 2026-10-03): never "not validated yet".
        pending: row.status === "pending" && !isPharmacyListType(row.list_type),
        speciality: typeof row.speciality === "string" && row.speciality.trim() ? row.speciality.trim() : null,
        visited: visited.has(key),
      });
    }
  }
  // Who was planned that day first, then everybody else by name — the order of his own missed-record form.
  const list = [...options.values()].sort((left, right) => Number(right.onPlan) - Number(left.onPlan) || left.name.localeCompare(right.name, "ar"));
  return { available: true, date, options: list };
}

/** What the person may pick for a day of HIS OWN calendar — the picker's read. */
export async function loadUnloggedVisitOptions(access: AccessContext, rawDate: unknown): Promise<UnloggedVisitOptions> {
  await assertPermission(access, "attendance", "read");
  const hrId = resolveEmployeeIdentityId(access);
  if (!hrId) throw validationError("Your employee profile is not linked. Contact HR.");
  const date = checkDay(rawDate);
  const viewer = await resolvePhoenixCrmViewer(access);
  return readOwnListOn(viewer, viewer.hrId, date);
}

/**
 * Checks the visits a request names against his own list, read afresh: each must be on it and not logged that day.
 * Returns them with the customer as the list reads now, ready to save. Nothing is written.
 */
export async function prepareVisitClaims(access: AccessContext, date: string, raw: unknown): Promise<PreparedVisitClaim[]> {
  let claims: ReturnType<typeof validateUnloggedVisitClaims>;
  try {
    claims = validateUnloggedVisitClaims(raw);
  } catch (error) {
    throw validationError(messageOf(error));
  }
  const viewer = await resolvePhoenixCrmViewer(access);
  const list = await readOwnListOn(viewer, viewer.hrId, date);
  if (!list.available) throw validationError(list.why);
  const byKey = new Map(list.options.map((option) => [option.key.toLowerCase(), option]));
  return claims.map((claim) => {
    const option = byKey.get(claim.key.toLowerCase());
    if (!option) throw validationError("A visit you picked is no longer on your list. Reload the list and pick again.");
    if (option.visited) {
      throw validationError(`${option.name} is already logged on ${explainDayLabel(date)}, so there is nothing to add. Untick it.`);
    }
    return {
      comment: claim.comment,
      customerKey: option.key,
      customerName: option.name,
      customerSpeciality: option.speciality,
      offlineCode: claim.offlineCode,
      onPlan: option.onPlan,
      whyCode: claim.whyCode,
    };
  });
}

// ── Reading the claims ──────────────────────────────────────────────────────────────────────────

// The shapes the screens read live in the client-safe rules file; re-exported here for the server's callers.
export type { VisitClaimRequest, VisitClaimsDecision, VisitClaimsForCase };

/**
 * One request's claims for the Dispute Center box: its owner reads each answer, the Super Admin reads and decides.
 * Anybody else is refused by the case's own participant rule.
 */
export async function loadVisitClaimsForCase(access: AccessContext, disputeId: string): Promise<VisitClaimsForCase> {
  const participant = await resolveCaseParticipant(access, "calendar", disputeId);
  const { data, error } = await getSupabaseAdmin()
    .from("private_calendar_data_disputes")
    .select("id,dispute_date,status")
    .eq("id", disputeId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw validationError("That request no longer exists.");
  const request = data as { id: string; dispute_date: string; status: PrivateCalendarDataDispute["status"] };
  const claims = (await loadVisitClaimsByDispute([disputeId])).get(disputeId) ?? [];
  return {
    canDecide: participant.isReviewer && request.status === "pending_review",
    claims,
    date: request.dispute_date,
    disputeId,
    requestStatus: request.status,
  };
}

/** Every visit still waiting for the Super Admin, grouped by request, oldest first — the inbox's queue. */
export async function listPendingVisitClaims(access: AccessContext): Promise<VisitClaimRequest[]> {
  assertDisputeDecisionActor(access);
  const rows = await fetchAllRows<Row>(
    () => getSupabaseAdmin().from("private_calendar_visit_claims").select(VISIT_CLAIM_COLUMNS).eq("status", "pending").order("created_at", { ascending: true }),
    "id",
  );
  const claims = rows.map((row) => mapVisitClaimRow(row as Parameters<typeof mapVisitClaimRow>[0]));
  const disputeIds = [...new Set(claims.map((claim) => claim.disputeId))];
  const requests = new Map<string, { employee_hr_id: string; employee_name: string | null; dispute_date: string; status: string }>();
  for (let start = 0; start < disputeIds.length; start += 100) {
    const { data, error } = await getSupabaseAdmin()
      .from("private_calendar_data_disputes")
      .select("id,employee_hr_id,employee_name,dispute_date,status")
      .in("id", disputeIds.slice(start, start + 100));
    if (error) throw error;
    for (const row of (data ?? []) as Array<{ id: string; employee_hr_id: string; employee_name: string | null; dispute_date: string; status: string }>) {
      requests.set(row.id, row);
    }
  }
  const out: VisitClaimRequest[] = [];
  for (const disputeId of disputeIds) {
    const request = requests.get(disputeId);
    // A visit on a request already decided waits for nobody: the request was decided as a whole after a reopen.
    if (!request || request.status !== "pending_review") continue;
    out.push({
      claims: claims.filter((claim) => claim.disputeId === disputeId),
      date: request.dispute_date,
      disputeId,
      employeeHrId: request.employee_hr_id,
      employeeName: request.employee_name,
    });
  }
  return out;
}

// ── Deciding ────────────────────────────────────────────────────────────────────────────────────

export type LiveCustomer = { seatId: string; visited: boolean; enteredHere: boolean; pending: boolean };
type ClaimRowIn = Parameters<typeof mapVisitClaimRow>[0];

const CLAIMS = "private_calendar_visit_claims";
const NOT_ON_THE_LIST = "This customer is no longer on their Phoenix CRM list, so the visit cannot be entered.";

/** A press takes seconds: an approved visit still without its entry note after this long was cut off. */
export const UNENTERED_APPROVAL_AFTER_MS = 2 * 60_000;

/** The person's list that day as the Super Admin's own door reads it, keyed by customer id. */
async function readListForEntry(viewer: PhoenixCrmViewer, request: PrivateCalendarDataDispute): Promise<Map<string, LiveCustomer>> {
  const out = new Map<string, LiveCustomer>();
  const date = request.disputeDate;
  for (const seat of ownRepSeats(viewer, request.employeeHrId)) {
    const [form, entered] = await Promise.all([
      loadMissedRecordForm(viewer, { seatId: seat.seatId, test: false, date }),
      loadAdminEnteredVisitsOn(seat.seatId, date),
    ]);
    if (form.blockedReason) throw new Error(form.blockedReason);
    const ours = new Set(entered.map((visit) => visit.visitId));
    for (const customer of form.customers) {
      out.set(customer.customerId.toLowerCase(), {
        enteredHere: ours.has(namedVisitId(request.id, customer.customerId)),
        pending: customer.pending,
        seatId: seat.seatId,
        visited: customer.visited,
      });
    }
  }
  return out;
}

/** Enters one approved visit through the Super Admin's own door and answers with the words kept on the claim. */
async function enterApprovedVisit(viewer: PhoenixCrmViewer, request: PrivateCalendarDataDispute, claim: VisitClaim, customer: LiveCustomer): Promise<string> {
  if (customer.visited) return customer.enteredHere ? "Already entered from this request" : "Already on the record that day — nothing was added";
  try {
    const saved = await enterMissedVisit(viewer, {
      comment: namedVisitComment(request.disputeDate),
      customerId: claim.customerKey,
      id: namedVisitId(request.id, claim.customerKey),
      kind: "single",
      picked: [],
      planned: true,
      products: [],
      reason: "",
      seatId: customer.seatId,
      test: false,
      visitDate: request.disputeDate,
      visitTime: "",
    });
    if (saved.duplicate) return "Already entered from this request";
    return customer.pending ? "Entered — it counts once the customer is validated" : "Entered — it counts as a planned visit";
  } catch (error) {
    if (codeOf(error) === "already_visited") return "Already on the record that day — nothing was added";
    throw error;
  }
}

/** What a decision reaches outside the claims' own table. The real doors by default; the tests stand in for each. */
export type VisitClaimDecisionPorts = {
  request: (disputeId: string) => Promise<PrivateCalendarDataDispute | null>;
  /** The person's list that day, as the Super Admin's missed-record door reads it. */
  list: (request: PrivateCalendarDataDispute) => Promise<Map<string, LiveCustomer>>;
  /** Enters the visit and answers with the words kept on the claim. Throws when it cannot be entered. */
  enter: (request: PrivateCalendarDataDispute, claim: VisitClaim, customer: LiveCustomer) => Promise<string>;
  audit: typeof writeAuditLog;
  close: (input: { disputeId: string; statuses: readonly VisitClaimStatus[]; status: "accepted" | "rejected" }) => Promise<unknown>;
};

function realPorts(access: AccessContext): VisitClaimDecisionPorts {
  let viewer: Promise<PhoenixCrmViewer> | null = null;
  const theViewer = () => (viewer ??= resolvePhoenixCrmViewer(access));
  return {
    audit: writeAuditLog,
    close: (input) => closeCalendarRequestFromVisits(access, input),
    enter: async (request, claim, customer) => enterApprovedVisit(await theViewer(), request, claim, customer),
    list: async (request) => readListForEntry(await theViewer(), request),
    request: (disputeId) => getPrivateCalendarDisputeForReviewer(access, disputeId),
  };
}

type CutOffApprovals = {
  finished: VisitClaim[];
  failed: VisitClaimsDecision["failed"];
  /** Every claim this took on, finished or not. */
  taken: Set<string>;
  /** The requests of the finished claims that were still open, so their day can close. */
  openDays: Set<string>;
};

/**
 * 🔴 AN APPROVED VISIT WITH NO ENTRY NOTE WAS CUT OFF BEFORE IT WAS FINISHED. A claim is written as approved first, its
 * visit entered second and the note written third, so a restart or an error in between left "approved" with nothing on
 * the record, and no press could reach it again ("already decided"). Every press finishes them first: the ones ticked
 * again at once, any other once it is older than a press takes. Entering twice is safe — the visit's id is the claim's
 * own — and a day rejected as a whole is left alone (its visits were taken back). One that still cannot be entered
 * stays as it is for the next press, and is logged.
 */
async function finishCutOffApprovals(ports: VisitClaimDecisionPorts, ticked: ReadonlySet<string>, now: Date): Promise<CutOffApprovals> {
  const out: CutOffApprovals = { failed: [], finished: [], openDays: new Set(), taken: new Set() };
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from(CLAIMS)
    .select(VISIT_CLAIM_COLUMNS)
    .eq("status", "approved")
    .is("entry_note", null)
    .order("decided_at", { ascending: true })
    .limit(200);
  if (error) throw error;
  const before = now.getTime() - UNENTERED_APPROVAL_AFTER_MS;
  const byRequest = new Map<string, VisitClaim[]>();
  for (const claim of ((data ?? []) as ClaimRowIn[]).map(mapVisitClaimRow)) {
    if (!ticked.has(claim.id) && !(Date.parse(claim.decidedAt ?? "") <= before)) continue;
    byRequest.set(claim.disputeId, [...(byRequest.get(claim.disputeId) ?? []), claim]);
  }
  const giveUp = (claim: VisitClaim, cause: unknown) => {
    out.taken.add(claim.id);
    out.failed.push({ claimId: claim.id, error: messageOf(cause), name: claim.customerName });
    logError("Visit claims: an approved visit that was cut off could not be finished", {
      error: cause,
      labels: { claimId: claim.id, event: "private_calendar_visit_claims_failed" },
    });
  };
  for (const [disputeId, claims] of byRequest) {
    let request: PrivateCalendarDataDispute | null;
    let list: Map<string, LiveCustomer>;
    try {
      request = await ports.request(disputeId);
      if (!request || request.status === "rejected") continue;
      list = await ports.list(request);
    } catch (cause) {
      for (const claim of claims) giveUp(claim, cause);
      continue;
    }
    for (const claim of claims) {
      try {
        const customer = list.get(claim.customerKey.toLowerCase());
        if (!customer) throw new Error(NOT_ON_THE_LIST);
        const entryNote = await ports.enter(request, claim, customer);
        const { data: saved, error: noteError } = await supabase
          .from(CLAIMS)
          .update({ entry_note: entryNote, updated_at: new Date().toISOString() })
          .eq("id", claim.id)
          .eq("status", "approved")
          .is("entry_note", null)
          .select(VISIT_CLAIM_COLUMNS)
          .maybeSingle();
        if (noteError) throw noteError;
        if (!saved) continue;
        out.taken.add(claim.id);
        out.finished.push(mapVisitClaimRow(saved as ClaimRowIn));
        if (request.status === "pending_review") out.openDays.add(disputeId);
      } catch (cause) {
        giveUp(claim, cause);
      }
    }
  }
  return out;
}

/**
 * The Super Admin approves or rejects the visits he ticked — any number, across requests, his reply optional and
 * the same on each. A visit already decided, or on a request no longer open, is left as it is and named. An approved
 * visit is written as approved FIRST (so two presses cannot both decide it) and then entered; if it cannot be
 * entered it goes back to waiting and the reason is returned. Every request whose last visit this decided closes
 * itself.
 *
 * 🔴 WHAT A PRESS DECIDED BEFORE IT FAILED IS STILL RECORDED, AND STILL CLOSES ITS DAY. An error on one visit used to
 * leave the visits before it approved and entered with no audit record and their day open for good. The press's own
 * error is still the answer he reads.
 */
export async function decideVisitClaims(
  access: AccessContext,
  input: { claimIds: unknown; decision: "approve" | "reject"; note?: unknown },
  overrides: Partial<VisitClaimDecisionPorts> = {},
): Promise<VisitClaimsDecision> {
  assertDisputeDecisionActor(access);
  const ids = Array.isArray(input.claimIds) ? [...new Set(input.claimIds.map((id) => String(id ?? "").trim()).filter(Boolean))] : [];
  if (ids.length === 0) throw validationError("Tick at least one visit.");
  if (ids.length > 200) throw validationError("Decide at most 200 visits at once.");
  const note = typeof input.note === "string" ? input.note.replace(/\r\n/g, "\n").trim() : "";
  if (note.length > UNLOGGED_COMMENT_MAX_CHARS) throw validationError(`Keep the reply under ${UNLOGGED_COMMENT_MAX_CHARS} characters.`);
  const adminHrId = normalizeHrId(access.hrId) ?? normalizeHrId(access.loginId) ?? "system";
  const supabase = getSupabaseAdmin();
  const ports: VisitClaimDecisionPorts = { ...realPorts(access), ...overrides };
  const approving = input.decision === "approve";

  const outcome: VisitClaimsDecision = { alreadyDecided: [], closed: [], decided: [], failed: [] };
  /** Approved by an earlier press that was cut off, and finished by this one. */
  const finished: VisitClaim[] = [];
  const daysToClose = new Set<string>();
  let firstRequest: string | null = null;

  const decide = async (): Promise<void> => {
    const cutOff = await finishCutOffApprovals(ports, new Set(ids), new Date());
    finished.push(...cutOff.finished);
    for (const disputeId of cutOff.openDays) daysToClose.add(disputeId);
    // The ones he ticked again are answered in this press's own words; the rest are in the audit record alone.
    const again = new Set(approving ? ids.filter((id) => cutOff.taken.has(id)) : []);
    outcome.decided.push(...cutOff.finished.filter((claim) => again.has(claim.id)));
    outcome.failed.push(...cutOff.failed.filter((entry) => again.has(entry.claimId)));

    const { data: claimRows, error: claimError } = await supabase.from(CLAIMS).select(VISIT_CLAIM_COLUMNS).in("id", ids);
    if (claimError) throw claimError;
    const claims = ((claimRows ?? []) as ClaimRowIn[]).map(mapVisitClaimRow);
    if (claims.length !== ids.length) throw validationError("A ticked visit is no longer there. Reload the list and tick again.");
    firstRequest = claims[0]?.disputeId ?? null;

    const requests = new Map<string, PrivateCalendarDataDispute>();
    for (const disputeId of new Set(claims.map((claim) => claim.disputeId))) {
      const request = await ports.request(disputeId);
      if (request) requests.set(disputeId, request);
    }
    const open = claims.filter((claim) => {
      if (again.has(claim.id)) return false;
      const ok = claim.status === "pending" && requests.get(claim.disputeId)?.status === "pending_review";
      if (!ok) outcome.alreadyDecided.push(claim.customerName);
      return ok;
    });
    if (open.length === 0) {
      if (again.size === 0) throw conflictError("These visits were already decided. Reload the list.");
      return;
    }
    firstRequest = open[0]!.disputeId;

    const now = new Date().toISOString();
    const decidedPatch = (status: "approved" | "rejected") => ({
      decided_at: now,
      decided_by_hr_id: adminHrId,
      decision_note: note || null,
      status,
      updated_at: now,
    });

    if (!approving) {
      const { data, error } = await supabase
        .from(CLAIMS)
        .update(decidedPatch("rejected"))
        .in("id", open.map((claim) => claim.id))
        .eq("status", "pending")
        .select(VISIT_CLAIM_COLUMNS);
      if (error) throw error;
      const rejected = ((data ?? []) as ClaimRowIn[]).map(mapVisitClaimRow);
      outcome.decided.push(...rejected);
      for (const claim of rejected) daysToClose.add(claim.disputeId);
      const written = new Set(rejected.map((claim) => claim.id));
      for (const claim of open) if (!written.has(claim.id)) outcome.alreadyDecided.push(claim.customerName);
      return;
    }

    for (const [disputeId, request] of requests) {
      const mine = open.filter((claim) => claim.disputeId === disputeId);
      if (mine.length === 0) continue;
      let list: Map<string, LiveCustomer>;
      try {
        list = await ports.list(request);
      } catch (error) {
        for (const claim of mine) outcome.failed.push({ claimId: claim.id, error: messageOf(error), name: claim.customerName });
        continue;
      }
      for (const claim of mine) {
        const customer = list.get(claim.customerKey.toLowerCase());
        if (!customer) {
          outcome.failed.push({ claimId: claim.id, error: NOT_ON_THE_LIST, name: claim.customerName });
          continue;
        }
        // Claimed first: a second press, or a reject meanwhile, finds it decided and writes nothing.
        const { data: taken, error: takeError } = await supabase
          .from(CLAIMS)
          .update(decidedPatch("approved"))
          .eq("id", claim.id)
          .eq("status", "pending")
          .select("id")
          .maybeSingle();
        if (takeError) throw takeError;
        if (!taken) {
          outcome.alreadyDecided.push(claim.customerName);
          continue;
        }
        let entryNote: string;
        try {
          entryNote = await ports.enter(request, claim, customer);
        } catch (error) {
          // Back to waiting, but only if nobody moved it since this press took it.
          const { error: undoError } = await supabase
            .from(CLAIMS)
            .update({ decided_at: null, decided_by_hr_id: null, decision_note: null, status: "pending", updated_at: new Date().toISOString() })
            .eq("id", claim.id)
            .eq("status", "approved")
            .eq("decided_at", now);
          if (undoError) {
            logError("Visit claims: an approved visit that could not be entered was not put back to waiting", {
              error: undoError,
              labels: { claimId: claim.id, event: "private_calendar_visit_claims_failed" },
            });
          }
          outcome.failed.push({ claimId: claim.id, error: messageOf(error), name: claim.customerName });
          continue;
        }
        const { data: saved, error: noteError } = await supabase
          .from(CLAIMS)
          .update({ entry_note: entryNote, updated_at: new Date().toISOString() })
          .eq("id", claim.id)
          .select(VISIT_CLAIM_COLUMNS)
          .maybeSingle();
        if (noteError) throw noteError;
        if (saved) outcome.decided.push(mapVisitClaimRow(saved as ClaimRowIn));
        daysToClose.add(disputeId);
      }
    }
  };

  const recordAndClose = async (stopped: { by: unknown } | null): Promise<void> => {
    // A press refused before it decided anything (nothing ticked is there, or all of it was decided) leaves no record.
    if (stopped && outcome.decided.length + finished.length + outcome.failed.length === 0) return;
    const line = (claim: VisitClaim) => ({ customer: claim.customerName, disputeId: claim.disputeId, entryNote: claim.entryNote, id: claim.id });
    await ports.audit({
      actorLoginId: access.loginId ?? adminHrId,
      entityId: outcome.decided[0]?.disputeId ?? finished[0]?.disputeId ?? firstRequest,
      entityType: "private_calendar_visit_claims",
      newValues: {
        alreadyDecided: outcome.alreadyDecided,
        decided: outcome.decided.map(line),
        decision: input.decision,
        failed: outcome.failed,
        finishedAfterACutOff: finished.map(line),
        note: note || null,
        stoppedBy: stopped ? messageOf(stopped.by) : null,
      },
      summary: `${outcome.decided.length} unlogged ${plural(outcome.decided.length, "visit")} ${approving ? "approved" : "not approved"} by Super Admin`,
    });
    if (outcome.failed.length > 0) {
      logError("Visit claims: an approved visit could not be entered", {
        context: { failed: outcome.failed },
        labels: { event: "private_calendar_visit_claims_failed" },
      });
    }

    // The visits decide the day: a request with nothing left waiting closes itself. Only a day this press decided a
    // visit of, or finished one on while it was still open — never one that had already closed.
    const touched = [...daysToClose];
    const all = await loadVisitClaimsByDispute(touched);
    for (const disputeId of touched) {
      const statuses = (all.get(disputeId) ?? []).map((claim) => claim.status);
      const status = requestOutcomeFromClaims(statuses);
      if (!status) continue;
      try {
        await ports.close({ disputeId, statuses, status });
        outcome.closed.push({ disputeId, status });
      } catch (error) {
        // Someone decided the day meanwhile — the visits stand; the day's own decision is theirs.
        logError("Visit claims: the request could not close itself after its last visit was decided", {
          error,
          labels: { disputeId, event: "private_calendar_visit_claims_failed" },
        });
      }
    }
  };

  try {
    await decide();
  } catch (error) {
    await recordAndClose({ by: error }).catch((recordError: unknown) => {
      logError("Visit claims: a press that stopped part-way could not record what it had already decided", {
        error: recordError,
        labels: { event: "private_calendar_visit_claims_failed" },
      });
    });
    throw error;
  }
  await recordAndClose(null);
  return outcome;
}
