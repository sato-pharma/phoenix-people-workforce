import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { POST as webhookPost } from "../app/api/integrations/telegram/webhook/route.ts";
import { POST as askRoutePost } from "../app/api/telegram/mini-app/ask/route.ts";
import { POST as discardRoutePost } from "../app/api/telegram/mini-app/discard-uploads/route.ts";
import { POST as homeRoutePost } from "../app/api/telegram/mini-app/home/route.ts";
import { POST as uploadRoutePost } from "../app/api/telegram/mini-app/upload-url/route.ts";
import { nextRun, weekdayOf } from "../src/components/telegram-mini-app/day-run.ts";
import { createUploadSlots } from "../src/components/telegram-mini-app/mini-app-client.ts";
import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { addDaysToDateOnly } from "../src/lib/date-only.ts";
import {
  TELEGRAM_BOT_COMMANDS,
  TELEGRAM_MINI_APP_BUTTON_TEXT,
  ensureTelegramMiniAppMenuButton,
  forgetMiniAppMenuCheckForTests,
} from "../src/lib/notifications/telegram.ts";
import { askForExcuse, askForLeave, readAskHome, type AskDeps, type AskLeaveSubmission } from "../src/lib/notifications/telegram-mini-app/ask.ts";
import { ASK_UNCONFIRMED, askFormFromText } from "../src/lib/notifications/telegram-mini-app/ask-words.ts";
import { signMiniAppFields } from "../src/lib/notifications/telegram-mini-app/init-data.ts";
import { getVacationPolicyToday, LEAVE_DAYS_MOVE_FROM, LEAVE_DAYS_THAT_MOVE } from "../src/lib/vacation/calculations.ts";
import { getCompanyHolidaysForMonth, getEgyptFixedPublicHolidaysForMonth } from "../src/lib/vacation/company-holidays.ts";
import { buildPendingVacationAttachmentPath } from "../src/lib/vacation/attachment-transport.ts";
import { RATE_LIMIT_ALLOWS, registryModuleRow, rpcCalls, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// Asking for leave or an excuse from Telegram (owner, 24 Dec 2026, "Build item 130").
//
// The routes are DRIVEN, not read: Telegram's identity is signed here with a test bot's key, the request
// goes through the real route, the real leave or excuse service and the shared in-memory database, and
// what is asserted is the row that would have been written. Nothing leaves the machine.

const BOT = "123456:TEST-bot-token-for-the-suite";
const SITE = "https://phoenix.example.test";
const SECRET = "test_webhook_secret";
const ENV = { NOTIFICATION_WEBHOOK_SECRET: SECRET, PHOENIX_APP_URL: SITE, TELEGRAM_BOT_TOKEN: BOT };

/** The rep, an office employee with excuses, and a chat nobody connected. */
const REP_CHAT = 777;
const OFFICE_CHAT = 778;
const STRANGER_CHAT = 555;

function initData(userId: number, key = BOT): string {
  const pairs: Array<[string, string]> = [
    ["auth_date", String(Math.floor(Date.now() / 1000) - 30)],
    ["user", JSON.stringify({ id: userId })],
  ];
  return new URLSearchParams([...pairs, ["hash", signMiniAppFields(pairs, key)]]).toString();
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${SITE}${path}`, { body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers }, method: "POST" });
}

const ask = (userId: number, body: Record<string, unknown>) => askRoutePost(post("/api/telegram/mini-app/ask", { initData: initData(userId), ...body }));

/** Is this day a holiday Phoenix knows without asking Google? Leave beside one is refused, whatever this test means. */
function isKnownHoliday(day: string): boolean {
  const month = { month: Number(day.slice(5, 7)), year: Number(day.slice(0, 4)) };
  return [...getCompanyHolidaysForMonth(month), ...getEgyptFixedPublicHolidaysForMonth(month)].some(
    (holiday) => day >= holiday.startDate && day <= (holiday.endDate ?? holiday.startDate),
  );
}

/** A Monday (and the Tuesday after it) at least two weeks out with no holiday beside them, whatever day the suite runs on. */
function workingDay(offset = 0): string {
  let day = addDaysToDateOnly(getVacationPolicyToday(), 14) as string;
  while (weekdayOf(day) !== 1 || [-1, 0, 1, 2].some((near) => isKnownHoliday(addDaysToDateOnly(day, near) as string))) {
    day = addDaysToDateOnly(day, 1) as string;
  }
  return addDaysToDateOnly(day, offset) as string;
}

/**
 * Everybody here was hired on a 15 January, so that is when their leave year opens. One that opens from 31 Dec 2026 on
 * starts with the three unused days that move into it: 21 days until 14 January 2027, and 24 after.
 */
const LEAVE_YEAR_OPENS = "01-15";
function annualDaysNow(): number {
  const today = getVacationPolicyToday();
  const thisYears = `${today.slice(0, 4)}-${LEAVE_YEAR_OPENS}`;
  const opened = today >= thisYears ? thisYears : `${Number(today.slice(0, 4)) - 1}-${LEAVE_YEAR_OPENS}`;
  return 21 + (opened >= LEAVE_DAYS_MOVE_FROM ? LEAVE_DAYS_THAT_MOVE : 0);
}

function person(hrId: string, name: string, manager: string | null, extra: Row = {}): Row {
  return {
    department_name: "Sales",
    employment_status: "active",
    full_name: name,
    hire_date: `2020-${LEAVE_YEAR_OPENS}`,
    hr_id: hrId,
    id: hrId,
    is_active: true,
    last_working_date: null,
    manager_hr_id: manager,
    nickname: name,
    work_email: `${hrId.toLowerCase()}@example.invalid`,
    ...extra,
  };
}

const EMPTY_CALENDAR = new TextEncoder().encode("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n");

function company(overrides: Partial<StandIn> = {}): StandIn {
  return {
    outbound: (seen) =>
      seen.target === "calendar.google.com" ? { body: EMPTY_CALENDAR, status: 200 } : { body: { ok: true, result: { message_id: 1 } }, status: 200 },
    rpc: { ...RATE_LIMIT_ALLOWS },
    tables: {
      app_auth_users: [
        { hr_id: "MR-41", is_active: true, is_test_persona: false, login_id: "mr.41", role: "Medical Rep" },
        { hr_id: "HO-5", is_active: true, is_test_persona: false, login_id: "ho.5", role: "Marketing Manager" },
        { hr_id: "HR-1", is_active: true, is_test_persona: false, login_id: "hr.1", role: "Super Admin" },
      ],
      employees: [
        person("MR-41", "Rep Test", "DM-7"),
        person("DM-7", "Manager Test", "NSM-1"),
        person("NSM-1", "National Test", null),
        person("HO-5", "Office Test", "HR-1"),
        person("HR-1", "Human Resources Test", null),
      ],
      telegram_connections: [
        { hr_id: "MR-41", status: "connected", telegram_chat_id: String(REP_CHAT) },
        { hr_id: "HO-5", status: "connected", telegram_chat_id: String(OFFICE_CHAT) },
      ],
      v2_excuse_requests: [],
      v2_vacation_requests: [],
      workflow_registry_modules: [
        registryModuleRow("leave_requests", [{ from: ["draft"], key: "submit", roles: ["Medical Rep", "Marketing Manager"], to: "pending_manager" }]),
      ],
    },
    ...overrides,
  };
}

type Answer = { message?: string; ok?: boolean } & Record<string, unknown>;
const answerOf = async (response: Response) => ({ body: (await response.json()) as Answer, status: response.status });

async function testTheScreenOpens() {
  await withPostgrestStandIn(
    company(),
    async () => {
      const rep = await answerOf(await homeRoutePost(post("/api/telegram/mini-app/home", { initData: initData(REP_CHAT) })));
      assert.equal(rep.status, 200);
      const home = rep.body.home as Record<string, unknown> & { leave: { ok: boolean; details: Record<string, unknown> } };
      assert.equal(home.name, "Rep Test");
      assert.equal(home.leave.details.availableDays, annualDaysNow(), "the balance the website's own form opens with");
      assert.deepEqual(home.leave.details.approvers, ["Manager Test", "National Test"], "who decides, by name, in order");
      assert.equal(home.excuse, null, "a rep's job has no excuses, so the button is not offered");
      assert.equal(home.decides, false);
      assert.deepEqual(home.latest, [], "nothing asked for yet is an empty list, which is not the same as unread");
      assert.doesNotMatch(JSON.stringify(rep.body), /DM-7|NSM-1|MR-41/, "names, never HR IDs, reach the screen");

      const office = await answerOf(await homeRoutePost(post("/api/telegram/mini-app/home", { initData: initData(OFFICE_CHAT) })));
      const officeHome = office.body.home as { excuse: { ok: boolean; details: { allowance: number; remaining: number } } };
      assert.equal(officeHome.excuse.details.remaining, officeHome.excuse.details.allowance, "a person with excuses sees how many are left");
    },
    { env: ENV },
  );
}

async function testLeaveIsFiledAsTheWebsiteFilesIt() {
  const standIn = company();
  const start = workingDay();
  const end = workingDay(1);
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      const filed = await answerOf(
        await ask(REP_CHAT, {
          dayPart: "full_day",
          employeeHrId: "DM-7",
          employeeNote: "  Family visit ",
          endDate: end,
          hrId: "DM-7",
          kind: "leave",
          startDate: start,
          vacationType: "annual",
        }),
      );
      assert.equal(filed.status, 200, JSON.stringify(filed.body));
      const receipt = filed.body.receipt as Record<string, unknown>;
      assert.equal(receipt.durationDays, 2);
      assert.equal(receipt.paidDays, 2, "the receipt says what the service decided, not what the screen guessed");

      const [write, ...more] = writesTo(seen, "v2_vacation_requests");
      assert.equal(more.length, 0, "one press files one request");
      const row = (Array.isArray(write.body) ? write.body[0] : write.body) as Row;
      assert.equal(row.employee_hr_id, "MR-41", "🔴 filed for the person whose Telegram it is, whatever the body names");
      assert.equal(row.submitted_by_hr_id, "MR-41");
      assert.equal(row.status, "pending_manager", "it waits on the manager like any other");
      assert.equal(row.manager_hr_id, "DM-7");
      assert.equal(row.employee_note, "Family visit");
      const steps = writesTo(seen, "v2_vacation_approval_steps").flatMap((entry) => entry.body as Row[]);
      assert.deepEqual(steps.map((step) => step.approver_hr_id), ["DM-7", "NSM-1", "HR-1"], "the same approval chain the website builds");

      const again = await answerOf(await ask(REP_CHAT, { dayPart: "full_day", endDate: end, kind: "leave", startDate: end, vacationType: "annual" }));
      assert.equal(again.status, 422, "🔴 a second request on the same days is refused by the leave service itself");
      assert.match(String(again.body.message), /You already have leave/, "in its own words");
      assert.equal(writesTo(seen, "v2_vacation_requests").length, 1, "and nothing more is written");
    },
    { env: ENV },
  );
}

async function testNobodyElseGetsIn() {
  const standIn = company();
  const leave = { dayPart: "full_day", endDate: workingDay(), kind: "leave", startDate: workingDay(), vacationType: "annual" };
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      const stranger = await answerOf(await ask(STRANGER_CHAT, leave));
      assert.equal(stranger.status, 403, "a Telegram nobody connected asks for nothing");
      const forged = await answerOf(await askRoutePost(post("/api/telegram/mini-app/ask", { ...leave, initData: initData(REP_CHAT, "999:another-bot") })));
      assert.equal(forged.status, 401, "🔴 an identity Telegram did not sign for this bot is refused");
      const unsigned = await answerOf(await uploadRoutePost(post("/api/telegram/mini-app/upload-url", { fileName: "a.jpg", uploadKind: "sick" })));
      assert.equal(unsigned.status, 401, "no upload slot without it either");
      const money = await answerOf(await ask(REP_CHAT, { ...leave, kind: "expense" }));
      assert.equal(money.status, 400, "🔴 leave and excuses only: money is never sent from here");
      assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "nothing was written by any of them");
      assert.equal(seen.filter((entry) => entry.kind === "storage").length, 0);
    },
    { env: ENV },
  );

  await withPostgrestStandIn(
    company({ rpc: { api_rate_limit_consume: () => [{ allowed: false, retry_after_seconds: 20 }] } }),
    async (seen) => {
      const limited = await answerOf(await ask(REP_CHAT, leave));
      assert.equal(limited.status, 429);
      assert.equal(seen.filter((entry) => entry.kind === "read").length, 0, "a flood is turned away before a single read");
    },
    { env: ENV },
  );
}

async function testSickNotes() {
  const day = workingDay();
  const sick = { dayPart: "full_day", endDate: day, kind: "leave", startDate: day, vacationType: "sick" };
  const mine = (name: string) => buildPendingVacationAttachmentPath({ fileName: name, hrId: "mr-41", kind: "sick", uploadId: "0b7f8a52-3c1e-4d6a-9f2b-5e8c7d1a4b30" });
  const theirs = mine("scan.jpg").replace("mr-41", "dm-7");
  assert.notEqual(theirs, mine("scan.jpg"), "the fixture must actually name somebody else's slot");
  const note = new TextEncoder().encode("a stamped certificate");
  const storage = (entry: Seen) =>
    entry.target.includes("/upload/sign/")
      ? { body: { url: "/object/upload/sign/leave-attachments/slot?token=t" }, status: 200 }
      : entry.method === "GET"
        ? { body: note, status: 200 }
        : { body: { Id: "1", Key: "k" }, status: 200 };

  await withPostgrestStandIn(
    company({ storage }),
    async (seen) => {
      const slot = await answerOf(await uploadRoutePost(post("/api/telegram/mini-app/upload-url", { fileName: "scan.jpg", initData: initData(REP_CHAT), uploadKind: "sick" })));
      assert.equal(slot.status, 200, JSON.stringify(slot.body));
      assert.match(String(slot.body.path), /^pending\/sick\/mr-41\/[0-9a-f-]{36}\/scan\.jpg$/i, "the slot is minted under the person's own HR ID");

      const bare = await answerOf(await ask(REP_CHAT, sick));
      assert.equal(bare.status, 422);
      assert.match(String(bare.body.message), /requires an uploaded medical document/, "sick leave needs its document here too");

      const before = seen.filter((entry) => entry.kind === "storage").length;
      const stolen = await answerOf(await ask(REP_CHAT, { ...sick, sickFiles: [{ name: "scan.jpg", path: theirs, type: "image/jpeg" }] }));
      assert.equal(stolen.status, 400, "🔴 somebody else's document can never be attached");
      assert.equal(seen.filter((entry) => entry.kind === "storage").length, before, "🔴 nor read, nor deleted: no storage call is made at all");
      assert.equal(writesTo(seen, "v2_vacation_requests").length, 0);

      const filed = await answerOf(
        await ask(REP_CHAT, {
          ...sick,
          sickFiles: [
            { name: "scan.jpg", path: mine("scan.jpg"), type: "image/jpeg" },
            { name: "page2.pdf", path: mine("page2.pdf"), type: "application/pdf" },
          ],
        }),
      );
      assert.equal(filed.status, 200, JSON.stringify(filed.body));
      const files = writesTo(seen, "v2_vacation_request_attachments").flatMap((entry) => entry.body as Row[]);
      assert.deepEqual(files.map((file) => file.original_name), ["scan.jpg", "page2.pdf"], "both documents are kept, in the order picked");
      const cleared = seen.filter((entry) => entry.kind === "storage" && entry.method === "DELETE").map((entry) => JSON.stringify(entry.body));
      assert.ok(cleared.some((body) => body.includes(mine("scan.jpg"))) && cleared.some((body) => body.includes(mine("page2.pdf"))), "and both upload slots are cleared");

      // The page gives back what it filled and never sent. Its own pending slots, and nobody else's.
      const giveBack = (paths: unknown, chat = REP_CHAT) => discardRoutePost(post("/api/telegram/mini-app/discard-uploads", { initData: initData(chat), paths }));
      const deletes = () => seen.filter((entry) => entry.kind === "storage" && entry.method === "DELETE").map((entry) => JSON.stringify(entry.body));
      const had = deletes().length;
      for (const paths of [[theirs], [mine("left.jpg"), theirs], ["leave-attachments/mr-41/filed.pdf"], [], "x", [7]]) {
        assert.equal((await answerOf(await giveBack(paths))).status, 400, `${JSON.stringify(paths)} is refused`);
      }
      assert.equal((await answerOf(await giveBack([mine("left.jpg")], STRANGER_CHAT))).status, 403);
      assert.equal(deletes().length, had, "🔴 nothing is deleted for a stranger, for somebody else's slot, or for a filed document");
      assert.equal((await answerOf(await giveBack([mine("left.jpg")]))).status, 200);
      assert.ok(deletes().slice(had).some((body) => body.includes(mine("left.jpg"))), "their own forgotten upload is removed");

      // An office shares one address: the flood limit is the address's, the working limit is the person's.
      const limits = rpcCalls(seen, "api_rate_limit_consume").map((entry) => (entry.body as Row).p_limit);
      assert.deepEqual(limits.slice(0, 2), [120, 24], "one upload counts 120 a minute for the address, then 24 for the person");
    },
    { env: ENV },
  );
}

async function testExcuses() {
  const day = workingDay();
  await withPostgrestStandIn(
    company(),
    async (seen) => {
      const filed = await answerOf(await ask(OFFICE_CHAT, { excuseDate: day, excuseType: "morning", kind: "excuse" }));
      assert.equal(filed.status, 200, JSON.stringify(filed.body));
      const [write] = writesTo(seen, "v2_excuse_requests");
      const row = (Array.isArray(write.body) ? write.body[0] : write.body) as Row;
      assert.equal(row.employee_hr_id, "HO-5");
      assert.equal(row.manager_hr_id, "HR-1");
      assert.equal(row.status, "pending_manager");

      const twice = await answerOf(await ask(OFFICE_CHAT, { excuseDate: day, excuseType: "morning", kind: "excuse" }));
      assert.equal(twice.status, 409, "🔴 a second press after a lost answer does not spend a second excuse");
      const past = await answerOf(await ask(OFFICE_CHAT, { excuseDate: addDaysToDateOnly(getVacationPolicyToday(), -1), excuseType: "morning", kind: "excuse" }));
      assert.equal(past.status, 400, "a day that has passed is refused, as the website's form refuses it");
      assert.equal(writesTo(seen, "v2_excuse_requests").length, 1, "one excuse, once");

      const rep = await answerOf(await ask(REP_CHAT, { excuseDate: day, excuseType: "morning", kind: "excuse" }));
      assert.equal(rep.status, 422);
      assert.match(String(rep.body.message), /^Excuses are available for Head Office/, "the module's own sentence, without its Forbidden: prefix");
    },
    { env: ENV },
  );
}

const VIEWER = { access: createAccessContext({ hrId: "MR-41", loginId: "mr.41", role: "Medical Rep", source: "session" }), hrId: "MR-41" };

function fakeDeps(log: string[], overrides: Partial<AskDeps> = {}): AskDeps {
  return {
    assertMayAskLeave: async () => undefined,
    clearUpload: async (path) => void log.push(`clear ${path}`),
    decides: async () => true,
    fileExcuse: async () => ({ code: "EXC-1", excuseDate: "2026-12-28", excuseType: "morning" }),
    fileLeave: async (_access, submission: AskLeaveSubmission) => {
      log.push(`file ${submission.vacationType} ${submission.sickFiles.length}`);
      return { code: "VAC-1", durationDays: 1, endDate: submission.endDate, paidDays: 1, startDate: submission.startDate, typeLabel: "Annual Vacation", unpaidDays: 0 };
    },
    isOwnUpload: ({ path }) => path.startsWith("mine/"),
    loadExcuse: async () => null,
    loadLatest: async () => [],
    loadLeave: async () => ({ approvers: [], availableDays: 5, hrOnly: false, note: null, waitingDays: 0, weeklyOff: { friday: "full_day", saturday: "working", thursday: "working" } }),
    loadName: async () => "Rep Test",
    loadOwnExcuses: async () => [],
    rememberActor: async () => void log.push("actor"),
    today: () => "2026-12-24",
    ...overrides,
  };
}

async function testTheRules() {
  const body = { dayPart: "full_day", endDate: "2026-12-28", startDate: "2026-12-28", vacationType: "annual" };
  const file = (path: string) => ({ name: "n.jpg", path, type: "image/jpeg" });

  const log: string[] = [];
  assert.ok((await askForLeave(VIEWER, body, fakeDeps(log))).ok);
  assert.deepEqual(log, ["actor", "file annual 0"], "the history logs know who is writing before anything is written");

  const changedMind: string[] = [];
  assert.ok((await askForLeave(VIEWER, { ...body, sickFiles: [file("mine/1")] }, fakeDeps(changedMind))).ok);
  assert.deepEqual(changedMind, ["actor", "file annual 0", "clear mine/1"], "a sick note left over from another type is cleared, never filed");

  const refusedLog: string[] = [];
  const refused = await askForLeave(VIEWER, { ...body, sickFiles: [file("mine/1")], vacationType: "sick" }, fakeDeps(refusedLog, { fileLeave: async () => { throw new Error("Vacation requests are not allowed directly before or directly after an official national holiday."); } }));
  assert.ok(!refused.ok && /official national holiday/.test(refused.message), "the service's refusal is shown in its own words");
  assert.ok(refusedLog.includes("clear mine/1"), "and the upload is cleared all the same");

  // Refused before the service is ever reached, the upload is cleared all the same.
  for (const early of [{ startDate: "" }, { vacationType: "unpaid" }]) {
    const left: string[] = [];
    assert.ok(!(await askForLeave(VIEWER, { ...body, sickFiles: [file("mine/1")], vacationType: "sick", ...early }, fakeDeps(left))).ok);
    assert.deepEqual(left, ["clear mine/1"], `${JSON.stringify(early)}: a medical paper is not left behind`);
  }

  // "Not sent" is a promise: once the service was asked, an unexplained fault may have come after the save.
  const fault = async () => { throw { code: "57014", message: "canceling statement due to statement timeout" }; };
  const unsureLeave = await askForLeave(VIEWER, body, fakeDeps([], { fileLeave: fault }));
  const unsureExcuse = await askForExcuse(VIEWER, { excuseDate: "2026-12-28", excuseType: "morning" }, fakeDeps([], { fileExcuse: fault }));
  assert.ok(!unsureLeave.ok && unsureLeave.message === ASK_UNCONFIRMED, "🔴 leave that may have been saved is never called not sent");
  assert.ok(!unsureExcuse.ok && unsureExcuse.message === ASK_UNCONFIRMED, "🔴 nor an excuse, because sending it again spends the second one");
  const before = await askForLeave(VIEWER, body, fakeDeps([], { rememberActor: fault }));
  assert.ok(!before.ok && /^This was not sent/.test(before.message), "a fault before the service was asked did not send it, and says so");

  const mixed: string[] = [];
  const foreign = await askForLeave(VIEWER, { ...body, sickFiles: [file("mine/1"), file("theirs/2")], vacationType: "sick" }, fakeDeps(mixed));
  assert.ok(!foreign.ok && foreign.status === 400);
  assert.deepEqual(mixed, [], "🔴 one foreign path refuses the lot before anything is read, filed or cleared");

  const locked: string[] = [];
  const mayNot = await askForLeave(VIEWER, body, fakeDeps(locked, { assertMayAskLeave: async () => { throw new Error("Forbidden: this module is locked for your account."); } }));
  assert.ok(!mayNot.ok && mayNot.status === 403 && mayNot.message === "This module is locked for your account.");
  assert.deepEqual(locked, [], "a person who may not file leave files nothing");

  const many = await askForLeave(VIEWER, { ...body, sickFiles: Array.from({ length: 11 }, (_, index) => file(`mine/${index}`)), vacationType: "sick" }, fakeDeps([]));
  assert.ok(!many.ok && /Up to 10 documents/.test(many.message));

  for (const vacationType of ["emergency", "unpaid", "", undefined]) {
    const wrong = await askForLeave(VIEWER, { ...body, vacationType }, fakeDeps([]));
    assert.ok(!wrong.ok && wrong.status === 400, `${String(vacationType)} is not a type a person picks; the service files a same-day annual as emergency itself`);
  }
  for (const startDate of ["", "28/12/2026", "2026-02-30"]) {
    assert.ok(!(await askForLeave(VIEWER, { ...body, startDate }, fakeDeps([]))).ok, `${startDate} is not a day`);
  }

  const database = await askForExcuse(VIEWER, { excuseDate: "2026-12-28", excuseType: "morning" }, fakeDeps([], { loadOwnExcuses: async () => { throw { code: "57014", message: "canceling statement due to statement timeout" }; } }));
  assert.ok(!database.ok && !/statement/.test(database.message), "a database's own words never reach the screen");

  const partly = await readAskHome(VIEWER, fakeDeps([], {
    loadExcuse: async () => { throw { code: "57014", message: "canceling statement due to statement timeout" }; },
    loadLatest: async () => { throw new Error("no"); },
  }));
  assert.ok(partly.leave.ok, "one part failing never empties the others");
  assert.ok(partly.excuse && !partly.excuse.ok && /could not be read/.test(partly.excuse.message), "🔴 unread excuses say so, never 'none left'");
  assert.equal(partly.latest, null, "🔴 unread requests are null, never an empty list");
}

async function testUploadsAreGivenBack() {
  const given: string[][] = [];
  let works = true;
  const slots = createUploadSlots(async (paths) => { given.push(paths); return works; });
  await slots.discard();
  assert.deepEqual(given, [], "nothing filled, nothing to give back");

  slots.minted("a");
  slots.minted("b");
  works = false;
  await slots.discard();
  works = true;
  await slots.discard();
  assert.deepEqual(given, [["a", "b"], ["a", "b"]], "🔴 two photos up and the third failed: both go back, and again when the first try did not get through");
  await slots.discard();
  assert.equal(given.length, 2, "once given back they are forgotten");

  slots.minted("c");
  slots.asking();
  await slots.discard();
  assert.equal(given.length, 2, "🔴 never while a request naming them is on its way");
  slots.answered();
  await slots.discard();
  assert.deepEqual(given[2], ["c"], "a request turned away (too many tries) leaves them loose, so they go back");

  slots.minted("d");
  slots.asking();
  slots.filed();
  slots.answered();
  await slots.discard();
  assert.equal(given.length, 3, "a filed request took its own files");
}

const telegramCalls = (seen: Seen[]) => seen.filter((entry) => entry.kind === "outbound" && entry.target === "api.telegram.org").map((entry) => entry.body as Row | null);

async function testTheBotAnswers() {
  const update = (body: unknown, secret = SECRET) => webhookPost(post("/api/integrations/telegram/webhook", body, { "x-telegram-bot-api-secret-token": secret }));
  const message = (chat: number, text: string, extra: Row = {}) => ({ message: { chat: { id: chat, type: "private" }, from: { id: chat }, message_id: 1, text, ...extra } });
  const buttonOf = (calls: Array<Row | null>) =>
    calls.flatMap((call) => ((call?.reply_markup as { inline_keyboard?: Array<Array<{ web_app?: { url?: string } }>> } | undefined)?.inline_keyboard ?? []).flat()).map((button) => button.web_app?.url);

  for (const [text, form] of [["/leave", "leave"], ["عايز اجازة بكرة", "leave"], ["/excuse", "excuse"]] as const) {
    await withPostgrestStandIn(
      company(),
      async (seen) => {
        assert.equal((await update(message(REP_CHAT, text))).status, 200);
        assert.deepEqual(buttonOf(telegramCalls(seen)).filter(Boolean), [`${SITE}/telegram-app?ask=${form}`], `${text} is answered with the button that opens the ${form} form`);
        assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "typing files nothing: the form does");
      },
      { env: ENV },
    );
  }

  const quiet: Array<[string, unknown, string?]> = [
    ["a group", { message: { chat: { id: -100, type: "group" }, from: { id: REP_CHAT }, message_id: 1, text: "/leave" } }],
    ["ordinary talk", message(REP_CHAT, "thank you")],
    ["an edited message", { edited_message: message(REP_CHAT, "/leave").message }],
  ];
  for (const [what, body] of quiet) {
    await withPostgrestStandIn(
      company(),
      async (seen) => {
        assert.equal((await update(body)).status, 200);
        assert.equal(telegramCalls(seen).length, 0, `${what} is not answered`);
      },
      { env: ENV },
    );
  }

  await withPostgrestStandIn(
    company(),
    async (seen) => {
      assert.equal((await update(message(STRANGER_CHAT, "/leave"))).status, 200);
      const calls = telegramCalls(seen);
      assert.equal(calls.length, 1);
      assert.match(String(calls[0]?.text), /personal link sent to your work email/, "a chat nobody connected is told how to connect");
      assert.deepEqual(buttonOf(calls).filter(Boolean), [], "and gets no form");
      assert.equal((await update(message(REP_CHAT, "/leave"), "wrong")).status, 403, "a caller that is not Telegram is refused");
    },
    { env: ENV },
  );
}

async function testTheMenuButton() {
  const telegramHolds = (button: Row, commands: Row[]) => {
    let emptyBodies = 0;
    return (seen: Seen) => {
      const body = seen.body as Row | null;
      if (body === null) return { body: { ok: true, result: { url: `${SITE}/api/integrations/telegram/webhook` } }, status: 200 };
      if (Object.keys(body).length > 0) return { body: { ok: true, result: true }, status: 200 };
      emptyBodies += 1;
      return { body: { ok: true, result: emptyBodies === 1 ? button : commands }, status: 200 };
    };
  };
  const right = { text: TELEGRAM_MINI_APP_BUTTON_TEXT, type: "web_app", web_app: { url: `${SITE}/telegram-app` } };
  const changes = async (button: Row, commands: Row[]) => {
    forgetMiniAppMenuCheckForTests();
    let sent: Row[] = [];
    await withPostgrestStandIn(
      company({ outbound: telegramHolds(button, commands) }),
      async (seen) => {
        assert.equal(await ensureTelegramMiniAppMenuButton(), true);
        sent = telegramCalls(seen).filter((body): body is Row => body !== null && Object.keys(body).length > 0);
      },
      { env: ENV },
    );
    forgetMiniAppMenuCheckForTests();
    return sent;
  };

  assert.deepEqual(
    await changes({ ...right, text: "Approvals" }, [{ command: "start", description: "Connect" }]),
    [{ menu_button: right }, { commands: TELEGRAM_BOT_COMMANDS }],
    "🔴 the button still saying Approvals is renamed, or a rep never learns leave is behind it",
  );
  assert.deepEqual(await changes(right, TELEGRAM_BOT_COMMANDS), [], "and once right, Telegram is left alone");
}

function testWordsAndDays() {
  for (const text of ["/leave", "/leave@sato_bot", "Leave", "I need a vacation", "أجازة", "إجازة", "عايز أجازه بكرة", "اجازة مرضية"]) {
    assert.equal(askFormFromText(text), "leave", text);
  }
  for (const text of ["/excuse", "excuse", "إذن", "محتاج اذن بكرة", "استئذان"]) assert.equal(askFormFromText(text), "excuse", text);
  for (const text of ["", null, "/start", "/leaves", "hello", "شكرا", "believe", "Please leave it with me", "leave me alone", "Excuse me", "excuse me, where is my payslip?", `Please leave the samples with the pharmacist on the second floor, he knows`]) {
    assert.equal(askFormFromText(text), null, String(text));
  }

  const one = nextRun(null, "2026-12-28", false);
  assert.deepEqual(one, { end: "2026-12-28", start: "2026-12-28" }, "one tap is one day");
  assert.deepEqual(nextRun(one, "2026-12-30", false), { end: "2026-12-30", start: "2026-12-28" }, "a later tap stretches it");
  assert.deepEqual(nextRun(one, "2026-12-27", false), { end: "2026-12-27", start: "2026-12-27" }, "an earlier tap starts again");
  assert.deepEqual(nextRun({ end: "2026-12-30", start: "2026-12-28" }, "2026-12-31", false), { end: "2026-12-31", start: "2026-12-31" }, "and so does a tap after a finished run");
  assert.deepEqual(nextRun(one, "2026-12-30", true), { end: "2026-12-30", start: "2026-12-30" }, "half a day is always one day");

  const setup = readFileSync("scripts/setup-telegram-bot.mjs", "utf8");
  for (const { command, description } of TELEGRAM_BOT_COMMANDS) {
    assert.ok(setup.includes(`{ command: "${command}", description: "${description}" }`), `the setup script registers /${command} in the same words`);
  }
  assert.ok(setup.includes('"callback_query"'), "and never takes the Approve and Reject buttons away");
}

export async function runTelegramAskTests() {
  testWordsAndDays();
  await testTheRules();
  await testUploadsAreGivenBack();
  await testTheScreenOpens();
  await testLeaveIsFiledAsTheWebsiteFilesIt();
  await testNobodyElseGetsIn();
  await testSickNotes();
  await testExcuses();
  await testTheBotAnswers();
  await testTheMenuButton();
}
