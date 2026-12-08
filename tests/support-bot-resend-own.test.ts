import assert from "node:assert/strict";

import { SUPPORT_GUIDES, supportGuideFingerprint, type SupportGuideApproval } from "../src/lib/support-bot/guides.ts";
import { SUPPORT_JOINER_GUIDE_KEYS } from "../src/lib/support-bot/guides-joiner.ts";
import { invalidateSupportOutageCache, tellSupportWriterOfOutages, type SupportOutagePorts } from "../src/lib/support-bot/outage.ts";
import {
  claimOwedSupportOutreach,
  finishSupportOutreach,
  type SupportConnectedPerson,
  type SupportOutage,
  type SupportOutreach,
  type SupportOutreachClaim,
  type SupportOutreachFinish,
  type SupportOutreachKind,
} from "../src/lib/support-bot/outreach-store.ts";
import { runSupportOutreach, type SupportOutreachPorts } from "../src/lib/support-bot/outreach.ts";
import { invalidateSupportGuideApprovalsCache } from "../src/lib/support-bot/owner-store.ts";
import { supportOutreachStatusText } from "../src/lib/support-bot/report-admin.ts";
import { liveSupportOwnResendPorts, runSupportOwnResend, type SupportOwnResendResult } from "../src/lib/support-bot/resend-outreach.ts";
import {
  SUPPORT_OWN_MESSAGE_KINDS,
  SUPPORT_RESEND_BATCH,
  SUPPORT_RESEND_FAILURES_PER_FIRE,
  SUPPORT_RESEND_MINUTES,
  parseSupportOwnResendPayload,
  supportOutreachHourOf,
  supportOwnMessageKeepsHours,
  supportOwnMessageKind,
  supportOwnResendPlan,
  supportOwnResendVerdict,
  supportResendIsOver,
  type SupportOwnMessageKind,
} from "../src/lib/support-bot/rules.ts";
import type { SupportReturnedRequest } from "../src/lib/support-bot/self-service-live.ts";
import { invalidateSupportWordingCache, type SupportPerson } from "../src/lib/support-bot/store.ts";
import type { SupportBotSendInput, SupportBotSendResult } from "../src/lib/support-bot/telegram-api.ts";
import { SUPPORT_WATCH_STATE_SETTING, runSupportWatch, supportWatchHourStamp } from "../src/lib/support-bot/watch.ts";
import { outboundCalls, withPostgrestStandIn, writesTo, type RpcAnswer, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — a message the bot STARTED ITSELF is sent again later (owner, 8 Dec 2026: "make Phoenix
// Support send its own lost messages again too").
//
// A reminder of a returned request, a new joiner's page, an outage notice and "it works again" were one
// sending each: claimed by a key, and on a failure kept as failed for good. Run here against the in-memory
// PostgREST (tests/support/postgrest-stand-in.ts): the real store and the real watch part, with Telegram the
// one thing answered by hand, and the person's returned requests (the action center's own read) given.
//
//   1. The rules: what is kept, and when a lost message of the bot's own is still worth sending.
//   2. The first sending keeps it: a failure that can clear keeps the text and what it was about — on the
//      FIRST row when one message rode on several — and a refusal that would come back the same keeps nothing.
//   3. A notice Telegram would not take stays owed while Telegram is unwell, reaches the person on a later
//      fire exactly as it was written, and then counts among the people told.
//   4. What ends it: its hour, a notice that is off, a page no longer approved, a request no longer returned,
//      a person no longer served, a refusal that will not clear, and anything unreadable.
//   5. What makes it wait: a reminder or a joiner's page outside the bot's hours, a fact that could not be
//      read, and another fire's claim.
//   6. A reminder that named several requests is one message: its other rows are marked with it.
//   7. One fire sends a message, never two; a fire stops after three, counted with the replies' pass.
//   8. A dry run sends nothing and writes nothing.
//   9. The watch runs it on every fire, after the lost replies, and its log line is counts.
//  10. The Report tab says "not delivered yet" while it is still tried, and "on a later try" when it arrived.
// ─────────────────────────────────────────────────────────────────────────────

const SUPPORT_KEY = "test-only-support-bot-key";
const OPTIONS = { env: { TELEGRAM_SUPPORT_BOT_TOKEN: SUPPORT_KEY }, resets: [invalidateSupportWordingCache, invalidateSupportGuideApprovalsCache] };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** 11:00 in Cairo on a Tuesday: inside the hours the bot may write first in. */
const NOW = Date.parse("2026-12-08T09:00:00.000Z");
/** 20:00 in Cairo the same Tuesday: outside them. */
const EVENING = Date.parse("2026-12-08T18:00:00.000Z");
/** 11:00 in Cairo on a Friday. */
const FRIDAY = Date.parse("2026-12-11T09:00:00.000Z");
const iso = (at: number) => new Date(at).toISOString();

const PERSON = { chat: "900003", hrId: "ZZ-9003", name: "Test Person Three" };
const OUTAGE = "0a0b0c0d-0000-4000-8000-000000000001";
const SLOW = "Too Many Requests: retry after 30";
const BLOCKED = "Forbidden: bot was blocked by the user";
const GUIDE = SUPPORT_GUIDES.find((guide) => guide.key === SUPPORT_JOINER_GUIDE_KEYS[0])!;
const LEAVE = "vacation:1001";
const EXPENSE = "expenses:2002";

// ── Telegram, answered by hand ──

type Sent = { chat_id?: unknown; reply_markup?: unknown; text?: unknown };
type Telegram = { answer: "blocked" | "slow_down" | "takes"; took: Sent[] };

function telegramOf(telegram: Telegram) {
  return (seen: Seen): RpcAnswer | null => {
    if (seen.target !== "api.telegram.org") return null;
    telegram.took.push((seen.body ?? {}) as Sent);
    if (telegram.answer === "takes") return { body: { ok: true, result: { message_id: 4242 } }, status: 200 };
    // A wait past ten seconds ends the sender's own tries at once (telegram-api.ts), so one offer is one call.
    if (telegram.answer === "slow_down") return { body: { description: SLOW, error_code: 429, ok: false, parameters: { retry_after: 30 } }, status: 429 };
    return { body: { description: BLOCKED, error_code: 403, ok: false }, status: 403 };
  };
}

// ── The rows ──

type Owed = {
  also?: string[];
  at?: number;
  chat?: string | null;
  claimedAt?: number | null;
  guide?: string | null;
  hrId?: string;
  id: string;
  kind?: SupportOwnMessageKind | "returned_seen";
  outage?: string | null;
  payload?: unknown;
  requests?: string[];
  text?: string;
  tries?: number;
  until?: number;
};

/** A message of the bot's own that Telegram did not take 20 minutes ago, kept to be offered again. */
function owed(values: Owed): Row {
  const kind = values.kind ?? "outage";
  const at = values.at ?? NOW - 20 * MINUTE;
  const text = values.text ?? `The words of ${values.id}.`;
  const aboutAnOutage = kind === "outage" || kind === "outage_over";
  return {
    chat_id: values.chat !== undefined ? values.chat : PERSON.chat,
    created_at: iso(at),
    dedupe_key: `${kind}:${values.id}`,
    detail: "Payslips",
    hr_id: values.hrId ?? PERSON.hrId,
    id: values.id,
    kind,
    outage_id: values.outage !== undefined ? values.outage : aboutAnOutage ? OUTAGE : null,
    person_name: PERSON.name,
    resend_claimed_at: values.claimedAt == null ? null : iso(values.claimedAt),
    resend_payload: values.payload !== undefined ? values.payload : { also: values.also ?? [], guide: values.guide ?? null, requests: values.requests ?? [], text },
    resend_tries: values.tries ?? 0,
    resend_until: iso(values.until ?? at + SUPPORT_RESEND_MINUTES * MINUTE),
    resent_at: null,
    send_error: SLOW,
    sent_at: null,
    status: "failed",
  };
}

function outage(values: Row = {}): Row {
  return {
    announced_at: iso(NOW - 25 * MINUTE),
    created_at: iso(NOW - 40 * MINUTE),
    decided_at: iso(NOW - 25 * MINUTE),
    ended_at: null,
    ended_by: null,
    error_count: 9,
    first_seen_at: iso(NOW - 50 * MINUTE),
    id: OUTAGE,
    last_seen_at: iso(NOW - 30 * MINUTE),
    people_count: 3,
    screen_key: "payslips",
    screen_label: "Payslips",
    status: "announced",
    told_count: 0,
    ...values,
  };
}

const account = (hrId: string, values: Row = {}): Row => ({ hr_id: hrId, is_active: true, is_test_persona: false, login_id: `test.${hrId.toLowerCase()}`, name: `Test ${hrId}`, role: "Employee", ...values });
const APPROVED: Row[] = [{ approved_fingerprint: supportGuideFingerprint(GUIDE), body_ar: null, body_en: null, guide_key: GUIDE.key }];

function world(input: { approvals?: Row[]; messages?: Row[]; outages?: Row[]; outreach: Row[]; people?: Row[]; settings?: Row[]; tickets?: Row[] }, telegram: Telegram): StandIn {
  return {
    outbound: telegramOf(telegram),
    tables: {
      app_auth_users: input.people ?? [account(PERSON.hrId, { name: PERSON.name })],
      audit_logs: [],
      employees: [],
      support_bot_conversations: input.tickets ?? [],
      support_bot_guide_approvals: input.approvals ?? [],
      support_bot_identities: [],
      support_bot_messages: input.messages ?? [],
      support_bot_outages: input.outages ?? [outage()],
      support_bot_outreach: input.outreach,
      support_bot_settings: input.settings ?? [],
      support_bot_wording: [],
    },
  };
}

const row = (standIn: StandIn, id: string): Row => {
  const found = standIn.tables.support_bot_outreach?.find((candidate) => candidate.id === id);
  assert.ok(found, `control: the message ${id} is in the table`);
  return found;
};
/** What a row still holds of the resend. */
const state = (standIn: StandIn, id: string) => {
  const found = row(standIn, id);
  return { late: found.resent_at != null, owed: found.resend_until != null, payload: found.resend_payload != null, reason: found.send_error ?? null, status: found.status };
};
const GIVEN_UP = { late: false, owed: false, payload: false, reason: SLOW, status: "failed" };
const STILL_OWED = { late: false, owed: true, payload: true, reason: SLOW, status: "failed" };
const DELIVERED = { late: true, owed: false, payload: false, reason: null, status: "sent" };

const returnedOf = (keys: readonly string[]): SupportReturnedRequest[] => keys.map((key) => ({ key, line: { status: "Returned for changes", submittedOn: "2026-12-01", title: key } }));

/**
 * One fire of the resend against a world, at `NOW` unless told otherwise. `returned`: the keys of the
 * person's requests that are returned right now (null: the list could not be read).
 */
async function fire(standIn: StandIn, options: { dryRun?: boolean; failedAlready?: number; now?: number; returned?: readonly string[] | null } = {}) {
  let result: SupportOwnResendResult | null = null;
  const returned = options.returned === undefined ? [] : options.returned;
  const seen = await withPostgrestStandIn(
    standIn,
    async () => {
      result = await runSupportOwnResend(
        { dryRun: options.dryRun, failedAlready: options.failedAlready, now: new Date(options.now ?? NOW) },
        { ...liveSupportOwnResendPorts(), returnedRequests: async () => (returned ? returnedOf(returned) : null) },
      );
    },
    OPTIONS,
  );
  assert.ok(result, "control: the fire answered");
  return { result: result as SupportOwnResendResult, seen };
}
const counts = (values: Partial<SupportOwnResendResult>): SupportOwnResendResult => ({ delivered: 0, dryRun: false, ended: 0, owed: 1, stillOwed: 0, waiting: 0, ...values });

// ── 1. The rules ──

function testTheRules() {
  assert.deepEqual([...SUPPORT_OWN_MESSAGE_KINDS].sort(), ["joiner_guide", "outage", "outage_over", "returned_reminder"], "🔴 HEADLINE 1: the four messages the bot writes first to an employee, and no other");
  assert.equal(supportOwnMessageKind("returned_seen"), null, "a first-sight note is a note, never a message: it is never sent");
  assert.equal(supportOwnMessageKind("outage"), "outage");
  assert.deepEqual(
    SUPPORT_OWN_MESSAGE_KINDS.filter(supportOwnMessageKeepsHours).sort(),
    ["joiner_guide", "returned_reminder"],
    "🔴 HEADLINE 1: a reminder and a joiner's page keep the bot's own hours on a later try; the two outage messages go on his tap at any hour",
  );

  // What is kept.
  const at = new Date(NOW);
  assert.deepEqual(
    supportOwnResendPlan({ mayPass: true, ok: false }, { also: ["b"], requests: [LEAVE, EXPENSE], text: "Two requests wait for you." }, at),
    { also: ["b"], guide: null, requests: [LEAVE, EXPENSE], text: "Two requests wait for you.", until: iso(NOW + 60 * MINUTE) },
    "🔴 HEADLINE 1: a message that failed in a way that can clear is kept whole, for ONE HOUR — the same hour as a lost reply",
  );
  assert.equal(supportOwnResendPlan({ ok: true }, { text: "x" }, at), null, "a delivered message owes nothing");
  assert.equal(supportOwnResendPlan({ ok: false }, { text: "x" }, at), null, "🔴 HEADLINE 1: a refusal that would only come back the same (a blocked bot, a missing chat) is never kept");
  assert.equal(supportOwnResendPlan({ mayPass: true, ok: false }, { text: "  " }, at), null, "nothing to send is nothing owed");

  // What is read back: nothing unreadable is ever sent.
  assert.deepEqual(parseSupportOwnResendPayload({ text: "Hello." }), { also: [], guide: null, requests: [], text: "Hello." });
  assert.deepEqual(parseSupportOwnResendPayload({ also: ["b"], guide: "g", requests: [LEAVE], text: "Hello." }), { also: ["b"], guide: "g", requests: [LEAVE], text: "Hello." });
  for (const [why, value] of [
    ["nothing", null],
    ["a list", [{ text: "x" }]],
    ["no words", { text: "  " }],
    ["words that are not text", { text: 7 }],
    ["requests that are not a list", { requests: "all", text: "x" }],
    ["a request that is not a key", { requests: [7], text: "x" }],
    ["other rows that are not ids", { also: [""], text: "x" }],
    ["a page that is not a key", { guide: 7, text: "x" }],
  ] as Array<[string, unknown]>) {
    assert.equal(parseSupportOwnResendPayload(value), null, `not a kept message: ${why}`);
  }

  // When it is offered.
  const until = iso(NOW + 40 * MINUTE);
  const verdict = (kind: SupportOwnMessageKind, values: Partial<Parameters<typeof supportOwnResendVerdict>[0]> = {}) =>
    supportOwnResendVerdict({ allowedNow: true, kind, now: at, payload: { requests: [LEAVE, EXPENSE] }, until, ...values });
  assert.equal(supportResendIsOver(until, at), false);
  assert.equal(supportResendIsOver(iso(NOW), at), true, "the last moment itself is past it");
  assert.equal(supportResendIsOver("soon", at), true, "an hour that cannot be read has passed");
  for (const kind of SUPPORT_OWN_MESSAGE_KINDS) assert.equal(verdict(kind, { guideLive: true, noticeOn: true, returned: [LEAVE], until: iso(NOW) }), "expired", `${kind}: past its hour, whatever else is true`);

  assert.deepEqual(
    [verdict("outage", { noticeOn: true }), verdict("outage", { noticeOn: false }), verdict("outage", { noticeOn: null }), verdict("outage")],
    ["send", "stale", "wait", "wait"],
    "🔴 HEADLINE 1: an outage notice is sent late only while that notice is still on — “it is not you” never arrives after the screen works again",
  );
  assert.equal(verdict("outage", { allowedNow: false, noticeOn: true }), "send", "and at any hour, as on his own tap");
  assert.equal(verdict("outage_over", { allowedNow: false }), "send", "“it works again” stays true: always, inside its hour");

  assert.deepEqual(
    [verdict("joiner_guide", { guideLive: true }), verdict("joiner_guide", { guideLive: false }), verdict("joiner_guide", { guideLive: null })],
    ["send", "stale", "wait"],
    "🔴 HEADLINE 1: a joiner's page is sent late only while he still approves it as it stands",
  );
  assert.deepEqual(
    [verdict("returned_reminder", { returned: [EXPENSE] }), verdict("returned_reminder", { returned: ["vacation:9"] }), verdict("returned_reminder", { returned: [] }), verdict("returned_reminder", { returned: null })],
    ["send", "stale", "stale", "wait"],
    "🔴 HEADLINE 1: a reminder is sent late while at least one request it named is still returned, and an unread list waits — nothing is sent or given up on a guess",
  );
  assert.deepEqual(
    [verdict("returned_reminder", { allowedNow: false, returned: [LEAVE] }), verdict("joiner_guide", { allowedNow: false, guideLive: true })],
    ["wait", "wait"],
    "🔴 HEADLINE 1: outside 09:00 to 17:00 Cairo, or on a Friday, a reminder and a joiner's page WAIT — a later try never breaks the hours the first one kept",
  );
}

// ── 2. The first sending keeps it ──

type Finished = { id: string; result: SupportOutreachFinish };
const NAMES = ["Zero", "One", "Two", "Three", "Four", "Five"];
const HR = (n: number): string => `ZZ-91${String(n).padStart(2, "0")}`;
const CHAT = (n: number): string => `9100${String(n).padStart(2, "0")}`;
const someone = (n: number): SupportPerson => ({ firstName: "Test", fullName: `Test Person ${NAMES[n]}`, hrId: HR(n) });
/** A Cairo weekday at the person's own hour (December: UTC+2). 7 Dec 2026 is a Monday. */
const atOwnHour = (hrId: string, day = 7): Date => new Date(Date.UTC(2026, 11, day, supportOutreachHourOf(hrId) - 2, 7));

type FirstWorld = {
  answer: SupportBotSendResult;
  approvals: Map<string, SupportGuideApproval>;
  claims: Array<{ at: number; claim: SupportOutreachClaim; id: string }>;
  connected: SupportConnectedPerson[];
  finished: Finished[];
  hired: Map<string, string>;
  now: Date;
  ports: SupportOutreachPorts;
  returned: SupportReturnedRequest[];
  sent: SupportBotSendInput[];
};

function makeFirstWorld(now: Date): FirstWorld {
  const first: FirstWorld = { answer: { messageId: "1", ok: true }, approvals: new Map(), claims: [], connected: [], finished: [], hired: new Map(), now, ports: null as unknown as SupportOutreachPorts, returned: [], sent: [] };
  const asOutreach = (entry: FirstWorld["claims"][number]): SupportOutreach => ({
    chatId: entry.claim.chatId ?? null,
    createdAt: iso(entry.at),
    dedupeKey: entry.claim.dedupeKey,
    detail: entry.claim.detail ?? null,
    hrId: entry.claim.hrId,
    id: entry.id,
    kind: entry.claim.kind,
    outageId: null,
    personName: entry.claim.personName ?? null,
    sendError: null,
    sentAt: null,
    status: entry.claim.noted ? "noted" : "claimed",
  });
  first.ports = {
    approvals: async () => first.approvals,
    async claim(claim) {
      if (first.claims.some((entry) => entry.claim.dedupeKey === claim.dedupeKey)) return null;
      const id = `claim-${first.claims.length + 1}`;
      first.claims.push({ at: first.now.getTime(), claim, id });
      return id;
    },
    connected: async () => first.connected.map((entry) => ({ ...entry })),
    async finish(id, result) {
      first.finished.push({ id, result });
    },
    forgetSeen: async () => undefined,
    hireDate: async (hrId) => first.hired.get(hrId) ?? null,
    loadPerson: async (hrId) => someone(Number(hrId.slice(-2))),
    ofPerson: async (hrId, kind: SupportOutreachKind) => first.claims.filter((entry) => entry.claim.hrId === hrId && entry.claim.kind === kind).map(asOutreach),
    phoenixUrl: (path) => `https://phoenix.example.test${path}`,
    returnedRequests: async () => first.returned,
    async send(input) {
      first.sent.push(input);
      return first.answer;
    },
    wording: async () => new Map(),
  };
  return first;
}

/** The hour a plan made a moment ago runs to: about an hour from the real clock. */
const anHourFromNow = (until: string | undefined): boolean => Math.abs(Date.parse(until ?? "") - (Date.now() + SUPPORT_RESEND_MINUTES * MINUTE)) < MINUTE;

async function testTheFirstSendingKeepsIt() {
  // A reminder that names two requests is ONE message riding on two claimed rows.
  {
    const first = makeFirstWorld(atOwnHour(HR(1)));
    first.connected = [{ chatId: CHAT(1), hrId: HR(1), language: "en" }];
    first.returned = returnedOf([LEAVE, EXPENSE]);
    await runSupportOutreach({ now: first.now }, first.ports);
    assert.equal(first.sent.length, 0, "control: the day they are first seen returned, nobody is written to");
    first.now = atOwnHour(HR(1), 8);
    first.answer = { error: SLOW, mayPass: true, ok: false };
    await runSupportOutreach({ now: first.now }, first.ports);
    assert.equal(first.sent.length, 1, "control: one message for the two requests");
    const reminders = first.claims.filter((entry) => entry.claim.kind === "returned_reminder").map((entry) => entry.id);
    assert.equal(reminders.length, 2, "control: each request claimed by a row of its own");
    assert.deepEqual(first.finished.map((entry) => [entry.id, entry.result.ok, entry.result.error]), reminders.map((id) => [id, false, SLOW]));
    const kept = first.finished[0]!.result.owed;
    assert.deepEqual(
      { also: kept?.also, guide: kept?.guide, requests: kept?.requests, text: kept?.text },
      { also: [reminders[1]], guide: null, requests: [LEAVE, EXPENSE], text: first.sent[0]!.text },
      "🔴 HEADLINE 2: a reminder Telegram did not take is kept as it was written, with the requests it named and the other row that rode in it",
    );
    assert.ok(anHourFromNow(kept?.until), "for one hour from its first sending");
    assert.equal(first.finished[1]!.result.owed ?? null, null, "🔴 HEADLINE 2: ONE row holds the message — its second row is never a second message to send");
  }

  // A refusal that would only come back the same keeps nothing; a delivered one owes nothing.
  for (const answer of [{ error: BLOCKED, ok: false }, { messageId: "7", ok: true }] as SupportBotSendResult[]) {
    const first = makeFirstWorld(atOwnHour(HR(1)));
    first.connected = [{ chatId: CHAT(1), hrId: HR(1), language: "en" }];
    first.returned = returnedOf([LEAVE]);
    await runSupportOutreach({ now: first.now }, first.ports);
    first.now = atOwnHour(HR(1), 8);
    first.answer = answer;
    await runSupportOutreach({ now: first.now }, first.ports);
    assert.equal(first.finished.length, 1, "control: the reminder was offered");
    assert.equal(first.finished[0]!.result.owed ?? null, null, `🔴 HEADLINE 2: nothing is kept to send again after ${answer.ok ? "a message that arrived" : "a blocked bot"}`);
  }

  // A new joiner's page keeps which page it was.
  {
    const first = makeFirstWorld(atOwnHour(HR(3)));
    first.connected = [{ chatId: CHAT(3), hrId: HR(3), language: "en" }];
    first.hired.set(HR(3), "2026-12-03");
    first.approvals = new Map(SUPPORT_JOINER_GUIDE_KEYS.map((key) => [key, { bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(SUPPORT_GUIDES.find((guide) => guide.key === key)!) }]));
    first.answer = { error: SLOW, mayPass: true, ok: false };
    await runSupportOutreach({ now: first.now }, first.ports);
    assert.equal(first.sent.length, 1, "control: the first page was offered");
    const kept = first.finished[0]!.result.owed;
    assert.deepEqual(
      { also: kept?.also, guide: kept?.guide, requests: kept?.requests, text: kept?.text },
      { also: [], guide: SUPPORT_JOINER_GUIDE_KEYS[0], requests: [], text: first.sent[0]!.text },
      "🔴 HEADLINE 2: a joiner's page Telegram did not take is kept with its page's key, so a later try can ask whether he still approves it",
    );
  }

  // An outage notice, told to somebody who writes in while it is on.
  {
    invalidateSupportOutageCache();
    const sent: SupportBotSendInput[] = [];
    const finished: Finished[] = [];
    const on: SupportOutage = { announcedAt: iso(NOW), createdAt: iso(NOW), decidedAt: iso(NOW), endedAt: null, endedBy: null, errorCount: 9, firstSeenAt: iso(NOW), id: OUTAGE, lastSeenAt: iso(NOW), peopleCount: 3, screenKey: "payslips", screenLabel: "Payslips", status: "announced", toldCount: 0 };
    const unused = (name: string) => async (): Promise<never> => {
      throw new Error(`control: the outage port ${name} is not part of telling a writer`);
    };
    const ports = {
      claim: async () => "claim-1",
      connected: unused("connected"),
      create: unused("create"),
      async finish(id: string, result: SupportOutreachFinish) {
        finished.push({ id, result });
      },
      get: unused("get"),
      listOpen: async () => [on],
      listRecent: unused("listRecent"),
      listTold: unused("listTold"),
      loadErrors: unused("loadErrors"),
      loadPerson: unused("loadPerson"),
      move: unused("move"),
      noteSighting: unused("noteSighting"),
      propose: unused("propose"),
      refreshTold: async () => 0,
      async send(input: SupportBotSendInput): Promise<SupportBotSendResult> {
        sent.push(input);
        return { error: SLOW, mayPass: true, ok: false };
      },
      wording: async () => new Map(),
    } as unknown as SupportOutagePorts;
    assert.equal(await tellSupportWriterOfOutages({ chatId: CHAT(2), language: "en", person: someone(2) }, ports), 0, "control: the notice did not reach them");
    invalidateSupportOutageCache();
    assert.equal(sent.length, 1, "control: it was offered once");
    const kept = finished[0]?.result.owed;
    assert.deepEqual(
      { also: kept?.also, guide: kept?.guide, requests: kept?.requests, text: kept?.text },
      { also: [], guide: null, requests: [], text: sent[0]!.text },
      "🔴 HEADLINE 2: an outage notice Telegram did not take is kept as it was written",
    );
    assert.ok(anHourFromNow(kept?.until));
  }

  // The store: what "kept" is on the row.
  {
    const standIn = world({ outreach: [{ id: "c-1", kind: "outage", status: "claimed" }, { id: "c-2", kind: "outage", status: "claimed" }, { id: "c-3", kind: "outage", status: "claimed" }] }, { answer: "takes", took: [] });
    const until = iso(NOW + 60 * MINUTE);
    await withPostgrestStandIn(
      standIn,
      async () => {
        await finishSupportOutreach("c-1", { error: SLOW, ok: false, owed: { also: ["c-9"], guide: null, requests: [LEAVE], text: "The notice.", until } });
        await finishSupportOutreach("c-2", { error: BLOCKED, ok: false });
        await finishSupportOutreach("c-3", { ok: true, owed: { also: [], guide: null, requests: [], text: "The notice.", until } });
      },
      OPTIONS,
    );
    assert.deepEqual(
      [row(standIn, "c-1").status, row(standIn, "c-1").send_error, row(standIn, "c-1").resend_until, row(standIn, "c-1").resend_payload],
      ["failed", SLOW, until, { also: ["c-9"], guide: null, requests: [LEAVE], text: "The notice." }],
      "🔴 HEADLINE 2: an owed message stays “failed”, with what was offered and the hour it runs to",
    );
    assert.deepEqual([row(standIn, "c-2").status, row(standIn, "c-2").resend_until ?? null, row(standIn, "c-2").resend_payload ?? null], ["failed", null, null], "a plain failure keeps nothing");
    assert.deepEqual([row(standIn, "c-3").status, row(standIn, "c-3").resend_until ?? null, row(standIn, "c-3").resend_payload ?? null], ["sent", null, null], "a message that arrived is never left owed");
  }
}

// ── 3. A notice arrives late ──

async function testANoticeArrivesLate() {
  const telegram: Telegram = { answer: "slow_down", took: [] };
  const standIn = world(
    {
      // Two colleagues got the notice at once; a claim that never finished is nobody's to send.
      outreach: [
        owed({ id: "o-1", text: "It is not you: Payslips is not opening for several people." }),
        { ...owed({ id: "o-told-1" }), resend_payload: null, resend_until: null, send_error: null, sent_at: iso(NOW - 20 * MINUTE), status: "sent" },
        { ...owed({ id: "o-told-2" }), resend_payload: null, resend_until: null, send_error: null, sent_at: iso(NOW - 20 * MINUTE), status: "sent" },
        { ...owed({ id: "o-unfinished" }), resend_payload: null, resend_until: null, send_error: null, status: "claimed" },
      ],
    },
    telegram,
  );

  const first = await fire(standIn);
  assert.deepEqual(first.result, counts({ stillOwed: 1 }), "🔴 HEADLINE 3: only a message still owed is read — one that arrived, and a claim that never finished, are not");
  assert.equal(telegram.took.length, 1, "it was offered once");
  assert.deepEqual(state(standIn, "o-1"), STILL_OWED, "🔴 HEADLINE 3: Telegram is still unwell, so the notice stays owed");
  assert.deepEqual([row(standIn, "o-1").resend_tries, row(standIn, "o-1").resend_claimed_at], [1, null], "the try is counted and its claim let go for the next fire");
  assert.equal(standIn.tables.support_bot_outages![0]!.told_count, 0);

  telegram.answer = "takes";
  telegram.took = [];
  const second = await fire(standIn, { now: NOW + 10 * MINUTE });
  assert.deepEqual(second.result, counts({ delivered: 1 }));
  assert.deepEqual(
    telegram.took.map((sent) => [String(sent.chat_id), sent.text]),
    [[PERSON.chat, "It is not you: Payslips is not opening for several people."]],
    "🔴 HEADLINE 3: what reaches the person on a later fire is exactly what was kept — to their chat, never a text written again",
  );
  assert.deepEqual(state(standIn, "o-1"), DELIVERED, "🔴 HEADLINE 3: it is marked sent, late, and what was kept to send it is emptied");
  assert.equal(row(standIn, "o-1").sent_at, row(standIn, "o-1").resent_at);
  assert.equal(standIn.tables.support_bot_outages![0]!.told_count, 3, "🔴 HEADLINE 3: the person now counts among those told — so “it works again” reaches them too");

  telegram.took = [];
  const third = await fire(standIn, { now: NOW + 20 * MINUTE });
  assert.deepEqual(third.result, counts({ owed: 0 }), "and it is not offered again");
  assert.equal(telegram.took.length, 0);

  // A table full of messages that arrived long ago: the one still owed is found behind all of them.
  {
    const behind: Telegram = { answer: "takes", took: [] };
    const arrived = Array.from({ length: SUPPORT_RESEND_BATCH + 5 }, (_, n) => ({
      ...owed({ at: NOW - 3 * HOUR - n * MINUTE, id: `arrived-${n}` }),
      resend_payload: null,
      resend_until: null,
      send_error: null,
      sent_at: iso(NOW - 3 * HOUR),
      status: "sent",
    }));
    const full = world({ outreach: [...arrived, owed({ id: "late", text: "The late one." })] }, behind);
    assert.deepEqual((await fire(full)).result, counts({ delivered: 1 }), "🔴 HEADLINE 3: a fire asks the database for the OWED messages only — twenty-five older rows that arrived do not use up its twenty and hide the one still owed");
    assert.deepEqual(behind.took.map((sent) => sent.text), ["The late one."]);
  }

  // “It works again” owes its truth to nothing: it is sent late even with the outage long ended.
  {
    const over: Telegram = { answer: "takes", took: [] };
    const ended = world({ outages: [outage({ ended_at: iso(NOW - 21 * MINUTE), ended_by: "owner", status: "ended" })], outreach: [owed({ id: "v-1", kind: "outage_over", text: "Payslips works again." })] }, over);
    assert.deepEqual((await fire(ended, { now: EVENING - 9 * HOUR + 10 * MINUTE })).result, counts({ delivered: 1 }));
    assert.deepEqual(over.took.map((sent) => sent.text), ["Payslips works again."]);
    assert.equal(ended.tables.support_bot_outages![0]!.told_count, 0, "and it is not a notice: the count of people told the notice is left alone");
  }
}

// ── 4. What ends it ──

async function testWhatEndsIt() {
  const cases: Array<{ approvals?: Row[]; message: Row; outages?: Row[]; people?: Row[]; returned?: readonly string[] | null; what: string }> = [
    { message: owed({ at: NOW - 61 * MINUTE, id: "m" }), what: "its hour has passed" },
    { message: owed({ id: "m", until: NOW }), what: "the last moment for a new try is now" },
    { message: owed({ id: "m" }), outages: [outage({ ended_at: iso(NOW - MINUTE), ended_by: "owner", status: "ended" })], what: "he pressed “It is fixed” on the notice" },
    { message: owed({ id: "m" }), outages: [outage({ status: "dismissed" })], what: "a notice that is not on" },
    { message: owed({ id: "m" }), outages: [], what: "a notice whose outage is gone" },
    { message: owed({ id: "m", outage: null }), what: "a notice that names no outage" },
    { message: owed({ guide: GUIDE.key, id: "m", kind: "joiner_guide" }), what: "a joiner's page he has not approved (or withdrew since)" },
    { approvals: [{ ...APPROVED[0], approved_fingerprint: "an-older-text" }], message: owed({ guide: GUIDE.key, id: "m", kind: "joiner_guide" }), what: "a joiner's page rewritten since he approved it" },
    { approvals: APPROVED, message: owed({ id: "m", kind: "joiner_guide" }), what: "a joiner's page that names no page" },
    { message: owed({ id: "m", kind: "returned_reminder", requests: [LEAVE] }), returned: [], what: "a reminder of a request that is no longer returned" },
    { message: owed({ id: "m", kind: "returned_reminder", requests: [LEAVE] }), returned: [EXPENSE], what: "a reminder whose request moved on, though another is returned" },
    { message: owed({ id: "m" }), people: [account(PERSON.hrId, { is_active: false })], what: "a person whose login was switched off" },
    { message: owed({ id: "m" }), people: [account(PERSON.hrId, { is_test_persona: true })], what: "a test account" },
    { message: owed({ id: "m" }), people: [], what: "a person with no account" },
    { message: owed({ chat: null, id: "m" }), what: "a message with no chat to send it to" },
    { message: owed({ id: "m", payload: { text: "  " } }), what: "a kept message with no words" },
    { message: owed({ id: "m", payload: null }), what: "a kept message with nothing kept" },
    { message: owed({ id: "m", kind: "returned_seen" }), what: "a row that is not a message at all" },
  ];
  for (const entry of cases) {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ approvals: entry.approvals, outages: entry.outages, outreach: [entry.message], people: entry.people }, telegram);
    const { result } = await fire(standIn, { returned: entry.returned });
    assert.deepEqual(result, counts({ ended: 1 }), `🔴 HEADLINE 4: given up — ${entry.what}`);
    assert.equal(telegram.took.length, 0, `🔴 HEADLINE 4: and nothing is sent — ${entry.what}`);
    assert.deepEqual(state(standIn, "m"), GIVEN_UP, `it stays “not delivered”, with nothing kept — ${entry.what}`);
    assert.equal((await fire(standIn)).result.owed, 0, `and it is never read again — ${entry.what}`);
  }

  // A later try that is refused for good: given up, with Telegram's new reason.
  {
    const telegram: Telegram = { answer: "blocked", took: [] };
    const standIn = world({ outreach: [owed({ id: "m" })] }, telegram);
    assert.deepEqual((await fire(standIn)).result, counts({ ended: 1 }));
    assert.equal(telegram.took.length, 1, "control: it was offered");
    assert.deepEqual(state(standIn, "m"), { ...GIVEN_UP, reason: BLOCKED }, "🔴 HEADLINE 4: a refusal that will not clear ends it, and the row says why in Telegram's own latest words");
  }

  // The same messages, each still true: offered.
  const live: Array<{ approvals?: Row[]; message: Row; returned?: readonly string[] | null; what: string }> = [
    { message: owed({ id: "m" }), what: "a notice that is still on" },
    { approvals: APPROVED, message: owed({ guide: GUIDE.key, id: "m", kind: "joiner_guide" }), what: "a joiner's page he still approves" },
    { message: owed({ id: "m", kind: "returned_reminder", requests: [LEAVE, EXPENSE] }), returned: [EXPENSE], what: "a reminder with one of its two requests still returned" },
    { message: owed({ id: "m", until: NOW + 1000 }), what: "a message one second inside its hour" },
  ];
  for (const entry of live) {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ approvals: entry.approvals, outreach: [entry.message] }, telegram);
    assert.deepEqual((await fire(standIn, { returned: entry.returned })).result, counts({ delivered: 1 }), `control — still sent: ${entry.what}`);
    assert.deepEqual(state(standIn, "m"), DELIVERED, entry.what);
  }
}

