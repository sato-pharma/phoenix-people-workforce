import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

import {
  cairoPressTime,
  CLOSED_AUTOMATICALLY_BY,
  countedCopyOf,
  duplicateClosingReason,
  type CountedVisit,
  type LateVisitCandidate,
  LATE_VISIT_BODY_MAX_CHARS,
  LATE_VISIT_DEFAULT_REASON,
  managerApprovalBody,
  parseLateVisitFiling,
  pickedOnTerritoryVisit,
  territoryApprovalBody,
  VISIT_FILED_LINE,
  VISIT_FILED_PILL,
} from "../src/lib/phoenix-crm/late-visit-rules.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { fileLateVisit, settleApprovalThatLostItsRow } from "../src/lib/phoenix-crm/server/late-visits.ts";

/**
 * A held visit that missed its window is filed whole and decided by the Super Admin alone (owner, 24 Nov 2026: "never
 * any visit to be lost from either a rep or from the manager", then "SUPER ADMIN APPROVE IT ONLY SUPER ADMIN").
 */
export async function runPhoenixCrmLateVisitsTests(): Promise<void> {
  await checkWhoMayFile();
  await checkAnApprovalThatLostItsRow();
  checkTheFiling();
  checkThePressTime();
  checkWhoWasOnIt();
  checkTheTerritoryApproval();
  checkTheManagerApproval();
  checkTheWords();
  checkTheDoors();
  checkTheCountedCopy();
  checkTheCopyDoor();
}

const VISIT = "0b6f1b5e-1a2b-4c3d-8e9f-001122334455";
const CUSTOMER = "1c7a2b6f-2b3c-4d4e-9fa0-112233445566";

function filing(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: VISIT,
    kind: "territory",
    seatId: "SEAT-1",
    customerId: CUSTOMER,
    customerName: "عيادة النور",
    pressedDay: "2026-11-16",
    pressedAtDevice: "2026-11-16T11:40:00.000Z",
    body: { id: VISIT, comment: "Saw the doctor", products: ["Alpha"] },
    ...overrides,
  };
}

// ── Who may file, and what an approval leaves behind — against the in-memory database ────────────────────────────

const ROOT: OrgSeat = { seatId: "SEAT-ROOT-CEO", parentSeatId: null, tier: "CEO", path: ["SEAT-ROOT-CEO"], occupantHrId: "ZZ-1", lineCode: null, lineName: null, areaName: null, regionName: null, seatLabel: "CEO" };
const DISTRICT: OrgSeat = { ...ROOT, seatId: "SEAT-T-DM-1", parentSeatId: ROOT.seatId, tier: "DM", path: [ROOT.seatId, "SEAT-T-DM-1"], occupantHrId: "ZZ-20", lineCode: "anti_infective", lineName: "Anti Infective", seatLabel: "Test DM" };
const MINE: OrgSeat = { ...DISTRICT, seatId: "SEAT-T-REP-1", parentSeatId: DISTRICT.seatId, tier: "REP", path: [ROOT.seatId, DISTRICT.seatId, "SEAT-T-REP-1"], occupantHrId: "ZZ-31", areaName: "Test Area 1", seatLabel: "Test rep 1" };
const THEIRS: OrgSeat = { ...MINE, seatId: "SEAT-T-REP-2", path: [ROOT.seatId, DISTRICT.seatId, "SEAT-T-REP-2"], occupantHrId: "ZZ-32", seatLabel: "Test rep 2" };
const ELSEWHERE: OrgSeat = { ...MINE, seatId: "SEAT-T-REP-9", parentSeatId: ROOT.seatId, path: [ROOT.seatId, "SEAT-T-REP-9"], occupantHrId: "ZZ-39", seatLabel: "Test rep 9" };
const THEIR_CUSTOMER = "2d8b3c70-3c4d-4e5f-8ab1-223344556677";

function fieldViewer(patch: Partial<PhoenixCrmViewer>): PhoenixCrmViewer {
  return {
    hrId: "ZZ-31",
    isSuperAdmin: false,
    isTestPersona: false,
    canCreate: true,
    org: buildOrgIndex([ROOT, DISTRICT, MINE, THEIRS, ELSEWHERE]),
    config: { settings: { visitResendEnabled: true } },
    ownTerritories: [],
    scopeTerritories: [],
    waitingTerritories: [],
    ...patch,
  } as unknown as PhoenixCrmViewer;
}

