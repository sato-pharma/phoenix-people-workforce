import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { askAegis } from "@/lib/aegis/feed.ts";
import { AEGIS_HR_KEEP_FAILURE_MS, AEGIS_HR_KEEP_MS, forgetAegisHr, parseAegisHr, readAegisHr, type AegisHr } from "@/lib/aegis/hr.ts";
import type { VacationApprovalDetail } from "@/lib/approvals-hub/service.ts";
import type { AccessContext } from "@/lib/auth/permissions.ts";
import { leaverAegisFrom, leaverAegisLine } from "@/lib/hiring-documents/leavers-logic.ts";
import { buildHrCalendarQualityEvents } from "@/lib/hr-calendar/quality-days.ts";
import type { HrCalendarEmployee } from "@/lib/hr-calendar/types.ts";
import { aegisDaysNoteFrom, aegisDaysOn, aegisDaysSentence } from "@/lib/vacation/aegis-days.ts";

import { stripComments } from "./support/comment-strip.ts";

/**
 * WHAT HUMAN RESOURCES SEES OF AEGIS (owner, 24 Dec 2026: "AEGIS in the clearance", "AEGIS days on the HR
 * calendar"). What this suite pins:
 *
 *  1. "nothing held" is said only of somebody AEGIS named: a failed read is "not read", a stranger is "not in
 *     AEGIS", and one line of the wrong shape makes the whole answer unreadable;
 *  2. one page asks AEGIS once, and an AEGIS that is down costs one wait;
 *  3. a day of AEGIS warns whoever decides the leave, never the one who asked, and blocks nothing;
 *  4. the calendar puts a day of several days on each of its squares.
 *
 * Everyone here is invented.
 */
const AEGIS = "https://aegis.stand-in.invalid";
const TOKEN = "stand-in-messages-token-0123456789-abcdef"; // gitleaks:allow — invented
const ENV = { AEGIS_MESSAGES_TOKEN: TOKEN, AEGIS_URL: AEGIS };

const copy = { code: "QAS001-01", copy: "01", department: "Quality Assurance", issue: "01", place: "Van 4", since: "2026-12-14", title: "Transport of cold goods" };
const work = { due: "2026-12-20", ref: "CAPA-2026-002", what: "Action to do" };
const audit = { about: "Storage and distribution (the store)", from: "2026-12-29", kind: "audit", people: ["MR-77", "Q-1"], to: "2027-01-02", what: "Audit" };
const training = { about: "GMP and GVP refresher", from: "2026-12-28", kind: "training", people: ["MR-77"], to: "2026-12-28", what: "Training" };
const answer = (over: Record<string, unknown> = {}) => ({
  at: "2026-12-24T08:00:00.000Z",
  days: [training, audit],
  leavers: [{ copies: [copy], hrId: "MR-77", work: [work, { due: null, ref: "CAPA-2026-001", what: "CAPA" }] }, { copies: [], hrId: "MR-78", work: [] }],
  ...over,
});

function testNothingHeldIsSaidOnlyOfSomebodyNamed() {
  const read = parseAegisHr(answer());
  assert.deepEqual(leaverAegisLine(leaverAegisFrom(read, "mr-77")), { standing: "held", word: "1 copy to collect, 2 open tasks" });
  assert.deepEqual(leaverAegisLine(leaverAegisFrom(read, "MR-78")), { standing: "nothing", word: "Nothing held" });
  assert.deepEqual(leaverAegisLine(leaverAegisFrom(read, "MR-79")), { standing: "not_in_aegis", word: "Not in AEGIS" }, "🔴 a person AEGIS did not name is never cleared");
  assert.deepEqual(leaverAegisLine(leaverAegisFrom({ state: "unavailable" }, "MR-78")), { standing: "not_read", word: "Not read" }, "🔴 a failed read is never nothing held");
  assert.equal(leaverAegisLine({ copies: [copy, copy], work: [] }).word, "2 copies to collect");

  const bad: Array<[string, Record<string, unknown>]> = [
    ["no leavers", { leavers: undefined }],
    ["no days", { days: null }],
    ["a leaver with no HR ID", { leavers: [{ copies: [], hrId: "", work: [] }] }],
    ["a leaver named twice", { leavers: [{ copies: [copy], hrId: "MR-77", work: [] }, { copies: [], hrId: "mr-77", work: [] }] }],
    ["a leaver whose copies are missing", { leavers: [{ hrId: "MR-77", work: [] }] }],
    ["a copy with no place", { leavers: [{ copies: [{ ...copy, place: "" }], hrId: "MR-77", work: [] }] }],
    ["a copy with a day that does not exist", { leavers: [{ copies: [{ ...copy, since: "2026-02-31" }], hrId: "MR-77", work: [] }] }],
    ["work with no number", { leavers: [{ copies: [], hrId: "MR-77", work: [{ ...work, ref: 7 }] }] }],
    ["a day that ends before it starts", { days: [{ ...audit, to: "2026-12-01" }] }],
    ["a day of a kind nobody agreed", { days: [{ ...audit, kind: "party" }] }],
  ];
  for (const [what, over] of bad) assert.throws(() => parseAegisHr(answer(over)), /cannot read/, `🔴 ${what}: the whole answer is unreadable, never one line short`);

  const risky = parseAegisHr(answer({ days: [{ ...training, about: "see aegis-login.shop" }] })).days;
  assert.deepEqual([risky.length, risky[0].about], [1, ""], "words that would make a link on a phone are left out, and the day is kept");
}

