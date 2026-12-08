import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CLAUDE_CODE_ROUTINE_BETA, claudeCodeRoutineConfig, fireClaudeCodeRoutine, isClaudeCodeWorkAddress } from "../src/lib/ai/claude-code-routine.ts";
import type { SupportFixProposal } from "../src/lib/support-bot/desk.ts";
import { parseSupportFixAnswer, supportClaudeBrief, supportClaudeWords, supportFixCanUndo, supportFixUndoUntil, supportFixWipeDue, type SupportFixRecord } from "../src/lib/support-bot/fix-rules.ts";
import { startSupportClaudeSession, type SupportClaudePorts } from "../src/lib/support-bot/fix-session.ts";
import { releaseStaleSupportFixClaims, type SupportFix, type SupportFixMove, type SupportFixSession } from "../src/lib/support-bot/fix-store.ts";
import { supportFixView } from "../src/lib/support-bot/fixes-admin.ts";
import { pressSupportFixButton, proposeSupportFix, supportFixCardText, supportFixNoticeText, type SupportFixPorts } from "../src/lib/support-bot/fixes.ts";
import { SUPPORT_CLAUDE_CLAIM_STALE_MINUTES, SUPPORT_CLAUDE_SESSIONS_PER_DAY, SUPPORT_FIX_UNDO_HOURS, supportClaudeClaimStaleBefore } from "../src/lib/support-bot/rules.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// Phoenix Support, Phase 4 (owner, 6 Dec 2026: "Mobile and home address"). Pure and port-driven: nothing here
// reaches a database, Telegram or Claude.
//
//   1. A request is saved before the owner is told, a value the record already holds is "same", and one
//      already waiting is "waiting" — never a second request.
//   2. Approve writes the person's value only after the decision is taken by the database, re-reads what the
//      record holds for the undo, and a write that fails puts the record AND the decision back, telling
//      nobody. Undo puts back exactly what was there, only inside its day, and wipes the two values.
//      "Do not approve" wipes them at once and changes nothing.
//   3. The bell's line names no value; only his own chat card and the Fixes tab (while undoable) do.
//   4. "Ask Claude": one session per ticket or screen, at most SUPPORT_CLAUDE_SESSIONS_PER_DAY in 24 hours,
//      claimed before it is started, and the brief names nobody.
//   5. The Claude client: only a task's own address, never throws, never shows the token, and a test
//      account's start is never sent.

const NOW = new Date("2026-12-06T12:00:00.000Z");
const HR = "ZZ-9001";
const OWNER_HR = "ZZ-9000";
const FIX_ID = "8a8a0000-0000-4000-8000-000000000001";

function fixOf(values: Partial<SupportFix> = {}): SupportFix {
  return {
    chatId: "900000001",
    conversationId: "8a8a0000-0000-4000-8000-0000000000c1",
    createdAt: "2026-12-06T11:00:00.000Z",
    decidedAt: null,
    decidedByHrId: null,
    field: "mobile_number",
    hrId: HR,
    id: FIX_ID,
    language: "en",
    newValue: { mobile: "01000000002" },
    oldValue: { mobile: "01000000001" },
    personName: "Test Person One",
    status: "proposed",
    undoneAt: null,
    undoneByHrId: null,
    undoUntil: null,
    valuesWipedAt: null,
    ...values,
  };
}

type FixWorld = {
  audits: string[];
  failApply: boolean;
  failRestore: boolean;
  fix: SupportFix | null;
  log: string[];
  ports: SupportFixPorts;
  record: SupportFixRecord | null;
  told: string[];
};

