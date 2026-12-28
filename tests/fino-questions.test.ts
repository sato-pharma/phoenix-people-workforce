import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { POST as switchRoute } from "@/app/api/admin/fino-switch/route.ts";
import { GET as answerRoute, POST as askRoute } from "@/app/api/fino/answer/route.ts";
import { POST as missedRoute } from "@/app/api/fino/missed/route.ts";
import { GET as startRoute } from "@/app/api/fino/start/route.ts";
import type { AccessContext } from "@/lib/auth/permissions.ts";
import { invalidateEmployeeDirectoryCache } from "@/lib/employees/employee-directory.ts";
import { FINO_SEATS } from "@/lib/fino/access.ts";
import { finoAskedHref, readFinoAskedFilter } from "@/lib/fino/asked-shape.ts";
import { askFino, loadFinoAsked } from "@/lib/fino/asked.ts";
import { holidayAnswer } from "@/lib/fino/answers.ts";
import { loadFinoReps } from "@/lib/fino/switch.ts";

import { DEV_AUTH_ENV, devAuthRequest, withPostgrestStandIn, writesTo, writtenRow, type Row } from "./support/postgrest-stand-in.ts";

/**
 * FINO QUESTIONS (owner, 28 Dec 2026: "make admin page for every question a rep asked and the answer he received", then
 * every role's questions, "not only the reps").
 *
 * What this pins: a question is kept once whatever the person's job, with the answer in the language they read, in the
 * signed-in person's name; what Fino fetches by himself, a refused question and View as Seat keep nothing; a row that
 * cannot be written never costs the answer; and the page says apart "no ready answer" and "the page could not be read".
 *
 * Everyone here is invented.
 */

const REP = { hrId: "MR-1", role: "Medical Rep" };
const PAYSLIP = "pay";
const person = (hr_id: string, full_name: string, name_ar: string, gender: string) => ({ au_status: "Active", employment_status: "Active", full_name, gender, hr_id, job_title: "Medical Representative", name_ar, status: "Active" });
const PEOPLE = [person("MR-1", "Mona Galal", "منى جلال", "Female"), person("MR-2", "Sherif Adel", "شريف عادل", "Male")];
const tablesOf = (asked: Row[] = [], ratings: Row[] = []): Record<string, Row[]> => ({ employees: PEOPLE, fino_asked: asked, fino_missed_questions: [], fino_people: [], fino_ratings: ratings });
const ask = (who: { hrId: string; role: string }, body: Record<string, unknown>) => askRoute(devAuthRequest("POST", "/api/fino/answer", who, body));

async function testARepsQuestionIsKept() {
  await withPostgrestStandIn(
    { tables: tablesOf() },
    async (seen) => {
      const response = await ask(REP, { ar: true, hr_id: "MR-9", question: PAYSLIP, typed: `  فين ${String.fromCharCode(0)} المرتب ` });
      assert.equal(response.status, 200);
      const answer = await response.json();
      const rows = writesTo(seen, "fino_asked").map(writtenRow);
      assert.equal(rows.length, 1);
      const { answer: kept, asked, hr_id, language, question, typed } = rows[0] as Record<string, unknown>;
      assert.deepEqual({ hr_id, language, question, typed }, { hr_id: "MR-1", language: "ar", question: PAYSLIP, typed: "فين المرتب" }, "in the signed-in person's name, whatever the browser sent");
      assert.match(String(asked), /\p{Script=Arabic}/u, "the question as the rep read it");
      assert.deepEqual(kept, { ...answer.ar, source: answer.source.ar }, "the very answer the rep was given, in the rep's language");
    },
    { env: DEV_AUTH_ENV },
  );
}

async function testWhatIsNotAskedIsNotKept() {
  await withPostgrestStandIn(
    { tables: tablesOf() },
    async (seen) => {
      const read = await answerRoute(new Request(`http://localhost:3000/api/fino/answer?question=${PAYSLIP}`, { headers: devAuthRequest("POST", "/", REP).headers }));
      assert.equal(read.status, 200, "he reads ahead");
      assert.equal((await ask(REP, { question: "prob" })).status, 403);
      const looking = { hrId: "MR-1", role: "Medical Rep", scope: "self", seatView: { hrId: "MR-1" }, source: "session" } as unknown as AccessContext;
      await askFino(looking, { question: PAYSLIP });
      assert.deepEqual(writesTo(seen, "fino_asked"), []);
    },
    { env: DEV_AUTH_ENV },
  );
}

