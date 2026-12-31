import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "@/lib/auth/permissions";
import { guideTitle } from "@/lib/fino/guide-title.ts";
import { guideAnswer, stepsOf } from "@/lib/fino/guide-text.ts";
import { answerGuide, guidesFor } from "@/lib/fino/guides.ts";
import { asksHow, HOW, howKey, NOT_HERE } from "@/lib/fino/how.ts";
import { OWN_GUIDES } from "@/lib/fino/own-guides.ts";
import { forgetPhoenixCrmConfig } from "@/lib/phoenix-crm/server/settings";
import { SUPPORT_GUIDES, supportGuideFingerprint, type SupportGuide } from "@/lib/support-bot/guides";
import { invalidateSupportGuideApprovalsCache } from "@/lib/support-bot/owner-store";
import { supportForbiddenTextProblems } from "@/lib/support-bot/wording";

import { withPostgrestStandIn } from "./support/postgrest-stand-in.ts";

/**
 * FINO SAYS HOW A THING IS DONE (30 Dec 2026). Reps asked him "how do I validate a doctor with no sign", "how do I open the
 * CRM with my fingerprint", and got a figure or nothing. He now shows Phoenix Support's own approved pages, and five of
 * his own where Support has none. The names on the screens they quote are checked in `support-bot-guides.test.ts`.
 */
const LANGUAGES = ["ar", "en"] as const;
const his = (text: string) => text.replace(/\{([^|{}]*)\|([^{}]*)\}/g, "$1");
const hers = (text: string) => text.replace(/\{([^|{}]*)\|([^{}]*)\}/g, "$2");

/** A page Support writes tomorrow is given its words and its readers here, or is said to be none of his. */
function testEveryGuideHasItsReaders() {
  const guides = [...OWN_GUIDES, ...SUPPORT_GUIDES];
  assert.equal(new Set(guides.map((guide) => guide.key)).size, guides.length, "no key is used twice");
  const lost = guides.filter((guide) => !HOW[guide.key] && !NOT_HERE.includes(guide.key)).map((guide) => guide.key);
  assert.deepEqual(lost, [], "a guide with no entry in HOW is found by nobody");
  const keys = new Set(guides.map((guide) => guide.key));
  assert.deepEqual(Object.keys(HOW).filter((key) => !keys.has(key)), [], "an entry of HOW whose guide is gone");
}

/** Every line of a guide is on the screen: a step, a point, a heading or plain words, and nothing of Telegram's chat. */
function testAGuideAsAnAnswer() {
  for (const guide of [...OWN_GUIDES, ...SUPPORT_GUIDES].filter((entry) => !NOT_HERE.includes(entry.key))) {
    const answer = guideAnswer({ body: guide.body, href: "/x", title: guide.title });
    for (const language of LANGUAGES) {
      const steps = answer[language].steps ?? [];
      const words = [answer[language].s, ...steps.map(([, line]) => line)].join("\n");
      assert.ok(steps.length > 1, `${guide.key} (${language}) has no steps`);
      assert.doesNotMatch(words, /\{link\}|this chat|هذه المحادثة/, `${guide.key} (${language}) speaks of the chat`);
      assert.ok(steps.every(([mark, line]) => line.length > 0 && /^(\d+|•|–|h|)$/.test(mark)), `${guide.key} (${language})`);
    }
  }
  assert.deepEqual(stepsOf("Two ways:\n١. الأولى\n2. The second.\n• A point\nPlain words.\nOpen it here: {link}"), [["h", "Two ways:"], ["1", "الأولى"], ["2", "The second."], ["•", "A point"], ["", "Plain words."]]);
}

/** Nothing he says may let somebody feel checked, in Support's own words for it; and a woman is spoken to as a woman. */
function testHisOwnGuidesAreSaidRight() {
  for (const guide of OWN_GUIDES) {
    for (const [reader, read] of [["a man", his], ["a woman", hers]] as const) {
      for (const language of LANGUAGES) {
        const text = read(`${guide.title[language]}\n${guide.body[language]}`);
        assert.doesNotMatch(text, /[{}|]/, `${guide.key} (${language}) shows its brackets to ${reader}`);
        assert.deepEqual(supportForbiddenTextProblems(text), [], `${guide.key} (${language})`);
      }
    }
    assert.doesNotMatch(guide.title.ar, /[{}]/, `${guide.key}: a title stands in a list, where nobody is spoken to`);
    assert.doesNotMatch(hers(guide.body.ar), /(^|[\s،.])(و?)(افتح|اضغط|اختار|اكتب|كلّم|راجع كل)(?=[\s،.]|$)/m, `${guide.key} speaks to a woman as a man`);
  }
}

function testWhoAsksHow() {
  for (const typed of ["ازاي افتح الزيارة بالبصمه", "How I validation", "how do i correct a direct order", "ask to eidt plan", "الزيارات مش ىاضيه تفتح معاي", "مش عارف اعمل فاليديشن"]) assert.ok(asksHow(typed), typed);
  for (const typed of ["how many customers did I visit", "How double visit i did", "كام عميل مش متغطي", "how much is my target", "فاضل لي كام يوم"]) assert.ok(!asksHow(typed), typed);
}