function fixWorld(fix: SupportFix | null = fixOf()): FixWorld {
  const world: FixWorld = {
    audits: [],
    failApply: false,
    failRestore: false,
    fix,
    log: [],
    ports: null as unknown as SupportFixPorts,
    record: { address: { address: "1 Test Street", area: "Test Area", city: "Test City" }, mobile: "01000000001" },
    told: [],
  };
  const apply = (move: SupportFixMove, current: SupportFix): SupportFix => {
    const next: SupportFix = { ...current, status: move.status };
    if (move.decidedAt !== undefined) next.decidedAt = move.decidedAt;
    if (move.decidedByHrId !== undefined) next.decidedByHrId = move.decidedByHrId;
    if (move.oldValue !== undefined) next.oldValue = move.oldValue;
    if (move.undoUntil !== undefined) next.undoUntil = move.undoUntil;
    if (move.undoneAt !== undefined) next.undoneAt = move.undoneAt;
    if (move.undoneByHrId !== undefined) next.undoneByHrId = move.undoneByHrId;
    if (move.wipeAt !== undefined) Object.assign(next, { newValue: null, oldValue: null, valuesWipedAt: move.wipeAt });
    return next;
  };
  world.ports = {
    async applyAddress(input) {
      world.log.push("applyAddress");
      if (world.failApply) throw new Error("the record refused it");
      world.record = { ...world.record!, address: { address: input.value.address, area: input.value.area, city: input.value.city } };
      return { placed: true };
    },
    async applyMobile(input) {
      world.log.push(`applyMobile:${input.mobile}:${input.actorHrId}`);
      if (world.failApply) throw new Error("the record refused it");
      world.record = { ...world.record!, mobile: input.mobile };
    },
    async audit(input) {
      world.audits.push(`${input.action}:${input.actorHrId}`);
    },
    async create(draft) {
      world.log.push("create");
      if (world.fix && world.fix.status === "proposed") return null;
      world.fix = fixOf({ field: draft.field, newValue: draft.newValue, oldValue: draft.oldValue, personName: draft.personName });
      return world.fix;
    },
    async get() {
      return world.fix ? { ...world.fix } : null;
    },
    async move(_id, from, move, guard) {
      const current = world.fix;
      if (!current || !from.includes(current.status)) return null;
      if (guard?.undoUntilAtLeast && !(current.undoUntil && current.undoUntil >= guard.undoUntilAtLeast)) return null;
      world.log.push(`move:${current.status}->${move.status}`);
      world.fix = apply(move, current);
      return { ...world.fix };
    },
    now: () => NOW,
    async propose() {
      world.log.push("propose");
    },
    async readRecord() {
      world.log.push("readRecord");
      return world.record ? structuredClone(world.record) : null;
    },
    async restoreAddress(input) {
      world.log.push("restoreAddress");
      if (world.failRestore) throw new Error("the record refused it");
      world.record = { ...world.record!, address: { address: input.value.address, area: input.value.area, city: input.value.city } };
    },
    async tell(_fix, key) {
      world.told.push(key);
      return true;
    },
  };
  return world;
}

const proposal = (value: SupportFixProposal["value"], field: SupportFixProposal["field"] = "mobile_number"): SupportFixProposal => ({
  chatId: "900000001",
  conversationId: "8a8a0000-0000-4000-8000-0000000000c1",
  field,
  language: "en",
  person: { firstName: "Test", fullName: "Test Person One", hrId: HR },
  value,
});

async function testARequestIsSavedBeforeHeIsTold() {
  const fresh = fixWorld(null);
  assert.equal(await proposeSupportFix(proposal({ mobile: "01000000002" }), fresh.ports), "sent");
  assert.deepEqual(fresh.log, ["readRecord", "create", "propose"], "🔴 HEADLINE 1: saved first, then the card");
  assert.deepEqual(fresh.fix?.oldValue, { mobile: "01000000001" }, "the request keeps what the record held when it was asked");

  const same = fixWorld(null);
  assert.equal(await proposeSupportFix(proposal({ mobile: "1000000001" }), same.ports), "same", "a number the record already holds (a spreadsheet dropped its zero) is not a change");
  assert.ok(!same.log.includes("create"));

  const waiting = fixWorld(fixOf());
  assert.equal(await proposeSupportFix(proposal({ mobile: "01000000003" }), waiting.ports), "waiting", "one is already with him: never a second request");
  assert.ok(!waiting.log.includes("propose"));

  const noRecord = fixWorld(null);
  noRecord.record = null;
  assert.equal(await proposeSupportFix(proposal({ mobile: "01000000002" }), noRecord.ports), "failed");

  const broken = fixWorld(null);
  broken.ports.create = async () => {
    throw new Error("the database is away");
  };
  assert.equal(await proposeSupportFix(proposal({ mobile: "01000000002" }), broken.ports), "failed", "never throws: the desk hands the chat over instead");
}