// ── 5. What makes it wait ──

async function testWhatMakesItWait() {
  // Outside the bot's hours a reminder and a joiner's page wait; the outage messages do not.
  for (const [when, at] of [["at 20:00 Cairo", EVENING], ["on a Friday", FRIDAY]] as Array<[string, number]>) {
    const telegram: Telegram = { answer: "takes", took: [] };
    const fresh = at - 20 * MINUTE;
    const standIn = world(
      {
        approvals: APPROVED,
        outreach: [
          owed({ at: fresh, id: "r", kind: "returned_reminder", requests: [LEAVE], text: "A request waits for you." }),
          owed({ at: fresh, guide: GUIDE.key, id: "g", kind: "joiner_guide", text: "Your first week." }),
          owed({ at: fresh, id: "o", text: "It is not you." }),
          owed({ at: fresh, id: "v", kind: "outage_over", text: "It works again." }),
        ],
      },
      telegram,
    );
    const { result, seen } = await fire(standIn, { now: at, returned: [LEAVE] });
    assert.deepEqual(result, counts({ delivered: 2, owed: 4, waiting: 2 }));
    assert.deepEqual(
      telegram.took.map((sent) => sent.text),
      ["It is not you.", "It works again."],
      `🔴 HEADLINE 5: ${when} a reminder and a joiner's page are NOT sent — a later try keeps the hours the first one kept — and the two outage messages still are`,
    );
    for (const id of ["r", "g"]) {
      assert.deepEqual(state(standIn, id), STILL_OWED, `${when}: it waits, and is not given up for the hour`);
      assert.equal(row(standIn, id).resend_tries, 0, "and no try is spent on it");
    }
    assert.equal(seen.filter((entry) => entry.kind === "read" && entry.table === "support_bot_guide_approvals").length, 0, "outside the hours nothing is even read for them");
  }

  // …and so a reminder that failed late in the day lapses at its hour instead of arriving at night.
  {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ outreach: [owed({ at: EVENING - 61 * MINUTE, id: "r", kind: "returned_reminder", requests: [LEAVE] })] }, telegram);
    assert.deepEqual((await fire(standIn, { now: EVENING, returned: [LEAVE] })).result, counts({ ended: 1 }), "🔴 HEADLINE 5: a reminder held by the hours lapses at its own hour — it never arrives the next morning");
    assert.equal(telegram.took.length, 0);
  }

  // A fact that could not be read: nothing is sent and nothing is given up on a guess.
  {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ outreach: [owed({ id: "r", kind: "returned_reminder", requests: [LEAVE] })] }, telegram);
    assert.deepEqual((await fire(standIn, { returned: null })).result, counts({ waiting: 1 }), "🔴 HEADLINE 5: a list of requests that could not be read leaves the reminder owed");
    assert.equal(telegram.took.length, 0);
    assert.deepEqual(state(standIn, "r"), STILL_OWED);
    assert.equal(row(standIn, "r").resend_tries, 0);
  }
  {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ outreach: [owed({ id: "o" }), owed({ id: "v", kind: "outage_over", text: "It works again." })] }, telegram);
    standIn.failReads = { support_bot_outages: { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 } };
    const { result } = await fire(standIn);
    assert.deepEqual(result, counts({ delivered: 1, owed: 2, waiting: 1 }), "🔴 HEADLINE 5: one message that could not be worked on stays owed and does not cost the next one its try");
    assert.deepEqual(telegram.took.map((sent) => sent.text), ["It works again."]);
    assert.deepEqual(state(standIn, "o"), STILL_OWED);
  }

  // Another fire started on it a moment ago and may still be inside its tries.
  {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ outreach: [owed({ claimedAt: NOW - 2 * MINUTE, id: "busy", tries: 1 }), owed({ claimedAt: NOW - 6 * MINUTE, id: "free", tries: 1, text: "Free again." })] }, telegram);
    assert.deepEqual((await fire(standIn)).result, counts({ delivered: 1, owed: 2, waiting: 1 }));
    assert.deepEqual(telegram.took.map((sent) => sent.text), ["Free again."], "🔴 HEADLINE 5: a message another fire claimed inside the last five minutes is left alone; an older claim is a fire that died, and is taken up");
    assert.deepEqual(state(standIn, "busy"), STILL_OWED);
  }
}

