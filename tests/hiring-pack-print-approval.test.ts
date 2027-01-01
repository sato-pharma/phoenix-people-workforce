import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { employeePapersStanding } from "../src/lib/hiring-documents/readiness-signal.ts";
import type { HiringDocumentDefinition } from "../src/lib/hiring-documents/types.ts";
import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { missingRequiredPapers, printLockOf, printsOnlyCompletePeople, withPrintingBlocked } from "../src/lib/hiring-pack/print-approval.ts";
import {
  askToPrint,
  assertMayTypePaperByHand,
  assertPrintOpen,
  assertPrintOpenForAll,
  countWaitingPrintRequests,
  decidePrintRequest,
  listWaitingPrintRequests,
  printLockFor,
} from "../src/lib/hiring-pack/print-approval-store.ts";
import { needsYouAdapters } from "../src/lib/needs-you/sources.ts";
import { operatorWatchBlocksTelegramFallback } from "../src/lib/notifications/operator-watch-channel-guard.ts";
import { resolveNotificationPolicy } from "../src/lib/notifications/policy.ts";
import { clearTelegramGovernanceCache, defaultTelegramPolicyFor } from "../src/lib/notifications/telegram-governance.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * PRINTING WAITS FOR THE REQUIRED HIRING PAPERS (owner, 2027-01-01): the Talent Acquisition seat prints HR Forms for a
 * person whose required hiring documents are all in, and for anybody else only after the Super Admin approves.
 */

const ASKER = "HR-9001";
const ADMIN = "SA-0001";
const DONE = "MR-9001";
const SHORT = "MR-9002";
const WOMAN = "MR-9003";
const ID_SLOT = "11111111-1111-4111-8111-111111111111";
const MILITARY = "22222222-2222-4222-8222-222222222222";
const CONTRACT = "33333333-3333-4333-8333-333333333333";
const CLEARANCE = "66666666-6666-4666-8666-666666666666";

const as = (role: string, hrId: string) => ({ hrId: hrId.toLowerCase(), loginId: hrId, role, scope: "all" }) as unknown as AccessContext;
const she = as("HR Resourcing", ASKER);
const he = as("Super Admin", ADMIN);

const slot = (id: string, name: string, group: string, upload: string | null): Row => ({
  display_order: 1, document_group: group, id, is_active: true, is_exit_document: false, joining_form_upload: upload, name,
});
const ticked = (hrId: string, documentId: string): Row => ({ document_id: documentId, employee_hr_id: hrId, status: "submitted" });
const filed = (hrId: string, documentId: string): Row => ({ document_id: documentId, employee_hr_id: hrId });

function world(): StandIn {
  return {
    tables: {
      hiring_document_definitions: [
        slot(ID_SLOT, "National ID copy", "required", "national_id"),
        slot(MILITARY, "Military status", "required", "military_status"),
        slot(CONTRACT, "Signed employment contract", "onboarding", null),
      ],
      hiring_document_statuses: [ticked(DONE, ID_SLOT), ticked(DONE, MILITARY), ticked(SHORT, ID_SLOT), ticked(SHORT, MILITARY), ticked(WOMAN, ID_SLOT)],
      // SHORT's military paper was ticked and never uploaded.
      hiring_document_files: [filed(DONE, ID_SLOT), filed(DONE, MILITARY), filed(SHORT, ID_SLOT), filed(WOMAN, ID_SLOT)],
      hiring_document_employee_notes: [],
      hr_form_print_requests: [],
      employees: [
        { full_name: "Test Complete", gender: "male", hr_id: DONE, nickname: null },
        { full_name: "Test Short", gender: "male", hr_id: SHORT, nickname: null },
        { full_name: "Test Woman", gender: "female", hr_id: WOMAN, nickname: null },
        { full_name: "Test Asker", gender: "female", hr_id: ASKER, nickname: null },
        { full_name: "Test Administrator", gender: "male", hr_id: ADMIN, nickname: null },
      ],
      app_auth_users: [
        { hr_id: ADMIN, is_active: true, is_test_persona: false, login_id: "admin", role: "Super Admin" },
        { hr_id: ASKER, is_active: true, is_test_persona: false, login_id: "asker", role: "HR Resourcing" },
      ],
      audit_logs: [],
      notification_deliveries: [],
      notification_events: [],
      notifications: [],
    },
  } as StandIn;
}

const down = { body: { code: "42501", message: "permission denied for table" }, status: 403 };