/** Owner, 28 Dec 2026: the page shows the questions of any role, "not only the reps". */
async function testEveryJobsQuestionIsKept() {
  await withPostgrestStandIn(
    { tables: tablesOf() },
    async (seen) => {
      for (const role of FINO_SEATS) {
        const before = writesTo(seen, "fino_asked").length;
        assert.equal((await ask({ hrId: "MR-2", role }, { question: PAYSLIP })).status, 200, role);
        const kept = writesTo(seen, "fino_asked").slice(before).map((write) => writtenRow(write) as Record<string, unknown>);
        assert.deepEqual(kept.map((one) => [one.hr_id, one.question]), [["MR-2", PAYSLIP]], `${role}: kept once`);
      }
      const before = writesTo(seen, "fino_asked").length;
      await missedRoute(devAuthRequest("POST", "/api/fino/missed", { hrId: "MR-2", role: "CEO" }, { text: "who has the keys?" }));
      assert.equal(writesTo(seen, "fino_asked").length, before + 1, "one with no answer too");
    },
    { env: DEV_AUTH_ENV },
  );
}

async function testALostRowNeverCostsTheAnswer() {
  const DOWN = { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 };
  await withPostgrestStandIn(
    { failWrites: { fino_asked: DOWN }, tables: tablesOf() },
    async () => {
      assert.equal((await ask(REP, { question: PAYSLIP })).status, 200);
      assert.equal((await missedRoute(devAuthRequest("POST", "/api/fino/missed", REP, { text: "who has the keys?" }))).status, 200);
    },
    { env: DEV_AUTH_ENV },
  );
}

async function testAQuestionWithNoAnswerIsKept() {
  await withPostgrestStandIn(
    { tables: tablesOf() },
    async (seen) => {
      await missedRoute(devAuthRequest("POST", "/api/fino/missed", REP, { text: " who has  the keys? " }));
      const row = writtenRow(writesTo(seen, "fino_asked")[0]) as Record<string, unknown>;
      assert.deepEqual([row.asked, row.question, row.answer, row.language], ["who has the keys?", null, null, "en"]);
      assert.equal(writesTo(seen, "fino_missed_questions").length, 1, "the list new questions come from still gets it");
    },
    { env: DEV_AUTH_ENV },
  );
}

const sheet = { cols: ["العميل"], h: "{افتح|افتحي} الصفحة يا {n}", rows: [[["عيادة", "/x"]], ["مستشفى"]], s: "", source: "من الصفحة" };
const row = (id: string, over: Row): Row => ({ answer: sheet, asked: "سؤال", asked_at: "2026-12-28T10:00:00+00:00", hr_id: "MR-1", id, language: "ar", question: PAYSLIP, typed: null, ...over });

/** Who asked, their job, and what a press on a name or a line was about: never a key, and never "a customer" for a product. */
async function testThePageShowsEveryJob() {
  invalidateEmployeeDirectoryCache();
  const chief = { ...person("CE-1", "Adam Aziz", "آدم عزيز", "Male"), job_title: "Finance Manager" };
  const gone = { ...person("FX-1", "Nadia Samy", "نادية سامي", "Female"), employment_status: "Resigned", job_title: "Finance Manager", status: "Resigned" };
  const pressed: Array<[string, string, string]> = [
    ["a", "@MR-1", "About Mona Galal"],
    ["b", "@rep:freq:MR-2", "About Sherif Adel"],
    ["c", "@cl:months:prod::XX001", "About one line of the sales"],
    ["d", "@ZZ-404", "About one person"],
  ];
  const rows = [
    ...pressed.map(([id, question]) => row(id, { asked: "About one customer", hr_id: "CE-1", language: "en", question })),
    row("e", { hr_id: "CE-1", language: "ar", question: "@MR-1" }),
    row("f", {}),
    row("g", { hr_id: "FX-1" }),
  ];
  await withPostgrestStandIn({ tables: { ...tablesOf(rows), employees: [...PEOPLE, chief, gone] } }, async () => {
    const all = await loadFinoAsked(readFinoAskedFilter({}));
    const by = new Map(all.rows.map((entry) => [entry.id, entry]));
    for (const [id, , said] of pressed) assert.equal(by.get(id)?.asked, said);
    assert.equal(by.get("e")?.asked, "عن منى جلال");
    assert.deepEqual([by.get("a")?.person, by.get("a")?.job, by.get("f")?.job], ["Adam Aziz", "Finance Manager", "Medical Representative"]);
    assert.deepEqual(all.people.map((one) => one.name), ["Adam Aziz", "Mona Galal", "Sherif Adel"], "everybody who works here, not only the reps");
    assert.deepEqual(all.jobs, ["Finance Manager", "Medical Representative"]);
    const ids = async (params: Record<string, string>) => (await loadFinoAsked(readFinoAskedFilter(params))).rows.map((entry) => entry.id).sort().join("");
    assert.equal(await ids({ job: "Finance Manager" }), "abcdeg", "somebody who left included");
    assert.equal(await ids({ job: "Medical Representative" }), "f");
    assert.equal(await ids({ job: "Nobody's job" }), "");
  });
}