// ── 6. A reminder that named several requests ──

async function testAReminderOfSeveralRequests() {
  const telegram: Telegram = { answer: "takes", took: [] };
  const plain = (id: string, values: Row): Row => ({ ...owed({ id, kind: "returned_reminder" }), resend_payload: null, resend_until: null, ...values });
  const standIn = world(
    {
      outreach: [
        owed({ also: ["r-2", "r-3", "r-4"], id: "r-1", kind: "returned_reminder", requests: [LEAVE, EXPENSE], text: "Two requests wait for you." }),
        plain("r-2", {}),
        // Not this message's to touch: one already sent another way, and one that is not a failed row.
        plain("r-3", { send_error: null, sent_at: iso(NOW - HOUR), status: "sent" }),
        plain("r-4", { send_error: null, status: "claimed" }),
      ],
    },
    telegram,
  );
  const { result } = await fire(standIn, { returned: [EXPENSE] });
  assert.deepEqual(result, counts({ delivered: 1 }), "🔴 HEADLINE 6: a reminder of two requests is ONE owed message, however many rows claimed it");
  assert.deepEqual(telegram.took.map((sent) => sent.text), ["Two requests wait for you."], "and one message to the person, exactly as it was first written");
  assert.deepEqual(state(standIn, "r-1"), DELIVERED);
  assert.deepEqual(
    [row(standIn, "r-2").status, row(standIn, "r-2").send_error, row(standIn, "r-2").resent_at === row(standIn, "r-1").resent_at],
    ["sent", null, true],
    "🔴 HEADLINE 6: the other row that rode in the same message is marked delivered with it",
  );
  assert.deepEqual([row(standIn, "r-3").sent_at, row(standIn, "r-3").resent_at], [iso(NOW - HOUR), null], "a row that was already sent is not re-dated");
  assert.deepEqual([row(standIn, "r-4").status, row(standIn, "r-4").resent_at], ["claimed", null], "🔴 HEADLINE 6: only a row that still says “failed” is touched");
}

