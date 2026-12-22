// Private replies to Satoslim's Facebook and Instagram comments (owner, 22 Dec 2026). Every door is injected: no network,
// no database, no send. Pinned here, each with its own assertion:
//   · the price, the details and "how do I order" get the reply; health and complaints never do;
//   · nothing goes with the switch off, outside production, or with no token;
//   · nobody who commented before the switch was turned on is messaged; one reply per person in seven days;
//   · the claim comes before the send, and an answer that never came back is never sent again;
//   · a permission refusal gives the comment back, "too many" switches the replies off;
//   · the token never travels in an address, and the only write to Meta is the private reply;
//   · the reply carries the store's offers and link, and refuses a health claim or a delivery time.

import assert from "node:assert/strict";

import { readSatoslimComments, sendPrivateReply, type CommentReading, type GraphFetch } from "../src/lib/satoslim-orders/comments/meta.ts";
import {
  COMMENT_REPLY_MAX_BYTES,
  COMMENT_SENDS_PER_DAY,
  COMMENT_SENDS_PER_RUN,
  commentConnectionWords,
  commentReplyBytes,
  commentReplyText,
  commentReplyViolations,
  commentSettingsFromRow,
  commentSettingsWrite,
  keptCommentText,
  planComments,
  readComment,
  refusalKind,
  SATOSLIM_DEFAULT_COMMENT_REPLY,
  type CommentSendResult,
  type CommentSettings,
  type SatoslimComment,
} from "../src/lib/satoslim-orders/comments/rules.ts";
import { connectionMessage, runSatoslimCommentReplies, type CommentRunDeps } from "../src/lib/satoslim-orders/comments/run.ts";
import { claimComment, clearCommentAlert, knownComments, loadCommentSettings, saveCommentRun } from "../src/lib/satoslim-orders/comments/store.ts";
import { SATOSLIM_META_PAGE_ID } from "../src/lib/satoslim-orders/meta/health-shape.ts";
import { SATOSLIM_OFFERS } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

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
  const plan = (comments: SatoslimComment[], over: Partial<Parameters<typeof planComments>[0]> = {}) => planComments({ comments, known: new Set(), now: NOW, people: new Set(), since, ...over });
  assert.equal(plan([comment("بكام", { at: minutesAgo(61) })]).length, 0, "a comment written before the switch was turned on is never answered");
  assert.equal(plan([comment("بكام")], { since: null }).length, 0, "no switch time, nobody answered");
  assert.equal(plan([comment("بكام", { at: minutesAgo(1) })]).length, 0, "the page's own automatic message gets two minutes first");
  assert.equal(plan([comment("بكام", { at: minutesAgo(25 * 60) })], { since: minutesAgo(3000) }).length, 0, "a day-old question is not answered late");
  assert.equal(plan([comment("بكام", { own: true })]).length, 0, "the page never answers itself");
  const once = comment("بكام");
  assert.equal(plan([once], { known: new Set([`facebook:${once.id}`]) }).length, 0, "a comment already in the table is done");
  assert.deepEqual(plan([comment("بكام", { canReply: false })]).map((entry) => entry.status), ["skipped"], "Meta says it cannot be answered");
  assert.deepEqual(plan([comment("بكام", { personId: "same" }), comment("السعر", { personId: "same" })]).map((entry) => entry.status), ["reply", "skipped"], "one person, one reply");
  assert.deepEqual(plan([comment("بكام", { personId: "old" })], { people: new Set(["facebook:old"]) }).map((entry) => entry.status), ["skipped"], "answered this week already");
  assert.deepEqual(plan([comment("ينفع للحوامل", { personId: "old" })]).map((entry) => entry.status), ["team"]);
}

type World = { deps: Partial<CommentRunDeps>; log: string[]; saved: Array<{ alert: string | null; connection: string; switchOff: boolean }>; told: string[] };

function world(comments: SatoslimComment[], answers: CommentSendResult[] = [], over: Partial<CommentRunDeps> = {}, settings: Partial<CommentSettings> = {}): World {
  const log: string[] = [];
  const saved: World["saved"] = [];
  const told: string[] = [];
  const reading: CommentReading = { comments, failure: null, ok: true, pageToken: PAGE_TOKEN, postsAsked: 1, postsRead: 1 };
  const deps: Partial<CommentRunDeps> = {
    claim: async (entry, status) => {
      log.push(`claim ${entry.id} ${status}`);
      return entry.id;
    },
    known: async () => new Set(),
    now: () => NOW,
    production: () => true,
    read: async () => {
      log.push("read");
      return reading;
    },
    recent: async () => ({ count: 0, people: new Set() }),
    release: async (id) => void log.push(`release ${id}`),
    save: async (patch) => {
      saved.push(patch);
      log.push(`save ${patch.connection}`);
    },
    send: async (_token, id) => {
      log.push(`send ${id}`);
      return answers.shift() ?? { ok: true };
    },
    settings: async () => ({ ...commentSettingsFromRow({ connection: "ok", enabled: true, enabled_at: minutesAgo(600) }), ...settings }),
    settle: async (id, status) => void log.push(`${status} ${id}`),
    tell: async (message) => {
      told.push(message);
      return true;
    },
    told: async () => void log.push("told"),
    token: () => TOKEN,
    ...over,
  };
  return { deps, log, saved, told };
}

const refusal = (code: number | null, unsure = false): CommentSendResult => ({ code, ok: false, reason: `refused ${code}`, unsure });