async function testThePageReadsThemBack() {
  invalidateEmployeeDirectoryCache();
  const rows = [
    row("a", { asked_at: "2026-12-28T12:00:00+00:00" }),
    row("b", {}),
    row("c", { answer: null, asked_at: "2026-12-26T22:30:00+00:00" }),
    row("d", { answer: null, asked: "who has the keys?", asked_at: "2026-12-26T10:00:00+00:00", hr_id: "MR-2", language: "en", question: null }),
  ];
  const ratings = [{ hr_id: "MR-1", question: PAYSLIP, rated_on: "2026-12-28", stars: 4 }];
  await withPostgrestStandIn({ tables: tablesOf(rows, ratings) }, async () => {
    const all = await loadFinoAsked(readFinoAskedFilter({}));
    assert.deepEqual(all.rows.map((entry) => [entry.id, entry.person, entry.outcome, entry.stars]), [
      ["a", "Mona Galal", "answered", 4],
      ["b", "Mona Galal", "answered", null],
      ["c", "Mona Galal", "unread", null],
      ["d", "Sherif Adel", "none", null],
    ]);
    assert.equal(all.rows[0].answer?.h, "افتحي الصفحة يا دكتورة منى", "as the rep read it: by name, and to a woman as a woman");
    assert.deepEqual(all.rows[0].answer?.rows, [["عيادة"], ["مستشفى"]]);
    assert.deepEqual(all.people.map((one) => one.name), ["Mona Galal", "Sherif Adel"]);
    const ids = async (params: Record<string, string>) => (await loadFinoAsked(readFinoAskedFilter(params))).rows.map((entry) => entry.id).join("");
    assert.equal(await ids({ show: "none" }), "cd");
    assert.equal(await ids({ show: "answered" }), "ab");
    assert.equal(await ids({ person: "MR-2" }), "d");
    assert.equal(await ids({ from: "2026-12-27", to: "2026-12-27" }), "c", "the days are Cairo's");
  });
}

const BOSS = { hrId: "HR-1", role: "Super Admin" };
const flip = (who: { hrId: string; role: string }, body: Record<string, unknown>) => switchRoute(devAuthRequest("POST", "/api/admin/fino-switch", who, body));
const start = (who: { hrId: string; role: string }) => startRoute(new Request("http://localhost:3000/api/fino/start", { headers: devAuthRequest("POST", "/", who).headers }));

/** Owner, 28 Dec 2026: "a toggle per rep to be able to turn off fino for a rep and back turn it on anytime". */
async function testHeIsSwitchedOffForOneRep() {
  invalidateEmployeeDirectoryCache();
  const kept = { figures: { inb: { count: 2 } }, figures_on: "2026-12-27", hr_id: "MR-1", saved_questions: [PAYSLIP] };
  const tables: Record<string, Row[]> = { ...tablesOf(), audit_logs: [], fino_people: [kept] };
  await withPostgrestStandIn(
    { tables },
    async (seen) => {
      const states = async () => (await loadFinoReps()).map((rep) => [rep.name, rep.on]);
      assert.deepEqual(await states(), [["Mona Galal", true], ["Sherif Adel", true]], "he is on until somebody switches him off");

      for (const who of [REP, { hrId: "MR-2", role: "District Manager" }, { hrId: "MR-2", role: "CEO" }]) assert.equal((await flip(who, { hrId: "MR-1", on: false })).status, 403, who.role);
      assert.equal((await flip(BOSS, { hrId: "HR-1", on: false })).status, 404, "only a medical rep has a switch");
      assert.equal((await flip(BOSS, { hrId: "MR-1", on: "no" })).status, 400);
      assert.deepEqual(writesTo(seen, "fino_people"), [], "a refused press changes nothing");

      assert.equal((await flip(BOSS, { hrId: "mr-1", on: false })).status, 200);
      assert.deepEqual(await states(), [["Mona Galal", false], ["Sherif Adel", true]]);
      assert.equal(tables.fino_people.length, 1);
      assert.deepEqual([tables.fino_people[0].off_by, tables.fino_people[0].figures_on, tables.fino_people[0].saved_questions], ["HR-1", "2026-12-27", [PAYSLIP]], "what Fino remembers of the rep stays");
      assert.equal(writesTo(seen, "audit_logs").length, 1);

      const answer = await ask(REP, { question: PAYSLIP });
      assert.deepEqual([answer.status, await answer.json()], [200, { off: true }], "no answer, and no refusal to file");
      assert.deepEqual(await (await start(REP)).json(), { off: true });
      assert.deepEqual(writesTo(seen, "fino_asked"), []);
      assert.equal("off" in (await (await ask({ hrId: "MR-2", role: "Medical Rep" }, { question: PAYSLIP })).json()), false, "the others keep him");

      assert.equal((await flip(BOSS, { hrId: "MR-1", on: true })).status, 200);
      assert.deepEqual(await states(), [["Mona Galal", true], ["Sherif Adel", true]]);
      assert.equal((await (await ask(REP, { question: PAYSLIP })).json()).off, undefined, "and he is back");
    },
    { env: DEV_AUTH_ENV },
  );
}