// ── 7. One fire sends it, never two; a fire stops after three ──

async function testOneFireAndTheStop() {
  // The claim: by the count of tries the fire read.
  {
    const standIn = world({ outreach: [owed({ id: "m", tries: 1 })] }, { answer: "takes", took: [] });
    await withPostgrestStandIn(
      standIn,
      async () => {
        assert.equal(await claimOwedSupportOutreach({ id: "m", tries: 0 }, iso(NOW)), false, "a fire that read an older count takes nothing");
        assert.equal(await claimOwedSupportOutreach({ id: "m", tries: 1 }, iso(NOW)), true);
        assert.deepEqual([row(standIn, "m").resend_tries, row(standIn, "m").resend_claimed_at], [2, iso(NOW)]);
        assert.equal(await claimOwedSupportOutreach({ id: "m", tries: 1 }, iso(NOW)), false, "the same read cannot take it twice");
        row(standIn, "m").resend_until = null;
        assert.equal(await claimOwedSupportOutreach({ id: "m", tries: 2 }, iso(NOW)), false, "a message that stopped being owed in between is nobody's to send");
      },
      OPTIONS,
    );
  }

  // Two fires read the same row; the other one claims it between this fire's read and its own claim.
  {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ outreach: [owed({ id: "m" })] }, telegram);
    let raced = false;
    standIn.failWrites = {
      support_bot_outreach: () => {
        if (!raced) {
          raced = true;
          Object.assign(row(standIn, "m"), { resend_claimed_at: iso(NOW), resend_tries: 1 });
        }
        return null;
      },
    };
    const { result, seen } = await fire(standIn);
    assert.equal(raced, true, "control: the other fire got in first");
    assert.deepEqual(result, counts({ waiting: 1 }));
    assert.equal(telegram.took.length, 0, "🔴 HEADLINE 7: two fires that read the same message do not both send it — the one that lost the claim sends nothing");
    assert.equal(writesTo(seen, "support_bot_outreach").length, 1, "its one write is the claim that took nothing");
    assert.deepEqual(state(standIn, "m"), STILL_OWED, "and the message is still the other fire's to deliver");
  }

  // Telegram is still unwell: five people are owed a notice each.
  const five = () => {
    const ids = [1, 2, 3, 4, 5];
    return {
      ids,
      people: ids.map((n) => account(HR(n))),
      rows: ids.map((n, index) => owed({ at: NOW - (20 - index) * MINUTE, chat: CHAT(n), hrId: HR(n), id: `m-${n}` })),
    };
  };
  {
    const telegram: Telegram = { answer: "slow_down", took: [] };
    const { ids, people, rows } = five();
    const standIn = world({ outreach: rows, people }, telegram);
    assert.deepEqual((await fire(standIn)).result, counts({ owed: 5, stillOwed: 3, waiting: 2 }));
    assert.equal(SUPPORT_RESEND_FAILURES_PER_FIRE, 3);
    assert.deepEqual(telegram.took.map((sent) => String(sent.chat_id)), [CHAT(1), CHAT(2), CHAT(3)], "🔴 HEADLINE 7: oldest first, and a fire stops offering after three Telegram again did not take");
    assert.deepEqual(ids.map((n) => row(standIn, `m-${n}`).resend_tries), [1, 1, 1, 0, 0]);
    for (const n of ids) assert.deepEqual(state(standIn, `m-${n}`), STILL_OWED, "and none of them is given up for it");
  }
  // The lost replies ran a moment ago in the same fire: what Telegram did not take there counts here.
  {
    const telegram: Telegram = { answer: "slow_down", took: [] };
    const { people, rows } = five();
    const standIn = world({ outreach: rows, people }, telegram);
    const { result, seen } = await fire(standIn, { failedAlready: 3 });
    assert.deepEqual(result, counts({ owed: 5, waiting: 5 }));
    assert.equal(telegram.took.length, 0, "🔴 HEADLINE 7: when the replies' pass just met a Telegram that is still unwell, none of the bot's own messages is offered in that fire");
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "and no try is spent");
  }
  {
    const telegram: Telegram = { answer: "slow_down", took: [] };
    const { people, rows } = five();
    const standIn = world({ outreach: rows, people }, telegram);
    assert.deepEqual((await fire(standIn, { failedAlready: 2 })).result, counts({ owed: 5, stillOwed: 1, waiting: 4 }), "🔴 HEADLINE 7: the limit of three is ONE limit for the fire, shared with the replies");
    assert.equal(telegram.took.length, 1);
  }
}

