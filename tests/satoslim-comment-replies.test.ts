// Private replies to Satoslim's Facebook and Instagram comments (owner, 22 Dec 2026). Every door is injected: no network,
// no database, no send. Pinned here, each with its own assertion:
//   · the price, the details and "how do I order" get the reply; health and complaints never do;
//   · nothing goes with the switch off, outside production, or with no token;
//   · nobody who commented before the switch was turned on is messaged; one reply per person in seven days;
//   · the claim comes before the send, and an answer that never came back is never sent again;
//   · a permission refusal gives the comment back, "too many" switches the replies off;
//   · the token never travels in an address, and the only write to Meta is the private reply;
//   · the reply carries the store's offers and link, and refuses a health claim or a delivery time;
//   · (audit, 23 Dec 2026) one run at a time; a page Meta restricts is switched off whatever code carries it; where Meta
//     hides the writer, a message goes only on its own "a private reply may go", one per comment; a trouble that lasts is told; the switch goes on only when Meta answers; the look before
//     it sends and saves nothing;
//   · (the second look, the same night) the reader answers only a comment whose every word it knows, pinned on some 2,800
//     comments in ./support/satoslim-comment-corpus.ts; a refusal is a pause of half an hour and three tries at most; one
//     comment the database will not take never costs the others their answer; Meta hiding everything is not a quiet day;
//   · (23 Dec 2026, the first morning) a permission refused on Instagram never holds Facebook back: a person answers there;
//   · (the same day) the ready answers to health questions are the owner's approved words, and Phoenix never sends one;
//   · (the same day, "Yes, send it") a comment that asks only about pharmacies gets his pharmacy reply and not the prices.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { resolveEmployeePortalNavVisibility } from "../src/lib/employee-portal/navigation.ts";
import { notificationPolicySource } from "../src/lib/notifications/policy.ts";
import { canAnswerSatoslimComments, canManageSatoslimWhatsApp } from "../src/lib/satoslim-orders/access.ts";
import { facebookCommentFrom, readSatoslimComments, sendPrivateReply, type CommentReading, type GraphFetch } from "../src/lib/satoslim-orders/comments/meta.ts";
import { readComment, worthReadingAgain } from "../src/lib/satoslim-orders/comments/reader.ts";
import { COMMENT_PHARMACY_ANSWER, COMMENT_READY_ANSWERS } from "../src/lib/satoslim-orders/comments/ready-answers.ts";
import {
  answersSince,
  closedPlatforms,
  COMMENT_INSTAGRAM_CLOSED,
  COMMENT_PAUSE_MS,
  COMMENT_PERSON_KEPT_MS,
  COMMENT_PHARMACY_SENT,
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
  planComments,
  refusalKind,
  SATOSLIM_DEFAULT_COMMENT_REPLY,
  SATOSLIM_PHARMACY_REPLY,
  type CommentSendResult,
  type CommentSettings,
  type SatoslimComment,
} from "../src/lib/satoslim-orders/comments/rules.ts";
import { commentSwitchProblem, connectionMessage, lastingMessage, previewSatoslimComments, runSatoslimCommentReplies, type CommentRunDeps } from "../src/lib/satoslim-orders/comments/run.ts";
import { claimComment, clearCommentAlert, COMMENT_LISTED_DAYS, COMMENT_TEAM_DAYS, forgetOldComments, knownComments, loadCommentOverview, loadCommentSettings, loadCommentTeam, markCommentAnswered, markTeamTold, recentReplies, saveCommentRun, saveCommentSettings, settleComment, untoldTeamComments } from "../src/lib/satoslim-orders/comments/store.ts";
import { ringTeamBell } from "../src/lib/satoslim-orders/comments/team-bell.ts";
import { SATOSLIM_META_PAGE_ID } from "../src/lib/satoslim-orders/meta/health-shape.ts";
import { SATOSLIM_OFFERS } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";
import { A_PERSON_ANSWERS, ASKS_PHARMACIES, COMPLAINT, GETS_THE_REPLY, HEALTH, LEFT_ALONE, NEVER_THE_REPLY, NOT_THE_PHARMACY_REPLY, PASSED_ON, WHOLESALE } from "./support/satoslim-comment-corpus.ts";

export const NOW = new Date("2026-12-23T12:00:00.000Z");
export const minutesAgo = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();
// Built at run time so no token-shaped text sits in the repository.
const TOKEN = ["EAA", "phoenixtesttoken".repeat(3)].join("");
const PAGE_TOKEN = ["EAA", "phoenixpagetoken".repeat(3)].join("");

let serial = 0;
export function comment(text: string, over: Partial<SatoslimComment> = {}): SatoslimComment {
  serial += 1;
  return { at: minutesAgo(10), canReply: null, id: `c${serial}`, link: null, own: false, personId: `p${serial}`, platform: "facebook", text, ...over };
}

