import assert from "node:assert/strict";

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
  type SupportListCustomer,
} from "../src/lib/support-bot/assistant-customers.ts";
import { supportAssistantRequest } from "../src/lib/support-bot/assistant-reader.ts";
import type { AchievementRow } from "../src/lib/sales/monthly-targets.ts";

// ─────────────────────────────────────────────────────────────────────────────
// THE PHOENIX SUPPORT ASSISTANT — the pure rules (owner, 9 Dec 2026).
//
// "The bot ask him what the problem you are facing. The rep tell him, for example, I cannot validate Dr.
// Muhammad Morsi. And then the bot go with him step by step, click by click, with links." And, of the closing,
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
  let state = initialSupportAssistant("validation", { id: "c-1", name: "Dr. Mohamed Morsi" });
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
    customers: { matches: [{ appSays: null, id: "c-1", link: url(SUPPORT_CRM_LIST_PATH), listType: "AM", name: "Dr. Mohamed Morsi", status: "Not validated yet", where: "Doctor" }], readable: true },
    guide: supportValidationGuide(new Map()),
    mode: "validation",
    validationLink: url(SUPPORT_CRM_LIST_PATH),
  };
  const state = supportAssistantRemember(initialSupportAssistant("validation"), { text: "I cannot validate Dr. Muhammad Morsi", who: "person" });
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
  assert.equal(supportCustomerMatchScore("I cannot validate Dr. Muhammad Morsi", "د. محمد مرسي عبد الله"), 2, "English letters find the Arabic name");
  assert.equal(supportCustomerMatchScore("مش قادر اوثق د محمد مرسي", "د. محمد مرسي عبد الله"), 2);
  assert.equal(supportCustomerMatchScore("mona abdelsalam", "د/ منى عبد السلام"), 3, "a joined name matches its two words");
  assert.equal(supportCustomerMatchScore("محمد", "د. محمد مرسي عبد الله"), 0, "one common word names half of every list, so it names nobody");
  assert.equal(supportCustomerMatchScore("hello", "د. محمد مرسي عبد الله"), 0);

  const list = [customer({ customerId: "a", name: "Dr. Mohamed Morsi", status: "active" }), customer({ customerId: "b", name: "Dr. Mohamed Morsy" }), customer({ customerId: "c", name: "Dr. Ahmed Fathy" })];
  assert.deepEqual(supportMatchCustomers("help with mohamed morsi", list).map((entry) => entry.customerId), ["b", "a"], "on a tie the customer still to validate comes first");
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
  for (const question of ["How do I approve my team's leave?", "I cannot validate Dr. Mohamed Morsi", "مش عارف افتح فينيكس"]) assert.equal(supportAsksAboutClosing(question), false, question);
}

export async function runSupportBotAssistantTests(): Promise<void> {
  testTheAnswerIsCheckedBeforeItIsSent();
  testTheConversationKeepsItsThread();
  testThePromptCarriesOnlyWhatPhoenixRead();
  testTheCustomerIsFoundOnHisOwnList();
  testTheStatusIsTheListsOwnWords();
  testTheClosingLines();
  testAClosingQuestionIsFoundByItsWords();
}