async function testOnePageAsksOnce() {
  let clock = Date.parse("2026-12-24T08:00:00.000Z");
  let asked = 0;
  let down = false;
  const deps = {
    ask: async () => {
      asked += 1;
      if (down) throw new Error("no answer");
      return answer();
    },
    env: ENV,
    now: () => clock,
  };
  forgetAegisHr();
  for (const env of [{}, { AEGIS_URL: AEGIS }, { AEGIS_MESSAGES_TOKEN: TOKEN }]) {
    assert.deepEqual(await readAegisHr({ ...deps, env }), { state: "off" }, "unset is off");
  }
  assert.equal(asked, 0, "and asks nobody");

  const both = await Promise.all([readAegisHr(deps), readAegisHr(deps), readAegisHr(deps)]);
  assert.deepEqual([asked, both.map((read) => read.state)], [1, ["ready", "ready", "ready"]], "everyone who asks at once shares one question");
  clock += AEGIS_HR_KEEP_MS - 1;
  await readAegisHr(deps);
  assert.equal(asked, 1, "one answer serves a minute");
  clock += 1;
  down = true;
  assert.deepEqual(await readAegisHr(deps), { state: "unavailable" }, "🔴 a failure is said, and the answer of a minute ago is not used in its place");
  assert.equal(asked, 2);
  clock += AEGIS_HR_KEEP_FAILURE_MS - 1;
  await readAegisHr(deps);
  assert.equal(asked, 2, "an AEGIS that is down costs one wait, not one for each request");
  clock += 1;
  down = false;
  assert.equal((await readAegisHr(deps)).state, "ready", "and is asked again soon after");
  forgetAegisHr();

  const seen: Array<[string, RequestInit | undefined]> = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    seen.push([url, init]);
    return new Response(JSON.stringify(answer()), { status: 200 });
  }) as unknown as typeof fetch;
  await askAegis("/api/phoenix/hr", { origin: AEGIS, token: TOKEN }, fetcher, 1_000);
  assert.equal(seen[0][0], `${AEGIS}/api/phoenix/hr`);
  assert.equal(seen[0][1]?.redirect, "error", "the token follows no redirect");
  assert.equal((seen[0][1]?.headers as Record<string, string>).authorization, `Bearer ${TOKEN}`);
}

function testTheWarning() {
  const { days } = parseAegisHr(answer());
  const leave = (startDate: string, endDate: string, employeeHrId = "MR-77") => ({ employeeHrId, endDate, startDate });
  assert.equal(
    aegisDaysSentence(aegisDaysOn(days, leave("2026-12-27", "2026-12-29", "mr-77"))),
    "Quality needs this person during this leave: Training (GMP and GVP refresher), 28 Dec 2026; Audit (Storage and distribution (the store)), 29 Dec 2026 to 2 Jan 2027.",
  );
  assert.equal(aegisDaysOn(days, leave("2027-01-02", "2027-01-05")).length, 1, "the last day of an audit counts");
  assert.equal(aegisDaysOn(days, leave("2027-01-03", "2027-01-05")).length, 0, "the day after it does not");
  assert.equal(aegisDaysOn(days, leave("2026-12-20", "2026-12-27")).length, 0, "nor the day before");
  assert.equal(aegisDaysOn(days, leave("2026-12-28", "2026-12-28", "Q-1")).length, 0, "🔴 a day that needs somebody else warns nobody");
  assert.equal(aegisDaysOn(days, leave("2026-12-28", "2026-12-28", "")).length, 0);
  assert.equal(aegisDaysSentence([]), null);
  const many = Array.from({ length: 5 }, () => days[0]);
  assert.match(aegisDaysSentence(many) ?? "", /28 Dec 2026; and 2 more\.$/, "a long list is counted, not cut");
  for (const read of [{ state: "off" }, { state: "unavailable" }] as AegisHr[]) {
    assert.equal(aegisDaysNoteFrom(read, leave("2026-12-28", "2026-12-28")), null, "advice that could not be read says nothing");
  }
}

