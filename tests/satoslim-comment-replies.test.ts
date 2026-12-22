// Private replies to Satoslim's Facebook and Instagram comments (owner, 22 Dec 2026). Every door is injected: no network,
// no database, no send. Pinned here, each with its own assertion:
//   · the price, the details and "how do I order" get the reply; health and complaints never do;
//   · nothing goes with the switch off, outside production, or with no token;
//   · nobody who commented before the switch was turned on is messaged; one reply per person in seven days;
//   · the claim comes before the send, and an answer that never came back is never sent again;
//   · a permission refusal gives the comment back, "too many" switches the replies off;
//   · the token never travels in an address, and the only write to Meta is the private reply;
//   · the reply carries the store's offers and link, and refuses a health claim or a delivery time;
//   · (audit, 23 Dec 2026) one run at a time; a page Meta restricts is switched off whatever code carries it; nobody Meta
//     does not name is messaged; a trouble that lasts is told; the switch goes on only when Meta answers; the look before
//     it sends and saves nothing;
//   · (the second look, the same night) the reader answers only a comment whose every word it knows, pinned on some 1,200
//     comments in ./support/satoslim-comment-corpus.ts; a refusal is a pause of half an hour and three tries at most; one
//     comment the database will not take never costs the others their answer; Meta hiding everything is not a quiet day.

import assert from "node:assert/strict";

import { readSatoslimComments, sendPrivateReply, type CommentReading, type GraphFetch } from "../src/lib/satoslim-orders/comments/meta.ts";
import { readComment } from "../src/lib/satoslim-orders/comments/reader.ts";
import {
  answersSince,
  COMMENT_PAUSE_MS,
  COMMENT_REPLY_MAX_BYTES,
  COMMENT_SENDS_PER_DAY,
  COMMENT_SENDS_PER_RUN,
  COMMENT_SKIP_WORDS,
  commentOutcomeWords,
  commentReplyBytes,
  commentReplyText,
  commentReplyViolations,
  commentSettingsFromRow,
  commentSettingsWrite,
  commentStanding,
  commentTeamWords,
  keptCommentText,
  namelessPlatforms,
  planComments,
  refusalKind,
  SATOSLIM_DEFAULT_COMMENT_REPLY,
  type CommentSendResult,
  type CommentSettings,
  type SatoslimComment,
} from "../src/lib/satoslim-orders/comments/rules.ts";
import { commentSwitchProblem, connectionMessage, lastingMessage, previewSatoslimComments, runSatoslimCommentReplies, type CommentRunDeps } from "../src/lib/satoslim-orders/comments/run.ts";
import { claimComment, clearCommentAlert, forgetPeople, knownComments, loadCommentOverview, loadCommentSettings, recentReplies, saveCommentRun, saveCommentSettings, settleComment } from "../src/lib/satoslim-orders/comments/store.ts";
import { SATOSLIM_META_PAGE_ID } from "../src/lib/satoslim-orders/meta/health-shape.ts";
import { SATOSLIM_OFFERS } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";
import { COMPLAINT, GETS_THE_REPLY, HEALTH, LEFT_ALONE, NEVER_THE_REPLY, WHOLESALE } from "./support/satoslim-comment-corpus.ts";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const minutesAgo = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();
// Built at run time so no token-shaped text sits in the repository.
const TOKEN = ["EAA", "phoenixtesttoken".repeat(3)].join("");
const PAGE_TOKEN = ["EAA", "phoenixpagetoken".repeat(3)].join("");

let serial = 0;
function comment(text: string, over: Partial<SatoslimComment> = {}): SatoslimComment {
  serial += 1;
  return { at: minutesAgo(10), canReply: null, id: `c${serial}`, link: null, own: false, personId: `p${serial}`, platform: "facebook", text, ...over };
}

function testReading(): void {
  // 🔴 THE LIST. One comment that gets the price wrongly fails the suite, whatever else is right.
  const got = (text: string): string => {
    const verdict = readComment(text);
    return verdict.action === "team" ? verdict.why : verdict.action;
  };
  const never = [...HEALTH, ...COMPLAINT, ...WHOLESALE, ...LEFT_ALONE, ...NEVER_THE_REPLY];
  assert.ok(never.length > 700 && GETS_THE_REPLY.length > 400, "the list itself is there");
  assert.deepEqual(never.filter((text) => got(text) === "reply"), [], "none of these may ever be answered automatically");
  for (const [want, texts] of [["reply", GETS_THE_REPLY], ["health", HEALTH], ["complaint", COMPLAINT], ["wholesale", WHOLESALE], ["none", LEFT_ALONE]] as const) {
    assert.deepEqual(texts.filter((text) => got(text) !== want), [], `every one of these reads "${want}"`);
  }
  assert.equal(got("بكام القزقزاخ"), "unclear", "a price word beside a word nobody taught it goes to a person");
  assert.equal(got("بكام 😂"), "unclear", "and so does a price word with a laugh");
  assert.equal(got("@mona_a بكام"), "reply", "a tag is a name, not a word");
  for (const text of ["بكام", "السعر كام؟", "ممكن تفاصيل", "التفاصيل لو سمحت", "عايزه اطلب", "اطلبه ازاي", "عندكم عروض", "price?", "How much", "bkam", "كام", "عايزة علبتين", "عاوزه", "ازاي اعمل اوردر", "ممكن اوردر", "اوردر", "عايزه الطلب", "الاقيه فين", "الاوردر بكام"]) {
    assert.deepEqual(readComment(text), { action: "reply" }, `"${text}" asks to buy`);
  }
  for (const text of ["بكام وينفع لمرضى السكر؟", "ينفع للحوامل", "ليه أعراض جانبية؟ وبكام", "آمن؟", "سعره كام وانا عندي ضغط", "price? any side effects", "بكام وعندي مشكلة في القلب", "السعر كام؟ عندي سيولة في الدم", "بنتي عندها 12 سنة السعر كام", "بكام لسن ١٦ سنة", "بكام وانا مريضة القلب", "بكام لأصحاب القلب"]) {
    assert.deepEqual(readComment(text), { action: "team", why: "health" }, `"${text}" is health, whatever else it asks`);
  }
  for (const text of ["طلبت من اسبوع ومجاش", "نصابين", "السعر غالي ومحدش بيرد", "عايزه فلوسي", "الاوردر اتأخر", "الاوردر فين", "ممكن اعرف الاوردر فين", "الطلب ماوصلش", "الاوردر ماوصلنيش", "عملت اوردر ومحدش كلمني", "عايز الغي الاوردر", "الاوردر جه ناقص علبة", "إلغاء الطلب", "رقم الاوردر 25531"]) {
    assert.deepEqual(readComment(text), { action: "team", why: "complaint" }, `"${text}" is for a person`);
  }
  for (const text of ["تسلم ايديكم", "❤️❤️", "", "نزلتي كام كيلو", "مش عايزه", "السعر غالي اوي", "عايزه انام", "السلام عليكم", `بكام ${"كلام ".repeat(60)}`]) {
    assert.deepEqual(readComment(text), { action: "none" }, `"${text.slice(0, 30)}" is left alone`);
  }
  assert.ok(!/\d{6}/.test(keptCommentText("كلموني 010 1234 5678 بكام")), "a phone number typed in public is not kept");
  assert.ok(!/[٠-٩]{6}/.test(keptCommentText("رقمي ٠١٠١٢٣٤٥٦٧٨")), "nor in Arabic digits");
}