async function testApproveUndoAndDoNotApprove() {
  // Approve: the decision first, then the write; "It was" is what the record holds NOW.
  const world = fixWorld();
  world.record = { ...world.record!, mobile: "01000000009" };
  const approved = await pressSupportFixButton({ action: "approve", actorHrId: OWNER_HR, fixId: FIX_ID }, world.ports);
  assert.equal(world.record?.mobile, "01000000002", "🔴 HEADLINE 2: the approved number is written");
  assert.ok(world.log.indexOf("move:proposed->approved") < world.log.indexOf(`applyMobile:01000000002:${OWNER_HR}`), "🔴 the database takes the decision before anything is written");
  assert.deepEqual(world.fix?.oldValue, { mobile: "01000000009" }, "🔴 the undo will put back what the record held at the moment of approval");
  assert.equal(world.fix?.undoUntil, supportFixUndoUntil(NOW).toISOString());
  assert.deepEqual(world.told, ["fix_approved_mobile_number"]);
  assert.deepEqual(world.audits, [`approve:${OWNER_HR}`]);
  assert.match(approved.text, /It was: 01000000009/);
  assert.deepEqual(approved.buttons.flat().map((button) => button.label), ["Undo this change"]);

  // A second press does nothing.
  const twice = await pressSupportFixButton({ action: "approve", actorHrId: OWNER_HR, fixId: FIX_ID }, world.ports);
  assert.match(twice.text, /^Nothing was done/);
  assert.equal(world.audits.length, 1);

  // Undo: exactly what was there, and both values wiped.
  const undone = await pressSupportFixButton({ action: "undo", actorHrId: OWNER_HR, fixId: FIX_ID }, world.ports);
  assert.equal(world.record?.mobile, "01000000009", "🔴 HEADLINE 2: Undo puts back exactly the number that was there");
  assert.deepEqual([world.fix?.status, world.fix?.oldValue, world.fix?.newValue], ["undone", null, null]);
  assert.deepEqual(world.told, ["fix_approved_mobile_number", "fix_undone"]);
  assert.match(undone.text, /^Undone\./);

  // 🔒 Undo after the record was changed AGAIN: refused, and the newer change is left alone. Undo used to put
  // "it was" back whatever the record held, silently wiping a correction made on the employee's record since.
  const changedSince = fixWorld();
  await pressSupportFixButton({ action: "approve", actorHrId: OWNER_HR, fixId: FIX_ID }, changedSince.ports);
  changedSince.record = { ...changedSince.record!, mobile: "01000000007" };
  const kept = await pressSupportFixButton({ action: "undo", actorHrId: OWNER_HR, fixId: FIX_ID }, changedSince.ports);
  assert.match(kept.text, /^Nothing was undone: .* was changed again on their record/);
  assert.equal(changedSince.record?.mobile, "01000000007", "🔴 a newer change on the record is never wiped by Undo");
  assert.equal(changedSince.fix?.status, "approved");
  assert.deepEqual(changedSince.told, ["fix_approved_mobile_number"], "and the person is told nothing");

  // Undo after its day: refused, and the record is left alone.
  const late = fixWorld(fixOf({ decidedAt: "2026-12-05T08:00:00.000Z", status: "approved", undoUntil: "2026-12-06T08:00:00.000Z" }));
  late.record = { ...late.record!, mobile: "01000000002" };
  const refused = await pressSupportFixButton({ action: "undo", actorHrId: OWNER_HR, fixId: FIX_ID }, late.ports);
  assert.match(refused.text, /^The day to undo this ended/);
  assert.equal(late.record?.mobile, "01000000002");
  assert.equal(late.fix?.status, "approved");

  // A write that fails: the record and the decision are put back, and the person is told nothing.
  const failing = fixWorld();
  const writeOnce = failing.ports.applyMobile;
  let writes = 0;
  failing.ports.applyMobile = async (input) => {
    writes += 1;
    if (writes === 1) throw new Error("the record refused it");
    return writeOnce(input);
  };
  const failed = await pressSupportFixButton({ action: "approve", actorHrId: OWNER_HR, fixId: FIX_ID }, failing.ports);
  assert.equal(failing.record?.mobile, "01000000001", "🔴 the record is put back to what it held");
  assert.equal(failing.fix?.status, "proposed", "🔴 a write that failed leaves the request waiting, not approved");
  assert.equal(failing.fix?.decidedByHrId, null);
  assert.deepEqual(failing.told, [], "🔴 and the person is told nothing");
  assert.deepEqual(failing.audits, []);
  assert.match(failed.text, /could not be changed just now/);

  // And when even the put-back fails, he is told to look at the record before trying again.
  const stuck = fixWorld();
  stuck.failApply = true;
  const unsure = await pressSupportFixButton({ action: "approve", actorHrId: OWNER_HR, fixId: FIX_ID }, stuck.ports);
  assert.match(unsure.text, /did not finish\. Check it on their record/);
  assert.equal(stuck.fix?.status, "proposed");
  assert.deepEqual(stuck.told, []);

  // Do not approve: values wiped in the same move, the record untouched.
  const declined = fixWorld(fixOf({ field: "home_address", newValue: { address: "2 Test Road", area: "Test Area", city: "Test City" }, oldValue: { address: "1 Test Street", area: "Test Area", city: "Test City" } }));
  await pressSupportFixButton({ action: "reject", actorHrId: OWNER_HR, fixId: FIX_ID }, declined.ports);
  assert.deepEqual([declined.fix?.status, declined.fix?.newValue, declined.fix?.oldValue, declined.fix?.decidedByHrId], ["rejected", null, null, OWNER_HR]);
  assert.equal(declined.record?.address.address, "1 Test Street", "🔴 a refused address never reaches the record");
  assert.ok(!declined.log.includes("applyAddress"));
  assert.deepEqual(declined.told, ["fix_rejected"]);

  const gone = fixWorld(null);
  assert.equal((await pressSupportFixButton({ action: "approve", actorHrId: OWNER_HR, fixId: FIX_ID }, gone.ports)).text, "That request could not be found.");
}