// ── 8. A dry run ──

async function testADryRunWritesNothing() {
  const telegram: Telegram = { answer: "takes", took: [] };
  const standIn = world({ outreach: [owed({ id: "m-send" }), owed({ at: NOW - 61 * MINUTE, id: "m-old" }), owed({ claimedAt: NOW - MINUTE, id: "m-busy", tries: 1 })] }, telegram);
  const before = structuredClone(standIn.tables);
  const { result, seen } = await fire(standIn, { dryRun: true });
  assert.deepEqual(result, { delivered: 1, dryRun: true, ended: 1, owed: 3, stillOwed: 0, waiting: 1 }, "a dry run reports what a fire would do");
  assert.equal(telegram.took.length, 0, "🔴 HEADLINE 8: a dry run sends nothing");
  assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "🔴 HEADLINE 8: and writes nothing — not even the giving up");
  assert.deepEqual(standIn.tables, before);
}

// ── 9. The watch, and the log line ──

async function logged<T>(body: () => Promise<T>): Promise<{ lines: string; value: T }> {
  const lines: string[] = [];
  const real = { error: console.error, log: console.log };
  const keep = (...parts: unknown[]) => {
    lines.push(parts.map(String).join(" "));
  };
  console.error = keep;
  console.log = keep;
  try {
    const value = await body();
    await new Promise((resolve) => setImmediate(resolve));
    return { lines: lines.join("\n"), value };
  } finally {
    console.error = real.error;
    console.log = real.log;
  }
}