function testWording(): void {
  assert.deepEqual(commentReplyViolations(SATOSLIM_DEFAULT_COMMENT_REPLY), [], "the default wording passes its own guard");
  assert.ok(commentReplyBytes(SATOSLIM_DEFAULT_COMMENT_REPLY) <= COMMENT_REPLY_MAX_BYTES);
  const sent = commentReplyText(SATOSLIM_DEFAULT_COMMENT_REPLY, "instagram");
  for (const offer of SATOSLIM_OFFERS) assert.ok(sent.includes(`${offer.price} جنيه`), `the ${offer.boxes}-box offer is in the reply`);
  assert.ok(sent.includes("utm_source=instagram&utm_medium=comment&utm_campaign=comment_reply"), "an order from the reply can be counted");
  assert.ok(!/[{}]/.test(sent), "no blank is left unfilled");
  const refuses = (body: string, why: string) => assert.ok(commentReplyViolations(body).length > 0, why);
  refuses("", "an empty reply");
  refuses("السعر 330 جنيه", "a reply with no link");
  refuses("{link} {price}", "an unknown blank");
  refuses(`{link} ${"كلام ".repeat(200)}`, "a reply too long for Instagram");
  for (const claim of ["منتج آمن", "بيحرق الدهون", "هتخسي 5 كيلو", "نتيجة 100%", "مضمون", "علاج", "يوصلك خلال 3 أيام عمل", "Order now"]) refuses(`${claim} {link}`, `"${claim}" may not be sent`);
}

function testPlan(): void {
  const since = minutesAgo(60);
  const both = (time: string | null) => ({ facebook: time, instagram: time });
  const plan = (comments: SatoslimComment[], over: Partial<Parameters<typeof planComments>[0]> = {}) => planComments({ comments, known: new Set(), now: NOW, people: new Set(), since: both(since), withTeam: new Set(), ...over });
  assert.equal(plan([comment("بكام", { at: minutesAgo(61) })]).length, 0, "a comment written before the switch was turned on is never answered");
  assert.equal(plan([comment("بكام")], { since: both(null) }).length, 0, "no switch time, nobody answered");
  assert.equal(plan([comment("بكام", { at: minutesAgo(1) })]).length, 0, "the page's own automatic message gets two minutes first");
  const tooLate = plan([comment("بكام", { at: minutesAgo(24 * 60 + 10) })], { since: both(minutesAgo(3000)) });
  assert.deepEqual(tooLate.map((entry) => [entry.status, entry.reason]), [["skipped", COMMENT_SKIP_WORDS.late]], "a day-old question is not answered late, and is written down");
  assert.equal(plan([comment("بكام", { own: true })]).length, 0, "the page never answers itself");
  const once = comment("بكام");
  assert.equal(plan([once], { known: new Set([`facebook:${once.id}`]) }).length, 0, "a comment already in the table is done");
  assert.deepEqual(plan([comment("بكام", { canReply: false })]).map((entry) => entry.status), ["skipped"], "Meta says it cannot be answered");
  assert.deepEqual(plan([comment("بكام", { personId: "same" }), comment("السعر", { personId: "same" })]).map((entry) => entry.status), ["reply", "skipped"], "one person, one reply");
  assert.deepEqual(plan([comment("بكام", { personId: "old" })], { people: new Set(["facebook:old"]) }).map((entry) => entry.status), ["skipped"], "answered this week already");
  assert.deepEqual(plan([comment("ينفع للحوامل", { personId: "old" })]).map((entry) => entry.status), ["team"]);
  // One person, two comments: the health question or the complaint decides, whichever came first.
  for (const other of ["انا عندي السكر", "محدش بيرد عليا", "بكام القزقزاخ"]) {
    assert.deepEqual(plan([comment("بكام", { at: minutesAgo(20), personId: "x" }), comment(other, { personId: "x" })]).map((entry) => entry.status), ["skipped", "team"], `"بكام" and then "${other}": no automatic message`);
  }
  assert.deepEqual(plan([comment("بكام", { personId: "x" }), comment("انا عندي السكر", { at: minutesAgo(1), personId: "x" })]).map((entry) => entry.reason), [COMMENT_SKIP_WORDS.team], "even while the health question is too new to be listed");
  assert.deepEqual(plan([comment("بكام", { personId: "x" })], { withTeam: new Set(["facebook:x"]) }).map((entry) => entry.reason), [COMMENT_SKIP_WORDS.team], "and on the days after");
  // The page's own automatic message counts as this week's one.
  assert.deepEqual(plan([comment("بكام", { at: minutesAgo(20), canReply: false, personId: "x" }), comment("السعر", { personId: "x" })]).map((entry) => entry.reason), [COMMENT_SKIP_WORDS.answered, COMMENT_SKIP_WORDS.person]);
  const split = plan([comment("بكام"), comment("بكام", { platform: "instagram" })], { since: { facebook: since, instagram: minutesAgo(5) } });
  assert.deepEqual(split.map((entry) => entry.comment.platform), ["facebook"], "each channel starts from its own moment");
  assert.deepEqual(plan([comment("بكام", { personId: null })]).map((entry) => entry.status), ["skipped"], "nobody Meta does not name is messaged: one a week could not be kept");
  assert.deepEqual(namelessPlatforms([comment("بكام", { personId: null }), comment("x", { own: true }), comment("y", { platform: "instagram" })]), ["facebook"], "a platform where Meta names nobody is known");
  assert.deepEqual(namelessPlatforms([comment("بكام", { personId: null }), comment("y")]), [], "one unnamed person is only that person");
}

type World = { deps: Partial<CommentRunDeps>; leases: string[]; log: string[]; saved: Array<Parameters<CommentRunDeps["save"]>[0]>; told: string[] };

function world(comments: SatoslimComment[], answers: CommentSendResult[] = [], over: Partial<CommentRunDeps> = {}, settings: Partial<CommentSettings> = {}): World {
  const log: string[] = [];
  const saved: World["saved"] = [];
  const told: string[] = [];
  const leases: string[] = [];
  const reading: CommentReading = { adPosts: 1, comments, failure: null, ok: true, pageToken: PAGE_TOKEN, postsAsked: 1, postsRead: 1 };
  const deps: Partial<CommentRunDeps> = {
    claim: async (entry, status) => {
      log.push(`claim ${entry.id} ${status}`);
      return { id: entry.id, tries: status === "claimed" ? 1 : 0 };
    },
    forget: async () => void log.push("forget"),
    known: async () => new Set(),
    lease: async () => async () => void leases.push("given back"),
    memory: { blocked: null, toldAlert: null },
    now: () => NOW,
    production: () => true,
    read: async () => {
      log.push("read");
      return reading;
    },
    recent: async () => ({ count: 0, people: new Set(), withTeam: new Set() }),
    save: async (patch) => {
      saved.push(patch);
      log.push(`save ${patch.connection}`);
    },
    send: async (_token, id) => {
      log.push(`send ${id}`);
      return answers.shift() ?? { ok: true };
    },
    settings: async () => ({ ...commentSettingsFromRow({ comments_read: 5, connection: "ok", enabled: true, enabled_at: minutesAgo(600) }), ...settings }),
    settle: async (id, status, _reason, _at, tries) => void log.push(`${status} ${id}${tries === undefined ? "" : ` tries ${tries}`}`),
    tell: async (message) => {
      told.push(message);
      return true;
    },
    told: async () => void log.push("told"),
    token: () => TOKEN,
    ...over,
  };
  return { deps, leases, log, saved, told };
}