function testReading(): void {
  // 🔴 THE LIST. One comment that gets the price wrongly fails the suite, whatever else is right.
  const got = (text: string): string => {
    const verdict = readComment(text);
    return verdict.action === "team" ? verdict.why : verdict.action;
  };
  const never = [...HEALTH, ...COMPLAINT, ...WHOLESALE, ...LEFT_ALONE, ...NEVER_THE_REPLY, ...PASSED_ON];
  assert.ok(never.length > 2100 && GETS_THE_REPLY.length > 900 && A_PERSON_ANSWERS.length > 150 && PASSED_ON.length > 290, "the list itself is there");
  assert.deepEqual(never.filter((text) => got(text) === "reply"), [], "none of these may ever be answered automatically");
  for (const [want, texts] of [["reply", GETS_THE_REPLY], ["health", HEALTH], ["complaint", COMPLAINT], ["wholesale", WHOLESALE], ["none", LEFT_ALONE]] as const) {
    assert.deepEqual(texts.filter((text) => got(text) !== want), [], `every one of these reads "${want}"`);
  }
  assert.deepEqual(A_PERSON_ANSWERS.filter((text) => got(text) === "none"), [], "a buyer Phoenix does not understand whole reaches a person, never nobody");
  assert.deepEqual(PASSED_ON.filter((text) => got(text) === "none"), [], "and so does every other real question: how much weight, how long, a side effect told in passing");
  assert.equal(got("بكام القزقزاخ"), "unclear", "a price word beside a word nobody taught it goes to a person");
  assert.equal(got("بكام 😂"), "unclear", "and so does a price word with a laugh");
  assert.equal(got("@mona_a بكام"), "reply", "a tag is a name, not a word");
  for (const text of ["بكام", "السعر كام؟", "ممكن تفاصيل", "التفاصيل لو سمحت", "عايزه اطلب", "اطلبه ازاي", "عندكم عروض", "price?", "How much", "bkam", "كام", "عايزة علبتين", "عاوزه", "ازاي اعمل اوردر", "ممكن اوردر", "اوردر", "الاقيه فين", "الاوردر بكام"]) {
    assert.deepEqual(readComment(text), { action: "reply" }, `"${text}" asks to buy`);
  }
  for (const text of ["بكام وينفع لمرضى السكر؟", "ينفع للحوامل", "ليه أعراض جانبية؟ وبكام", "آمن؟", "سعره كام وانا عندي ضغط", "price? any side effects", "بكام وعندي مشكلة في القلب", "السعر كام؟ عندي سيولة في الدم", "بنتي عندها 12 سنة السعر كام", "بكام لسن ١٦ سنة", "بكام وانا مريضة القلب", "بكام لأصحاب القلب"]) {
    assert.deepEqual(readComment(text), { action: "team", why: "health" }, `"${text}" is health, whatever else it asks`);
  }
  for (const text of ["طلبت من اسبوع ومجاش", "نصابين", "السعر غالي ومحدش بيرد", "عايزه فلوسي", "الاوردر اتأخر", "الاوردر فين", "ممكن اعرف الاوردر فين", "الطلب ماوصلش", "الاوردر ماوصلنيش", "عملت اوردر ومحدش كلمني", "عايز الغي الاوردر", "الاوردر جه ناقص علبة", "إلغاء الطلب", "رقم الاوردر 25531"]) {
    assert.deepEqual(readComment(text), { action: "team", why: "complaint" }, `"${text}" is for a person`);
  }
  for (const text of ["تسلم ايديكم", "❤️❤️", "", "مش عايزه", "السعر غالي اوي", "السلام عليكم", "حلو السعر"]) {
    assert.deepEqual(readComment(text), { action: "none" }, `"${text.slice(0, 30)}" is left alone`);
  }
  for (const text of ["نزلتي كام كيلو", "عندكم شغل؟", "مطلوب مندوبين", "حلو؟", "عايزه انام", "حد جربه", "💰💰؟", "عايزين نفهم", "كلمني حد الساعه ٩ بالليل عشان بكون في الشغل", "can u call me", "momken 7ad yefhmny", `${"كلام ".repeat(60)} ممكن حد يرد`, "غالي ليه كده"]) {
    assert.notEqual(got(text), "none", `"${text.slice(0, 30)}" asks something, and whoever asks is never left alone`);
  }
  // 🔴 LEFT ALONE ONLY WHEN EVERY WORD IS KNOWN TO BE TALK. Each of these sounds friendly, or says nothing Phoenix knows.
  for (const text of ["مش عايزه العلبه", "العلبه يا غالي", "السعر يا غالي", "المنتج ده كويس", "ده كويس", "تم الشحن", "الرد يا جماعه", "كلام في كلام", "ابو كبير", "علي الصفحه", "ساره التوصيل", "ساره التفاصيل", "Sara please", "is it good", "في منه", "احمد محمد السعر", "صباح الخير العلبه", "تحفه 🤮", "تسلم ايديكم 😡", "👎", "🤮", "وديتوها شقه غلط", "متابعين معاكم من اسبوع ومفيش حد", "انا راجعه من الشغل تعبانه", "ايه الشغل ده", "شغل فالصو", "لقيته بسعر اقل", "الخدمه مش حلوه", "المنتج ده", "wrong item delivered", "وشي احمر بعد اول واحده", "رمى الشنطه عند البواب ومشي", "شكرا بس لسه", "الحمد لله بس دايخه", "ساره الواحده", "منتج مقلد", "اختي اخدته وتعبت", "اوعوا تطلبوا", "مش عايزه الاوردر", "السعر الله", "يارب الرد", "خسيت 5 كيلو وبعدها رجعو", "غالي بس العلبه جت مفتوحه", "حلوه العلبه بس ناقصه", "انا مش عايزه المنتج", "لا شكرا رجعوه", "ممتاز لو وصل", "كلام ".repeat(60)]) {
    assert.ok(!["none", "reply"].includes(got(text)), `"${text.slice(0, 40)}" is not known to be talk, so a person reads it`);
  }
  for (const text of ["Sara Hassan", "Habib Elsharkawy", "ساره الشرقاوي", "منال عبد الرحمن", "أحمد المصرى", "احمد محمد", "يا رب", "ما شاء الله تبارك الله", "الف مبروك يا كابتن", "شوفي يا ساره", "تسلم ايدك يا مصمم", "ههههه", "hahaha", "السعر حلو يا منى", "مش عايزه", "لا شكرا", "غالي اوي", "شكرا على الرد", "nice product", "السعر 330 جنيه", "جمعه مباركه", "👍👍", "تم", "متابعه", "mashallah", "اللهم صل على سيدنا محمد وعلى اله وصحبه"]) {
    assert.equal(got(text), "none", `"${text}" is a friend, a prayer or an opinion: nobody has to answer it`);
  }
  for (const text of ["س ع ر", "بكا م", "السعرلوسمحت", "بي كم"]) assert.equal(got(text), "reply", `"${text}" is the price, typed oddly`);
  assert.equal(got(`بكام ${"كلام ".repeat(60)}`), "unclear", "a story that asks the price: a person reads it");
  assert.equal(got("بكام ".repeat(60)), "unclear", "and nothing that long is ever answered, even when every word is known");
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
  assert.deepEqual(plan([comment("بكام", { personId: "same" }), comment("السعر", { personId: "same" })]).map((entry) => entry.status), ["reply", "later"], "one person, one reply: the other comment waits to see whether that one goes");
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
  assert.deepEqual(plan([comment("بكام", { personId: null })]).map((entry) => [entry.status, entry.reason]), [["later", COMMENT_SKIP_WORDS.unnamed]], "with neither a name nor a yes from Meta nobody is messaged, and the next run asks again");
  const neverNamed = plan([comment("بكام", { at: minutesAgo(24 * 60 + 10), personId: null })], { since: both(minutesAgo(3000)) });
  assert.deepEqual(neverNamed.map((entry) => [entry.status, entry.reason]), [["skipped", COMMENT_SKIP_WORDS.unnamed]], "a buyer nobody named all day is written down, never lost without a word");
  // 🔴 Facebook hides who writes and still says a private reply may go: then it is one message per comment.
  const hidden = (text: string, over: Partial<SatoslimComment> = {}) => comment(text, { canReply: true, personId: null, ...over });
  assert.deepEqual(plan([hidden("بكام")]).map((entry) => [entry.status, entry.reason]), [["reply", null]], "a hidden writer is answered on Meta's own yes");
  assert.deepEqual(plan([hidden("بكام"), hidden("السعر"), hidden("ينفع للحوامل")], { people: new Set(["facebook:p1"]), withTeam: new Set(["facebook:p2"]) }).map((entry) => entry.status), ["reply", "reply", "team"], "each comment on its own, and health still goes to a person");
  assert.deepEqual(plan([hidden("بكام", { canReply: false })]).map((entry) => [entry.status, entry.reason]), [["skipped", COMMENT_SKIP_WORDS.answered]], "never against Meta's no");
  assert.deepEqual(plan([hidden("بكام", { at: minutesAgo(24 * 60 + 10) })], { since: both(minutesAgo(3000)) }).map((entry) => entry.reason), [COMMENT_SKIP_WORDS.late], "nor a day late");
  const asked = hidden("بكام");
  assert.equal(plan([asked], { known: new Set([`facebook:${asked.id}`]) }).length, 0, "nor twice under one comment");
  assert.deepEqual(plan([comment("بكام", { at: minutesAgo(20), canReply: true, personId: "x" }), comment("السعر", { canReply: true, personId: "x" })]).map((entry) => entry.status), ["reply", "later"], "whoever Meta does name still gets one, not two");
  const read = facebookCommentFrom({ can_reply_privately: true, created_time: "2026-12-23T11:50:00+0000", id: "9_1", message: "بكام" });
  assert.deepEqual([read?.personId, read?.canReply, read?.own], [null, true, false], "and that is how Meta's answer without a name is read");
  assert.deepEqual(closedPlatforms([comment("بكام", { personId: null }), comment("x", { own: true }), comment("y", { platform: "instagram" })]), ["facebook"], "a platform where Meta names nobody and says no yes is known");
  assert.deepEqual(closedPlatforms([comment("بكام", { personId: null }), comment("y")]), [], "one unnamed person is only that person");
  assert.deepEqual(closedPlatforms([hidden("بكام"), hidden("السعر", { canReply: false })]), [], "hidden names with one yes among them are no fault");
  assert.deepEqual(closedPlatforms([hidden("بكام", { canReply: false }), hidden("السعر", { canReply: false })]), [], "two the page's own message reached first are an ordinary day");
  assert.deepEqual(closedPlatforms(["بكام", "السعر", "كام"].map((text) => hidden(text, { canReply: false }))), ["facebook"], "three and not one yes is a missing permission");
}

type World = { deps: Partial<CommentRunDeps>; bells: string[]; waits: number[]; leases: string[]; log: string[]; saved: Array<Parameters<CommentRunDeps["save"]>[0]>; told: string[] };

