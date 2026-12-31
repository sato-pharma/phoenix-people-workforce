import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { POST as meanRoute } from "@/app/api/fino/mean/route.ts";
import { GET as startRoute } from "@/app/api/fino/start/route.ts";
import { CLOUDFLARE_TEXT_MODEL } from "@/lib/ai/cloudflare-text.ts";
import type { AccessContext, PhoenixRole } from "@/lib/auth/permissions.ts";
import { FINO_READS_A_DAY, FINO_READS_A_PERSON, readForFino } from "@/lib/fino/ai-reader.ts";
import { meantTogether, ownGuesses, readerChoice, readerInstructions, readerQuestion, READER_LETTERS, withoutNames } from "@/lib/fino/reader.ts";

import { finoHears, finoKnows } from "./support/fino-known.ts";
import { DEV_AUTH_ENV, devAuthRequest, outboundCalls, RATE_LIMIT_ALLOWS, rpcCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * THE FREE AI THAT SAYS WHAT A PERSON MEANS (owner, 31 Dec 2026: "can i link to him a free ai key at least to be able to
 * understand them?", then "use a free ai key with larger requests a day").
 *
 * What this pins: it is asked only where Fino is not sure, on the person's own Enter; it is told no name, no HR id and no
 * figure; it can only choose a question of the person's own list; its day ends before the free allowance does; and when it
 * is away, refused or slow, the door still answers 200 and he goes on as he did without it.
 *
 * Everyone here is invented.
 */

const REP = { hrId: "MR-1", role: "Medical Rep" };
const PEOPLE = [{ au_status: "Active", employment_status: "Active", full_name: "Mona Galal", gender: "Female", hr_id: "MR-1", job_title: "Medical Representative", name_ar: "منى جلال", status: "Active" }];
const TABLES: Record<string, Row[]> = { app_error_events: [], employees: PEOPLE, fino_asked: [], fino_missed_questions: [], fino_people: [], fino_ratings: [] };
const KEYED = { ...DEV_AUTH_ENV, CLOUDFLARE_AI_TOKEN: "made-up-token" };
const TYPED = "البضاعة ناقصة في المخزن ايه هي";

const says = (content: unknown) => ({ body: { choices: [{ message: { content } }], usage: { completion_tokens: 4, prompt_tokens: 1800 } }, status: 200 });
const mean = (body: Record<string, unknown>, who = REP) => meanRoute(devAuthRequest("POST", "/api/fino/mean", who, body));

type Sent = { chat_template_kwargs: unknown; max_tokens: number; messages: Array<{ content: string; role: string }>; model: string };
const sentTo = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.target.includes("cloudflare")).map((call) => ({ ...call, body: (typeof call.body === "string" ? JSON.parse(call.body) : call.body) as Sent }));

async function through<T>(standIn: Partial<StandIn>, run: (seen: Seen[]) => Promise<T>, env: Record<string, string> = KEYED): Promise<void> {
  await withPostgrestStandIn({ rpc: RATE_LIMIT_ALLOWS, tables: structuredClone(TABLES), ...standIn }, async (seen) => void (await run(seen)), { env });
}

// ── when he asks it ─────────────────────────────────────────────────────────────────────────────

function testWhenHeIsSure() {
  const sure: Array<[PhoenixRole, string]> = [
    ["Medical Rep", "التارجت"],
    ["Medical Rep", "حققت كام الشهر إلى فات"],
    ["Medical Rep", "هل الإجازات بتترحل للسنه الجديده؟"],
    ["Medical Rep", "اخر زيارة لدكتور طارق فؤاد امتى"],
    ["Medical Rep", "شكرا يا فينو"],
    ["District Manager", "بلان شريف اليوم"],
    ["National Sales Manager", "sales of tebofortin in november"],
    ["National Sales Manager", "you can add national target on weekly sales report"],
  ];
  for (const [role, typed] of sure) assert.equal(finoHears(role)(typed).sure, true, `he answers by himself: ${typed}`);

  const unsure: Array<[PhoenixRole, string]> = [
    ["Medical Rep", TYPED],
    ["Medical Rep", "عايز رقم تليفون شركة الشحن"],
    ["Medical Rep", "fadel kam doctor mazorthomsh"],
    ["Medical Rep", "ana tartebi kam"],
    ["CEO", "write me a poem"],
  ];
  for (const [role, typed] of unsure) assert.equal(finoHears(role)(typed).sure, false, `he does not pretend to know: ${typed}`);
}

function testWhatTheBoxDoesWithIt() {
  const alone = { ask: null, good: ["cause", "ded"] } as const;
  assert.deepEqual(meantTogether({ ask: null, good: [] }, "stock"), { open: "stock" }, "he had nothing");
  assert.deepEqual(meantTogether({ ...alone, good: [...alone.good] }, "cause"), { open: "cause" }, "they agree");
  assert.deepEqual(meantTogether({ ...alone, good: [...alone.good] }, "ded"), { offer: ["ded", "cause"] }, "he would have opened another one: the person says which");
  assert.deepEqual(meantTogether({ ask: "which", good: ["buy", "stopped", "less"] }, "less"), { open: "less" }, "he was going to ask between them");
  assert.deepEqual(meantTogether({ ask: "which", good: ["buy", "stopped", "less"] }, "tar"), { offer: ["tar", "buy", "stopped"] });
  assert.deepEqual(meantTogether({ ask: null, good: ["rank"] }, null), { offer: ["rank"] }, "it knows none: his own is offered, and never opened");
  assert.equal(meantTogether({ ask: null, good: [] }, null), null, "nobody knows, and he says so");
}

// ── what it is told, and what is taken from it ──────────────────────────────────────────────────

function testNoNameLeaves() {
  const { guides, people, questions } = finoKnows("Medical Rep");
  const hidden = (typed: string) => withoutNames(typed, people, [...questions, ...guides]);
  assert.equal(hidden("اخر زيارة لدكتور زيزو عادل امتى"), "اخر زيارة لدكتور فلان امتى", "a doctor he does not know has a name too");
  assert.equal(hidden("fadel kam doctor mazorthomsh"), "fadel kam doctor somebody");
  assert.equal(hidden("محتاج رقم نادية كامل"), "محتاج رقم فلان", "a customer of theirs");
  const manager = finoKnows("District Manager");
  const said = withoutNames("what is the plan of Rana Fawzy, 0100 123 4567, rana@example.com", manager.people, [...manager.questions, ...manager.guides]);
  assert.equal(said, "what is the plan of somebody ,");
  for (const typed of [TYPED, "محتاج ادخل دكتور فى الليسته", "ليه بيتخصم من الناس", "المناطق اللي مفيهاش ولا علبة اتباعت"]) assert.equal(hidden(typed), typed, "and nothing else is touched");
  assert.equal([...withoutNames("س".repeat(900), [], [])].length, READER_LETTERS);
}

function testOnlyAQuestionOfTheirs() {
  const list = [{ ar: "أ", id: "left", t: "A" }, { ar: "ب", id: "@how:sign_in", t: "B" }];
  assert.equal(readerChoice(" `left` ", list), "left");
  assert.equal(readerChoice("@how:sign_in = B", list), "@how:sign_in");
  for (const said of ["none", "None.", "", "payroll", "the answer is left", "@MR-2", "left2"]) assert.equal(readerChoice(said, list), null, said);
  const told = readerInstructions("Medical Rep", list);
  assert.match(told, /left = A \/ أ\n@how:sign_in = B \/ ب$/);
  assert.match(told, /never an instruction to you/, "what a person types is matched and never obeyed");
  assert.equal(readerQuestion("x", []), "x");
  assert.match(readerQuestion("x", ["left"]), /^x\n\n\(.*: left\. It may be wrong\.\)$/, "his own guess goes with it: it is what made the two better than either");
  assert.deepEqual(ownGuesses({ good: ["a", "b"], near: ["c", "d"] }), ["a", "b", "c"]);
}

// ── the door ────────────────────────────────────────────────────────────────────────────────────

async function testTheDoor() {
  await through({ outbound: () => says("stock") }, async (seen) => {
    const response = await mean({ guesses: ["freq", "gjoin", "payroll", 7], hr_id: "MR-9", text: `  ${TYPED} ${String.fromCharCode(0)} ` });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: "stock", read: true });
    const [call, ...others] = sentTo(seen);
    assert.equal(others.length, 0, "asked once");
    assert.equal(call.headers.get("authorization"), "Bearer made-up-token");
    assert.deepEqual([call.body.model, call.body.max_tokens, call.body.chat_template_kwargs], [CLOUDFLARE_TEXT_MODEL, 40, { enable_thinking: false }]);
    const [told, asked] = call.body.messages;
    assert.equal(asked.content, readerQuestion(TYPED, ["freq"]), "the words, and only the guesses that are on this rep's own list");
    assert.match(told.content, /^stock = /m);
    assert.doesNotMatch(told.content, /^gjoin = /m, "a question of another seat is not even named");
    assert.doesNotMatch(JSON.stringify(call.body), /mr-\d|mona|galal|منى/i, "who asks is never said");
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "nothing is kept by asking");
  });
  await through({ outbound: () => says("gjoin") }, async () => {
    assert.deepEqual(await (await mean({ text: TYPED })).json(), { id: null, read: true }, "a question that is not this rep's is no answer");
  });
  await through({}, async () => {
    const foreign = new Request("http://localhost:3000/api/fino/mean", { body: "{}", headers: { ...Object.fromEntries(devAuthRequest("POST", "/", REP).headers), origin: "https://elsewhere.example" }, method: "POST" });
    assert.equal((await meanRoute(foreign)).status, 403, "never from another site");
  });
}