function theRules() {
  for (const role of ["Super Admin", "HR Administration", "HR Operations", "CEO"]) assert.equal(printsOnlyCompletePeople(role), false, `${role} prints as before`);
  const slots = [{ id: "a", name: "A", uploadKey: null }, { id: "m", name: "M", uploadKey: "military_status" }];
  assert.deepEqual(missingRequiredPapers(slots, new Map([["a", { files: 0, submitted: true }]]), { firstJob: false, gender: "Female" }), ["A"], "a tick with no file is not an upload");
  assert.deepEqual(missingRequiredPapers(slots, new Map([["a", { files: 1, submitted: false }]]), { firstJob: true, gender: null }), ["A", "M"], "a file nobody accepted is not complete, and an unknown gender is asked");
  const asked = (status: "approved" | "pending" | "rejected") => printLockOf(["A"], { askedAt: "2027-01-01T00:00:00Z", status }).locked;
  assert.deepEqual([asked("approved"), asked("pending"), asked("rejected"), printLockOf([], null).locked], [false, true, true, false]);
  const clearance = [{ id: "c", isExitDocument: false, uploadKey: "previous_employer_clearance" }] as unknown as HiringDocumentDefinition[];
  const total = (firstJob: boolean) => employeePapersStanding(clearance, { documents: {}, employmentStatus: "active", firstJob }).total;
  assert.deepEqual([total(false), total(true)], [1, 0], "Hiring Documents stops counting it too");
  const page = withPrintingBlocked("<html><head><style>p{}</style></head><body><p>x</p></body></html>");
  assert.match(page, /@media print\{html body>\*\{display:none!important\}[^<]*<\/style><\/head>/, "the paper shows and prints blank");
}

async function theLock() {
  clearTelegramGovernanceCache();
  const standIn = world();
  await withPostgrestStandIn(standIn, async () => {
    assert.deepEqual(await printLockFor(she, DONE), { locked: false });
    assert.deepEqual(await printLockFor(she, WOMAN), { locked: false }, "military service is not asked of a woman");
    assert.deepEqual(await printLockFor(she, SHORT), { locked: true, missing: ["Military status"], request: null }, "the contract she is about to print is never one of them");
    assert.deepEqual(await printLockFor(as("HR Administration", "OF-9001"), SHORT), { locked: false }, "no other seat is held");
    await assertPrintOpen(she, DONE);
    await assert.rejects(() => assertPrintOpen(she, SHORT), /HR Manager's approval.*Military status/);
    await assertPrintOpenForAll(she, [DONE, WOMAN]);
    await assert.rejects(() => assertPrintOpenForAll(she, [DONE, SHORT]), /1 of the chosen people has/);
    await assert.rejects(() => printLockFor(she, "MR-0000"), /does not exist/);
    assert.throws(() => assertMayTypePaperByHand(she), /typed in by hand/);
    assertMayTypePaperByHand(he);

    // She asks: one request, however often she presses, and it opens nothing by itself.
    const requests = () => standIn.tables.hr_form_print_requests!;
    const asked = await askToPrint(she, SHORT, "contract");
    assert.equal(asked.locked && asked.request?.status, "pending");
    // The stand-in fills no column default.
    Object.assign(requests()[0]!, { created_at: "2027-01-01T20:00:00.000Z", id: "44444444-4444-4444-8444-444444444444", status: "pending" });
    await askToPrint(she, SHORT, "contract");
    assert.equal(requests().length, 1, "asking twice is one request");
    assert.equal(requests()[0]!.requested_by_hr_id, ASKER, "stored in the stored spelling, never the comparison key");
    await assert.rejects(() => assertPrintOpen(she, SHORT), /waiting for the HR Manager/);
    assert.equal(await countWaitingPrintRequests(), 1);
    const [waiting] = await listWaitingPrintRequests();
    assert.deepEqual([waiting?.employee, waiting?.askedBy, waiting?.missing], ["Test Short", "Test Asker", ["Military status"]]);

    // Only he answers, and only once.
    const id = String(requests()[0]!.id);
    for (const access of [she, as("CEO", "AA"), as("HR Operations", "HR-9002")]) {
      await assert.rejects(() => decidePrintRequest(access, id, "approved"), /Only the HR Manager/);
    }
    await decidePrintRequest(he, id, "approved");
    assert.equal(requests()[0]!.decided_by_hr_id, ADMIN);
    await assertPrintOpen(she, SHORT);
    await assert.rejects(() => decidePrintRequest(he, id, "rejected"), /already answered/);
    assert.deepEqual(await printLockFor(as("HR Resourcing", "HR-9003"), SHORT), { locked: true, missing: ["Military status"], request: null }, "an approval is the asker's own");
  });

  // The last employer's clearance is asked, until HR says it is a first job (owner, 2027-01-01).
  const cleared = world();
  cleared.tables.hiring_document_definitions!.push(slot(CLEARANCE, "Clearance from the last employer", "required", "previous_employer_clearance"));
  await withPostgrestStandIn(cleared, async () => {
    assert.deepEqual(await printLockFor(she, DONE), { locked: true, missing: ["Clearance from the last employer"], request: null });
    cleared.tables.hiring_document_employee_notes!.push({ employee_hr_id: WOMAN, first_job: false }, { employee_hr_id: DONE, first_job: true });
    assert.deepEqual(await printLockFor(she, DONE), { locked: false }, "nobody can clear a first job");
    assert.equal((await printLockFor(she, WOMAN)).locked, true, "a note alone is not a first job");
  });

  // 🔴 A read that failed never opens a print.
  for (const table of ["hiring_document_employee_notes", "hiring_document_definitions", "hiring_document_statuses", "hiring_document_files", "hr_form_print_requests"]) {
    await withPostgrestStandIn({ ...world(), failReads: { [table]: down } } as StandIn, async () => {
      await assert.rejects(() => assertPrintOpen(she, DONE), `${table} unread: refused`);
    });
  }
  const bare = world();
  bare.tables.hiring_document_definitions = [];
  await withPostgrestStandIn(bare, async () => {
    await assert.rejects(() => assertPrintOpen(she, DONE), /could not be read/, "no required list is not everybody complete");
  });
}

function theDoors() {
  const code = (path: string) => stripComments(readFileSync(path, "utf8"));
  const print = code("app/api/hiring-pack/[hrId]/print/route.ts");
  const gate = print.indexOf("if (!fieldListOnly && (!isPreview || asFile)) await assertPrintOpen(access, hrId)");
  assert.ok(gate > 0 && gate < print.indexOf("await renderHiringPaper("), "🔴 refused before anything is drawn, and a PDF is refused whatever preview says");
  assert.ok(print.includes("printsBlank ? withPrintingBlocked(page) : page"), "the paper on screen prints blank");
  const manual = code("app/api/hiring-pack/manual/route.ts");
  assert.ok(manual.indexOf("assertMayTypePaperByHand(access)") < manual.indexOf("await renderHiringPaper("));
  const register = code("app/api/hiring-pack/paper-register/route.ts");
  assert.ok(register.indexOf("await assertPrintOpen(access, payload.hrId)") > 0 && register.indexOf("await assertPrintOpen(access, payload.hrId)") < register.indexOf("await issuePaperNumber("));
  const letter = code("app/api/hiring-pack/bank-account-letter/route.ts");
  assert.ok(letter.indexOf("await assertPrintOpenForAll(access, requested)") > 0 && letter.indexOf("await assertPrintOpenForAll(access, requested)") < letter.indexOf("await buildBankAccountLetterDocx("));
  for (const page of ["app/(admin)/hiring-pack/page.tsx", "app/employee-portals/hiring-pack/page.tsx"]) {
    assert.ok(code(page).includes("printNeedsCompletePapers={printsOnlyCompletePeople(access.role)}"), page);
  }

  // Four places must agree, or a notice is dropped without a word or becomes an email.
  assert.deepEqual(resolveNotificationPolicy({ eventType: "print_request_waiting", module: "hr_forms" }).channels, ["in_app", "telegram"]);
  assert.deepEqual(resolveNotificationPolicy({ eventType: "print_request_decided", module: "hr_forms" }).channels, ["in_app", "push"]);
  assert.equal(operatorWatchBlocksTelegramFallback("print_request_waiting"), true, "a failed Telegram never becomes an email");
  assert.equal(defaultTelegramPolicyFor("hr_forms").enabled, true);
}

async function theBoard() {
  const source = needsYouAdapters.find((adapter) => adapter.id === "hr-form-prints")!;
  const standIn = world();
  standIn.tables.hr_form_print_requests = [{ created_at: "2027-01-01T20:00:00.000Z", employee_hr_id: SHORT, id: "x", requested_by_hr_id: ASKER, status: "pending" }];
  await withPostgrestStandIn(standIn, async () => {
    const his = await source.load(he, new Date());
    assert.equal(his.status === "ok" && his.items.length, 1);
    assert.equal((await source.load(she, new Date())).status, "not-applicable", "the board never hands her his decision");
  });
  await withPostgrestStandIn({ ...world(), failReads: { hr_form_print_requests: down } } as StandIn, async () => {
    await assert.rejects(async () => source.load(he, new Date()), "unread is never nothing waiting");
  });
}

export async function runHiringPackPrintApprovalTests() {
  theRules();
  await theLock();
  theDoors();
  await theBoard();
}