export function world(comments: SatoslimComment[], answers: CommentSendResult[] = [], over: Partial<CommentRunDeps> = {}, settings: Partial<CommentSettings> = {}): World {
  const log: string[] = [];
  const saved: World["saved"] = [];
  const told: string[] = [];
  const leases: string[] = [];
  const bells: string[] = [];
  const waits: number[] = [];
  const reading: CommentReading = { adPosts: 1, busy: false, comments, failure: null, ok: true, pageToken: PAGE_TOKEN, postsAsked: 1, postsRead: 1 };
  const deps: Partial<CommentRunDeps> = {
    bell: async () => void bells.push(`after ${log.length} steps`),
    claim: async (entry, status) => {
      log.push(`claim ${entry.id} ${status}`);
      return { id: entry.id, tries: status === "claimed" ? 1 : 0 };
    },
    forget: async () => void bells.push("forget"),
    known: async () => new Set(),
    lease: async () => async () => void leases.push("given back"),
    memory: { blocked: null, toldAlert: null },
    now: () => NOW,
    production: () => true,
    read: async () => {
      log.push("read");
      return reading;
    },
    // Never the real one here: the two readings have their own file (tests/satoslim-comment-readings.test.ts).
    readTwice: async () => ({ understood: new Set(), unread: 0 }),
    recent: async () => ({ count: 0, instagramClosed: false, people: new Set(), withTeam: new Set() }),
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
    wait: async (ms) => void waits.push(ms),
    ...over,
  };
  return { bells, deps, leases, log, saved, told, waits };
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
  const full = await runSatoslimCommentReplies(world([comment("بكام")], [], { recent: async () => ({ count: COMMENT_SENDS_PER_DAY, instagramClosed: false, people: new Set(), withTeam: new Set() }) }).deps);
  assert.ok(full.ran && full.sent === 0 && full.waiting === 1 && full.connection === "trouble", "so does a day, and people left waiting by it are a trouble he sees");

  const down = world([], [], { read: async () => ({ busy: false, failure: { code: 190, reason: "expired", subcode: null }, ok: false }) });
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
  // "This comment had its one message already": the person is reached, never a failure and never tried again.
  const twiceOver = world(five, five.map(() => refusal(10900)));
  const twiceRun = await runSatoslimCommentReplies(twiceOver.deps);
  assert.ok(twiceRun.ran && twiceRun.skipped === 5 && twiceRun.failed === 0 && twiceRun.connection === "ok" && sends(twiceOver).length === 5, "five people the page answered itself are no fault of the connection");
  assert.ok(twiceOver.log.includes(`skipped ${five[0]?.id}`), "and each row says so");
  // Instagram says the same in its own words (-1/2534023), as it did for three buyers the team had answered by hand.
  assert.equal(refusalKind(-1, 2534023), "answered", "a comment a person already answered by hand is no failure");

  // 🔴 A permission refused on Instagram stays on Instagram (Meta's own code of 23 Dec 2026: 200/2534048).
  const mixed = [comment("بكام", { platform: "instagram" }), comment("بكام"), comment("السعر", { platform: "instagram" }), comment("بكام")];
  const reasons: string[] = [];
  const watched: Partial<CommentRunDeps> = { settle: async (id, status, reason) => void reasons.push(`${status} ${id} ${reason}`) };
  const shutThere = world(mixed, [refusal(200, false, 2534048)], watched);
  const shutRun = await runSatoslimCommentReplies(shutThere.deps);
  assert.deepEqual(sends(shutThere), [mixed[0], mixed[1], mixed[3]].map((entry) => `send ${entry?.id}`), "Meta is asked once about Instagram, and Facebook's buyers are answered in the same run");
  assert.ok(shutRun.ran && shutRun.sent === 2 && shutRun.team === 2 && shutRun.waiting === 0 && shutRun.failed === 0, "nobody on Instagram is lost: a person answers them");
  assert.ok(reasons.includes(`team ${mixed[0]?.id} ${COMMENT_INSTAGRAM_CLOSED}`) && shutThere.log.includes(`claim ${mixed[2]?.id} team`), "both of them, the one Meta refused and the one it was not asked about");
  assert.deepEqual([shutThere.saved[0]?.connection, shutThere.saved[0]?.nextSendAt], ["trouble", null], "no pause: Facebook goes on at the next run");
  assert.ok(shutThere.told.length === 1 && /Instagram/.test(shutThere.told[0] ?? "") && /Facebook is not affected/.test(shutThere.told[0] ?? ""), "and he is told");
  const toldToday = world([comment("بكام", { platform: "instagram" })], [refusal(200)], { recent: async () => ({ count: 1, instagramClosed: true, people: new Set(), withTeam: new Set() }) });
  await runSatoslimCommentReplies(toldToday.deps);
  assert.deepEqual([sends(toldToday).length, toldToday.told.length], [1, 0], "the next question asks Meta again, and he is not told twice in a day");
  const deadThere = world([comment("بكام", { platform: "instagram" }), comment("بكام")], [refusal(190)]);
  const deadRun = await runSatoslimCommentReplies(deadThere.deps);
  assert.ok(deadRun.ran && deadRun.connection === "refused" && sends(deadThere).length === 1 && deadThere.saved[0]?.nextSendAt, "a dead token is both channels' trouble, wherever it shows first");
  assert.match(commentTeamWords(COMMENT_INSTAGRAM_CLOSED), /price or pharmacy question on Instagram/, "the team's list says why it is there");

  // Meta's own fault for a moment: the person waits for the next run, and three in a row stop the run.
  assert.deepEqual([refusalKind(1), refusalKind(2), refusalKind(1200), refusalKind(10900)], ["passing", "passing", "passing", "answered"]);
  const hiccup = world(five, [refusal(2)]);
  const hiccupRun = await runSatoslimCommentReplies(hiccup.deps);
  assert.ok(hiccupRun.ran && hiccupRun.sent === 4 && hiccupRun.waiting === 1 && hiccupRun.failed === 0 && hiccup.saved[0]?.nextSendAt === null, "one hiccup loses nobody and stops nobody");
  const outage = world(five, five.map(() => refusal(2)));
  const outageRun = await runSatoslimCommentReplies(outage.deps);
  assert.ok(outageRun.ran && sends(outage).length === 3 && outageRun.waiting === 5 && outage.saved[0]?.nextSendAt, "Meta down: three tries, then half an hour of nothing, and everybody still waits");
  const lastTry = world([five[0] as SatoslimComment], [refusal(2)], { claim: async (entry) => ({ id: entry.id, tries: 3 }) });
  const lastRun = await runSatoslimCommentReplies(lastTry.deps);
  assert.ok(lastRun.ran && lastRun.failed === 1 && lastRun.waiting === 0 && lastTry.log.includes(`failed ${five[0]?.id}`), "the third try is the last");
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
  const reading = (failure: { code: number | null; reason: string; subcode: number | null }, comments: SatoslimComment[], busy = false): Partial<CommentRunDeps> => ({ read: async () => ({ adPosts: 1, busy, comments, failure, ok: true, pageToken: PAGE_TOKEN, postsAsked: 9, postsRead: 7 }) });
  const breathless = world(five, [], reading({ code: 80001, reason: "too many calls", subcode: null }, five, true));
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
  assert.deepEqual([saves, lostOff.waits, lostOff.told.length, sends(lostOff).length, memory.blocked !== null], [6, [500, 1000, 2000, 4000, 8000], 1, 1, true], "tried for a quarter of a minute, told all the same, and remembered");
  assert.deepEqual(lostOff.leases, [], "and the lease stays taken, so no other server goes on where this one stopped");
  const nextRun = world(five, [], { lease: async () => null, memory });
  assert.deepEqual(await runSatoslimCommentReplies(nextRun.deps), { ran: false, reason: "blocked" });
  assert.deepEqual([nextRun.log, nextRun.saved[0]?.switchOff, nextRun.told.length, memory.blocked], [["save blocked"], true, 0, null], "the next run sends nothing: it saves the switch as off first, before it even asks for the lease, and does not tell him twice");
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
  for (const [over, expected] of [[{ enabled: false }, /switch is off/], [{ connection: "blocked", enabled: false }, /by itself/], [{ connection: "refused" }, /Nobody is answered\. Phoenix keeps trying/], [{ connection: "trouble", nextSendAt: minutesAgo(-20) }, /half an hour/], [{ facebookOn: false, instagramOn: false }, /both left out/], [{ lastRunAt: minutesAgo(50) }, /has not come/], [{ replyBody: "علاج {link}" }, /wording/]] as Array<[Partial<CommentSettings>, RegExp]>) {
    assert.ok(!words(over).working, "never shown as answering");
    assert.match(words(over).words, expected);
  }
  assert.match(words({}, false).words, /^Not connected/);
  assert.match(words({ commentsRead: 0 }).words, /no comment at all/);
  const shownAs = (status: string, over: { actedAt?: string; commentedAt?: string; reason?: string } = {}, answering = true) => commentOutcomeWords({ actedAt: minutesAgo(5), commentedAt: minutesAgo(5), reason: null, status, ...over }, NOW, answering);
  assert.match(shownAs("claimed"), /Being answered/);
  assert.match(shownAs("claimed", { actedAt: minutesAgo(16) }), /Stopped in the middle/);
  assert.match(shownAs("unsure"), /may or may not have gone/);
  assert.match(shownAs("waiting"), /tries again/);
  assert.match(shownAs("waiting", {}, false), /replies are off now/, "nobody tries again while the replies are off");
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
  const flicker = world([], [], { read: async () => ({ busy: false, failure: { code: null, reason: "no answer", subcode: null }, ok: false }) }, { connection: "refused" });
  await runSatoslimCommentReplies(flicker.deps);
  assert.deepEqual([flicker.saved[0]?.connection, flicker.told.length], ["refused", 0], "one silent run in the middle of a refusal does not start the alarm again");

  // The switch goes on only when Meta answers, and the look before it touches nothing.
  const off = commentSettingsFromRow(null);
  assert.match((await commentSwitchProblem(off, { token: () => null })) ?? "", /cannot go on yet/);
  assert.match((await commentSwitchProblem(off, { now: () => NOW, read: async () => ({ busy: false, failure: { code: 200, reason: "no permission", subcode: null }, ok: false }), token: () => TOKEN })) ?? "", /no permission/);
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

  // Two accounts refuse at once: the worse one is told, and "too many calls" is remembered all the same.
  const both = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [] } }, (path) => (path.startsWith("act_1374579301100593") ? { error: { code: 17, message: "too many" } } : path.startsWith("act_2588071191546915") ? { error: { code: 368, message: "restricted" } } : null)));
  assert.deepEqual([both.busy, both.failure?.code], [true, 368], "a worse failure never hides that Meta asked for a rest");
  // Two posts are read at the same moment: the first is refused by a block, the second by Meta's own passing trouble.
  const thenPassing = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [] } }, (path) => gone(368)(path) ?? (path.startsWith(`${post}/comments`) ? { error: { code: 1, message: "try later" } } : null)));
  assert.equal(thenPassing.failure?.code, 368, "a passing fault read after a block never hides the block");
  const asked: string[] = [];
  const dying = await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [row("a", "2026-12-23T11:00:00+0000")] } }, (path) => (asked.push(path), path.startsWith("act_1374579301100593") ? { error: { code: 190, message: "expired" } } : null)));
  assert.ok(dying.failure?.code === 190 && !asked.some((path) => path.includes("/comments")), "a dead token ends the reading there and then: no post is asked for after it");
  const alive: string[] = [];
  await readSatoslimComments(TOKEN, facebook, since, meta({ first: { data: [] } }, (path) => (alive.push(path), path.startsWith("act_1374579301100593") ? { error: { code: 10, message: "permission" } } : null)));
  assert.ok(alive.some((path) => path.includes("/comments")), "one door that is shut does not close the others");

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
  const tables: StandIn["tables"] = { satoslim_comment_replies: [], satoslim_comment_settings: [{ enabled: true, enabled_at: minutesAgo(600), id: 1, pending_alert: null }], employees: [{ full_name: "Hamed Rowaida", hr_id: "A-9", nickname: null }], satoslim_online_orders: [] };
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
    assert.equal((await saveCommentSettings({ enabled: true }, "b-10", NOW)).enabled, true, "the save answers with the row it wrote");
    assert.equal((tables.satoslim_comment_settings?.[0] as { updated_by_hr_id?: string } | undefined)?.updated_by_hr_id, "B-10", "who changed it is written as HR writes it, never the lower-case form the access check compares");

    const yesterday = minutesAgo(23 * 60);
    const first = await claimComment(one, "claimed", null, yesterday);
    assert.ok(first !== null && first.tries === 1);
    const row = replies()[0];
    assert.ok(row && !String(row.comment_text).includes("0101234"), "no phone number is copied");
    assert.deepEqual([...(await knownComments([one]))], [`facebook:${one.id}`]);
    const recent = async () => recentReplies(minutesAgo(7 * 1440), minutesAgo(60));
    assert.deepEqual([(await recent()).count, (await recent()).people.size], [0, 1], "yesterday's try is not of this hour, and its person is of this week");
    assert.equal(await claimComment(one, "claimed", null, at), null, "a comment being answered is never claimed twice");
    // Refused, and it waits: offered again, and only then.
    await settleComment(first.id, "waiting", "refused", at);
    assert.equal((await knownComments([one])).size, 0, "a waiting comment is offered again");
    assert.equal((await recent()).people.size, 0, "a refused try reached nobody");
    const second = await claimComment(one, "claimed", null, at);
    assert.deepEqual(second, { id: first.id, tries: 2 }, "the same row, the second try");
    assert.deepEqual([replies()[0]?.acted_at, (await recent()).count], [at, 2], "and it counts from now: a comment tried again today is today's message");
    await settleComment(first.id, "waiting", "busy", at, 1);
    assert.equal(replies()[0]?.tries, 1, "Meta was busy: that try is given back");
    await settleComment(first.id, "failed", "refused", at);
    assert.deepEqual([(await recent()).count, (await recent()).people.size, (await knownComments([one])).size], [1, 0, 1], "a refused try counts toward the day, and leaves the person free under another comment");
    assert.equal(await claimComment(one, "claimed", null, at), null, "and a failed comment is never taken up again");
    assert.equal((await recent()).instagramClosed, false);
    for (const [reason, acted, told] of [["health", at, false], [COMMENT_INSTAGRAM_CLOSED, yesterday, false], [COMMENT_INSTAGRAM_CLOSED, at, true]] as const) {
      replies().push({ acted_at: acted, answered_at: at, comment_id: "shut", id: "shut", person_id: null, platform: "instagram", reason, status: "team", tries: 1 });
      assert.equal((await recent()).instagramClosed, told, "only Meta's own refusal of today counts as already told");
      replies().pop();
    }

    const kept = (id: string, over: Record<string, unknown>) => ({ acted_at: at, answered_at: null, answered_by_hr_id: null, comment_id: id, comment_text: "بكام", commented_at: at, id, link: `https://facebook.com/${id}`, person_id: id, platform: "facebook", reason: null, status: "sent", told_at: null, tries: 0, ...over });
    replies().push(
      kept("own", { reason: COMMENT_SKIP_WORDS.answered, status: "skipped" }),
      kept("late", { reason: COMMENT_SKIP_WORDS.late, status: "skipped" }),
      kept("mother", { comment_text: "ينفع للحوامل", reason: "health", status: "team" }),
      kept("still waits", { acted_at: minutesAgo(9 * 1440), commented_at: minutesAgo(9 * 1440), reason: "health", status: "team" }),
      kept("answered then", { acted_at: minutesAgo(9 * 1440), answered_at: minutesAgo(8 * 1440), commented_at: minutesAgo(9 * 1440), reason: "health", status: "team" }),
      kept("ninety-one days", { acted_at: minutesAgo(91 * 1440), commented_at: minutesAgo(91 * 1440), reason: "health", status: "team" }),
      kept("nine days", { acted_at: minutesAgo(9 * 1440), commented_at: minutesAgo(9 * 1440), tries: 1 }),
      kept("month", { acted_at: minutesAgo(31 * 1440), commented_at: minutesAgo(31 * 1440), person_id: null }),
      kept("month team", { acted_at: minutesAgo(31 * 1440), commented_at: minutesAgo(31 * 1440), person_id: null, reason: "complaint", status: "team" }),
      kept("season team", { acted_at: minutesAgo(91 * 1440), commented_at: minutesAgo(91 * 1440), person_id: null, reason: "complaint", status: "team" }),
    );
    await forgetOldComments(NOW);
    assert.deepEqual([[...(await recent()).people], [...(await recent()).withTeam].sort()], [["facebook:own"], ["facebook:mother", "facebook:still waits"]], "whoever the page answered counts as answered; whoever still waits for the team is with the team, however long");
    assert.equal((await recent()).count, 1, "only what was offered to Meta counts toward the day, never the team's or the skipped ones");
    const emptied = (column: string, empty: unknown) => replies().filter((entry) => entry[column] === empty && !String(entry.id).startsWith("month") && !String(entry.id).startsWith("season")).map((entry) => entry.id);
    assert.deepEqual(emptied("person_id", null), ["answered then", "ninety-one days", "nine days"], "Meta's id of a person is emptied once the week is over, or three months for whoever still waits");
    for (const id of ["still waits", "answered then", "ninety-one days"]) replies().splice(replies().findIndex((entry) => entry.id === id), 1);
    const words = (id: string) => replies().filter((entry) => entry.id === id).map((entry) => [entry.comment_text, entry.link])[0];
    assert.deepEqual([words("month"), words("season team")], [["", null], ["", null]], "a stranger's words and the way to them go after a month, and after three on the team's list");
    assert.deepEqual([words("month team")?.[0], words("nine days")?.[0]], ["بكام", "بكام"], "and not before");
    const overview = await loadCommentOverview(NOW);
    assert.deepEqual([overview.rows.map((entry) => entry.id).includes("mother"), overview.rows.length, overview.sent30], [false, 4, 1], "the price questions, without the team's");

    // The team's list, "Answered", and the bell.
    const lists = async () => {
      const team = await loadCommentTeam(NOW);
      return [team.waiting.map((entry) => entry.id), team.waitingTotal, team.answered.map((entry) => entry.id)];
    };
    assert.deepEqual(await lists(), [["mother", "month team"], 2, []], "who still waits, newest first, for three months");
    assert.equal(await markCommentAnswered("mother", true, "A-9", NOW), true);
    assert.equal(await markCommentAnswered("mother", true, "B-10", NOW), true, "a second press is no error");
    assert.deepEqual([await lists(), replies().find((entry) => entry.id === "mother")?.answered_by_hr_id], [[["month team"], 1, ["mother"]], "A-9"], "and the first person's name stays");
    const named = (await loadCommentTeam(NOW)).answered[0];
    assert.deepEqual([named?.answeredBy, named?.answeredAt], ["Hamed Rowaida", at], "the page says who answered, by name");
    assert.equal(await markCommentAnswered("mother", false, "A-9", NOW), true);
    assert.deepEqual(await lists(), [["mother", "month team"], 2, []], "and it can be taken back");
    assert.deepEqual([await markCommentAnswered("own", true, "A-9", NOW), await markCommentAnswered("nobody", true, "A-9", NOW)], [false, false], "only a comment on the team's list can be answered");
    const waits = minutesAgo(31 * 1440);
    assert.deepEqual(await untoldTeamComments(NOW), { ids: ["mother", "month team"], lastToldAt: null, oldestAt: waits });
    await markTeamTold(["mother"], at);
    assert.deepEqual(await untoldTeamComments(NOW), { ids: ["month team"], lastToldAt: at, oldestAt: waits }, "told once");
  });
  await withPostgrestStandIn({ failReads: { satoslim_comment_settings: { body: { message: "down" }, status: 500 } }, tables }, async () => {
    await assert.rejects(loadCommentSettings(), /could not be read/, "a switch that could not be read is never shown as off");
  });
}