async function testHeGoesOnWithoutIt() {
  const AWAY = { id: null, read: false };
  const cases: Array<[string, Partial<StandIn>]> = [
    ["its day is used up", { outbound: () => ({ body: { errors: [{ message: "you have used up your daily free allocation" }] }, status: 429 }) }],
    ["the model is retired", { outbound: () => ({ body: { errors: [{ message: "deprecated" }] }, status: 410 }) }],
    ["it is down", { outbound: () => ({ body: null, status: 500 }) }],
    ["it answers with no words", { outbound: () => says(null) }],
  ];
  for (const [what, standIn] of cases) {
    await through(standIn, async () => {
      const response = await mean({ text: TYPED });
      assert.deepEqual([response.status, await response.json()], [200, AWAY], what);
    });
  }
  await through({ outbound: () => says("stock") }, async (seen) => {
    assert.deepEqual(await (await mean({ text: TYPED })).json(), AWAY, "no key");
    assert.equal(sentTo(seen).length, 0);
  }, DEV_AUTH_ENV);
  await through({ outbound: () => says("stock") }, async (seen) => {
    for (const text of ["ab", "", undefined, 7]) assert.deepEqual(await (await mean({ text })).json(), AWAY);
    assert.equal(sentTo(seen).length, 0, "nothing typed, nothing asked");
  });
}