/** 🔴 The seat and the customer come from the phone: only a visit the sender could have logged is filed. */
async function checkWhoMayFile(): Promise<void> {
  const world: StandIn = {
    tables: {
      phoenix_crm_customers: [
        { id: CUSTOMER, is_test: false, seat_id: MINE.seatId },
        { id: THEIR_CUSTOMER, is_test: false, seat_id: THEIRS.seatId },
      ],
      phoenix_crm_late_visits: [],
    },
  };
  const filed = () => world.tables.phoenix_crm_late_visits!.map((row) => `${row.sender_hr_id}:${row.seat_id}:${row.customer_id}`);
  const second = "0b6f1b5e-1a2b-4c3d-8e9f-001122334466";
  const rep = fieldViewer({ ownTerritories: [MINE] });
  await withPostgrestStandIn(world, async () => {
    assert.deepEqual(await fileLateVisit(rep, filing({ seatId: MINE.seatId })), { filed: true }, "a rep files a visit to his own customer on his own territory");
    assert.deepEqual(filed(), [`ZZ-31:${MINE.seatId}:${CUSTOMER}`]);

    // Another rep's seat and that rep's customer, sent by a rep who holds neither.
    await assert.rejects(
      () => fileLateVisit(rep, filing({ body: { id: second }, customerId: THEIR_CUSTOMER, id: second, seatId: THEIRS.seatId })),
      /Only the territory's rep or one of its managers enters its visits\./,
      "🔴 a filing that names another rep's territory is refused",
    );
    // His own seat, somebody else's customer.
    await assert.rejects(() => fileLateVisit(rep, filing({ body: { id: second }, customerId: THEIR_CUSTOMER, id: second, seatId: MINE.seatId })), /Not filed\./, "🔴 a customer of another territory is refused");
    assert.equal(filed().length, 1, "🔴 and neither refusal wrote a row for the Super Admin to approve");

    // The territory's own manager was there: his filing on it stands. A manager of nothing here is refused.
    const manager = fieldViewer({ hrId: "ZZ-20", scopeTerritories: [MINE, THEIRS] });
    assert.deepEqual(await fileLateVisit(manager, filing({ body: { id: second }, customerId: THEIR_CUSTOMER, id: second, seatId: THEIRS.seatId })), { filed: true });
    await assert.rejects(() => fileLateVisit(manager, filing({ seatId: ELSEWHERE.seatId })), /Only the territory's rep or one of its managers/);
    assert.deepEqual(filed(), [`ZZ-31:${MINE.seatId}:${CUSTOMER}`, `ZZ-20:${THEIRS.seatId}:${THEIR_CUSTOMER}`]);
  });
}

/** 🔴 A request whose visit was entered never stays rejected: the approval that lost its row to a reject is written as approved. */
async function checkAnApprovalThatLostItsRow(): Promise<void> {
  const row = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ approved_visit_id: null, decided_at: "2026-11-17T08:00:00.000Z", decided_by_hr_id: "ZZ-1", decision_reason: null, id, status, ...extra });
  const world: StandIn = {
    tables: {
      phoenix_crm_late_visits: [row("rejected-meanwhile", "rejected", { decision_reason: "A copy" }), row("approved-already", "approved", { approved_visit_id: "v-1" }), row("still-waiting", "pending", { decided_at: null, decided_by_hr_id: null })],
    },
  };
  await withPostgrestStandIn(world, async () => {
    const at = "2026-11-17T08:00:01.000Z";
    const changed: boolean[] = [];
    for (const id of ["rejected-meanwhile", "approved-already", "still-waiting"]) changed.push(await settleApprovalThatLostItsRow({ approvedVisitId: "v-9", at, deciderHrId: "ZZ-2", id }));
    assert.deepEqual(changed, [true, false, false]);
    const [rejected, approved, waiting] = world.tables.phoenix_crm_late_visits!;
    assert.deepEqual(
      { by: rejected!.decided_by_hr_id, reason: rejected!.decision_reason, status: rejected!.status, visit: rejected!.approved_visit_id },
      { by: "ZZ-2", reason: null, status: "approved", visit: "v-9" },
      "🔴 the rejected row whose visit was entered reads approved, by the one who approved it",
    );
    assert.deepEqual({ status: approved!.status, visit: approved!.approved_visit_id }, { status: "approved", visit: "v-1" }, "a row another Approve already moved is left exactly as it is");
    assert.equal(waiting!.status, "pending", "and a waiting row is never touched here");
  });
}