function testWhatEachPlaceShows() {
  const fix = fixOf();
  const notice = supportFixNoticeText(fix);
  assert.ok(!`${notice.title} ${notice.message}`.includes("0100000000"), "🔴 HEADLINE 3: the bell's line names no value — a notification row is kept for ever");
  const card = supportFixCardText(fix);
  assert.match(card, /On the record now: 01000000001/);
  assert.match(card, /They sent: 01000000002/);

  // The Fixes tab: values while it waits or can be undone, words after.
  assert.deepEqual([supportFixView(fix, NOW).oldLine, supportFixView(fix, NOW).newLine], ["01000000001", "01000000002"]);
  const undoable = fixOf({ status: "approved", undoUntil: supportFixUndoUntil(NOW).toISOString() });
  assert.deepEqual(supportFixView(undoable, NOW).actions, ["undo"]);
  assert.equal(supportFixView(undoable, NOW).newLine, "01000000002");
  const later = new Date(NOW.getTime() + (SUPPORT_FIX_UNDO_HOURS + 1) * 3_600_000);
  assert.deepEqual([supportFixView(undoable, later).oldLine, supportFixView(undoable, later).newLine, supportFixView(undoable, later).actions], [null, null, []], "🔴 once its day is over the tab shows no value, whatever the row still holds");

  // The day, and what the watch wipes.
  assert.equal(supportFixCanUndo(undoable, NOW), true);
  assert.equal(supportFixCanUndo(undoable, later), false);
  assert.equal(supportFixWipeDue(undoable, later), true);
  assert.equal(supportFixWipeDue(fix, later), false, "a waiting request is never wiped: he has not read it yet");
  assert.equal(supportFixWipeDue(fixOf({ status: "rejected" }), NOW), true);

  // What the bot reads as an answer: the detail by its shape alone.
  assert.equal(parseSupportFixAnswer("mobile", "010 1234 5678"), "01012345678");
  assert.equal(parseSupportFixAnswer("mobile", "call me on 01012345678"), null, "a sentence is not the number");
  assert.equal(parseSupportFixAnswer("street", "12"), null, "a lone number is not a street");
  assert.equal(parseSupportFixAnswer("city", "Test City"), "Test City");
  assert.equal(parseSupportFixAnswer(null, "01012345678"), null);
}