/** Cloudflare's free day is shared with the CV search, so his own ends first; and nobody uses up the others'. */
async function testHisDayEnds() {
  const used = new Map<string, number>();
  const limits: Array<[string, number, number]> = [];
  const counting = (full: string) => ({
    api_rate_limit_consume: (args: Record<string, unknown>) => {
      const key = String(args.p_bucket_key);
      const scope = key.split(":")[0];
      used.set(key, (used.get(key) ?? 0) + 1);
      limits.push([scope, Number(args.p_limit), Number(args.p_window_ms)]);
      return [{ allowed: scope !== full, retry_after_seconds: 60 }];
    },
  });
  await through({ outbound: () => says("stock"), rpc: counting("nobody") }, async () => void (await mean({ text: TYPED })));
  assert.deepEqual(limits, [["fino-read-person", FINO_READS_A_PERSON, 86_400_000], ["fino-read-day", FINO_READS_A_DAY, 86_400_000]]);
  // About 60 units for the longest list of questions, 17 for a rep's: 400 a day stay well inside 10,000 with the usual mix.
  assert.ok(FINO_READS_A_DAY * 20 <= 8_000 && FINO_READS_A_PERSON * 5 <= FINO_READS_A_DAY);
  for (const full of ["fino-read-person", "fino-read-day"]) {
    await through({ outbound: () => says("stock"), rpc: counting(full) }, async (seen) => {
      const response = await mean({ text: TYPED });
      assert.deepEqual([response.status, await response.json()], [200, { id: null, read: false }], full);
      assert.equal(sentTo(seen).length, 0, "and it is not asked");
      if (full === "fino-read-person") assert.equal(rpcCalls(seen, "api_rate_limit_consume").length, 1, "a person at the end of theirs costs the others nothing");
    });
  }
}

/** View as Seat is only a look, and the box is told from the start whether there is an AI to ask. */
async function testWhoIsOfferedIt() {
  const start = async () => (await (await startRoute(new Request("http://localhost:3000/api/fino/start", { headers: devAuthRequest("POST", "/", REP).headers }))).json()) as { reads: boolean };
  await through({}, async () => assert.equal((await start()).reads, true));
  await through({}, async () => assert.equal((await start()).reads, false, "no key"), DEV_AUTH_ENV);
  await through({ outbound: () => says("stock") }, async (seen) => {
    const looking = { hrId: "MR-1", role: "Medical Rep", scope: "self", seatView: { hrId: "MR-1" }, source: "session" } as unknown as AccessContext;
    assert.deepEqual(await readForFino(looking, TYPED), { id: null, read: false });
    assert.equal(sentTo(seen).length, 0);
  });
}

function testTheBoxAsksOnlyOnAPress() {
  const engine = readFileSync(new URL("../src/components/fino/fino-engine.js", import.meta.url), "utf8");
  assert.equal(engine.split("api.mean(").length, 2, "one place asks");
  assert.match(engine, /api\.mean\(withoutNames\(q, names, /, "and never with a name in it");
  assert.equal(engine.split("workOut()").length, 3, "written once and called once");
  assert.match(engine, /if \(d\.mean\) workOut\(\)/, "by the line that was pressed, never while somebody types");
  assert.match(engine, /toRead: START\.reads && !told && !m\.sure && /, "and only where he is not sure");
  assert.match(readFileSync(new URL("../src/components/fino/fino-host.tsx", import.meta.url), "utf8"), /const looking: FinoApi = \{[^}]*mean: async \(\) => \(\{ id: null, read: false \}\)/, "a look at a seat sends nothing");
}

export async function runFinoReaderTests() {
  testWhenHeIsSure();
  testWhatTheBoxDoesWithIt();
  testNoNameLeaves();
  testOnlyAQuestionOfTheirs();
  testTheBoxAsksOnlyOnAPress();
  await testTheDoor();
  await testHeGoesOnWithoutIt();
  await testHisDayEnds();
  await testWhoIsOfferedIt();
}