const TICKET = (n: number): string => `7c1d0000-0000-4000-8000-00000000001${n}`;
/** A lost reply on a ticket, as resend.ts reads it (tests/support-bot-resend.test.ts holds that part). */
const lostReply = (n: number): { message: Row; ticket: Row } => ({
  message: {
    author: "bot",
    body: `An answer for ticket ${n}.`,
    conversation_id: TICKET(n),
    created_at: iso(NOW - 20 * MINUTE),
    direction: "out",
    id: `reply-${n}`,
    kind: "text",
    resend_claimed_at: null,
    resend_payload: { buttons: null, kind: "turn", text: `An answer for ticket ${n}.` },
    resend_tries: 0,
    resend_until: iso(NOW + 40 * MINUTE),
    resent_at: null,
    send_error: SLOW,
    sent_by_hr_id: null,
    telegram_message_id: null,
    wording_key: null,
  },
  ticket: {
    chat_id: PERSON.chat,
    closed_at: null,
    context: { coach: null },
    created_at: iso(NOW - 3 * HOUR),
    handed_over_at: iso(NOW - 2 * HOUR),
    handover_reason: "other_topic",
    hr_id: PERSON.hrId,
    id: TICKET(n),
    language: "en",
    last_message_at: iso(NOW - 2 * HOUR),
    last_message_preview: "Where do I find my payslip?",
    person_name: PERSON.name,
    solved: null,
    status: "handed_over",
    summary: "Something the bot has no answer for.",
    ticket_number: 1010 + n,
    topic: "other",
    unread_for_owner: 0,
  },
});
/** This hour's own work is already claimed, so the fire is one of the three that are not the first of their hour. */
const HOUR_CLAIMED = [{ setting_key: SUPPORT_WATCH_STATE_SETTING, value: { lastHour: supportWatchHourStamp(new Date(NOW)) } }];