const refusal = (code: number | null, unsure = false, subcode: number | null = null): CommentSendResult => ({ code, ok: false, reason: `refused ${code}`, subcode, unsure });

async function testRun(): Promise<void> {
  for (const [why, over, settings] of [
    ["off", {}, { enabled: false }],
    ["production only", { production: () => false }, {}],
    ["not connected", { token: () => null }, {}],
    ["wording", {}, { replyBody: "علاج {link}" }],
    ["no channel", {}, { facebookOn: false, instagramOn: false }],
  ] as Array<[string, Partial<CommentRunDeps>, Partial<CommentSettings>]>) {
    const shut = world([comment("بكام")], [], over, settings);
    assert.deepEqual(await runSatoslimCommentReplies(shut.deps), { ran: false, reason: why });
    assert.ok(!shut.log.some((line) => /^(read|claim|send)/.test(line)), `${why}: nothing is read, claimed or sent`);
    const silent = why !== "not connected" && why !== "wording";
    assert.deepEqual([shut.saved.length, shut.told.length], silent ? [0, 0] : [1, 1], `${why}: switched on and unable to work is never silent`);
  }
  assert.equal(commentSettingsFromRow(null).enabled, false, "with no row the switch is off");

  const one = comment("بكام");
  const good = world([one, comment("ينفع للحوامل؟")]);
  const result = await runSatoslimCommentReplies(good.deps);
  assert.ok(result.ran && result.sent === 1 && result.team === 1, "one answered, one for the team");
  assert.deepEqual(good.log.filter((line) => line.endsWith(` ${one.id}`) || line.includes(`${one.id} `)), [`claim ${one.id} claimed`, `send ${one.id}`, `sent ${one.id}`], "claimed before it is sent");
  assert.equal(good.log.filter((line) => line.startsWith("send")).length, 1, "the health question is never sent anything");

  const lost = world([comment("بكام")], [], { claim: async () => null });
  await runSatoslimCommentReplies(lost.deps);
  assert.ok(!lost.log.some((line) => line.startsWith("send")), "a run that lost the claim sends nothing");

  const silent = comment("بكام");
  const quiet = world([silent], [refusal(null, true)]);
  await runSatoslimCommentReplies(quiet.deps);
  assert.ok(quiet.log.includes(`unsure ${silent.id}`) && !quiet.log.some((line) => line.startsWith("waiting")), "no answer from Meta: kept as unsure, never offered again");

  const many = Array.from({ length: 5 }, () => comment("بكام"));
  const refused = world(many, many.map(() => refusal(10)));
  const stopped = await runSatoslimCommentReplies(refused.deps);
  assert.ok(stopped.ran && stopped.connection === "refused" && stopped.waiting === 5 && stopped.failed === 0);
  assert.equal(refused.log.filter((line) => line.startsWith("send")).length, 3, "three permission refusals stop the run");
  const order = refused.log.filter((line) => /^(send|waiting)/.test(line)).map((line) => line.split(" ")[0]);
  assert.deepEqual(order, ["send", "waiting", "send", "waiting", "send", "waiting"], "each one is written down as it happens, not at the end");
  assert.equal(refused.saved[0]?.nextSendAt, new Date(NOW.getTime() + COMMENT_PAUSE_MS).toISOString(), "and nothing is sent for half an hour");
  assert.equal(refused.told.length, 1, "the Super Admin is told once");

  const [bad, fine] = [comment("بكام", { at: minutesAgo(20) }), comment("بكام")];
  const mixed = world([bad, fine], [refusal(10), { ok: true }]);
  const after = await runSatoslimCommentReplies(mixed.deps);
  assert.ok(after.ran && after.connection === "ok" && mixed.log.includes(`failed ${bad.id}`) && after.waiting === 0 && after.failed === 1 && mixed.saved[0]?.nextSendAt === null, "one refusal between good ones is that comment's own, and is not tried for ever");

  const blocked = world(many, [refusal(368)]);
  await runSatoslimCommentReplies(blocked.deps);
  assert.equal(blocked.log.filter((line) => line.startsWith("send")).length, 1, "a policy refusal stops at once");
  assert.deepEqual(blocked.saved.map((patch) => [patch.connection, patch.switchOff]), [["blocked", true]], "and switches the replies off");
  assert.ok(blocked.log.includes(`waiting ${many[0]?.id} tries 0`), "the try is not held against the person");
  for (const code of [4, 613, 80001, 80002, 80006]) assert.equal(refusalKind(code), "busy", `${code} is Meta's "too many calls", never one comment's own refusal`);

  const [first, odd] = [comment("بكام", { at: minutesAgo(20) }), comment("بكام")];
  const late = world([first, odd], [{ ok: true }, refusal(10)]);
  const lateRun = await runSatoslimCommentReplies(late.deps);
  assert.ok(lateRun.ran && lateRun.connection === "ok" && late.log.includes(`failed ${odd.id}`) && late.told.length === 0, "a refusal after a message that went is no alarm, and is not tried all day");
  const expired = world([comment("بكام", { at: minutesAgo(20) }), comment("بكام")], [{ ok: true }, refusal(190)]);
  const expiredRun = await runSatoslimCommentReplies(expired.deps);
  assert.ok(expiredRun.ran && expiredRun.connection === "refused" && expiredRun.waiting === 1, "but a token that died half way is the connection");

  const mute = world(many, many.map(() => refusal(null, true)));
  const muteRun = await runSatoslimCommentReplies(mute.deps);
  assert.ok(muteRun.ran && muteRun.failed === 3 && muteRun.waiting === 2 && muteRun.connection === "trouble", "Meta silent three times: the rest wait");

  const refusedCrowd = Array.from({ length: COMMENT_SENDS_PER_RUN + 4 }, () => comment("بكام"));
  const picky = world(refusedCrowd, refusedCrowd.map((_, index) => (index % 2 ? { ok: true } : refusal(100))));
  await runSatoslimCommentReplies(picky.deps);
  assert.equal(picky.log.filter((line) => line.startsWith("send")).length, COMMENT_SENDS_PER_RUN, "a refused try counts toward the run's limit");
  const wrong = world(refusedCrowd, refusedCrowd.map(() => refusal(100)));
  const wrongRun = await runSatoslimCommentReplies(wrong.deps);
  assert.ok(wrongRun.ran && wrongRun.failed === 5 && wrongRun.connection === "trouble", "five people refused in a row: something is wrong with all of them, and the rest wait");

  let reads = 0;
  const pressedOff = world(many, [], {
    settings: async () => {
      reads += 1;
      return commentSettingsFromRow({ connection: "ok", enabled: reads < 3, enabled_at: minutesAgo(600) });
    },
  });
  const halted = await runSatoslimCommentReplies(pressedOff.deps);
  assert.ok(halted.ran && halted.sent === 1 && halted.waiting === 4, "turned off while it runs: the next person is not messaged");

  const waitingAlert = world([], [], {}, { enabled: false, pendingAlert: "switched off" });
  assert.deepEqual(await runSatoslimCommentReplies(waitingAlert.deps), { ran: false, reason: "off" });
  assert.deepEqual([waitingAlert.told, waitingAlert.log], [["switched off"], ["told"]], "an alert Telegram did not take is tried again, with the switch off too");
  const deaf = world(many, [refusal(368)], { tell: async () => false });
  await runSatoslimCommentReplies(deaf.deps);
  assert.ok(deaf.saved[0]?.alert && !deaf.log.includes("told"), "and stays waiting until it is taken");

  const crowd = Array.from({ length: COMMENT_SENDS_PER_RUN + 4 }, () => comment("بكام"));
  const capped = await runSatoslimCommentReplies(world(crowd).deps);
  assert.ok(capped.ran && capped.sent === COMMENT_SENDS_PER_RUN && capped.waiting === 4, "a run has a limit, and the rest wait unclaimed");
  const full = await runSatoslimCommentReplies(world([comment("بكام")], [], { recent: async () => ({ count: COMMENT_SENDS_PER_DAY, people: new Set(), withTeam: new Set() }) }).deps);
  assert.ok(full.ran && full.sent === 0 && full.waiting === 1 && full.connection === "trouble", "so does a day, and people left waiting by it are a trouble he sees");

  const down = world([], [], { read: async () => ({ failure: { code: 190, reason: "expired", subcode: null }, ok: false }) });
  const dead = await runSatoslimCommentReplies(down.deps);
  assert.ok(dead.ran && dead.connection === "refused" && down.told.length === 1);
  assert.equal(connectionMessage("refused", "refused", null, true), null, "told once, not every five minutes");
  assert.equal(connectionMessage("ok", "trouble", null, true), null, "a slow answer is not an alarm");
}