function checkTheFiling(): void {
  const parsed = parseLateVisitFiling(filing());
  assert.ok(parsed.ok);
  if (parsed.ok) {
    assert.equal(parsed.value.id, VISIT);
    assert.deepEqual(parsed.value.body.products, ["Alpha"], "the whole body is kept");
  }
  // 🔴 The id must be the body's own, so a filing can never carry a visit under an id it does not hold.
  assert.equal(parseLateVisitFiling(filing({ body: { id: CUSTOMER, comment: "x" } })).ok, false, "🔴 an id that is not the body's own is refused");
  const manager = parseLateVisitFiling(filing({ kind: "manager_single", body: { clientRef: VISIT, customerId: CUSTOMER } }));
  assert.ok(manager.ok, "a manager's single visit is held under its client ref");
  assert.equal(parseLateVisitFiling(filing({ kind: "manager_single" })).ok, false, "a manager's visit without its client ref is refused");
  assert.equal(parseLateVisitFiling(filing({ kind: "something" })).ok, false, "an unknown kind is refused");
  assert.equal(parseLateVisitFiling(filing({ pressedDay: "16/11/2026" })).ok, false);
  assert.equal(parseLateVisitFiling(filing({ seatId: "" })).ok, false);
  const huge = parseLateVisitFiling(filing({ body: { id: VISIT, comment: "x".repeat(LATE_VISIT_BODY_MAX_CHARS) } }));
  assert.equal(huge.ok, false, "a body nobody's phone could make is refused");
  const noClock = parseLateVisitFiling(filing({ pressedAtDevice: "not a time" }));
  assert.ok(noClock.ok && noClock.value.pressedAtDevice === null, "a phone with no usable clock still files its visit");
  // The person is never read from the filing.
  const parsedKeys = parsed.ok ? Object.keys(parsed.value) : [];
  assert.ok(!parsedKeys.some((key) => /hr_?id|person|sender/i.test(key)), "🔴 the filing names no person: the session does");
}

function checkThePressTime(): void {
  // 13:40 Cairo on 16 Nov is 11:40 UTC (Cairo is UTC+2 in November).
  assert.equal(cairoPressTime("2026-11-16T11:40:00.000Z", "2026-11-16"), "13:40");
  // 01:30 Cairo on 17 Nov still belongs to the 16th's visit day (it closes at 02:00).
  assert.equal(cairoPressTime("2026-11-16T23:30:00.000Z", "2026-11-16"), "01:30");
  // 🔴 A clock that puts the press on another visit day is not believed: no time is better than a made-up one.
  assert.equal(cairoPressTime("2026-11-18T11:40:00.000Z", "2026-11-16"), null);
  assert.equal(cairoPressTime(null, "2026-11-16"), null);
}

function checkWhoWasOnIt(): void {
  // A rep's own double visit: her district manager was on it.
  assert.deepEqual(pickedOnTerritoryVisit({ managerHrId: "dm-1", companions: [{ hrId: "DM-1" }] }, "REP-1", "rep-1"), ["DM-1"]);
  // 🔴 A manager who logged a visit on his rep's territory was there himself.
  assert.deepEqual(pickedOnTerritoryVisit({ managerHrId: "DM-1", companions: [] }, "DM-1", "REP-1"), ["DM-1"]);
  // A chain: nearest first, each once, never the rep.
  assert.deepEqual(
    pickedOnTerritoryVisit({ managerHrId: "DM-1", seniorHrId: "NSM-1", companions: [{ hrId: "DM-1" }, { hrId: "NSM-1" }, { hrId: "REP-1" }] }, "REP-1", "REP-1"),
    ["DM-1", "NSM-1"],
  );
  assert.deepEqual(pickedOnTerritoryVisit({ companions: [] }, "REP-1", "REP-1"), [], "her own single visit");
}