/** The bell for the team: how many, never the words; at most once an hour; told only once the bell holds it. */
async function testBell(): Promise<void> {
  const notices: Array<{ newestId: string; title: string; message: string }> = [];
  const marked: string[][] = [];
  const alarms: unknown[] = [];
  const ring = (ids: string[], lastToldAt: string | null, takes: boolean | Error = true, oldestAt = minutesAgo(30)) =>
    ringTeamBell(NOW, { alarm: (error) => void alarms.push(error), notify: async (notice) => (takes instanceof Error ? Promise.reject(takes) : (notices.push(notice), takes)), told: async (told) => void marked.push([...told]), untold: async () => ({ ids, lastToldAt, oldestAt }) });
  assert.equal(await ring([], null), false, "nobody new, no notice");
  assert.equal(await ring(["n2", "n1"], minutesAgo(59)), false, "told within the hour: these wait for the next one");
  assert.deepEqual([notices.length, marked.length], [0, 0]);
  assert.equal(await ring(["n2", "n1"], minutesAgo(60)), true);
  assert.deepEqual([notices[0]?.newestId, marked], ["n2", [["n2", "n1"]]], "one notice for all of them, and all are marked told");
  assert.match(notices[0]?.title ?? "", /^2 Satoslim comments/);
  assert.equal(await ring(["n3"], null), true);
  assert.match(notices[1]?.title ?? "", /^A Satoslim comment/);
  await assert.rejects(ring(["n4"], null, false), /did not take/);
  assert.deepEqual([marked.length, alarms.length], [2, 0], "a notice the bell did not take is told again on the next run, and one miss is no alarm");
  await assert.rejects(ring(["n4"], null, false, minutesAgo(125)), /did not take/);
  await assert.rejects(ring(["n4"], null, new Error("no such person"), minutesAgo(125)), /no such person/);
  assert.equal(alarms.length, 2, "somebody has waited two hours and nobody was told, refused or thrown: that is an error, not a warning");

  // The real notice: in the bell of the one person named, and nowhere else.
  const outside: string[] = [];
  const tables: StandIn["tables"] = { employees: [{ full_name: "Hamed Rowaida", hr_id: "A-9", status: "active" }], notification_deliveries: [], notification_events: [], satoslim_comment_replies: [{ acted_at: minutesAgo(3), answered_at: null, comment_text: "انا عندي السكر ينفع", id: "bell-1", status: "team", told_at: null }] };
  await withPostgrestStandIn({ outbound: (seen) => (outside.push(seen.target), null), tables }, async () => {
    assert.equal(await ringTeamBell(NOW), true);
    assert.equal(await ringTeamBell(new Date(NOW.getTime() + 5 * 60_000)), false, "five minutes later there is nothing new to say");
  });
  const [event] = tables.notification_events ?? [];
  assert.deepEqual([tables.notification_events?.length, tables.notification_deliveries?.map((row) => [row.channel, row.recipient_hr_id, row.status])], [1, [["in_app", "A-9", "sent"]]]);
  assert.ok(event && !JSON.stringify(event).includes("السكر"), "what a stranger wrote about their health never travels");
  assert.ok(JSON.stringify(event).includes("/employee-portals/satoslim/comments"), "it opens his page");
  assert.equal(tables.satoslim_comment_replies?.[0]?.told_at, NOW.toISOString());
  assert.deepEqual(outside, [], "no email, no Telegram, no WhatsApp");
}