/** Owner, 28 Dec 2026: with no answer a rep is told to contact the CEO, and a holiday waits for HR's announcement. */
async function testWhoAnswersInsteadAndTheHoliday() {
  invalidateEmployeeDirectoryCache();
  const boss = { ...person("AA", "Adam Aziz", "آدم عزيز", "Male"), job_title: "CEO" };
  await withPostgrestStandIn(
    { tables: { ...tablesOf(), employees: [...PEOPLE, boss] } },
    async () => {
      assert.deepEqual((await (await start(REP)).json()).contact, { ar: "دكتور آدم", en: "Dr Adam" });
      assert.equal((await (await start({ hrId: "MR-2", role: "District Manager" })).json()).contact, undefined, "a rep's line alone");
    },
    { env: DEV_AUTH_ENV },
  );
  const holiday = (today: string, onGoogle = true) => holidayAnswer({ holidays: [{ end: null, name: "Coptic Christmas Day", onGoogle, start: "2027-01-07" }], href: "/x", reachable: true, today });
  const soon = holiday("2026-12-28");
  assert.deepEqual([soon.ar.h, soon.ar.s], ["على Google Calendar، الخميس 7 يناير 2027 عيد الميلاد المجيد.", "لازم نستنى إعلان الـ HR الرسمي قبل ما ناخد الإجازة. بعد 10 أيام."]);
  assert.deepEqual([soon.en.h, soon.en.s], ["On Google Calendar, Thursday 7 January 2027 is Coptic Christmas Day.", "We must wait for HR's official announcement before taking it. It is in 10 days."]);
  for (const today of ["2026-12-28", "2027-01-06", "2027-01-07"]) {
    for (const answer of [holiday(today), holiday(today, false)]) {
      assert.match(answer.ar.s, /^لازم نستنى إعلان الـ HR الرسمي/, `any national holiday waits for HR, on ${today}`);
      assert.match(answer.en.s, /^We must wait for HR's official announcement/);
    }
  }
  assert.equal(holiday("2027-01-07", false).en.h, "Today is Coptic Christmas Day.", "a date HR put in is not called Google's");
  const engine = readFileSync("src/components/fino/fino-engine.js", "utf8");
  assert.match(engine, /class="none">[^\n]*CONTACT \?[^\n]*id="kept"/, "said in the box, above keeping the question");
}

function testTheAddress() {
  assert.deepEqual(readFinoAskedFilter({ from: "yesterday", page: "-3", person: ["a", "b"], show: "x" }), { from: null, job: null, page: 1, person: null, show: "all", to: null });
  const filter = readFinoAskedFilter({ from: "2026-12-01", job: "Finance Manager", person: "MR-1", show: "none" });
  assert.equal(finoAskedHref(filter, 2), "/admin/fino-questions?person=MR-1&job=Finance+Manager&from=2026-12-01&show=none&page=2");
  assert.match(readFileSync("app/(admin)/admin/fino-questions/page.tsx", "utf8"), /access\.role !== "Super Admin"\) redirect/, "the Super Admin's page alone");
  const engine = readFileSync("src/components/fino/fino-engine.js", "utf8");
  assert.equal(engine.split("api.ask(").length, 2, "one place asks");
  assert.match(engine, /async function notice[\s\S]*?await fetchAnswer\(/, "reading ahead to offer an answer is not a question");
}

export async function runFinoQuestionsTests() {
  testTheAddress();
  await testARepsQuestionIsKept();
  await testEveryJobsQuestionIsKept();
  await testWhatIsNotAskedIsNotKept();
  await testALostRowNeverCostsTheAnswer();
  await testAQuestionWithNoAnswerIsKept();
  await testThePageReadsThemBack();
  await testThePageShowsEveryJob();
  await testHeIsSwitchedOffForOneRep();
  await testWhoAnswersInsteadAndTheHoliday();
}