function claudeWorld(values: { configured?: boolean; open?: SupportFixSession | null; used?: number } = {}) {
  const log: string[] = [];
  const session = (status: SupportFixSession["status"], extra: Partial<SupportFixSession> = {}): SupportFixSession =>
    ({ conversationId: "8a8a0000-0000-4000-8000-0000000000c1", createdAt: NOW.toISOString(), failCode: null, id: "8a8a0000-0000-4000-8000-0000000000d1", outageId: null, sessionId: null, sessionUrl: null, startedAt: null, startedByHrId: OWNER_HR, status, ...extra }) as SupportFixSession;
  let fired: string | null = null;
  let open = values.open ?? null;
  const ports: SupportClaudePorts = {
    async brief(tap) {
      log.push("brief");
      return tap.id === "8a8a0000-0000-4000-8000-0000000000ff" ? null : { input: { handoverLabel: "Something the bot has no answer for", kind: "ticket", lastGuide: null, said: "Mona at E-17 says the page broke, call 01012345678", ticket: "PS-1001", topic: "other" }, label: "ticket PS-1001" };
    },
    async claim() {
      log.push("claim");
      return session("claimed");
    },
    configured: () => values.configured !== false,
    async countSince(since) {
      log.push(`count:${since.toISOString()}`);
      return values.used ?? 0;
    },
    async findOpen() {
      return open;
    },
    async finish(_id, result) {
      log.push(result.ok ? "finish:started" : `finish:failed:${result.failCode}`);
      return result.ok ? session("started", { sessionId: result.sessionId, sessionUrl: result.sessionUrl }) : session("failed", { failCode: result.failCode });
    },
    async fire(text) {
      log.push("fire");
      fired = text;
      return { ok: true, sessionId: "session_test", sessionUrl: "https://claude.ai/code/session_test" };
    },
    now: () => NOW,
    // The database's own rule: a claim older than the limit and still unfinished is written as failed.
    async releaseStale(now) {
      if (open?.status !== "claimed" || open.createdAt >= supportClaudeClaimStaleBefore(now)) return 0;
      open = null;
      log.push("release:1");
      return 1;
    },
  };
  return { fired: () => fired, log, ports, session };
}