/** The deep audit of 23 Dec 2026: what the first version would have got wrong on a bad day. */
async function testAudit(): Promise<void> {
  const five = Array.from({ length: 5 }, () => comment("بكام"));
  const sends = (one: World) => one.log.filter((line) => line.startsWith("send"));

  // Meta's detail code decides, not the main code it hides under.
  for (const [code, subcode] of [[10, 1893063], [100, 2534029], [613, 2018338], [2022, null], [368, null]] as const) {
    const barred = world(five, [refusal(code, false, subcode)]);
    const run = await runSatoslimCommentReplies(barred.deps);
    assert.ok(run.ran && run.connection === "blocked" && barred.saved[0]?.switchOff && sends(barred).length === 1, `${code}/${subcode}: Meta restricted the page, so the replies go off at the first one`);
  }
  assert.deepEqual([refusalKind(200, 1545041), refusalKind(10, 2018278), refusalKind(10, 2018300), refusalKind(100, 2534025)], ["comment", "comment", "comment", "comment"], "one person who cannot be messaged is not a broken connection");
  assert.deepEqual([refusalKind(100, 2534013), refusalKind(200, 2534041), refusalKind(200), refusalKind(10)], ["connection", "connection", "connection", "connection"]);
  const barredLate = world(five, [refusal(368, true)]);
  await runSatoslimCommentReplies(barredLate.deps);
  assert.ok(barredLate.log.some((line) => line.startsWith("unsure")) && sends(barredLate).length === 1 && barredLate.saved[0]?.switchOff, "even when Meta may have sent it");

  // One run at a time.
  const second = world(five, [], { lease: async () => null });
  assert.deepEqual(await runSatoslimCommentReplies(second.deps), { ran: false, reason: "another run" });
  assert.deepEqual(second.log, [], "a second run reads and sends nothing");
  const unknownLease = world(five, [], { lease: async () => Promise.reject(new Error("no answer")) });
  await assert.rejects(runSatoslimCommentReplies(unknownLease.deps), /no answer/);
  assert.deepEqual(unknownLease.log, [], "nor one that cannot tell whether it is alone");
  const broken = world(five, [], { claim: async () => Promise.reject(new Error("database down")) });
  await assert.rejects(runSatoslimCommentReplies(broken.deps), /database down/, "a database that refuses every claim ends the run as an error");
  assert.deepEqual([broken.leases, sends(broken).length], [["given back"], 0], "a run that dies gives the lease back");
  let clock = NOW.getTime();
  const slow = world(five, [], { now: () => new Date((clock += 3 * 60_000)) });
  const slowRun = await runSatoslimCommentReplies(slow.deps);
  assert.ok(slowRun.ran && slowRun.sent > 0 && slowRun.sent < 5 && slowRun.waiting > 0, "a slow run stops sending before its lease ends");

  // What he changes while it runs is obeyed at the very next message.
  let asked = 0;
  const base = { comments_read: 5, connection: "ok", enabled: true, enabled_at: minutesAgo(600) };
  const channelOff = world(five, [], { settings: async () => commentSettingsFromRow({ ...base, facebook_on: (asked += 1) < 3 }) });
  await runSatoslimCommentReplies(channelOff.deps);
  assert.equal(sends(channelOff).length, 1, "Facebook left out while it runs: the next person there is not messaged");
  const texts: string[] = [];
  let looked = 0;
  await runSatoslimCommentReplies(world([comment("بكام")], [], { send: async (_token, _id, text) => (texts.push(text), { ok: true }), settings: async () => commentSettingsFromRow({ ...base, reply_body: (looked += 1) > 1 ? "الجديد {link}" : null }) }).deps);
  assert.ok(texts[0]?.startsWith("الجديد"), "the message sent is the one saved now, not the one the run began with");

  // A refusal that goes on: one try a run, the newest, so the same few people never stand in front of everyone.
  const [old, middle, young] = [comment("بكام", { at: minutesAgo(30) }), comment("بكام", { at: minutesAgo(20) }), comment("بكام", { at: minutesAgo(5) })];
  const paused = world([old, middle, young], [], {}, { connection: "refused", nextSendAt: minutesAgo(-10) });
  assert.deepEqual(await runSatoslimCommentReplies(paused.deps), { ran: false, reason: "pausing" });
  assert.deepEqual([paused.log, paused.saved[0]?.nextSendAt, paused.saved[0]?.connection], [["save refused"], minutesAgo(-10), "refused"], "during the half hour Meta is not called at all, and the page still shows the run");
  const still = world([old, middle, young], [refusal(200), refusal(200), refusal(200)], {}, { connection: "refused", nextSendAt: minutesAgo(1) });
  await runSatoslimCommentReplies(still.deps);
  assert.deepEqual([sends(still), still.told.length], [[`send ${young.id}`], 0], "one try, and no second alarm");
  const third = world([young], [refusal(200)], { claim: async (entry) => ({ id: entry.id, tries: 3 }) }, { connection: "refused", nextSendAt: minutesAgo(1) });
  const thirdRun = await runSatoslimCommentReplies(third.deps);
  assert.ok(thirdRun.ran && thirdRun.failed === 1 && thirdRun.waiting === 0 && thirdRun.connection === "refused" && third.log.includes(`failed ${young.id}`), "the third refusal is the last: never tried all day");
  const nobodyAsks = world([], [], {}, { commentsRead: 0, connection: "refused", connectionDetail: "no permission", nextSendAt: minutesAgo(1) });
  await runSatoslimCommentReplies(nobodyAsks.deps);
  assert.deepEqual([nobodyAsks.saved[0]?.connection, nobodyAsks.saved[0]?.detail, nobodyAsks.told.length], ["refused", "no permission", 0], "nothing went, so nothing proved that Meta stopped refusing");
  const readsAgain = world([], [], {}, { connection: "refused" });
  await runSatoslimCommentReplies(readsAgain.deps);
  assert.ok(readsAgain.saved[0]?.connection === "ok" && /reads the comments again\. Nobody has asked/.test(readsAgain.told[0] ?? ""), "reading again is told as reading, never as answering");
  const healed = world([old, middle, young], [], {}, { connection: "refused", nextSendAt: minutesAgo(1) });
  const healedRun = await runSatoslimCommentReplies(healed.deps);
  assert.ok(healedRun.ran && healedRun.sent === 3 && healedRun.connection === "ok" && /answers the comments again/.test(healed.told[0] ?? "") && healed.saved[0]?.nextSendAt === null, "once one goes, the rest go in the same run, and he is told");

  // Meta short of breath, or against the page, while reading.
  const reading = (failure: { code: number | null; reason: string; subcode: number | null }, comments: SatoslimComment[]): Partial<CommentRunDeps> => ({ read: async () => ({ adPosts: 1, comments, failure, ok: true, pageToken: PAGE_TOKEN, postsAsked: 9, postsRead: 7 }) });
  const breathless = world(five, [], reading({ code: 80001, reason: "too many calls", subcode: null }, five));
  await runSatoslimCommentReplies(breathless.deps);
  assert.equal(sends(breathless).length, 0, "too many calls while reading: nothing is sent on top");
  assert.match(breathless.saved[0]?.detail ?? "", /2 of 9 posts/, "and what was not read is said");
  assert.ok(breathless.saved[0]?.nextSendAt && breathless.saved[0].read === null, "Meta is left alone for half an hour, and half a reading is not counted as one");
  const barredRead = world(five, [], reading({ code: 368, reason: "policy", subcode: null }, five));
  await runSatoslimCommentReplies(barredRead.deps);
  assert.ok(sends(barredRead).length === 0 && barredRead.saved[0]?.switchOff, "a policy refusal while reading switches the replies off too");
  const nobody = world([comment("حلو", { personId: null })]);
  const nobodyRun = await runSatoslimCommentReplies(nobody.deps);
  assert.ok(nobodyRun.ran && nobodyRun.connection === "trouble" && /does not say who/.test(nobody.saved[0]?.detail ?? ""), "Meta naming nobody is a trouble, not a quiet day");

  // One comment the database will not take, or will not record, never costs the others their answer.
  const poison = world(five, [], { claim: async (entry, status) => (entry.id === five[0]?.id ? Promise.reject(new Error("bad row")) : { id: entry.id, tries: status === "claimed" ? 1 : 0 }) });
  const poisonRun = await runSatoslimCommentReplies(poison.deps);
  assert.ok(poisonRun.ran && poisonRun.sent === 4 && poisonRun.connection === "trouble" && /could not record/.test(poison.saved[0]?.detail ?? ""), "the other four are answered, and the page says one was not");
  const forgetful = world(five, [], { settle: async () => Promise.reject(new Error("down")) });
  const forgetfulRun = await runSatoslimCommentReplies(forgetful.deps);
  assert.ok(forgetfulRun.ran && forgetfulRun.sent === 5 && forgetfulRun.connection === "trouble", "a message that went but could not be recorded stops nobody, and is not called all right");
  const team = world([comment("بكام", { at: minutesAgo(20) }), comment("ينفع للحوامل")], [refusal(190)]);
  await runSatoslimCommentReplies(team.deps);
  assert.ok(team.log.findIndex((line) => line.endsWith(" team")) < team.log.findIndex((line) => line.startsWith("send")), "the team's list is written before anything is sent");

  // The block that the database did not take.
  const memory: CommentRunDeps["memory"] = { blocked: null, toldAlert: null };
  let saves = 0;
  const lostOff = world(five, [refusal(368)], { memory, save: async () => ((saves += 1), Promise.reject(new Error("save down"))) });
  await assert.rejects(runSatoslimCommentReplies(lostOff.deps), /save down/);
  assert.deepEqual([saves, lostOff.told.length, sends(lostOff).length, memory.blocked !== null], [3, 1, 1, true], "tried three times, told all the same, and remembered");
  const nextRun = world(five, [], { memory });
  assert.deepEqual(await runSatoslimCommentReplies(nextRun.deps), { ran: false, reason: "blocked" });
  assert.deepEqual([nextRun.log, nextRun.saved[0]?.switchOff, nextRun.told.length, memory.blocked], [["save blocked"], true, 0, null], "the next run sends nothing: it saves the switch as off first, and does not tell him twice");
  const wantedAgain = world([comment("بكام")], [], { memory: { blocked: { at: minutesAgo(60), detail: null, told: true }, toldAlert: null } }, { enabledAt: minutesAgo(30) });
  const wantedRun = await runSatoslimCommentReplies(wantedAgain.deps);
  assert.ok(wantedRun.ran && wantedRun.sent === 1, "turned on by hand after the block: his word is the newer one");

  // An alert that was told but not cleared is not told again five minutes later.
  const alertMemory: CommentRunDeps["memory"] = { blocked: null, toldAlert: null };
  const uncleared = world([], [], { memory: alertMemory, told: async () => Promise.reject(new Error("down")) }, { enabled: false, pendingAlert: "switched off" });
  await runSatoslimCommentReplies(uncleared.deps);
  await runSatoslimCommentReplies(uncleared.deps);
  assert.deepEqual(uncleared.told, ["switched off"], "told once");

  // Meta answering with empty lists while ads run.
  const hidden = world([]);
  await runSatoslimCommentReplies(hidden.deps);
  assert.match(hidden.told[0] ?? "", /no comment at all/, "a whole day with nothing under running ads is told");
  const stillHidden = world([], [], {}, { commentsRead: 0 });
  await runSatoslimCommentReplies(stillHidden.deps);
  assert.equal(stillHidden.told.length, 0, "once");
  const silentMeta = world(five, five.map(() => refusal(null, true)), {}, { connection: "trouble", nextSendAt: minutesAgo(1) });
  await runSatoslimCommentReplies(silentMeta.deps);
  assert.equal(sends(silentMeta).length, 1, "Meta still silent after a pause: one person is spent on finding out, not three");

  // What the page says is what is true.
  const words = (over: Partial<CommentSettings>, connected = true) => commentStanding({ ...commentSettingsFromRow({ comments_read: 5, connection: "ok", enabled: true, enabled_at: minutesAgo(600), last_run_at: minutesAgo(3) }), ...over }, connected, NOW);
  assert.doesNotMatch(words({}, false).words, /[A-Z]_[A-Z]/, "the page never shows a raw setting name");
  assert.ok(words({}).working && /^Connected/.test(words({}).words));
  for (const [over, expected] of [[{ enabled: false }, /switch is off/], [{ connection: "blocked", enabled: false }, /by itself/], [{ connection: "refused" }, /Meta refuses/], [{ connection: "trouble", nextSendAt: minutesAgo(-20) }, /half an hour/], [{ facebookOn: false, instagramOn: false }, /both left out/], [{ lastRunAt: minutesAgo(50) }, /has not come/], [{ replyBody: "علاج {link}" }, /wording/]] as Array<[Partial<CommentSettings>, RegExp]>) {
    assert.ok(!words(over).working, "never shown as answering");
    assert.match(words(over).words, expected);
  }
  assert.match(words({}, false).words, /^Not connected/);
  assert.match(words({ commentsRead: 0 }).words, /no comment at all/);
  const shownAs = (status: string, over: { commentedAt?: string; createdAt?: string; reason?: string } = {}) => commentOutcomeWords({ commentedAt: minutesAgo(5), createdAt: minutesAgo(5), reason: null, status, ...over }, NOW);
  assert.match(shownAs("claimed"), /Being answered/);
  assert.match(shownAs("claimed", { createdAt: minutesAgo(16) }), /Stopped in the middle/);
  assert.match(shownAs("unsure"), /may or may not have gone/);
  assert.match(shownAs("waiting"), /tries again/);
  assert.match(shownAs("waiting", { commentedAt: minutesAgo(26 * 60) }), /too late/);
  assert.ok(["claimed", "unsure", "waiting", "failed", "skipped", "team"].every((status) => !/^Answered/.test(shownAs(status))), "nothing but a confirmed message is called answered");
  assert.equal(new Set(["health", "complaint", "wholesale", "unclear"].map(commentTeamWords)).size, 4, "the team reads why, in four different words");

  // A trouble that lasts is told: after an hour, then daily, once each.
  const lasting = (connection: "ok" | "trouble" | "refused", from: number, to: number) => lastingMessage({ connection, detail: "why", lastRunAt: minutesAgo(-from), now: new Date(NOW.getTime() + to * 60_000), since: NOW.toISOString() });
  assert.equal(lasting("trouble", 50, 55), null, "a short trouble is not told");
  assert.match(lasting("trouble", 58, 63) ?? "", /1 hour/);
  assert.equal(lasting("trouble", 63, 68), null, "told once");
  assert.match(lasting("trouble", 1438, 1443) ?? "", /1 day/);
  assert.equal(lasting("refused", 58, 63), null, "a refusal was told when it began");
  assert.match(lasting("refused", 2878, 2883) ?? "", /2 days/);
  assert.equal(lasting("ok", 58, 63), null);
  const flicker = world([], [], { read: async () => ({ failure: { code: null, reason: "no answer", subcode: null }, ok: false }) }, { connection: "refused" });
  await runSatoslimCommentReplies(flicker.deps);
  assert.deepEqual([flicker.saved[0]?.connection, flicker.told.length], ["refused", 0], "one silent run in the middle of a refusal does not start the alarm again");

  // The switch goes on only when Meta answers, and the look before it touches nothing.
  const off = commentSettingsFromRow(null);
  assert.match((await commentSwitchProblem(off, { token: () => null })) ?? "", /cannot go on yet/);
  assert.match((await commentSwitchProblem(off, { now: () => NOW, read: async () => ({ failure: { code: 200, reason: "no permission", subcode: null }, ok: false }), token: () => TOKEN })) ?? "", /no permission/);
  assert.equal(await commentSwitchProblem(off, world([]).deps), null);
  assert.match((await commentSwitchProblem(commentSettingsFromRow({ facebook_on: false, instagram_on: false }), world([]).deps)) ?? "", /both left out/);
  assert.match((await commentSwitchProblem(off, world([], [], reading({ code: 368, reason: "policy", subcode: null }, [])).deps)) ?? "", /restricts the page/);
  const real = [comment("بكام"), comment("ينفع للحوامل"), comment("تسلم"), comment("السعر", { at: minutesAgo(1) }), comment("شكلها حلو", { own: true }), comment("بكام 01012345678", { at: minutesAgo(15) })];
  const shown = world(real, [], { known: async () => new Set([`facebook:${real[5]?.id}`]) }, { enabled: false, enabledAt: null });
  const preview = await previewSatoslimComments(shown.deps);
  assert.ok(preview.ok);
  assert.deepEqual(Object.fromEntries(preview.rows.map((row) => [row.key.replace("facebook:", ""), row.outcome])), { [real[0]!.id]: "reply", [real[1]!.id]: "team", [real[2]!.id]: "none", [real[3]!.id]: "early", [real[5]!.id]: "done" });
  assert.equal(preview.wouldReply, 1);
  assert.ok(!JSON.stringify(preview).includes("0101234"), "no phone number on the look either");
  assert.deepEqual([shown.log, shown.saved, shown.told], [["read"], [], []], "it reads, and that is all it does");
}