async function watchOnce(standIn: StandIn) {
  let watch: Awaited<ReturnType<typeof runSupportWatch>> | null = null;
  const { lines } = await logged(async () => {
    await withPostgrestStandIn(
      standIn,
      async () => {
        watch = await runSupportWatch({ now: new Date(NOW) });
      },
      OPTIONS,
    );
  });
  const outcome = watch as Awaited<ReturnType<typeof runSupportWatch>> | null;
  assert.ok(outcome, "control: the watch answered");
  return { lines, outcome };
}

async function testTheWatchAndTheLog() {
  const telegram: Telegram = { answer: "takes", took: [] };
  const standIn = world({ outreach: [owed({ id: "own-1", text: "A notice with the secret word marmalade in it." })], settings: HOUR_CLAIMED }, telegram);
  const { lines, outcome } = await watchOnce(standIn);
  assert.equal(outcome.hourly, null, "control: this fire was not the first of its hour");
  assert.deepEqual(outcome.resendOwn, counts({ delivered: 1 }), "🔴 HEADLINE 9: the watch offers the bot's own lost messages again on EVERY fire, not once an hour");
  assert.deepEqual(outcome.failed, [], "and no part of the fire failed");
  assert.deepEqual(state(standIn, "own-1"), DELIVERED);

  const line = lines.split("\n").find((entry) => entry.includes("support_bot_resend_own"));
  assert.ok(line, "the fire leaves one log line");
  assert.ok(/"delivered":\s*"?1\b/.test(line) && /"owed":\s*"?1\b/.test(line), "it names the counts");
  for (const secret of [PERSON.chat, PERSON.hrId, PERSON.name, "marmalade", "own-1", OUTAGE]) {
    assert.ok(!lines.includes(secret), `🔴 HEADLINE 9: the log names counts and nothing else — not "${secret}"`);
  }

  // A fire with nothing owed says nothing and sends nothing.
  const quiet = world({ outreach: [{ ...owed({ id: "done" }), resend_payload: null, resend_until: null, status: "sent" }] }, { answer: "takes", took: [] });
  const silent = await logged(() => fire(quiet));
  assert.deepEqual(silent.value.result, counts({ owed: 0 }));
  assert.ok(!silent.lines.includes("support_bot_resend_own"), "nothing owed, nothing logged");
  assert.equal(outboundCalls(silent.value.seen).length, 0);

  // Telegram is still unwell: the three lost replies meet it first, and the bot's own messages wait.
  {
    const unwell: Telegram = { answer: "slow_down", took: [] };
    const replies = [1, 2, 3].map(lostReply);
    const busy = world({ messages: replies.map((entry) => entry.message), outreach: [owed({ id: "own-1", text: "The notice." })], settings: HOUR_CLAIMED, tickets: replies.map((entry) => entry.ticket) }, unwell);
    const { outcome: second } = await watchOnce(busy);
    assert.equal(second.resend?.stillOwed, 3, "control: the replies' pass met three failures");
    assert.deepEqual(second.resendOwn, counts({ waiting: 1 }), "🔴 HEADLINE 9: the bot's own messages run AFTER the lost replies and share their limit — a Telegram still unwell is not asked a fourth time in one fire");
    assert.ok(!unwell.took.some((sent) => sent.text === "The notice."), "the notice was not offered");
    assert.equal(unwell.took.length, 3);
    assert.deepEqual(second.failed, []);
  }
}