async function testAskClaude() {
  const tap = { id: "8a8a0000-0000-4000-8000-0000000000c1", source: "ticket" as const };

  const off = claudeWorld({ configured: false });
  assert.equal((await startSupportClaudeSession({ actorHrId: OWNER_HR, tap }, off.ports)).text, "The Claude task is not set up in Phoenix yet, so nothing was started.");
  assert.deepEqual(off.log, []);

  const started = claudeWorld();
  const answer = await startSupportClaudeSession({ actorHrId: OWNER_HR, tap }, started.ports);
  assert.ok(started.log.indexOf("claim") < started.log.indexOf("fire"), "🔴 HEADLINE 4: claimed before it is started, so two presses start one session");
  assert.equal(started.log.find((line) => line.startsWith("count:")), `count:${new Date(NOW.getTime() - 86_400_000).toISOString()}`, "the ceiling counts the last 24 hours");
  assert.deepEqual(answer.buttons.flat().map((button) => (button.kind === "link" ? button.url : null)), ["https://claude.ai/code/session_test"]);
  assert.match(answer.text, /Nothing is merged without your word\.$/);
  const brief = started.fired() ?? "";
  assert.ok(!brief.includes("01012345678") && !brief.includes("E-17"), `🔴 the brief names nobody: ${brief}`);
  assert.ok(brief.includes("PS-1001"));

  const open = claudeWorld({ open: claudeWorld().session("started", { sessionUrl: "https://claude.ai/code/session_open" }) });
  const second = await startSupportClaudeSession({ actorHrId: OWNER_HR, tap }, open.ports);
  assert.ok(!open.log.includes("fire"), "a second press gives the first one's link");
  assert.match(second.text, /already looking into/);

  // 🔴 A claim whose press never finished (the server stopped between the claim and the start) is taken over by
  // the next press; a claim made a moment ago is another press at work and starts nothing twice.
  const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  const atWork = claudeWorld({ open: claudeWorld().session("claimed", { createdAt: minutesAgo(SUPPORT_CLAUDE_CLAIM_STALE_MINUTES - 1) }) });
  assert.match((await startSupportClaudeSession({ actorHrId: OWNER_HR, tap }, atWork.ports)).text, /being started/);
  assert.ok(!atWork.log.includes("fire") && !atWork.log.includes("release:1"), "a fresh claim is left alone");
  const dead = claudeWorld({ open: claudeWorld().session("claimed", { createdAt: minutesAgo(SUPPORT_CLAUDE_CLAIM_STALE_MINUTES + 1) }) });
  const takenOver = await startSupportClaudeSession({ actorHrId: OWNER_HR, tap }, dead.ports);
  assert.ok(dead.log.includes("fire"), "🔴 a claim that never finished does not hold its ticket for ever");
  assert.ok(dead.log.indexOf("release:1") < dead.log.findIndex((line) => line.startsWith("count:")), "🔴 the dead claim is released before the day is counted");
  assert.match(takenOver.text, /^Claude is looking into/);
  // The database's own half, against the in-memory database: only an unfinished claim, and only an old one.
  const claims: StandIn = {
    tables: {
      support_bot_fix_sessions: [
        { conversation_id: "8a8a0000-0000-4000-8000-0000000000c1", created_at: minutesAgo(SUPPORT_CLAUDE_CLAIM_STALE_MINUTES + 1), fail_code: null, id: "dead", status: "claimed" },
        { conversation_id: "8a8a0000-0000-4000-8000-0000000000c2", created_at: minutesAgo(SUPPORT_CLAUDE_CLAIM_STALE_MINUTES - 1), fail_code: null, id: "at-work", status: "claimed" },
        { conversation_id: "8a8a0000-0000-4000-8000-0000000000c3", created_at: minutesAgo(600), fail_code: null, id: "started", status: "started" },
      ],
    },
  };
  await withPostgrestStandIn(claims, async () => {
    assert.equal(await releaseStaleSupportFixClaims(NOW), 1);
    assert.deepEqual(
      claims.tables.support_bot_fix_sessions!.map((row) => `${row.id}:${row.status}:${row.fail_code ?? ""}`),
      ["dead:failed:never_finished", "at-work:claimed:", "started:started:"],
      "🔴 a claim older than the limit is written as failed; a fresh claim and a started session are left alone",
    );
  });

  const full = claudeWorld({ used: SUPPORT_CLAUDE_SESSIONS_PER_DAY });
  const refused = await startSupportClaudeSession({ actorHrId: OWNER_HR, tap }, full.ports);
  assert.ok(!full.log.includes("claim") && !full.log.includes("fire"), `🔴 at ${SUPPORT_CLAUDE_SESSIONS_PER_DAY} in 24 hours nothing more is started`);
  assert.match(refused.text, /the most Phoenix allows/);

  const failing = claudeWorld();
  failing.ports.fire = async () => ({ code: "http_401", ok: false });
  const failed = await startSupportClaudeSession({ actorHrId: OWNER_HR, tap }, failing.ports);
  assert.deepEqual(failing.log.slice(-1), ["finish:failed:http_401"], "a refused start is kept as failed, so it does not count against the day");
  assert.match(failed.text, /refused the task's token/);

  const missing = claudeWorld();
  assert.equal((await startSupportClaudeSession({ actorHrId: OWNER_HR, tap: { id: "8a8a0000-0000-4000-8000-0000000000ff", source: "ticket" } }, missing.ports)).text, "That ticket could not be found.");

  // The words: no address, HR ID, long number or link survives; what went wrong does.
  assert.equal(supportClaudeWords("Mona E-17 mona@test.example says https://x.example/a broke, 01012345678"), "Mona [id] [address] says [link] broke, [number]");
  assert.ok(supportClaudeBrief({ errorCount: 9, firstSeenCairo: "6 Dec 2026, 14:00", kind: "outage", lastSeenCairo: "6 Dec 2026, 14:20", peopleCount: 3, screenKey: "phoenix_crm", screenLabel: "Phoenix CRM" }).includes("Phoenix CRM"));
}

async function testTheClaudeClient() {
  const URL_OK = "https://api.anthropic.com/v1/claude_code/routines/trig_test01/fire";
  const env = (url: string, token = "test-only-routine-token") => ({ PHOENIX_SUPPORT_FIX_FIRE_URL: url, PHOENIX_SUPPORT_FIX_TOKEN: token }) as unknown as NodeJS.ProcessEnv;

  assert.deepEqual(claudeCodeRoutineConfig(env(URL_OK)), { token: "test-only-routine-token", url: URL_OK });
  for (const bad of ["https://evil.example/v1/claude_code/routines/x/fire", "http://api.anthropic.com/v1/claude_code/routines/x/fire", "https://api.anthropic.com/v1/messages", `${URL_OK}?x=1`]) {
    assert.equal(claudeCodeRoutineConfig(env(bad)), null, `🔴 HEADLINE 5: only a task's own address is ever posted to (${bad})`);
  }
  assert.equal(claudeCodeRoutineConfig(env(URL_OK, "  ")), null);

  let sent: { headers: Record<string, string>; url: string } | null = null;
  const fetchOk = (async (url: string, init: RequestInit) => {
    sent = { headers: init.headers as Record<string, string>, url };
    return new Response(JSON.stringify({ claude_code_session_id: "session_test", claude_code_session_url: "https://claude.ai/code/session_test", type: "routine_fire" }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await fireClaudeCodeRoutine("look", { env: env(URL_OK), fetchImpl: fetchOk }), { ok: true, sessionId: "session_test", sessionUrl: "https://claude.ai/code/session_test" });
  assert.equal(sent!.headers["anthropic-beta"], CLAUDE_CODE_ROUTINE_BETA);
  assert.equal(sent!.headers.Authorization, "Bearer test-only-routine-token");

  const answering = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  assert.deepEqual(await fireClaudeCodeRoutine("look", { env: env(URL_OK), fetchImpl: answering(401, { error: "test-only-routine-token is wrong" }) }), { code: "http_401", ok: false });
  assert.deepEqual(await fireClaudeCodeRoutine("look", { env: env(URL_OK), fetchImpl: answering(200, { claude_code_session_id: "s", claude_code_session_url: "https://evil.example/s" }) }), { code: "bad_answer", ok: false }, "only a claude.ai address is ever kept as the session");
  const throwing = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  assert.deepEqual(await fireClaudeCodeRoutine("look", { env: env(URL_OK), fetchImpl: throwing }), { code: "network", ok: false }, "never throws");
  const slow = ((_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    })) as unknown as typeof fetch;
  assert.deepEqual(await fireClaudeCodeRoutine("look", { env: env(URL_OK), fetchImpl: slow, timeoutMs: 20 }), { code: "timeout", ok: false });
  assert.deepEqual(await fireClaudeCodeRoutine("look", { env: {} as NodeJS.ProcessEnv }), { code: "not_configured", ok: false });

  // A test account's start is answered and never sent: the dry run sees it as work, not a question.
  assert.equal(isClaudeCodeWorkAddress(new URL(URL_OK)), true);
  assert.equal(isClaudeCodeWorkAddress(new URL("https://api.anthropic.com/v1/messages")), false, "a question to Claude stays a question");

  // The client is not a model call: it never reads the AI key, and it lives behind the one door.
  const code = stripComments(readFileSync("src/lib/ai/claude-code-routine.ts", "utf8"));
  assert.ok(!/ANTHROPIC_API_KEY/.test(code), "🔴 the Claude task's own token, never the AI key");
  assert.ok(!/console\.|logError|logInfo/.test(code), "🔴 nothing in the client logs, so the token can never reach a log");
}

export async function runSupportBotFixesTests(): Promise<void> {
  await testARequestIsSavedBeforeHeIsTold();
  await testApproveUndoAndDoNotApprove();
  testWhatEachPlaceShows();
  await testAskClaude();
  await testTheClaudeClient();
}