/** Meta's lists: no promise on the order, more than one page, and posts that are gone. */
async function testReadingPages(): Promise<void> {
  const answer = (value: unknown, ok = true) => Promise.resolve({ json: async () => value, ok, status: ok ? 200 : 400 });
  const since = new Date("2026-12-22T12:00:00Z");
  const post = `${SATOSLIM_META_PAGE_ID}_1`;
  const row = (id: string, at: string) => ({ created_time: at, from: { id: `u${id}` }, id, message: "بكام" });
  const old = Array.from({ length: 3 }, (_, index) => row(`old${index}`, `2026-11-0${index + 1}T10:00:00+0000`));
  const meta = (pages: Record<string, unknown>, extra: (path: string) => unknown = () => null): GraphFetch => (url) => {
    const path = decodeURIComponent(url.replace(/^https:\/\/graph\.facebook\.com\/[^/]+\//, ""));
    const special = extra(path);
    if (special) return answer(special, !(special as { error?: unknown }).error);
    if (path.startsWith(`${SATOSLIM_META_PAGE_ID}?`)) return answer({ access_token: PAGE_TOKEN, instagram_business_account: { id: "ig1" } });
    if (path.includes("/published_posts")) return answer({ data: [{ id: post }] });
    if (path.startsWith("act_")) return answer({ data: [] });
    return answer(pages[/&after=(\w+)/.exec(path)?.[1] ?? "first"]);
  };
  const next = (after: string) => ({ cursors: { after }, next: "https://graph.facebook.com/next" });
  const facebook = { facebook: true, instagram: false };

  const oldestFirst = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: old, paging: next("p2") }, p2: { data: [row("new", "2026-12-23T11:00:00+0000")] } }));
  assert.ok(oldestFirst.ok && oldestFirst.comments.some((entry) => entry.id === "new"), "oldest first: the new comment is on the last page, and it is found");
  const newestFirst = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [...old].reverse(), paging: next("p2") } }));
  assert.ok(newestFirst.ok && newestFirst.failure === null, "newest first and all old: no more pages are asked for");
  const endless = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [row("a", "2026-12-23T11:00:00+0000")], paging: next("again") }, again: { data: [row("b", "2026-12-23T10:00:00+0000")], paging: next("again") } }));
  assert.ok(endless.ok && /more comments than/.test(endless.failure?.reason ?? "") && endless.postsRead === 0 && endless.comments.length === 2, "more than Phoenix reads is said, never taken for all of them");

  const twoAds = (path: string) => (path.startsWith("act_1374579301100593") ? (path.includes("after=a2") ? { data: [{ creative: { effective_object_story_id: `${SATOSLIM_META_PAGE_ID}_77` } }] } : { data: [{ creative: { effective_object_story_id: post } }], paging: next("a2") }) : null);
  const ads = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [row("x", "2026-12-23T11:00:00+0000")] } }, twoAds));
  assert.ok(ads.ok && ads.postsAsked === 2, "the ads on the second page are read too");

  const gone = (code: number, subcode?: number) => (path: string) => (path.startsWith("act_1374579301100593") ? { data: [{ creative: { effective_object_story_id: `${SATOSLIM_META_PAGE_ID}_88` } }] } : path.includes("_88/comments") ? { error: { code, error_subcode: subcode, message: "gone" } } : null);
  const deleted = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [] } }, gone(100, 33)));
  assert.ok(deleted.ok && deleted.failure === null, "a post that was taken down is no trouble while its neighbours open");
  const worst = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [] } }, (path) => (path.startsWith("act_2588071191546915") ? { error: { code: 1, message: "try later" } } : gone(368, 1390008)(path))));
  assert.ok(worst.ok && worst.failure?.code === 368 && worst.failure.subcode === 1390008, "the failure that matters most is the one told");

  const bare = await readSatoslimComments(TOKEN, facebook, since, async () => ({ json: async () => null, ok: false, status: 429 }));
  assert.ok(!bare.ok && refusalKind(bare.failure.code, bare.failure.subcode) === "busy", "a bare 429 is too many calls, never one comment's refusal");
  const empty = await readSatoslimComments(TOKEN, facebook, since, meta({}, (path) => (path.includes("/published_posts") ? { data: [] } : null)));
  assert.ok(!empty.ok && /no Facebook post/.test(empty.failure.reason), "no post at all is a failure, never a quiet day");
  assert.ok(ads.ok && ads.adPosts === 2 && deleted.ok, "the ad posts are counted");
  const another = await readSatoslimComments(TOKEN, { facebook: false, instagram: true }, since, meta({}, (path) => (path.startsWith("ig1/media") ? { data: [{ id: "m1" }, { id: "m2" }] } : path.startsWith("m1?") ? { comments: { data: [] }, username: "satoslim.eg" } : path.startsWith("m2?") ? { comments: { data: [{ id: "z1", text: "بكام", timestamp: "2026-12-23T11:00:00+0000", username: "stranger" }] }, username: "another.shop" } : null)));
  assert.ok(another.ok && another.comments.length === 0 && another.failure === null, "an ad that carries another account's post: its people are left alone");

  let time = 0;
  const crawl = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [] } }), () => (time += 90_000));
  assert.ok(crawl.ok === false && /too slow/.test(crawl.failure.reason), "a slow Meta ends the reading, never the lease");

  const instagram = await readSatoslimComments(TOKEN, { facebook: false, instagram: true }, since, meta({}, (path) => (path.startsWith("ig1/media") ? { data: [{ id: "m1" }] } : path.startsWith("m1?") ? { comments: { data: [{ from: { id: "9", username: "buyer" }, id: "i1", text: "بكام", timestamp: "2026-12-23T11:00:00+0000" }], paging: next("i") }, permalink: "https://instagram.com/p/x" } : path.startsWith("m1/comments") ? { data: [{ id: "i2", text: "السعر", timestamp: "2026-12-23T10:00:00+0000", username: "second" }] } : null)));
  assert.ok(instagram.ok);
  assert.deepEqual(instagram.comments.map((entry) => [entry.id, entry.personId, entry.link]), [["i1", "buyer", "https://instagram.com/p/x"], ["i2", "second", "https://instagram.com/p/x"]], "Instagram's second page is read, and the person is named wherever Meta puts the name");
}