async function testRun(): Promise<void> {
  for (const [why, over, settings] of [
    ["off", {}, { enabled: false }],
    ["production only", { production: () => false }, {}],
    ["not connected", { token: () => null }, {}],
    ["wording", {}, { replyBody: "علاج {link}" }],
  ] as Array<[string, Partial<CommentRunDeps>, Partial<CommentSettings>]>) {
    const shut = world([comment("بكام")], [], over, settings);
    assert.deepEqual(await runSatoslimCommentReplies(shut.deps), { ran: false, reason: why });
    assert.deepEqual(shut.log, [], `${why}: nothing is read, claimed or sent`);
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
  assert.ok(quiet.log.includes(`unsure ${silent.id}`) && !quiet.log.includes(`release ${silent.id}`), "no answer from Meta: kept as unsure, never offered again");

  const many = Array.from({ length: 5 }, () => comment("بكام"));
  const refused = world(many, many.map(() => refusal(10)));
  const stopped = await runSatoslimCommentReplies(refused.deps);
  assert.ok(stopped.ran && stopped.connection === "refused" && stopped.waiting === 5 && stopped.failed === 0);
  assert.equal(refused.log.filter((line) => line.startsWith("send")).length, 3, "three permission refusals stop the run");
  assert.equal(refused.log.filter((line) => line.startsWith("release")).length, 3, "and every one of them waits for the next");
  assert.equal(refused.told.length, 1, "the Super Admin is told once");

  const [bad, fine] = [comment("بكام", { at: minutesAgo(20) }), comment("بكام")];
  const mixed = world([bad, fine], [refusal(10), { ok: true }]);
  const after = await runSatoslimCommentReplies(mixed.deps);
  assert.ok(after.ran && after.connection === "ok" && mixed.log.includes(`failed ${bad.id}`), "one refusal between good ones is that comment's own, and is not tried for ever");

  const blocked = world(many, [refusal(368)]);
  await runSatoslimCommentReplies(blocked.deps);
  assert.equal(blocked.log.filter((line) => line.startsWith("send")).length, 1, "a policy refusal stops at once");
  assert.deepEqual(blocked.saved.map((patch) => [patch.connection, patch.switchOff]), [["blocked", true]], "and switches the replies off");
  assert.ok(blocked.log.indexOf("save blocked") < blocked.log.findIndex((line) => line.startsWith("release")), "the switch goes off before anything else that could fail");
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
  const picky = world(refusedCrowd, refusedCrowd.map(() => refusal(100)));
  await runSatoslimCommentReplies(picky.deps);
  assert.equal(picky.log.filter((line) => line.startsWith("send")).length, COMMENT_SENDS_PER_RUN, "a refused try counts toward the run's limit");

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
  const full = await runSatoslimCommentReplies(world([comment("بكام")], [], { recent: async () => ({ count: COMMENT_SENDS_PER_DAY, people: new Set() }) }).deps);
  assert.ok(full.ran && full.sent === 0 && full.waiting === 1, "so does a day");

  const down = world([], [], { read: async () => ({ failure: { code: 190, reason: "expired" }, ok: false }) });
  const dead = await runSatoslimCommentReplies(down.deps);
  assert.ok(dead.ran && dead.connection === "refused" && down.told.length === 1);
  assert.equal(connectionMessage("refused", "refused", null), null, "told once, not every five minutes");
  assert.equal(connectionMessage("ok", "trouble", null), null, "a slow answer is not an alarm");
  assert.match(commentConnectionWords(commentSettingsFromRow(null), false), /^Not connected/);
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
  const on = commentSettingsFromRow({ enabled: true, enabled_at: minutesAgo(600), instagram_on: false });
  assert.equal(commentSettingsWrite(on, { instagramOn: true }, NOW).enabled_at, NOW.toISOString(), "a channel turned back on never answers whoever asked while it was off");
  assert.equal(commentSettingsWrite(commentSettingsFromRow(null), { enabled: true }, NOW).enabled_at, NOW.toISOString(), "nor does the switch");
  assert.equal(commentSettingsWrite(on, { enabled: true, facebookOn: true }, NOW).enabled_at, undefined, "saving what is already on moves nothing");
  assert.throws(() => commentSettingsWrite(on, { replyBody: "علاج {link}" }, NOW), /Take out/);

  const one = comment("بكام؟ 01012345678");
  const at = NOW.toISOString();
  const tables: StandIn["tables"] = { satoslim_comment_replies: [], satoslim_comment_settings: [{ enabled: true, enabled_at: minutesAgo(600), id: 1, pending_alert: null }] };
  const run = { alert: null, at, connection: "ok" as const, detail: null, read: true, switchOff: false };
  await withPostgrestStandIn({ tables }, async () => {
    await saveCommentRun({ ...run, alert: "off", connection: "blocked", switchOff: true });
    await saveCommentRun(run);
    const settings = await loadCommentSettings();
    assert.deepEqual([settings.enabled, settings.connection, settings.pendingAlert], [false, "blocked", "off"], "a run that ends after another was blocked never writes over it");
    await clearCommentAlert("an older one");
    assert.equal((await loadCommentSettings()).pendingAlert, "off", "only the message that was taken is cleared");
    await clearCommentAlert("off");
    assert.equal((await loadCommentSettings()).pendingAlert, null);

    const id = await claimComment(one, "claimed", null);
    assert.ok(id !== null);
    const row = tables.satoslim_comment_replies?.[0];
    assert.ok(row && !String(row.comment_text).includes("0101234"), "no phone number is copied");
    assert.deepEqual([...(await knownComments([one]))], [`facebook:${one.id}`]);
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
  await testMeta();
  await testStore();
}