function checkTheTerritoryApproval(): void {
  const base = { id: VISIT, seatId: "SEAT-1", customerId: CUSTOMER, pressedDay: "2026-11-16", pressedAtDevice: "2026-11-16T11:40:00.000Z", senderHrId: "REP-1", repHrId: "REP-1" };
  const single = territoryApprovalBody({ ...base, body: { visitType: "planned", products: ["Alpha"], comment: "Saw the doctor", companions: [] } });
  assert.equal(single.record, "visit");
  assert.equal(single.id, VISIT, "🔴 the SAME id, so approving twice is the same visit, never a second");
  assert.equal(single.visitDate, "2026-11-16", "🔴 entered on the day it was PRESSED, not the day it arrived");
  assert.equal(single.visitTime, "13:40");
  assert.equal(single.planned, true);
  assert.equal(single.kind, "single");
  assert.deepEqual(single.products, ["Alpha"]);
  assert.equal(single.comment, "Saw the doctor");

  const double = territoryApprovalBody({ ...base, body: { visitType: "planned", managerHrId: "DM-1", companions: [{ hrId: "DM-1" }] } });
  assert.equal(double.kind, "double");
  assert.deepEqual(double.picked, ["DM-1"]);
  const chain = territoryApprovalBody({ ...base, body: { companions: [{ hrId: "DM-1" }, { hrId: "NSM-1" }] } });
  assert.equal(chain.kind, "chain");

  const offPlan = territoryApprovalBody({ ...base, body: { visitType: "out_of_plan", unplannedReason: "The doctor asked for a sample today" } });
  assert.equal(offPlan.planned, false, "an off-plan press stays off plan, and raises its approval as a rep's own does");
  assert.equal(offPlan.reason, "The doctor asked for a sample today", "in the rep's own words");
  const noReason = territoryApprovalBody({ ...base, body: { visitType: "out_of_plan", unplannedReason: "" } });
  assert.equal(noReason.reason, LATE_VISIT_DEFAULT_REASON, "the door needs a reason, and an off-plan press may carry none");
  assert.equal(territoryApprovalBody({ ...base, body: { visitType: "out_of_list" } }).planned, false);
}

function checkTheManagerApproval(): void {
  const approved = managerApprovalBody({
    id: VISIT,
    managerKey: "SEAT-DM",
    pressedDay: "2026-11-16",
    pressedAtDevice: "2026-11-16T11:40:00.000Z",
    body: { clientRef: VISIT, customerId: CUSTOMER, managerCustomerId: null, products: ["Alpha"], comment: "Visited", address: "Tanta", companionHrIds: ["NSM-1", 7, "", "PM-2"] },
  });
  assert.equal(approved.record, "manager-visit");
  assert.equal(approved.manager, "SEAT-DM");
  assert.equal(approved.id, VISIT);
  assert.equal(approved.customerId, CUSTOMER);
  assert.equal(approved.managerCustomerId, null);
  assert.equal(approved.visitDate, "2026-11-16");
  assert.equal(approved.visitTime, "13:40");
  assert.equal(approved.address, "Tanta");
  // 🔴 Who went with him travels with the approval (24 Nov 2026), so an approved visit never credits him alone.
  assert.deepEqual(approved.companionHrIds, ["NSM-1", "PM-2"], "🔴 the people his phone ticked reach the door");
  const alone = managerApprovalBody({ id: VISIT, managerKey: "SEAT-DM", pressedDay: "2026-11-16", pressedAtDevice: null, body: { customerId: CUSTOMER } });
  assert.deepEqual(alone.companionHrIds, [], "a visit with nobody ticked carries nobody");

  // 🔴 The manager missed-record door keeps them: checked against his own offers, refused when one is unknown, and
  // saved with the visit as one save, the visit taken back when the list fails.
  const door = stripComments(readFileSync("src/lib/phoenix-crm/server/manager-missed-records.ts", "utf8"));
  const enter = door.slice(door.indexOf("export async function enterManagerMissedVisit"), door.indexOf("export async function enterManagerMissedActivity"));
  assert.ok(enter.includes("missedCompanionsOf(body.companionHrIds, body.companionHrIds == null ? [] : await loadCompanionOffers(viewer, writer))"), "🔴 each person is checked against his own offers");
  assert.ok(enter.indexOf("missedCompanionsOf(") < enter.indexOf('.from("phoenix_crm_manager_visits")'), "and before the visit is written");
  assert.ok(enter.includes(".insert(companions.map((companion, position) => ({ manager_visit_id: visitId, hr_id: companion.hrId, side: companion.side, position })))"), "🔴 who went with him is saved");
  assert.ok(enter.includes("await getSupabaseAdmin().from(\"phoenix_crm_manager_visits\").delete().eq(\"id\", visitId);"), "🔴 a failed list takes the visit back");
  const check = door.slice(door.indexOf("function missedCompanionsOf"), door.indexOf("export async function enterManagerMissedVisit"));
  assert.ok(check.includes("if (!offer) throw validationError("), "🔴 an unknown person refuses the entry, never dropped");
}

function checkTheWords(): void {
  // Golden Rule #1: the held row says what happened to HIS work, never a check, a distance or a clock.
  for (const words of [VISIT_FILED_PILL, VISIT_FILED_LINE]) {
    assert.doesNotMatch(words, /check|late|gps|location|distance|flag|suspicious|minute|hour/i, `"${words}" names no check`);
  }
}