const access = (role: AccessContext["role"], more: Partial<AccessContext> = {}): AccessContext => ({ hrId: "ZZ-1", locale: "en", role, source: "session", ...more }) as AccessContext;
const approved = (guide: SupportGuide, more: Record<string, unknown> = {}) => ({ approved_at: "2026-12-01T00:00:00Z", approved_by_hr_id: "ZZ-9", approved_fingerprint: supportGuideFingerprint(guide), body_ar: null, body_en: null, guide_key: guide.key, updated_at: "2026-12-01T00:00:00Z", ...more });
const ask = (who: AccessContext) => ({ access: who, hrId: "ZZ-1", page: () => "/x", today: "2026-12-30" }) as never;

/** Through the door: Support's page only while the owner's approval of that text stands, and each job's own pages alone. */
async function testOnlyTheirOwnAndOnlyApproved() {
  const plan = SUPPORT_GUIDES.find((guide) => guide.key === "crm_plan")!;
  const leave = SUPPORT_GUIDES.find((guide) => guide.key === "leave_request")!;
  const list = async (who: AccessContext, rows: unknown[]) => {
    invalidateSupportGuideApprovalsCache();
    let ids: string[] = [];
    await withPostgrestStandIn({ tables: { support_bot_guide_approvals: rows as never[] } }, async () => {
      ids = (await guidesFor(who, null)).map((guide) => guide.id);
    });
    return ids;
  };
  const rep = access("Medical Rep");
  const none = await list(rep, []);
  assert.ok(none.includes(`@${howKey("fino_validate")}`), "his own guides wait for no approval of Support's");
  assert.ok(!none.includes(`@${howKey("crm_plan")}`), "a page the owner has not approved is offered to nobody");
  assert.ok((await list(rep, [approved(plan)])).includes(`@${howKey("crm_plan")}`));
  assert.ok(!(await list(rep, [approved(plan, { approved_fingerprint: "older-text" })])).includes(`@${howKey("crm_plan")}`), "a text changed since his approval waits for it again");

  assert.ok(!none.includes(`@${howKey("fino_order_fix")}`), "a rep raises no direct order");
  const manager = await list(access("District Manager"), [approved(plan), approved(leave)]);
  assert.ok(manager.includes(`@${howKey("fino_order_fix")}`) && manager.includes(`@${howKey("leave_request")}`));
  assert.ok(!manager.includes(`@${howKey("crm_plan")}`), "the rep's own planner is not a manager's page");

  // Asked for by its key, the same rule answers.
  invalidateSupportGuideApprovalsCache();
  await withPostgrestStandIn({ tables: { support_bot_guide_approvals: [approved(plan, { body_en: `${plan.body.en}\nThe owner's own last line.` })] as never[] } }, async () => {
    assert.equal(await answerGuide(ask(rep), howKey("fino_order_fix"), null), null, "a guide of another job is refused");
    assert.equal(await answerGuide(ask(rep), howKey("leave_request"), null), null, "and one that is not approved");
    const answer = await answerGuide(ask(rep), howKey("crm_plan"), null);
    assert.ok(answer?.en.steps?.some(([, line]) => line === "The owner's own last line."), "his own edit of a page is the page");
  });
  invalidateSupportGuideApprovalsCache();
}

/** The fingerprint is on for the reps the owner chose, or for all: the others never see that button, so nobody tells them of it. */
async function testTheFingerprintGuideFollowsTheSwitch() {
  const id = `@${howKey("fino_open_crm")}`;
  const offered = async (settings: Record<string, unknown>) => {
    invalidateSupportGuideApprovalsCache();
    forgetPhoenixCrmConfig();
    let has = false;
    await withPostgrestStandIn({ tables: { phoenix_crm_settings: [{ grade_targets: {}, id: 1, lock_exempt_hr_ids: [], lock_mode: "off", lock_named_hr_ids: [], lock_two_phones_hr_ids: [], ...settings }], support_bot_guide_approvals: [] } }, async () => {
      has = (await guidesFor(access("Medical Rep"), null)).some((guide) => guide.id === id);
      assert.equal((await answerGuide(ask(access("Medical Rep")), howKey("fino_open_crm"), null)) !== null, has, "asked for by its key, the same");
    });
    return has;
  };
  assert.equal(await offered({}), false, "off");
  assert.equal(await offered({ lock_mode: "named", lock_named_hr_ids: ["ZZ-2"] }), false, "somebody else was chosen");
  assert.equal(await offered({ lock_mode: "named", lock_named_hr_ids: ["ZZ-1"] }), true);
  assert.equal(await offered({ lock_mode: "everyone" }), true);
  assert.equal(await offered({ lock_exempt_hr_ids: ["ZZ-1"], lock_mode: "everyone" }), false, "he let them in without it");
  forgetPhoenixCrmConfig();
  invalidateSupportGuideApprovalsCache();
}

/** The owner's page of kept questions names a guide by its title, never by its key; and the box draws the steps. */
function testWhereAGuideIsShown() {
  assert.deepEqual(guideTitle(howKey("fino_no_sign")), OWN_GUIDES.find((guide) => guide.key === "fino_no_sign")!.title);
  assert.equal(guideTitle("how:nothing"), null);
  const engine = readFileSync(new URL("../src/components/fino/fino-engine.js", import.meta.url), "utf8");
  assert.match(engine, /class="steps"/);
  assert.match(engine, /data-guides="1"/);
  assert.match(engine, /data-keep="1"/, "a phone has a button to keep a question or an idea");
}

export async function runFinoHowTests() {
  testEveryGuideHasItsReaders();
  testAGuideAsAnAnswer();
  testHisOwnGuidesAreSaidRight();
  testWhoAsksHow();
  await testOnlyTheirOwnAndOnlyApproved();
  await testTheFingerprintGuideFollowsTheSwitch();
  testWhereAGuideIsShown();
}