// ── 10. The Report tab ──

function testTheReportTab() {
  const now = new Date(NOW);
  const until = iso(NOW + 40 * MINUTE);
  const text = (values: Partial<Pick<SupportOutreach, "resendUntil" | "resentAt" | "sendError" | "status">>) => supportOutreachStatusText({ resendUntil: null, resentAt: null, sendError: null, status: "failed", ...values }, now);
  assert.equal(text({ status: "sent" }), "Sent");
  assert.equal(text({ resentAt: iso(NOW), status: "sent" }), "Sent on a later try. Telegram did not take it the first time.", "🔴 HEADLINE 10: a message that arrived late says so");
  assert.equal(
    text({ resendUntil: until, sendError: SLOW }),
    "Not delivered yet. Telegram asked the bot to slow down. Phoenix Support keeps trying until 11:40.",
    "🔴 HEADLINE 10: a message still being tried says so, and until when on Cairo's clock — and never tells him to send it himself",
  );
  assert.equal(text({ resendUntil: until, sendError: "Telegram is unavailable (502)." }), "Not delivered yet. Telegram did not answer. Phoenix Support keeps trying until 11:40.");
  assert.equal(text({ resendUntil: until, sendError: null }), "Not delivered yet. Telegram did not take it. Phoenix Support keeps trying until 11:40.");
  assert.equal(text({ resendUntil: iso(NOW - MINUTE), sendError: SLOW }), "Not delivered. Telegram asked the bot to slow down. Send it again in a minute.", "past its hour it promises no further try");
  assert.equal(text({ sendError: BLOCKED }), "Not delivered. The person has blocked the bot on Telegram, so nothing reaches them there.");
  assert.equal(text({ status: "claimed" }), "Started and not finished. It is not sent again.");
}

export async function runSupportBotResendOwnTests() {
  testTheRules();
  await testTheFirstSendingKeepsIt();
  await testANoticeArrivesLate();
  await testWhatEndsIt();
  await testWhatMakesItWait();
  await testAReminderOfSeveralRequests();
  await testOneFireAndTheStop();
  await testADryRunWritesNothing();
  await testTheWatchAndTheLog();
  testTheReportTab();
}