/** The approval page's own door, with AEGIS standing in on the network. */
async function testWhoIsWarned() {
  const access = (hrId: string) => ({ hrId, role: "District Manager", scope: "team", source: "session" }) as unknown as AccessContext;
  const detail = (over: Record<string, unknown> = {}) =>
    ({ readOnly: false, record: { employeeHrId: "MR-77", endDate: "2026-12-28", id: "1", startDate: "2026-12-28" }, ...over }) as unknown as VacationApprovalDetail;
  // Loaded here and not above: it is the whole approvals hub, and nothing else in this file needs it.
  const { getAegisDaysNoteForApprovalDetail } = await import("@/lib/approvals-hub/service.ts");
  const before = { fetch: globalThis.fetch, token: process.env.AEGIS_MESSAGES_TOKEN, url: process.env.AEGIS_URL };
  const put = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  try {
    put("AEGIS_MESSAGES_TOKEN", TOKEN);
    put("AEGIS_URL", AEGIS);
    globalThis.fetch = (async () => new Response(JSON.stringify(answer()), { status: 200 })) as typeof fetch;
    forgetAegisHr();
    assert.match((await getAegisDaysNoteForApprovalDetail(access("DM-1"), detail())) ?? "", /GMP and GVP refresher/, "whoever decides is warned");
    assert.equal(await getAegisDaysNoteForApprovalDetail(access("MR-77"), detail()), null, "never on one's own request");
    assert.equal(await getAegisDaysNoteForApprovalDetail(access("DM-1"), detail({ readOnly: true })), null, "nor on one that is not theirs to decide now");
    assert.equal(await getAegisDaysNoteForApprovalDetail(access("DM-1"), detail({ record: null })), null);
  } finally {
    globalThis.fetch = before.fetch;
    put("AEGIS_MESSAGES_TOKEN", before.token);
    put("AEGIS_URL", before.url);
    forgetAegisHr();
  }
}

function testTheCalendar() {
  const person = (hrId: string, fullName: string) => ({ fullName, hrId }) as HrCalendarEmployee;
  const people = [person("Q-1", "Zein Stand-in"), person("mr-77", "Amal Stand-in")];
  const { days } = parseAegisHr(answer());
  const december = buildHrCalendarQualityEvents(days, people, 12, 2026);
  assert.deepEqual(december.map((event) => [event.eventType, event.daysInMonth]), [["training", [28]], ["audit", [29, 30, 31]]], "an audit is on each of its squares");
  assert.deepEqual(december[1].people.map((one) => one.fullName), ["Amal Stand-in", "Zein Stand-in"], "the people it needs, by name");
  assert.deepEqual(buildHrCalendarQualityEvents(days, people, 1, 2027).map((event) => event.daysInMonth), [[1, 2]], "and goes on into the next month");
  assert.deepEqual(buildHrCalendarQualityEvents(days, people, 12, 2025), [], "never in the same month of another year");
}

function testTheScreens() {
  const code = (file: string) => stripComments(readFileSync(file, "utf8"));
  const telegram = code("src/components/telegram-mini-app/telegram-mini-app.tsx");
  assert.ok(telegram.includes("{item.aegisDays}"), "Telegram shows it");
  assert.ok(telegram.includes("disabled={busy || Boolean(item.earlierWaiting)}"), "🔴 and it never locks Approve");
  assert.ok(!code("src/lib/notifications/telegram-one-tap/handle.ts").includes("egisDays"), "nor refuses a one-tap approval");
  for (const page of ["app/(admin)/admin/approvals/vacation/[id]/page.tsx", "app/employee-portals/approvals/vacation/[id]/page.tsx"]) {
    assert.ok(code(page).includes("<AegisDaysNotice note={getAegisDaysNoteForApprovalDetail(access, detail)} />"), `${page} shows it`);
  }
  assert.ok(code("app/(admin)/leave-management/vacation-decision/[id]/page.tsx").includes("<AegisDaysNotice note={loadAegisDaysNote(data.request)} />"), "and so does the page a notice opens");
  assert.ok(code("src/lib/approvals-hub/service.ts").includes("warning: aegisDaysNoteFrom(aegis, row)"), "and the list leave is approved from by ticking");
  const service = code("src/lib/vacation/service.ts");
  assert.ok(service.includes('aegisDays && copy.status === "Action required"'), "the notice says it to whoever can decide now, never on an FYI");
  assert.equal(service.split("await loadAegisDaysNote(input.request)").length - 1, 2, "at the first step and at the next one");
  const panel = code("src/components/hiring-documents/hiring-leavers-panel.tsx");
  assert.ok(panel.includes("read.data?.aegisLinked ?"), "a Phoenix with no AEGIS says nothing of it");
  assert.ok(panel.includes("so this does not mean that nothing is in their name there"), "an open row says a failed read in words");
  assert.ok(code("src/components/hr-calendar/hr-calendar.tsx").includes("AEGIS did not answer just now"), "and so does the calendar");
}

export async function runAegisForHrTests() {
  testNothingHeldIsSaidOnlyOfSomebodyNamed();
  await testOnePageAsksOnce();
  testTheWarning();
  testTheCalendar();
  testTheScreens();
  await testWhoIsWarned();
}