function checkTheDoors(): void {
  const service = stripComments(readFileSync("src/lib/phoenix-crm/server/late-visits.ts", "utf8"));
  // 🔴 Only the Super Admin decides: the list and the decision both ask the missed-record gate before anything else.
  const gate = service.indexOf("function assertSuperAdmin");
  assert.ok(gate > 0 && /canEnterMissedRecords\(viewer\)/.test(service.slice(gate, gate + 300)), "🔴 the gate is the Super Admin's own");
  for (const fn of ["loadLateVisits", "decideLateVisit"]) {
    const start = service.indexOf(`export async function ${fn}`);
    assert.ok(start > 0, fn);
    // The body opens at the first "{" that ends a line; a return type such as Promise<{ status }> holds an earlier one.
    const opening = service.slice(start, service.indexOf("{\n", start) + 60);
    assert.match(opening, /assertSuperAdmin\(viewer\)/, `🔴 ${fn} asks for the Super Admin first`);
  }
  // 🔴 The person filing comes from the session, never the body.
  const file = service.slice(service.indexOf("export async function fileLateVisit"), service.indexOf("// ── The Super Admin's list"));
  assert.match(file, /sender_hr_id: sender/);
  assert.match(file, /const sender = personKey\(viewer\.hrId\)/);
  assert.match(file, /\.eq\("sender_hr_id", sender\)/, "🔴 a filing answers as filed only when the row is this person's");
  // 🔴 Approval goes through the missed-record doors, never a write of its own to the visits.
  assert.doesNotMatch(service, /from\("phoenix_crm_visits"\)|from\("phoenix_crm_manager_visits"\)/);
  assert.match(service, /await enterMissedVisit\(/);
  assert.match(service, /await enterManagerMissedVisit\(/);
  // A decision lands once: only a pending row moves.
  assert.match(service, /\.update\(\{ status,[^}]*\}\)\s*\.eq\("id", id\)\s*\.eq\("status", "pending"\)/);
  // The visit is entered BEFORE the row moves (a decision lost to a restart is redone safely), and an approval that
  // then finds its row taken settles it rather than leaving a rejected request with an entered visit.
  const deciding = service.slice(service.indexOf("export async function decideLateVisit"), service.indexOf("export async function settleApprovalThatLostItsRow"));
  assert.ok(deciding.indexOf("await enterMissedVisit(") < deciding.indexOf('.eq("status", "pending")'), "the visit is entered first");
  assert.match(deciding, /if \(decision === "approve"\) \{\s*await settleApprovalThatLostItsRow\(/, "only an approval settles a row it lost");

  const filing = stripComments(readFileSync("app/api/phoenix-crm/late-visits/route.ts", "utf8"));
  assert.match(filing, /assertPermission\(access, "phoenix_crm", "create"\)/, "filing is the gate logging a visit takes");
  assert.doesNotMatch(filing, /decideLateVisit|loadLateVisits/, "🔴 the filing door decides nothing and lists nothing");
  const decide = stripComments(readFileSync("app/api/phoenix-crm/late-visits/decide/route.ts", "utf8"));
  assert.match(decide, /assertPermission\(access, "phoenix_crm", "update"\)/, "deciding needs update, then the service narrows it to him");

  // 🔴 The screen is the Super Admin's: the page asks his own gate before it loads anything.
  const page = stripComments(readFileSync("app/(admin)/admin/field-crm/late-visits/page.tsx", "utf8"));
  const gateAt = page.indexOf("canEnterMissedRecords(viewer)");
  assert.ok(gateAt > 0 && gateAt < page.indexOf("loadLateVisits("), "🔴 the page asks for the Super Admin before it loads the list");
  const board = readFileSync("src/components/phoenix-crm/late-visits-board.tsx", "utf8");
  assert.match(board, /crmPost(?:<[^>]*>)?\(\s*"\/api\/phoenix-crm\/late-visits\/decide"/, "the board decides through the decide door");
}

/**
 * 🔴 A copy of a visit already counted is closed by Phoenix, shown with its reason, and never counted (owner, 27 Nov
 * 2026, on three "No location" visits whose reps logged the same doctor again with location minutes later).
 */
function checkTheCountedCopy(): void {
  const candidate: LateVisitCandidate = {
    kind: "territory",
    seatId: "SEAT-1",
    senderHrId: "b-140",
    customerId: CUSTOMER,
    managerCustomerId: null,
    pressedDay: "2026-11-25",
  };
  const counted = (overrides: Partial<CountedVisit> = {}): CountedVisit => ({
    kind: "territory",
    seatId: "SEAT-1",
    managerHrId: null,
    customerId: CUSTOMER,
    managerCustomerId: null,
    visitDate: "2026-11-25",
    loggedAt: "2026-11-25T14:32:00.000Z",
    withLocation: true,
    ...overrides,
  });
  assert.ok(countedCopyOf(candidate, [counted()]), "🔴 the same seat, customer and day is the counted copy");
  assert.equal(countedCopyOf(candidate, [counted({ visitDate: "2026-11-26" })]), null, "another day is not a copy");
  assert.equal(countedCopyOf(candidate, [counted({ seatId: "SEAT-2" })]), null, "another territory is not a copy");
  assert.equal(countedCopyOf(candidate, [counted({ customerId: VISIT })]), null, "another customer is not a copy");
  assert.equal(countedCopyOf(candidate, [counted({ kind: "manager_single" })]), null, "a manager's own visit never closes a rep's filing");
  assert.equal(countedCopyOf(candidate, []), null, "nothing counted, nothing closed");
  const earliest = countedCopyOf(candidate, [counted({ loggedAt: "2026-11-25T15:00:00.000Z" }), counted({ loggedAt: "2026-11-25T14:32:00.000Z" })]);
  assert.equal(earliest?.loggedAt, "2026-11-25T14:32:00.000Z", "the earliest counted visit is the one named");

  const own: LateVisitCandidate = { ...candidate, kind: "manager_single", senderHrId: "B-118", customerId: VISIT, managerCustomerId: CUSTOMER };
  const managerVisit = (overrides: Partial<CountedVisit> = {}) => counted({ kind: "manager_single", seatId: null, managerHrId: "b-118", customerId: null, managerCustomerId: CUSTOMER, ...overrides });
  assert.ok(countedCopyOf(own, [managerVisit()]), "a manager's own list customer matches on his own customer id, his id in either case");
  assert.equal(countedCopyOf(own, [managerVisit({ managerHrId: "B-119" })]), null, "🔴 another manager's visit never closes his filing");

  const reason = duplicateClosingReason({ withLocation: true }, "25 Nov, 16:32");
  assert.match(reason, /logged again at 25 Nov, 16:32 with its location/);
  assert.match(reason, /is not counted/, "🔴 the reason says the copy is not counted");
  assert.match(duplicateClosingReason({ withLocation: false }, null), /logged again the same day, and that one is counted/);
  assert.equal(CLOSED_AUTOMATICALLY_BY, "Phoenix, automatically");
}

function checkTheCopyDoor(): void {
  const service = stripComments(readFileSync("src/lib/phoenix-crm/server/late-visit-duplicates.ts", "utf8"));
  // 🔴 It reads the visits and never writes one: the only write is the filed copy, and only while it still waits.
  assert.doesNotMatch(service, /\.(insert|upsert|delete)\(/, "🔴 nothing is inserted or deleted");
  assert.equal((service.match(/\.update\(/g) ?? []).length, 1, "one write, the filed copy");
  assert.match(service, /\.from\(TABLE\)\s*\.update\(\{\s*status: "rejected"/, "🔴 the copy is closed as rejected, never approved");
  assert.match(service, /\.eq\("id", candidate\.id\)\s*\.eq\("status", "pending"\)/, "🔴 only a row still waiting moves");
  assert.match(service, /decision_reason: duplicateClosingReason\(/, "the reason is written on the row");
  assert.match(service, /\.eq\("is_test", false\)/);
  // 🔴 It fails open to his decision: a read that does not answer leaves every row waiting.
  assert.match(service, /catch \(error\) \{[\s\S]*logError\([\s\S]*return 0;/);

  const board = stripComments(readFileSync("src/lib/phoenix-crm/server/late-visits.ts", "utf8"));
  for (const fn of ["countLateVisitsWaiting", "loadLateVisits"]) {
    const start = board.indexOf(`export async function ${fn}`);
    assert.ok(start > 0, fn);
    assert.match(board.slice(start, start + 400), /await closeDuplicateLateVisits\(\)/, `🔴 ${fn} closes the copies before it reads the waiting rows`);
  }
  assert.match(board, /decisionReason: reason/);
  const screen = readFileSync("src/components/phoenix-crm/late-visits-board.tsx", "utf8");
  assert.match(screen, /item\.decisionReason \?/, "🔴 the Decided tab shows why");
}