async function testMeta(): Promise<void> {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const answer = (value: unknown, ok = true) => Promise.resolve({ json: async () => value, ok, status: ok ? 200 : 400 });
  const adPost = `${SATOSLIM_META_PAGE_ID}_9`;
  const fetcher: GraphFetch = (url, init) => {
    calls.push({ init, url });
    const path = decodeURIComponent(url.replace(/^https:\/\/graph\.facebook\.com\/[^/]+\//, ""));
    if (init.method === "POST") return answer({ message_id: "m1", recipient_id: "r1" });
    if (path.startsWith(`${SATOSLIM_META_PAGE_ID}?`)) return answer({ access_token: PAGE_TOKEN, instagram_business_account: { id: "ig1" } });
    if (path.startsWith(`${SATOSLIM_META_PAGE_ID}/published_posts`)) return answer({ data: [{ id: `${SATOSLIM_META_PAGE_ID}_1` }] });
    if (path.startsWith("ig1/media")) return answer({ data: [{ id: "media1" }] });
    if (path.startsWith("act_")) return answer({ data: [{ creative: { effective_instagram_media_id: "media1", effective_object_story_id: adPost } }, { creative: { effective_object_story_id: "999_1" } }] });
    if (path.startsWith(`${adPost}/comments`)) return answer({ data: [{ can_reply_privately: true, created_time: "2026-12-23T11:00:00+0000", from: { id: "u1" }, id: "f1", message: "بكام" }, { created_time: "2026-12-23T11:01:00+0000", from: { id: SATOSLIM_META_PAGE_ID }, id: "f2", message: "السعر" }] });
    if (path.startsWith("media1?")) {
      return answer({ comments: { data: [{ id: "i1", replies: { data: [{ id: "i2", text: "السعر", timestamp: "2026-12-23T11:05:00+0000", username: "satoslim.eg" }] }, text: "بكام", timestamp: "2026-12-23T11:00:00+0000", username: "someone" }] }, permalink: "https://instagram.com/p/x" });
    }
    if (path.includes("/comments")) return answer({ error: { code: 100, message: `gone ${TOKEN}` } }, false);
    throw new Error(`unexpected call ${path}`);
  };
  const reading = await readSatoslimComments(TOKEN, { facebook: true, instagram: true }, new Date("2026-12-22T12:00:00Z"), fetcher);
  assert.ok(reading.ok);
  assert.deepEqual(reading.comments.map((entry) => [entry.id, entry.own]).sort(), [["f1", false], ["f2", true], ["i1", false], ["i2", true]], "the ad's comments are read, and the page's own words are known as its own");
  assert.ok(reading.failure && !reading.failure.reason.includes(TOKEN), "a post that failed is reported, without the token");
  assert.ok(!calls.some((call) => call.url.includes("999_1")), "another page's post is never read");
  assert.equal(calls.filter((call) => call.url.includes("/media1?")).length, 1, "a post that is also an ad is read once");
  assert.ok(calls.every((call) => call.init.method === "GET"), "reading writes nothing to Meta");

  assert.deepEqual(await sendPrivateReply(PAGE_TOKEN, "f1", "أهلاً", fetcher), { ok: true });
  const sent = calls.at(-1);
  assert.ok(calls.every((call) => !call.url.includes(TOKEN) && !call.url.includes(PAGE_TOKEN) && !call.url.includes("access_token=")), "no token in any address");
  assert.ok(sent?.url.endsWith(`/${SATOSLIM_META_PAGE_ID}/messages`), "the one write is the private message");
  assert.deepEqual(JSON.parse(String(sent?.init.body)), { message: { text: "أهلاً" }, recipient: { comment_id: "f1" } });
  assert.ok((await sendPrivateReply(PAGE_TOKEN, "f1", "x", () => Promise.reject(new Error("reset")))).ok === false);
  const reset = await sendPrivateReply(PAGE_TOKEN, "f1", "x", () => Promise.reject(new Error("reset")));
  assert.ok(!reset.ok && reset.unsure, "a dropped connection may have been sent");

  for (const [code, status] of [[1, 400], [2, 400], [100, 503]] as const) {
    const lost = await sendPrivateReply(PAGE_TOKEN, "f1", "x", async () => ({ json: async () => ({ error: { code, message: "try later" } }), ok: false, status }));
    assert.ok(!lost.ok && lost.unsure, "Meta's own trouble may come after the message went, so the person is remembered");
  }
  const plain = await sendPrivateReply(PAGE_TOKEN, "f1", "x", () => answer({ error: { code: 100, message: "no" } }, false));
  assert.ok(!plain.ok && !plain.unsure, "a plain refusal is a refusal");

  const none = await readSatoslimComments(TOKEN, { facebook: true, instagram: true }, NOW, () => answer({ error: { code: 190, message: "expired" } }, false));
  assert.ok(!none.ok && none.failure.code === 190, "nothing readable is a failure, never \"no comments\"");
  const unreadable: GraphFetch = (url) =>
    url.includes(`/${SATOSLIM_META_PAGE_ID}?`)
      ? answer({ access_token: PAGE_TOKEN, instagram_business_account: { id: "ig1" } })
      : url.includes("published_posts")
        ? answer({ data: [{ id: `${SATOSLIM_META_PAGE_ID}_1` }] })
        : answer({ error: { code: 10, message: "permission" } }, false);
  const shut = await readSatoslimComments(TOKEN, { facebook: true, instagram: true }, NOW, unreadable);
  assert.ok(!shut.ok && shut.failure.code === 10, "the page opens but no post does: still a failure");
}

async function testStore(): Promise<void> {
  const at = NOW.toISOString();
  const on = commentSettingsFromRow({ enabled: true, enabled_at: minutesAgo(600), instagram_on: false });
  const channelBack = commentSettingsWrite(on, { instagramOn: true }, NOW);
  assert.deepEqual([channelBack.instagram_on_at, channelBack.enabled_at], [at, undefined], "a channel turned back on starts from now, and the other one keeps its own waiting people");
  assert.deepEqual(answersSince(commentSettingsFromRow({ enabled: true, enabled_at: minutesAgo(600), instagram_on_at: at })), { facebook: minutesAgo(600), instagram: at });
  assert.deepEqual(answersSince(commentSettingsFromRow({ enabled: true, enabled_at: at, instagram_on_at: minutesAgo(600) })), { facebook: at, instagram: at }, "the later of the two");
  const turnedOn = commentSettingsWrite(commentSettingsFromRow({ connection: "blocked", next_send_at: at }), { enabled: true }, NOW);
  assert.deepEqual([turnedOn.enabled_at, turnedOn.connection, turnedOn.next_send_at], [at, "never", null], "the switch starts from now, with a clean page");
  assert.equal(commentSettingsWrite(on, { enabled: true, facebookOn: true }, NOW).enabled_at, undefined, "saving what is already on moves nothing");
  assert.throws(() => commentSettingsWrite(on, { replyBody: "علاج {link}" }, NOW), /Take out/);

  const one = comment("بكام؟ 01012345678");
  const tables: StandIn["tables"] = { satoslim_comment_replies: [], satoslim_comment_settings: [{ enabled: true, enabled_at: minutesAgo(600), id: 1, pending_alert: null }], satoslim_online_orders: [] };
  const replies = () => tables.satoslim_comment_replies ?? [];
  const run = { alert: null, allRight: true, at, connection: "ok" as const, detail: null, nextSendAt: null, read: { comments: 7, posts: 3 }, switchOff: false };
  // The unique index on (platform, comment_id), which the stand-in does not know by itself.
  const twice: NonNullable<StandIn["failWrites"]> = {
    satoslim_comment_replies: (seen) => (seen.method === "POST" && replies().some((entry) => entry.comment_id === (seen.body as { comment_id?: string }).comment_id) ? { body: { code: "23505", message: "duplicate key" }, status: 409 } : null),
  };
  await withPostgrestStandIn({ failWrites: twice, tables }, async () => {
    await saveCommentRun(run);
    await saveCommentRun({ ...run, read: null });
    assert.deepEqual([(await loadCommentSettings()).postsRead, (await loadCommentSettings()).commentsRead], [3, 7], "a run that read nothing leaves the last figures alone");
    await saveCommentRun({ ...run, alert: "off", connection: "blocked", switchOff: true });
    await saveCommentRun(run);
    const settings = await loadCommentSettings();
    assert.deepEqual([settings.enabled, settings.connection, settings.pendingAlert], [false, "blocked", "off"], "a run that ends after another was blocked never writes over it");
    await clearCommentAlert("an older one");
    assert.equal((await loadCommentSettings()).pendingAlert, "off", "only the message that was taken is cleared");
    await clearCommentAlert("off");
    assert.equal((await loadCommentSettings()).pendingAlert, null);
    assert.equal((await saveCommentSettings({ enabled: true }, "B-10", NOW)).enabled, true, "the save answers with the row it wrote");

    const first = await claimComment(one, "claimed", null);
    assert.ok(first !== null && first.tries === 1);
    const row = replies()[0];
    assert.ok(row && !String(row.comment_text).includes("0101234"), "no phone number is copied");
    assert.deepEqual([...(await knownComments([one]))], [`facebook:${one.id}`]);
    if (row) row.created_at = at;
    const recent = async () => recentReplies(at, at);
    assert.deepEqual([(await recent()).count, (await recent()).people.size], [1, 1]);
    assert.equal(await claimComment(one, "claimed", null), null, "a comment being answered is never claimed twice");
    // Refused, and it waits: offered again, and only then.
    await settleComment(first.id, "waiting", "refused", at);
    assert.equal((await knownComments([one])).size, 0, "a waiting comment is offered again");
    assert.equal((await recent()).people.size, 0, "a refused try reached nobody");
    const second = await claimComment(one, "claimed", null);
    assert.deepEqual(second, { id: first.id, tries: 2 }, "the same row, the second try");
    await settleComment(first.id, "waiting", "busy", at, 1);
    assert.equal(replies()[0]?.tries, 1, "Meta was busy: that try is given back");
    await settleComment(first.id, "failed", "refused", at);
    assert.deepEqual([(await recent()).count, (await recent()).people.size, (await knownComments([one])).size], [1, 0, 1], "a refused try counts toward the day, and leaves the person free under another comment");
    assert.equal(await claimComment(one, "claimed", null), null, "and a failed comment is never taken up again");

    replies().push(
      { comment_id: "s1", comment_text: "بكام", commented_at: at, created_at: at, id: "s1", person_id: "own", platform: "facebook", reason: COMMENT_SKIP_WORDS.answered, status: "skipped", tries: 0 },
      { comment_id: "s2", comment_text: "بكام", commented_at: at, created_at: at, id: "s2", person_id: "late", platform: "facebook", reason: COMMENT_SKIP_WORDS.late, status: "skipped", tries: 0 },
      { comment_id: "t1", comment_text: "ينفع للحوامل", commented_at: at, created_at: at, id: "t1", person_id: "mother", platform: "facebook", reason: "health", status: "team", tries: 0 },
      { comment_id: "o1", comment_text: "بكام", commented_at: minutesAgo(9 * 1440), created_at: minutesAgo(9 * 1440), id: "o1", person_id: "long ago", platform: "facebook", reason: null, status: "sent", tries: 1 },
    );
    assert.deepEqual([[...(await recent()).people], [...(await recent()).withTeam]], [["facebook:own"], ["facebook:mother"]], "whoever the page answered counts as answered, whoever wrote for the team is with the team");
    assert.equal((await recent()).count, 1, "only what was offered to Meta counts toward the day, never the team's or the skipped ones");
    await forgetPeople(minutesAgo(8 * 1440));
    assert.deepEqual(replies().map((entry) => entry.person_id === null), [false, false, false, false, true], "Meta's id of a person is emptied once the week is over");
    const overview = await loadCommentOverview(NOW);
    assert.deepEqual([overview.team.map((entry) => entry.id), overview.rows.length, overview.sent30, overview.team30], [["t1"], 4, 1, 1], "the team's comments have their own list");
  });
  await withPostgrestStandIn({ failReads: { satoslim_comment_settings: { body: { message: "down" }, status: 500 } }, tables }, async () => {
    await assert.rejects(loadCommentSettings(), /could not be read/, "a switch that could not be read is never shown as off");
  });
}

export async function runSatoslimCommentRepliesTests(): Promise<void> {
  testReading();
  testWording();
  testPlan();
  await testRun();
  await testAudit();
  await testReadingPages();
  await testMeta();
  await testStore();
}