/** Who may read the team's list and press "Answered". */
function testSeats(): void {
  assert.ok(canAnswerSatoslimComments("Super Admin", null) && canAnswerSatoslimComments("Marketing Manager", "A-9") && canAnswerSatoslimComments("Marketing Manager", "a-9"));
  for (const [role, hrId] of [["Marketing Manager", "B-1"], ["Marketing Manager", null], ["CEO", "AA"], ["Finance Manager", "B-185"], ["Employee", "OF-0001"], ["Medical Rep", "CN-0013"], [null, null]] as const) {
    assert.equal(canAnswerSatoslimComments(role, hrId), false, `${role} ${hrId}: the person is named, never the role`);
  }
  assert.equal(canManageSatoslimWhatsApp("Marketing Manager"), false, "the switch and the message stay the Super Admin's");
}

/** The two pages, the menu row and the button's door: each asks the seat on the server before anything is read or written. */
function testDoors(): void {
  const his = readFileSync("app/employee-portals/satoslim/comments/page.tsx", "utf8");
  const main = readFileSync("app/(admin)/admin/satoslim/comments/page.tsx", "utf8");
  const gates = [[his, 'if (access.source === "guest" || !canAnswerSatoslimComments(access.role, access.hrId)) redirect("/employee-portals");'], [main, 'if (access.source === "guest" || !canManageSatoslimWhatsApp(access.role)) redirect("/admin");']] as const;
  for (const [page, gate] of gates) {
    assert.ok(page.includes(gate), "the page asks for its own seat");
    for (const read of ["loadCommentTeam(", "loadCommentSettings(", "loadCommentOverview("]) assert.ok(!page.includes(read) || page.indexOf(read) > page.indexOf(gate), `${read} comes after the seat`);
  }
  assert.doesNotMatch(his, /SatoslimCommentRepliesPanel|loadCommentOverview|replyBody/, "his page has the team's list alone: no switch, no message, no price questions");
  assert.match(his, /commentStanding\(settings, metaCommentsToken\(\) !== null, now\)\.working/, "and it says when no new comment is arriving, so an empty list is never taken for a quiet day");

  const route = readFileSync("app/api/admin/satoslim/comments/answered/route.ts", "utf8");
  const steps = ["assertSameOriginMutation(request)", 'if (access.source === "guest" || !canAnswerSatoslimComments(access.role, access.hrId))', "!COMMENT_ID.test(commentId)", "await markCommentAnswered(", "await writeAuditLog("].map((step) => route.indexOf(step));
  assert.ok(steps.every((at, index) => at > (steps[index - 1] ?? 0)), "same origin, the seat, the comment's id, the write, the audit: in that order");

  const button = readFileSync("src/components/admin/satoslim/satoslim-comment-answered.tsx", "utf8");
  const lists = readFileSync("src/components/admin/satoslim/satoslim-comment-lists.tsx", "utf8");
  assert.doesNotMatch(button, /textarea|<input|contentEditable/i, "a button, and nothing to type a reply in");
  for (const view of [button, lists, his, main]) assert.doesNotMatch(view, /rounded|overflow-x-auto|overflow-x-scroll|min-w-\[|truncate|line-clamp/, "square edges, no sideways scroll, text wraps");
  assert.match(lists, /could not be read just now/, "a list that could not be read is never drawn as an empty one");

  const row = (role: string, hrId: string | null) => resolveEmployeePortalNavVisibility(role, null, null, null, hrId).showSatoslimCommentsTab;
  assert.deepEqual([row("Marketing Manager", "A-9"), row("Marketing Manager", "B-1"), row("Employee", "OF-0001"), row("Medical Rep", null)], [true, false, false, false], "the menu row is drawn for exactly the person the page lets in");
  assert.equal(notificationPolicySource({ eventType: "satoslim_comments_waiting", module: "satoslim" }), "exact", "the bell's notice has its own policy, never the default one");
}

/** The second look of 23 Dec 2026: thirteen faults, each with the bad day it would have shown on. */
async function testSecondLook(): Promise<void> {
  const five = Array.from({ length: 5 }, () => comment("بكام"));
  const sends = (one: World) => one.log.filter((line) => line.startsWith("send"));
  const from = (over: Partial<Extract<CommentReading, { ok: true }>>): Partial<CommentRunDeps> => ({ read: async () => ({ adPosts: 1, busy: false, comments: five, failure: null, ok: true, pageToken: PAGE_TOKEN, postsAsked: 9, postsRead: 7, ...over }) });
  const halfAnHour = new Date(NOW.getTime() + COMMENT_PAUSE_MS).toISOString();

  // "Too many calls" under a worse failure is still too many calls.
  const hidden = world(five, [], from({ busy: true, failure: { code: 10, reason: "no permission", subcode: null } }));
  await runSatoslimCommentReplies(hidden.deps);
  assert.deepEqual([sends(hidden).length, hidden.saved[0]?.nextSendAt], [0, halfAnHour], "Meta was out of breath somewhere: nothing goes on top, whatever else went wrong");
  const shut = world([], [], { read: async () => ({ busy: true, failure: { code: 10, reason: "no permission", subcode: null }, ok: false }) });
  await runSatoslimCommentReplies(shut.deps);
  assert.equal(shut.saved[0]?.nextSendAt, halfAnHour, "and when nothing at all was read");
  // A token that dies while Phoenix reads.
  for (const code of [190, 102]) {
    const dying = world([...five, comment("ينفع للحوامل")], [], from({ comments: [...five, comment("ينفع للحوامل")], failure: { code, reason: "expired", subcode: null } }));
    const dyingRun = await runSatoslimCommentReplies(dying.deps);
    assert.ok(dyingRun.ran && dyingRun.connection === "refused" && sends(dying).length === 0 && dyingRun.team === 1 && dying.saved[0]?.nextSendAt === null && dying.told.length === 1, `${code}: nobody is messaged on a dead token, the team's list is still written, and he is told at once`);
  }
  const dead = world(five, [refusal(102)]);
  await runSatoslimCommentReplies(dead.deps);
  assert.equal(sends(dead).length, 1, "a session that ended is the same dead token when it shows on a send");

  // Meta names nobody.
  const nameless = (count: number) => Array.from({ length: count }, () => comment("بكام", { personId: null }));
  const three = world([...nameless(3), comment("اهلا", { own: true, personId: SATOSLIM_META_PAGE_ID })]);
  const threeRun = await runSatoslimCommentReplies(three.deps);
  assert.ok(threeRun.ran && threeRun.connection === "refused" && threeRun.sent === 0 && three.told.length === 1 && /does not say who/.test(three.told[0] ?? ""), "three people, not one name and not one yes: nobody can be answered, and he is told on that run");
  const two = await runSatoslimCommentReplies(world(nameless(2)).deps);
  assert.ok(two.ran && two.connection === "trouble", "two can be chance");
  const staysSo = world(nameless(1), [], {}, { connection: "refused" });
  const stays = await runSatoslimCommentReplies(staysSo.deps);
  assert.ok(stays.ran && stays.connection === "refused" && staysSo.told.length === 0, "a quieter hour does not end it");
  const ended = await runSatoslimCommentReplies(world([...nameless(3), comment("بكام")], [], {}, { connection: "refused" }).deps);
  assert.ok(ended.ran && ended.connection === "ok" && ended.sent === 1, "one name does");
  const off = commentSettingsFromRow(null);
  assert.match((await commentSwitchProblem(off, world(nameless(3)).deps)) ?? "", /does not say who/, "and the switch does not go on that way");
  // 🔴 What Facebook really answers (read 23 Dec 2026): no names, and "a private reply may go" on almost every comment.
  const open = (count: number, canReply = true) => nameless(count).map((entry) => ({ ...entry, canReply }));
  const facebook = world(open(4));
  const facebookRun = await runSatoslimCommentReplies(facebook.deps);
  assert.ok(facebookRun.ran && facebookRun.connection === "ok" && facebookRun.sent === 4 && facebook.told.length === 0 && facebook.saved[0]?.detail === null, "🔴 hidden names do not stop the replies, and nobody is told of a fault that is not there");
  assert.equal(await commentSwitchProblem(off, world(open(4)).deps), null, "🔴 and the switch goes on");
  const openLook = await previewSatoslimComments(world(open(4)).deps);
  assert.ok(openLook.ok && openLook.problem === null && openLook.wouldReply === 4, "🔴 and the look before it shows them");
  const beaten = world(open(2, false));
  const beatenRun = await runSatoslimCommentReplies(beaten.deps);
  assert.ok(beatenRun.ran && beatenRun.connection === "ok" && beatenRun.sent === 0 && beatenRun.skipped === 2, "a day where the page's own message was first is no trouble");
  const allNo = await runSatoslimCommentReplies(world(open(3, false)).deps);
  assert.ok(allNo.ran && allNo.connection === "refused", "three hidden people and three times no: nobody can be answered");
  const keepsWhy = world(open(1, false), [], {}, { connection: "refused", connectionDetail: "why it began" });
  await runSatoslimCommentReplies(keepsWhy.deps);
  assert.deepEqual([keepsWhy.saved[0]?.connection, keepsWhy.saved[0]?.detail], ["refused", "why it began"], "one more no neither ends it nor wipes the reason");
  const reopened = await runSatoslimCommentReplies(world(open(1), [], {}, { connection: "refused" }).deps);
  assert.ok(reopened.ran && reopened.connection === "ok" && reopened.sent === 1, "one yes does");
  assert.match((await commentSwitchProblem(off, world([], [], from({ failure: { code: 190, reason: "expired", subcode: null } })).deps)) ?? "", /access token/, "nor on a token that is dying");

  // The day's limit.
  const crowd = world(five, [], { recent: async () => ({ count: COMMENT_SENDS_PER_DAY - 2, instagramClosed: false, people: new Set(), withTeam: new Set() }) });
  const crowdRun = await runSatoslimCommentReplies(crowd.deps);
  assert.ok(crowdRun.ran && crowdRun.sent === 2 && crowdRun.waiting === 3 && crowd.saved[0]?.nextSendAt === halfAnHour, "the day is full with people waiting: Meta is left alone for half an hour");
  const justFull = world(five.slice(0, 2), [], { recent: async () => ({ count: COMMENT_SENDS_PER_DAY - 2, instagramClosed: false, people: new Set(), withTeam: new Set() }) });
  await runSatoslimCommentReplies(justFull.deps);
  assert.deepEqual([justFull.saved[0]?.connection, justFull.saved[0]?.nextSendAt], ["ok", null], "nobody waiting: nothing is wrong");

  // Meta shows only the page's own words.
  const ownOnly = world([comment("شكرا ليكم", { own: true }), comment("اهلا", { own: true })]);
  await runSatoslimCommentReplies(ownOnly.deps);
  assert.ok(ownOnly.saved[0]?.read?.comments === 0 && /no comment at all/.test(ownOnly.told[0] ?? ""), "the page's own comments never hide that nobody else's are shown");

  // Off and on again in the middle of a run.
  let looks = 0;
  const flipped = world([comment("بكام", { at: minutesAgo(30) }), comment("بكام", { at: minutesAgo(20) }), comment("بكام", { at: minutesAgo(5) })], [], { settings: async () => commentSettingsFromRow({ comments_read: 5, connection: "ok", enabled: true, enabled_at: (looks += 1) > 1 ? minutesAgo(10) : minutesAgo(600) }) });
  const flippedRun = await runSatoslimCommentReplies(flipped.deps);
  assert.ok(flippedRun.ran && flippedRun.sent === 1 && flippedRun.waiting === 0 && flipped.log.filter((line) => line.startsWith("claim")).length === 1, "it starts from the new moment: whoever wrote before it is neither messaged nor claimed nor counted");
  const unread = world(five, [], (() => {
    let turn = 0;
    return { settings: async () => ((turn += 1) > 2 ? Promise.reject(new Error("down")) : commentSettingsFromRow({ comments_read: 5, connection: "ok", enabled: true, enabled_at: minutesAgo(600) })) };
  })());
  const unreadRun = await runSatoslimCommentReplies(unread.deps);
  assert.ok(unreadRun.ran && unreadRun.sent === 1 && unreadRun.waiting === 4 && unreadRun.connection === "trouble", "a switch that cannot be read stops the sending, and is not called all right");

  // One person under two comments.
  const pair = [comment("بكام", { at: minutesAgo(20), personId: "same" }), comment("السعر", { personId: "same" })];
  const both = world(pair, [refusal(100)]);
  const bothRun = await runSatoslimCommentReplies(both.deps);
  assert.ok(bothRun.ran && bothRun.failed === 1 && bothRun.waiting === 0 && bothRun.skipped === 0 && !both.log.some((line) => line.includes(` ${pair[1]?.id}`)), "the other comment is not written off: Meta refused the first, so it is that person's only chance");
  const look = await previewSatoslimComments(world(pair).deps);
  assert.ok(look.ok && look.wouldReply === 1 && look.rows.some((row) => row.outcome === "later" && row.reason === COMMENT_SKIP_WORDS.first), "and the look says so");

  // Around every run: the old words go first, the bell is last, and neither can stop the other.
  const usual = world(five);
  await runSatoslimCommentReplies(usual.deps);
  assert.deepEqual(usual.bells, ["forget", `after ${usual.log.length} steps`]);
  const switchedOff = world(five, [], {}, { enabled: false });
  await runSatoslimCommentReplies(switchedOff.deps);
  assert.deepEqual(switchedOff.bells, ["forget", "after 0 steps"], "with the replies off too");
  const clumsy = world(five, [], { bell: async () => Promise.reject(new Error("bell")), forget: async () => Promise.reject(new Error("forget")) });
  const clumsyRun = await runSatoslimCommentReplies(clumsy.deps);
  assert.ok(clumsyRun.ran && clumsyRun.sent === 5, "either one failing costs nobody an answer");
  const dies = world(five, [], { known: async () => Promise.reject(new Error("down")) });
  await assert.rejects(runSatoslimCommentReplies(dies.deps), /down/);
  assert.equal(dies.bells.length, 2, "a run that dies still rings for who is already waiting");
  const alongside = world(five, [], { lease: async () => null });
  await runSatoslimCommentReplies(alongside.deps);
  assert.deepEqual(alongside.bells, ["forget"], "but the run beside another leaves the bell to it");
  const laptop = world(five, [], { production: () => false }, { pendingAlert: "switched off" });
  await runSatoslimCommentReplies(laptop.deps);
  assert.deepEqual([laptop.bells, laptop.told, laptop.log], [[], [], []], "a computer that is not production touches nothing at all");

  // A write is tried again after a moment, not in the same breath.
  let tries = 0;
  const shaky = world([comment("بكام")], [], { settle: async () => ((tries += 1) < 3 ? Promise.reject(new Error("reset")) : undefined) });
  const shakyRun = await runSatoslimCommentReplies(shaky.deps);
  assert.ok(shakyRun.ran && shakyRun.connection === "ok" && tries === 3 && shaky.waits.length === 2 && shaky.waits.every((ms) => ms > 0));

  // Nothing private is copied, however it is typed.
  for (const typed of ["0100–123–4567", "٠١٠*١٢٣٤*٥٦٧٨", "010 , 1234 , 5678", "+20 (100) 123-4567"]) assert.equal(keptCommentText(`بكام ${typed}`).replace(/[^\p{Nd}]/gu, ""), "", `${typed} is a phone number`);
  assert.equal(keptCommentText("@mona.ali بكام mona@example.com"), "[name] بكام [email address]");
  assert.equal(keptCommentText(`بكام ${"😀".slice(0, 1)}`), "بكام", "half an emoji would fail the whole row");
  assert.equal([...keptCommentText("😀".repeat(400))].length, 300, "cut between characters, never inside one");
}

/** "Is it in pharmacies?" gets the reply the owner approved, never the prices, and never in place of them (23 Dec 2026). */
async function testPharmacies(): Promise<void> {
  const about = (text: string): string => {
    const verdict = readComment(text);
    return verdict.action === "reply" ? (verdict.about ?? "prices") : verdict.action;
  };
  assert.ok(ASKS_PHARMACIES.length > 30 && NOT_THE_PHARMACY_REPLY.length > 28, "the lists are there");
  assert.deepEqual(ASKS_PHARMACIES.filter((text) => about(text) !== "pharmacies"), [], "each of these asks only about pharmacies");
  assert.deepEqual(NOT_THE_PHARMACY_REPLY.filter((text) => about(text) === "pharmacies"), [], "and none of these does");
  assert.deepEqual(NOT_THE_PHARMACY_REPLY.filter((text) => about(text) === "none"), [], "nor is one of them left alone");
  assert.deepEqual([...HEALTH, ...COMPLAINT, ...WHOLESALE, ...LEFT_ALONE, ...NEVER_THE_REPLY, ...PASSED_ON].filter((text) => about(text) === "pharmacies"), [], "nor anything Phoenix may never answer");
  assert.deepEqual(GETS_THE_REPLY.filter((text) => about(text) === "pharmacies" && !/صيدل/.test(text)), [], "and the price stays the answer to a price question");
  assert.equal(worthReadingAgain("موجود في الصيدليات"), false, "it is understood, so no reading is paid for");

  assert.deepEqual(commentReplyViolations(SATOSLIM_PHARMACY_REPLY), [], "it passes the guard every message passes");
  const texts: string[] = [];
  const asked = [comment("موجود في الصيدليات"), comment("بكام"), comment("متوفر في العزبي؟", { platform: "instagram" })];
  const ran = world(asked, [], { send: async (_token, _id, text) => (texts.push(text), { ok: true }) });
  await runSatoslimCommentReplies(ran.deps);
  assert.equal(texts.length, 3, "everybody is answered once");
  assert.equal(texts.filter((text) => text === commentReplyText(SATOSLIM_PHARMACY_REPLY, "facebook")).length, 1, "the pharmacy question on Facebook");
  assert.equal(texts.filter((text) => text === commentReplyText(SATOSLIM_PHARMACY_REPLY, "instagram")).length, 1, "the one on Instagram, with its own link");
  assert.equal(texts.filter((text) => text === commentReplyText(SATOSLIM_DEFAULT_COMMENT_REPLY, "facebook")).length, 1, "and the price question gets the prices");
  const plan = planComments({ comments: [comment("موجود في الصيدليات")], known: new Set(), now: NOW, people: new Set(), since: { facebook: minutesAgo(60), instagram: minutesAgo(60) }, withTeam: new Set() });
  assert.deepEqual(plan.map(({ about: which, reason, status }) => [which, reason, status]), [["pharmacies", COMMENT_PHARMACY_SENT, "reply"]], "and the page says which reply went");
  assert.match(readFileSync("src/components/admin/satoslim/satoslim-comment-replies-panel.tsx", "utf8"), /commentReplyText\(SATOSLIM_PHARMACY_REPLY, "facebook"\)/, "he sees its words beside the prices");
}

/** The six answers the owner approved word for word (23 Dec 2026, "Approve all five", then the liver), for a person to copy. */
function testReadyAnswers(): void {
  assert.deepEqual(COMMENT_READY_ANSWERS.map((answer) => answer.key), ["pregnancy", "breastfeeding", "kidney", "liver", "diabetes", "other"]);
  const words = COMMENT_READY_ANSWERS.map((answer) => answer.text);
  assert.equal(createHash("sha256").update(words.join("\n")).digest("hex").slice(0, 16), "4d744ef0a549052b", "these words were approved one by one: a changed letter needs the owner's new yes, and then this fingerprint moves");
  for (const text of words) {
    assert.ok(text.includes("مكمل غذائي") && text.includes("طبيبك"), "a supplement, and ask your doctor");
    assert.doesNotMatch(text, /علاج|دواء|آمن|طبيعي|فعال|حرق|تخسيس|مضمون|الدم|إنسولين|انسولين|وزن|كيلو|http|[0-9٠-٩]/, "no cure, no promise, no blood sugar, no weight, no price and no link");
    assert.doesNotMatch(text, /(?<!مش )مناسب/, "it never says that Satoslim suits somebody");
    assert.ok(commentReplyBytes(text) <= COMMENT_REPLY_MAX_BYTES, "and it fits one Instagram message");
  }
  for (const asked of ["بكام وانا عندي كبد", "ينفع لمرضى الكبد", "السعر لو عندي كبد دهني", "بكام وانزيمات الكبد عندي عاليه", "كبدي تعبان بكام", "موجود في الصيدليات وانا عندي كبد"]) {
    assert.deepEqual(readComment(asked), { action: "team", why: "health" }, `${asked}: a liver question goes to a person, never to the prices or the pharmacy reply`);
  }
  const pharmacy = COMMENT_PHARMACY_ANSWER.text;
  assert.equal(createHash("sha256").update(pharmacy).digest("hex").slice(0, 16), "8c54f1f57a5f371e", "the pharmacy answer was approved too (23 Dec 2026): a changed letter needs the owner's new yes");
  assert.match(pharmacy, /اتصلوا بالفرع الأول/, "nobody is sent to a branch that may have none");
  assert.doesNotMatch(pharmacy, /علاج|دواء|آمن|طبيعي|فعال|حرق|تخسيس|مضمون|وزن|كيلو|كل الصيدليات|[0-9٠-٩]/, "no promise, no weight, no price, and never every pharmacy");
  assert.ok(commentReplyBytes(pharmacy) <= COMMENT_REPLY_MAX_BYTES, "and it fits one Instagram message");
  const panel = readFileSync("src/components/admin/satoslim/satoslim-comment-ready-answers.tsx", "utf8");
  assert.match(panel, /\[\.\.\.COMMENT_READY_ANSWERS, COMMENT_PHARMACY_ANSWER\]/, "the page lists the health answers and the pharmacy one");
  assert.match(panel, /\{ANSWERS\.map\(/, "and draws that list");
  assert.match(readFileSync("src/components/admin/satoslim/satoslim-comment-lists.tsx", "utf8"), /^\s*<SatoslimCommentReadyAnswers \/>$/m, "they stand on the page beside who is waiting");
  assert.doesNotMatch(panel, /fetch\(|<textarea|<input|contentEditable/i, "the panel copies and sends nothing");
  assert.doesNotMatch(panel, /rounded|overflow-x-auto|overflow-x-scroll|min-w-\[|truncate|line-clamp/, "square edges, no sideways scroll, text wraps");
  for (const file of ["run.ts", "readings.ts", "meta.ts", "rules.ts"]) assert.doesNotMatch(readFileSync(`src/lib/satoslim-orders/comments/${file}`, "utf8"), /ready-answers|health-answers/, "nothing that sends under a comment can reach them");
}

/** The public privacy page tells strangers, and Meta, how long their words are kept: it may never say another number. */
function testPrivacyPage(): void {
  const page = readFileSync(new URL("../app/privacy/page.tsx", import.meta.url), "utf8").replace(/&apos;/g, "'").replace(/\s+/g, " ");
  const personDays = COMMENT_PERSON_KEPT_MS / (24 * 60 * 60 * 1000);
  for (const sentence of [
    "if you ask the price, how to order or whether it is sold in pharmacies, you may get one private message from us",
    `We delete the text and the link after ${COMMENT_LISTED_DAYS} days, or after ${COMMENT_TEAM_DAYS} days if your comment went to our team.`,
    `We delete Meta's identifier for you after ${personDays} days, or when our team answers you if that is later, and after ${COMMENT_TEAM_DAYS} days at the latest.`,
  ]) assert.ok(page.includes(sentence), `the privacy page must say: ${sentence}`);
}

export async function runSatoslimCommentRepliesTests(): Promise<void> {
  testReading();
  testWording();
  testPlan();
  await testRun();
  await testAudit();
  await testSecondLook();
  await testBell();
  testSeats();
  testDoors();
  await testReadingPages();
  await testMeta();
  await testStore();
  await testPharmacies();
  testReadyAnswers();
  testPrivacyPage();
}
