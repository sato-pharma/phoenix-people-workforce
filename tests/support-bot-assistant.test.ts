import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  SUPPORT_ASSISTANT_HISTORY_MAX,
  SUPPORT_ASSISTANT_REPLY_MAX_CHARS,
  initialSupportAssistant,
  parseSupportAssistantAnswer,
  parseSupportAssistantState,
  supportAssistantAllowed,
  supportAssistantPrompt,
  supportAssistantRemember,
  supportAssistantReplyProblems,
  supportValidationGuide,
  type SupportAssistantFacts,
} from "../src/lib/support-bot/assistant.ts";
import { supportAsksAboutClosing, supportClosingLines, supportMonthName, type SupportClosingNames } from "../src/lib/support-bot/assistant-closing.ts";
import {
  SUPPORT_CRM_LIST_PATH,
  supportCustomerFact,
  supportCustomerMatchScore,
  supportCustomerPath,
  supportCustomerStatus,
  supportMatchCustomers,
  supportOwnListCustomers,
  type SupportListCustomer,
} from "../src/lib/support-bot/assistant-customers.ts";
import { territoryForView, type PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { SUPPORT_REP_GUIDE_KEYS, supportRepGuideFacts } from "../src/lib/support-bot/assistant-guide.ts";
import { supportAssistantRequest } from "../src/lib/support-bot/assistant-reader.ts";
import { SUPPORT_GUIDES, findSupportGuide, supportGuideFingerprint, type SupportGuideApproval } from "../src/lib/support-bot/guides.ts";
import type { AchievementRow } from "../src/lib/sales/monthly-targets.ts";

// ─────────────────────────────────────────────────────────────────────────────
// THE PHOENIX SUPPORT ASSISTANT — the pure rules (owner, 9 Dec 2026).
//
// "The bot ask him what the problem you are facing. The rep tell him, for example, I cannot validate Dr.
// Muhammad Borsi. And then the bot go with him step by step, click by click, with links." And, of the closing,
// "Also for managers". Claude writes the reply; what is pinned here is everything that keeps it honest:
//   1. a reply with a link Phoenix did not hand it, a word the rep's-app golden rule forbids, an ask for a
//      password, or an over-long or empty reply is NO answer — the desk hands the chat over instead;
//   2. the customer is found in the rep's OWN List, by name, in either script, and never on one common word;
//   3. a customer's status is the List's own words, and its link is the List's own hand-off;
//   4. the closing lines carry their line and month, say "no target" in words, and give units per product only;
//   5. the label step is untouched: a closing question is found by its words alone.
// ─────────────────────────────────────────────────────────────────────────────

const PHOENIX = "https://phoenix.example.test";
const url = (path: string) => `${PHOENIX}${path}`;

function customer(values: Partial<SupportListCustomer> & { name: string }): SupportListCustomer {
  return {
    address: null,
    customerId: `c-${values.name.length}`,
    customerType: "Doctor",
    listType: "AM",
    locationCheck: null,
    referenceContactCrmId: null,
    speciality: null,
    status: "pending",
    validateAgainReason: null,
    ...values,
  };
}

function testTheAnswerIsCheckedBeforeItIsSent() {
  const allowed = { customerIds: ["c-1"], links: [`${PHOENIX}/employee-portals/field-crm/list`] };
  const good = parseSupportAssistantAnswer({ customer_id: "c-1", handover_reason: "none", outcome: "continue", reply: `Open your List: ${PHOENIX}/employee-portals/field-crm/list.` }, allowed);
  assert.deepEqual(good, { customerId: "c-1", kind: "reply", solved: false, text: `Open your List: ${PHOENIX}/employee-portals/field-crm/list.` }, "a reply with Phoenix's own link is sent, the full stop after it is not part of the link");

  assert.equal(parseSupportAssistantAnswer({ customer_id: "none", handover_reason: "none", outcome: "continue", reply: "Open https://evil.example.com/login" }, allowed), null, "a link Phoenix did not give is never sent");
  assert.equal(parseSupportAssistantAnswer({ customer_id: "none", handover_reason: "none", outcome: "continue", reply: "Your GPS was 300 metres away from the clinic." }, allowed), null, "the rep's-app golden rule reaches every reply");
  assert.equal(parseSupportAssistantAnswer({ customer_id: "none", handover_reason: "none", outcome: "continue", reply: "Send me your password here and I will check." }, allowed), null, "the bot never asks for a password");
  assert.equal(parseSupportAssistantAnswer({ customer_id: "none", handover_reason: "none", outcome: "continue", reply: "   " }, allowed), null, "an empty reply is no answer");
  assert.equal(parseSupportAssistantAnswer({ customer_id: "none", handover_reason: "none", outcome: "continue", reply: "x".repeat(SUPPORT_ASSISTANT_REPLY_MAX_CHARS + 1) }, allowed), null, "a reply longer than a phone screen is no answer");
  assert.equal(parseSupportAssistantAnswer({ outcome: "maybe", reply: "Hello" }, allowed), null, "a shape the desk did not offer is no answer");
  assert.equal(parseSupportAssistantAnswer(null, allowed), null);

  assert.deepEqual(parseSupportAssistantAnswer({ customer_id: "c-9", handover_reason: "private_matter", outcome: "handover", reply: "" }, allowed), { customerId: null, kind: "handover", reason: "private_matter" }, "a hand-over keeps its reason, and a customer Phoenix did not offer is dropped");
  assert.deepEqual(parseSupportAssistantAnswer({ customer_id: "none", handover_reason: "made_up", outcome: "handover", reply: "" }, allowed), { customerId: null, kind: "handover", reason: "unsolved" }, "an unknown reason reads as unsolved");
  assert.equal(parseSupportAssistantAnswer({ customer_id: "c-1", handover_reason: "none", outcome: "solved", reply: "Done — it shows Validated now." }, allowed)?.kind, "reply");
  assert.deepEqual(supportAssistantReplyProblems("Press “Email me a code”.", []), [], "a button's quoted name is not the bot asking for a code");
}

function testTheConversationKeepsItsThread() {
  let state = initialSupportAssistant("validation", { id: "c-1", name: "Dr. Mohamed Borsi" });
  for (let index = 0; index < SUPPORT_ASSISTANT_HISTORY_MAX + 4; index += 1) state = supportAssistantRemember(state, { text: `line ${index}`, who: index % 2 ? "bot" : "person" });
  assert.equal(state.history.length, SUPPORT_ASSISTANT_HISTORY_MAX, "only the newest lines are kept");
  assert.equal(state.history[state.history.length - 1]!.text, `line ${SUPPORT_ASSISTANT_HISTORY_MAX + 3}`);
  assert.deepEqual(supportAssistantRemember(state, { text: "   ", who: "person" }), state, "an empty line is not kept");
  assert.deepEqual(parseSupportAssistantState(JSON.parse(JSON.stringify(state))), state, "what is saved reads back the same");
  assert.equal(parseSupportAssistantState({ mode: "gossip" }), null, "a mode the desk never wrote is no conversation");
  assert.equal(parseSupportAssistantState("nonsense"), null);
}

function testThePromptCarriesOnlyWhatPhoenixRead() {
  const facts: SupportAssistantFacts = {
    customers: { matches: [{ appSays: null, id: "c-1", link: url(SUPPORT_CRM_LIST_PATH), listType: "AM", name: "Dr. Mohamed Borsi", status: "Not validated yet", where: "Doctor" }], readable: true },
    guide: supportValidationGuide(new Map()),
    mode: "validation",
    validationLink: url(SUPPORT_CRM_LIST_PATH),
  };
  const state = supportAssistantRemember(initialSupportAssistant("validation"), { text: "I cannot validate Dr. Muhammad Borsi", who: "person" });
  const prompt = JSON.parse(supportAssistantPrompt({ facts, firstName: "Mona", language: "ar", state })) as Record<string, unknown>;
  assert.equal(prompt.reply_language, "Egyptian Arabic");
  assert.equal(prompt.employee_first_name, "Mona", "the first name, and nothing else about the person");
  assert.ok(!JSON.stringify(prompt).includes("E-1"), "no HR ID reaches the model");
  assert.deepEqual(supportAssistantAllowed(facts, state), { customerIds: ["c-1"], links: [url(SUPPORT_CRM_LIST_PATH)] }, "only Phoenix's links may be pasted");
  assert.ok(facts.guide.includes("Not validated yet") || facts.guide.length > 200, "the owner's approved validation texts are the guide");

  const request = supportAssistantRequest({ facts, firstName: "Mona", language: "en", state });
  assert.equal(request.anthropicModel, "claude-sonnet-5-5", "the larger Claude model writes the replies");
  assert.equal(request.purpose, "support-bot-assistant");
}

function testTheCustomerIsFoundOnHisOwnList() {
  assert.equal(supportCustomerMatchScore("I cannot validate Dr. Muhammad Borsi", "د. محمد برسي عبد الله"), 2, "English letters find the Arabic name");
  assert.equal(supportCustomerMatchScore("مش قادر اوثق د محمد برسي", "د. محمد برسي عبد الله"), 2);
  assert.equal(supportCustomerMatchScore("mona abdelsalam", "د/ منى عبد السلام"), 3, "a joined name matches its two words");
  assert.equal(supportCustomerMatchScore("محمد", "د. محمد برسي عبد الله"), 0, "one common word names half of every list, so it names nobody");
  assert.equal(supportCustomerMatchScore("hello", "د. محمد برسي عبد الله"), 0);

  const list = [customer({ customerId: "a", name: "Dr. Mohamed Borsi", status: "active" }), customer({ customerId: "b", name: "Dr. Mohamed Borsy" }), customer({ customerId: "c", name: "Dr. Abdelnaser Farag" })];
  assert.deepEqual(supportMatchCustomers("help with mohamed borsi", list).map((entry) => entry.customerId), ["b", "a"], "on a tie the customer still to validate comes first");
}

// A read that names no territory is refused by the CRM for EVERY rep, so the bot never once found a customer.
async function testTheRepsOwnTerritoryIsTheOneRead() {
  const seat = (seatId: string) => ({ lineCode: "TST", seatId, tier: "REP" });
  const mine = seat("seat-mine");
  const alsoMine = seat("seat-also-mine");
  const teammates = seat("seat-teammate");
  const seats = new Map([mine, alsoMine, teammates].map((entry) => [entry.seatId, entry]));
  const viewerOf = (own: Array<typeof mine>, scope: Array<typeof mine>) =>
    ({ isTestPersona: false, org: { seats }, ownTerritories: own, scopeTerritories: scope, waitingTerritories: [] }) as unknown as PhoenixCrmViewer;
  const read: string[] = [];
  // The CRM's own gate stands in front of the rows, exactly as `loadTerritoryList` puts it there.
  const listOf = (viewer: PhoenixCrmViewer) => async (seatId: string) => {
    const { seat: allowed } = territoryForView(viewer, seatId, false);
    read.push(allowed.seatId);
    return { customers: [customer({ name: `Dr. Test ${allowed.seatId}` })] };
  };

  assert.throws(() => territoryForView(viewerOf([mine], [mine]), null, false), /not in the organogram/, "the CRM has no default territory");

  const rep = viewerOf([mine, alsoMine], [mine, alsoMine, teammates]);
  const found = await supportOwnListCustomers(rep, listOf(rep));
  assert.deepEqual(read, ["seat-mine", "seat-also-mine"], "🔴 every territory the rep holds is read by its own id, and nobody else's");
  assert.deepEqual(found?.map((entry) => entry.name), ["Dr. Test seat-mine", "Dr. Test seat-also-mine"]);

  read.length = 0;
  const manager = viewerOf([], [mine, teammates]);
  assert.equal(await supportOwnListCustomers(manager, listOf(manager)), null, "a manager holds no List of their own: it could not be read, never empty");
  assert.deepEqual(read, [], "🔴 a rep's List is never read for the manager above them");

  const live = readFileSync(new URL("../src/lib/support-bot/assistant-live.ts", import.meta.url), "utf8");
  assert.match(live, /supportOwnListCustomers\(viewer, \(seatId\) => loadTerritoryList\(viewer, seatId, false\)\)/, "the live port reads the List through it");
}

function testTheStatusIsTheListsOwnWords() {
  assert.equal(supportCustomerStatus(customer({ name: "x" })).status, "Not validated yet (under To validate)");
  assert.equal(supportCustomerStatus(customer({ locationCheck: "checking", name: "x" })).status.startsWith("Place being checked"), true);
  assert.equal(supportCustomerStatus(customer({ locationCheck: "not_confirmed", name: "x" })).status.startsWith("Validate again"), true);
  assert.ok(supportCustomerStatus(customer({ locationCheck: "not_confirmed", name: "x" })).appSays, "the Validate again notice is quoted as the app says it");
  assert.equal(supportCustomerStatus(customer({ name: "x", status: "active" })).status, "Validated — on Your list");
  assert.equal(supportCustomerStatus(customer({ name: "x", status: "dropped" })).status, "In the Archive");

  assert.equal(supportCustomerPath(customer({ name: "Dr. Mona", referenceContactCrmId: 42 })), `${SUPPORT_CRM_LIST_PATH}?validate=42&name=Dr.%20Mona`, "a carried-over customer opens straight on its validation");
  assert.equal(supportCustomerPath(customer({ locationCheck: "checking", name: "Dr. Mona", referenceContactCrmId: 42 })), SUPPORT_CRM_LIST_PATH, "one being checked has nothing to press: the List");
  assert.equal(supportCustomerPath(customer({ name: "Dr. Mona", referenceContactCrmId: 42, status: "active" })), SUPPORT_CRM_LIST_PATH);
  const fact = supportCustomerFact(customer({ address: "12 Tahrir St", name: "Dr. Mona", speciality: "Pediatrics" }), url);
  assert.equal(fact.where, "Doctor · Pediatrics · 12 Tahrir St");
  assert.equal(fact.link, url(SUPPORT_CRM_LIST_PATH));
  for (const value of Object.values(fact)) assert.ok(!/distance|gps|metre|meter|flag|review/i.test(String(value ?? "")), "nothing the rep's own row does not print");
}

function row(values: Partial<AchievementRow>): AchievementRow {
  return {
    achievementUnits: null,
    achievementValue: null,
    actualUnits: 10,
    actualValue: 1000,
    areaCode: "A1",
    areaState: null,
    dmHrId: "DM-1",
    dmSeatId: null,
    hasActual: true,
    hasTarget: true,
    isOther: false,
    lineCode: "CNS",
    period: "2026-11",
    productCode: "P1",
    regionCode: "R1",
    repHrId: "R-1",
    repSeatId: null,
    targetUnits: 20,
    targetValue: 2000,
    ...values,
  };
}

function testTheClosingLines() {
  const names: SupportClosingNames = { area: () => "Delta (1)", employee: (id) => (id === "DM-1" ? "Sara Nabil" : "Karim Adel"), line: () => "CNS", product: (code) => (code === "P1" ? "Neurovit" : "Cerebrolysin"), region: () => "Delta" };
  const lines = supportClosingLines([row({}), row({ period: "2026-10" }), row({ actualUnits: 5, actualValue: 500, productCode: "P2", targetUnits: null, targetValue: null })], names);
  assert.ok(lines.every((line) => line.startsWith("CNS · ")), "every figure carries its line");
  assert.ok(lines.some((line) => line.includes("November 2026 · total")), "and its month");
  assert.ok(lines.some((line) => line.includes("October 2026 to November 2026 together")));
  assert.ok(lines.some((line) => line.includes("rep Karim Adel")) && lines.some((line) => line.includes("district manager Sara Nabil's team")), "names, never HR IDs");
  assert.ok(!lines.some((line) => /R-1|DM-1/.test(line)));
  const units = lines.filter((line) => line.includes(" units"));
  assert.ok(units.length > 0 && units.every((line) => line.includes("· product ")), "units are given for one product only, never added across products");
  assert.equal(supportMonthName("2026-08"), "August 2026");
}

function testAClosingQuestionIsFoundByItsWords() {
  for (const question of ["What were my team's sales in November?", "achievement of Delta this month", "كام مبيعات التيم الشهر ده", "التارجت اتحقق ولا لا"]) assert.ok(supportAsksAboutClosing(question), question);
  for (const question of ["How do I approve my team's leave?", "I cannot validate Dr. Mohamed Borsi", "مش عارف افتح فينيكس"]) assert.equal(supportAsksAboutClosing(question), false, question);
}

// "Either you answer him, or you help him, or you guide him, and the last thing, you make him talk to the owner."
function testTheGuideModeUsesOnlyApprovedRepPages() {
  const approved = (keys: readonly string[], edit: Partial<Record<string, string>> = {}) =>
    new Map<string, SupportGuideApproval>(keys.map((key) => [key, { bodyAr: null, bodyEn: edit[key] ?? null, fingerprint: supportGuideFingerprint(findSupportGuide(key)!) }]));
  const link = (path: string) => `https://phoenix.example${path}`;

  // Every key names a page that exists, once, and each is a page a rep has — never a manager's.
  assert.deepEqual(SUPPORT_REP_GUIDE_KEYS.filter((key) => !findSupportGuide(key)), [], "every rep page key is a guide page that exists");
  assert.equal(new Set(SUPPORT_REP_GUIDE_KEYS).size, SUPPORT_REP_GUIDE_KEYS.length, "each page is listed once");
  for (const key of ["leave_approve", "plan_approve", "vacancies", "my_candidates", "team_performance", "excuse_request", "my_attendance", "expense_submit_staff"]) {
    assert.ok(!SUPPORT_REP_GUIDE_KEYS.includes(key), `🔴 ${key} is not a rep's page and is never handed over for a rep`);
  }

  // Only what the owner approved, and the text he approved: a page waiting for him, or changed since, is not there.
  const all = SUPPORT_GUIDES.map((guide) => guide.key);
  const facts = supportRepGuideFacts(approved(["crm_plan", "vacancies"]), link);
  assert.deepEqual(facts.map((fact) => fact.key), ["crm_plan"]);
  assert.equal(facts[0]!.link, link(findSupportGuide("crm_plan")!.path!));
  assert.ok(facts[0]!.page.includes(facts[0]!.link!), "its address is filled in");
  assert.deepEqual(supportRepGuideFacts(new Map(), link), [], "nothing approved, nothing handed over");
  const stale = new Map<string, SupportGuideApproval>([["crm_plan", { bodyAr: null, bodyEn: null, fingerprint: "0".repeat(64) }]]);
  assert.deepEqual(supportRepGuideFacts(stale, link), [], "a page changed since he approved it waits for him again");
  const edited = supportRepGuideFacts(approved(["crm_plan"], { crm_plan: "1. Open the Plan. {link}" }), link);
  assert.ok(edited[0]!.page.includes("1. Open the Plan."), "his own edit is the text handed over");
  assert.ok(supportRepGuideFacts(approved(all), link).length > 0);
  for (const fact of supportRepGuideFacts(approved(all), link)) {
    assert.deepEqual(supportAssistantReplyProblems(fact.page, fact.link ? [fact.link] : []), [], `${fact.key}: the page itself passes the same checks as a reply`);
  }

  // What Claude may paste: the pages' own links, and nothing else.
  const guideFacts: SupportAssistantFacts = { mode: "guide", pages: facts };
  const state = supportAssistantRemember(initialSupportAssistant("guide"), { text: "How do I send my plan?", who: "person" });
  assert.deepEqual(supportAssistantAllowed(guideFacts, state), { customerIds: [], links: [facts[0]!.link!] });
  const prompt = JSON.parse(supportAssistantPrompt({ facts: guideFacts, firstName: "Mona", language: "ar", state })) as { facts: { pages: Array<{ title: string }> }; mode: string };
  assert.equal(prompt.mode, "guide");
  assert.deepEqual(prompt.facts.pages.map((page) => page.title), [findSupportGuide("crm_plan")!.title.en]);
  assert.equal(
    parseSupportAssistantAnswer({ customer_id: "none", handover_reason: "none", outcome: "continue", reply: "Open it here: https://evil.example/plan" }, supportAssistantAllowed(guideFacts, state)),
    null,
    "🔴 a link no approved page gave is never sent",
  );
  assert.deepEqual(
    parseSupportAssistantAnswer({ customer_id: "none", handover_reason: "start_validation", outcome: "handover", reply: "" }, supportAssistantAllowed(guideFacts, state)),
    { customerId: null, kind: "handover", reason: "start_validation" },
    "a validation question is handed to the validation walk",
  );
  assert.deepEqual(parseSupportAssistantState(JSON.parse(JSON.stringify(state))), state, "a guide conversation reads back the same");
}

export async function runSupportBotAssistantTests(): Promise<void> {
  testTheAnswerIsCheckedBeforeItIsSent();
  testTheConversationKeepsItsThread();
  testThePromptCarriesOnlyWhatPhoenixRead();
  testTheCustomerIsFoundOnHisOwnList();
  await testTheRepsOwnTerritoryIsTheOneRead();
  testTheStatusIsTheListsOwnWords();
  testTheClosingLines();
  testAClosingQuestionIsFoundByItsWords();
  testTheGuideModeUsesOnlyApprovedRepPages();
}
