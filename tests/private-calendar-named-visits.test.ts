import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  NAMED_VISIT_REASONS,
  matchNamedVisits,
  namedVisitComment,
  namedVisitId,
  namedVisitPhrases,
  namedVisitRequestSkip,
  type NamedVisitCustomer,
} from "../src/lib/private-calendar/named-visits.ts";
import { stripComments } from "./support/comment-strip.ts";

// The doctors a calendar review request names are entered on the person's own Phoenix CRM list (owner,
// 5 Dec 2026: "Whenever anyone submit doctors in calendar disputes, and they can be, you find them in their
// list, add them, count them as visits"). Every text below is a real request's own words from production,
// and every list name a real customer's, so the rule is pinned against what people actually type.

function customer(name: string, speciality: string | null = null, extra: Partial<NamedVisitCustomer> = {}): NamedVisitCustomer {
  return { key: extra.key ?? `c:${name}`, name, speciality, isPharmacy: false, ...extra };
}

function matchedNames(text: string, customers: NamedVisitCustomer[]): string[] {
  return matchNamedVisits(text, customers).matched.map((entry) => entry.customer.name);
}

// Yara Youssef, 1 Dec 2026 ("Something else"), and the customers of her own territory the lines come near.
const YARA_1_DEC = [
  "Prospection in Dikirnis ",
  "عبدالله المنشاوي ent ",
  "تامر الحديدي chest ",
  "احمد الجواد chest ",
  "احمد ابو النجا بيديا ",
  "محمد السيد حسن بيديا ",
  "عمر العتباني بيديا ",
  "رباب الزهيري بيديا ",
  "جمال عبد الخالق بيديا ",
  "محمد علي السيد ent ",
  "محمد طلعت فوده بيديا ",
  "محمود فرعون بيديا",
].join("\n");

const YARA_LIST = [
  customer("أحمد عبدالجواد الزر", "Pediatrics"),
  customer("ابراهيم محمد أبو النجا", "Pediatrics"),
  customer("عبد الله إبراهيم المنشاوي", "ENT"),
  customer("محمد السيد حسن", "Pediatrics"),
  customer("محمد يس النجار", "Internal Medicine"),
  customer("محمود السيد فرعون", "Pediatrics"),
  customer("محمود محمد العتباني", "General Practitioner"),
  customer("محمود محمد عبدالجواد", "Pediatrics"),
  customer("مي أحمد الحديدي", "Pediatrics"),
];

function yarasDoctorsAreFoundAndOnlyThem() {
  const result = matchNamedVisits(YARA_1_DEC, YARA_LIST);
  assert.deepEqual(
    result.matched.map((entry) => entry.customer.name).sort(),
    ["عبد الله إبراهيم المنشاوي", "محمد السيد حسن", "محمود السيد فرعون"].sort(),
    "the three doctors of her list her lines name — a middle name left out and a space in عبد الله are spellings",
  );
  assert.equal(result.ambiguous.length, 0);
  assert.ok(result.notOnList.includes("احمد الجواد chest"), "الجواد is not عبدالجواد, and her Pediatrics doctor is not a chest doctor");
  assert.ok(result.notOnList.includes("تامر الحديدي chest"), "a shared family name with another first name is someone else");
  assert.ok(result.notOnList.includes("احمد ابو النجا بيديا"), "ابراهيم محمد أبو النجا is not احمد ابو النجا");
  assert.ok(result.notOnList.includes("عمر العتباني بيديا"), "nor is محمود محمد العتباني عمر العتباني");
  assert.ok(result.notOnList.includes("Prospection in Dikirnis"), "a heading that names nobody stays nobody");
}

// Samaa AbdelRahman, a district manager, 21 Nov 2026: a hospital, five doctors, then a line of pharmacies led by ص.
const SAMAA_21_NOV = [
  "Single day ",
  "",
  "Am: مستشفى الصدر",
  "",
  "Pm:",
  "د أسامة الجندي ",
  "د جمال الخولي ",
  "د فاروق دياب",
  "د أحمد عبد الباسط ",
  "د محمد ابو القاسم ",
  "",
  "ص شكري، ايمان عبدالفتاح، رأفت ، أيمن شكري، أحمد أشرف، زينب ، عبد العزيز شتات",
].join("\n");

function aManagersOwnListComesFirstAndAPharmacyLineNamesOnlyPharmacies() {
  const own = [
    customer("أسامة الجندي", "Urology", { tier: 0 }),
    customer("جمال الخولي", "General Practitioner", { tier: 0 }),
    customer("محمد سعيد الجندي", "ENT", { tier: 0 }),
    customer("مستشفى الصدر", null, { tier: 0 }),
    customer("مستشفى خميس", null, { tier: 0 }),
  ];
  const reach = [
    // The same doctor's namesake on a rep's list she reaches: her own list answers first.
    customer("أسامة الجندي", "Urology", { key: "rep:osama", tier: 1 }),
    customer("شكري", "General Practitioner", { key: "rep:doctor-shoukry", tier: 1 }),
    customer("صيدلية شكري", null, { key: "rep:pharmacy-shoukry", isPharmacy: true, tier: 1 }),
  ];
  const result = matchNamedVisits(SAMAA_21_NOV, [...own, ...reach]);
  assert.deepEqual(
    result.matched.map((entry) => entry.customer.key),
    ["c:مستشفى الصدر", "c:أسامة الجندي", "c:جمال الخولي", "rep:pharmacy-shoukry"],
    "the hospital after its Am: label, the two doctors of HER OWN list (never the namesake she reaches), and the one pharmacy the ص line names",
  );
  assert.ok(!result.matched.some((entry) => entry.customer.key === "rep:doctor-shoukry"), "a pharmacy line never answers with a doctor");
  assert.ok(!result.matched.some((entry) => entry.customer.name === "محمد سعيد الجندي"), "أسامة الجندي is not محمد سعيد الجندي");
}

// Rowaida El Bastawesy, 14 Nov 2026: a speciality typed onto the name and a Latin typo after an Arabic name.
function aSpecialityTypedOntoTheNameIsNotPartOfIt() {
  const text = "Double visit with dr Hassan Area Gharbia 2 (Mahalla) \nتم زياره كل من :\nحازم مسعد Ped\nاحمد راغب Pes\nاكرم خميسPed";
  const list = [customer("حازم مسعد", "Pediatrics"), customer("أحمد راغب", "Pediatrics"), customer("أكرم خميس", "Pediatrics")];
  assert.deepEqual(matchedNames(text, list).sort(), ["أحمد راغب", "أكرم خميس", "حازم مسعد"].sort());
}

function aSentenceIsNeverMinedForNames() {
  // Momen Abdelhady, 26 Nov: a pharmacy's name inside a sentence, never a line of its own.
  const momen = "وكان زووم ميتنج مع التيم وبعدها نزلت لصيدليه امينه عجاج صيدليه شركه الكهرباء لتظبيط سيرفيس وهندله الوضع لطلب اوردؤ الرويا وبالفعل طلبه200 علبه";
  assert.deepEqual(namedVisitPhrases(momen), [], "a sentence is not a list of names");
  assert.deepEqual(matchedNames(momen, [customer("امينه عجاج", null, { isPharmacy: true })]), []);
  // Zahraa Hamdy, 4 Nov: the manager named in passing.
  assert.deepEqual(matchedNames("Visits sent on email for Dr Ali approval", [customer("علي")]), []);
  // A one-word doctor is nobody: "dr Hassan" is the district manager on the visit, not a customer.
  assert.deepEqual(matchedNames("Double visit with\nد حسن", [customer("حسن", "Pediatrics")]), [], "one word names no doctor");
  // Training and Meeting name the trainer or the colleague in the room.
  assert.equal(NAMED_VISIT_REASONS.has("training"), false, "Dr. Hossam and Dr. Salma confirm a training, they were not visited");
  assert.equal(NAMED_VISIT_REASONS.has("meeting"), false, "meeting with dr osama is a meeting");
  assert.equal(NAMED_VISIT_REASONS.has("other"), true);
  assert.equal(NAMED_VISIT_REASONS.has("double_visit"), true);
}

function twoCandidatesIsNobodyUnlessOneIsTheNameWordForWord() {
  const twins = [customer("محمود السيد فرعون", "Pediatrics"), customer("محمود علي فرعون", "Pediatrics")];
  const result = matchNamedVisits("محمود فرعون", twins);
  assert.deepEqual(result.matched, [], "two doctors fit: neither is credited");
  assert.deepEqual(result.ambiguous, [{ phrase: "محمود فرعون", names: ["محمود السيد فرعون", "محمود علي فرعون"] }], "and the record says which two");
  const withExact = [...twins, customer("محمود فرعون", "Pediatrics")];
  assert.deepEqual(matchedNames("محمود فرعون", withExact), ["محمود فرعون"], "the one written word for word wins");
}

function theSpecialityIsAHintThatCanSayNo() {
  const list = [customer("محمد السيد حسن", "Pediatrics")];
  assert.deepEqual(matchedNames("محمد السيد حسن بيديا", list), ["محمد السيد حسن"]);
  assert.deepEqual(matchedNames("محمد السيد حسن chest", list), [], "a chest doctor is not this Pediatrics doctor");
  assert.deepEqual(matchedNames("محمد السيد حسن chest", [customer("محمد السيد حسن", null)]), ["محمد السيد حسن"], "no speciality on file refuses nothing");
}

function aSpaceAndAHamzaAreSpellingsAndANameTwiceIsOneVisit() {
  const list = [customer("عبد الله إبراهيم المنشاوي", "ENT")];
  assert.deepEqual(matchedNames("عبد الله المنشاوي", list), ["عبد الله إبراهيم المنشاوي"]);
  assert.deepEqual(matchedNames("د/ عبدالله المنشاوى", list), ["عبد الله إبراهيم المنشاوي"], "د/, ى and a joined عبدالله");
  const twice = matchNamedVisits("عبدالله المنشاوي\nعبد الله ابراهيم المنشاوي", list);
  assert.equal(twice.matched.length, 1, "a customer is visited once a day, however often he is named");
}

function aPharmacyOfOneWordAnswersOnlyAPharmacyLine() {
  const shifa = customer("صيدلية الشفاء", null, { isPharmacy: true });
  assert.deepEqual(matchedNames("صيدليه الشفاء", [shifa]), ["صيدلية الشفاء"]);
  assert.deepEqual(matchedNames("الشفاء", [shifa]), [], "an unmarked one-word line names nobody");
  assert.deepEqual(matchedNames("صيدليه الشفاء", [customer("الشفاء")]), [], "a pharmacy line never answers with a doctor");
}

function theVisitIdIsTheSameEveryRun() {
  const request = "6C600F43-F0F7-4EE4-973A-62C799EAF2C0";
  const first = namedVisitId(request, "B9F5B1E4-0000-4000-8000-000000000001");
  assert.equal(first, namedVisitId(request.toLowerCase(), "b9f5b1e4-0000-4000-8000-000000000001"), "case never changes it");
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, "the uuid shape the missed-record doors accept");
  assert.notEqual(first, namedVisitId(request, "b9f5b1e4-0000-4000-8000-000000000002"), "one id per customer");
  assert.notEqual(first, namedVisitId("7034652c-6c3d-48d3-9005-c600355009c7", "b9f5b1e4-0000-4000-8000-000000000001"), "and per request");
  assert.equal(namedVisitComment("2026-12-01"), "Entered from the calendar review request for Tue 1 Dec.");
}

function onlyAnAcceptedWholeDayExplainedForOneDayIsRead() {
  const explanation = { reasonCode: "other" as const, dates: ["2026-12-01"] };
  assert.equal(namedVisitRequestSkip({ status: "accepted", itemSource: null, explanation }), null);
  assert.equal(namedVisitRequestSkip({ status: "pending_review", itemSource: null, explanation }), "not_accepted");
  assert.equal(namedVisitRequestSkip({ status: "rejected", itemSource: null, explanation }), "not_accepted");
  assert.equal(namedVisitRequestSkip({ status: "accepted", itemSource: "crm", explanation }), "names_an_item", "a request about one entry is not an empty day");
  assert.equal(namedVisitRequestSkip({ status: "accepted", itemSource: null, explanation: null }), "no_explanation", "a free-text request from before the reason list");
  assert.equal(
    namedVisitRequestSkip({ status: "accepted", itemSource: null, explanation: { reasonCode: "training", dates: ["2026-12-01"] } }),
    "reason_names_no_visit",
  );
  assert.equal(
    namedVisitRequestSkip({ status: "accepted", itemSource: null, explanation: { reasonCode: "double_visit", dates: ["2026-12-01", "2026-12-02"] } }),
    "several_days",
    "one text over two days cannot say which day each doctor was seen",
  );
  assert.equal(
    namedVisitRequestSkip({ status: "accepted", itemSource: null, explanation: { reasonCode: "double_visit", dates: ["2026-12-01", "2026-12-01"] } }),
    null,
  );
}

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function slice(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `missing: ${from}`);
  const end = text.indexOf(to, start + from.length);
  return text.slice(start, end === -1 ? text.length : end);
}

// Owner, 5 Dec 2026, a day after the accept button began entering them: "to avoid false visits and violation,
// there must be confirmation first" — he chose "You tick each one". Accept enters NOTHING now; a rejection
// still takes back what an earlier tick entered.
function acceptEntersNothingAndARejectionTakesBack() {
  const disputes = source("src/lib/private-calendar/disputes.ts");
  const code = stripComments(disputes);
  assert.ok(!code.includes("enterNamedVisitsForRequests"), "no accept path enters a visit");
  assert.ok(!code.includes("enterTickedNamedVisits"), "the decision never enters the ticked visits for him");
  const one = slice(disputes, "export async function decidePrivateCalendarDataDispute(", "export async function decidePrivateCalendarDataDisputes(");
  const many = slice(disputes, "export async function decidePrivateCalendarDataDisputes(", "\n}\n");
  for (const [name, body, list] of [
    ["one request", one, "[dispute]"],
    ["accept together", many, "decided"],
  ] as const) {
    const at = body.indexOf('afterResponse("private_calendar_named_visits');
    assert.ok(at > 0, `${name}: the take-back hook is still there`);
    const guard = body.slice(Math.max(0, at - 120), at);
    assert.match(guard, /if \(nextStatus === "rejected"\) \{\s*await $/, `${name}: the hook runs on a rejection only`);
    const hook = slice(body.slice(at), 'afterResponse("private_calendar_named_visits', "});");
    assert.ok(hook.includes(`await takeBackAndMarkClaims(access, ${list}, adminHrId);`), `${name}: a rejection takes back`);
    assert.ok(body.indexOf(".update({") < at, `${name}: only after the decision is saved`);
  }
  // Both paths share one take-back (5 Dec 2026: it also marks a picked visit's claim "Taken back"); the entry
  // module is still loaded only then.
  const takeBack = slice(disputes, "async function takeBackAndMarkClaims(", "\n}\n");
  assert.match(takeBack, /await import\("@\/lib\/private-calendar\/named-visit-entry"\)/, "loaded only then");
  assert.ok(takeBack.includes("await entry.takeBackNamedVisits(access, disputes);"), "a rejection takes back what the request entered");
}

// What he ticks is checked again on the server: only an accepted request, only the keys this request's words
// still find, and only those that can still be entered. The list itself never writes.
function onlyTheTickedVisitsAreEnteredAndTheTickIsCheckedAgain() {
  const code = stripComments(source("src/lib/private-calendar/named-visit-entry.ts"));
  const preview = slice(code, "export async function previewNamedVisits(", "\nexport async function ");
  assert.ok(!/\.enter\(\)/.test(preview), "reading the list enters nothing");
  assert.match(preview, /const proposal = emptyProposal\(request\);/, "the list starts from the request's own state");
  assert.match(slice(code, "function emptyProposal(", "\n}\n"), /canEnter: request\.status === "accepted",/, "a waiting request is shown, never enterable");
  const enter = slice(code, "export async function enterTickedNamedVisits(", "\nexport async function ");
  assert.match(enter, /request\.status !== "accepted"/, "a request not accepted takes no tick");
  assert.match(enter, /A ticked visit is no longer among the names this request finds on the list/, "an unknown key refuses the whole tick");
  assert.ok(enter.indexOf("no longer among the names") < enter.indexOf(".enter()"), "every key is checked before the first visit is entered");
  assert.match(enter, /if \(state !== "can_enter"\) continue;/, "only a visit that can still be entered is");

  // The route is the Super Admin's alone, and only POST writes.
  const route = source("app/api/dispute-center/cases/[kind]/[ref]/named-visits/route.ts");
  assert.ok(route.indexOf("assertDisputeDecisionActor(access)") < route.indexOf("context.params"), "Super Admin asked before the path is read");
  const get = slice(route, "export async function GET(", "export async function POST(");
  assert.ok(!get.includes("enterTickedNamedVisits"), "GET never enters");
  const post = slice(route, "export async function POST(", "\n}\n");
  assert.ok(post.indexOf("assertSameOriginMutation(request)") < post.indexOf("enterTickedNamedVisits"), "POST checks the origin first");
  assert.match(route, /keys: z\.array\(z\.string\(\)\.trim\(\)\.min\(1\)\.max\(80\)\)\.min\(1\)\.max\(60\)/, "a tick list, never an empty one");

  // The box ticks nothing for him and sends only what he ticked.
  const panel = stripComments(source("src/components/disputes/named-visits-panel.tsx"));
  assert.match(panel, /useState<Set<string>>\(new Set\(\)\)/, "nothing starts ticked");
  assert.match(panel, /JSON\.stringify\(\{ keys: \[\.\.\.ticked\] \}\)/, "only the ticked keys are sent");
  assert.match(panel, /disabled=\{!tickable\}/, "a visit that cannot be entered cannot be ticked");
}

// The browser loads the box and the inbox, so their half of the rules imports nothing of the server's.
function theBrowserHalfOfTheRulesIsPure() {
  const rules = stripComments(source("src/lib/private-calendar/named-visit-rules.ts"));
  assert.ok(!/from "(?:node:|server-only|@\/lib\/supabase)/.test(rules) && !/\bimport\s+[^t]/.test(rules.replace(/import type[^;]+;/g, "")), "named-visit-rules imports no module");
  for (const client of ["src/components/disputes/named-visits-panel.tsx", "src/components/admin/private-calendar-disputes-workspace.tsx"]) {
    const text = source(client);
    assert.ok(!/from "@\/lib\/private-calendar\/named-visits"/.test(text), `${client}: never the server half`);
    assert.ok(!/from "@\/lib\/private-calendar\/named-visit-entry"/.test(text), `${client}: never the entry`);
  }
}

function theVisitsGoThroughTheSuperAdminsOwnDoorsPlannedAndTellNobody() {
  const entry = source("src/lib/private-calendar/named-visit-entry.ts");
  const code = stripComments(entry);
  assert.match(code, /enter: \(\) =>\s*enterMissedVisit\(viewer, \{[\s\S]*?planned: true,/, "a rep's visit is entered planned, so it counts at once");
  assert.match(code, /enter: \(\) =>\s*enterManagerMissedVisit\(viewer, \{/, "a manager's through his own missed-record door");
  assert.match(code, /id = namedVisitId\(request\.id, customer\.key\)/, "the same id every run");
  assert.match(code, /comment: namedVisitComment\(date\)/, "the visit says where it came from");
  for (const sender of ["createSystemNotification", "notifyPhoenixCrm", "sendPhoenixEmail"]) {
    assert.ok(!code.includes(sender), `nobody is told: ${sender} is not called`);
  }
  assert.ok(!/\bphoenix_crm_(?:visits|manager_visits|customers)\b/.test(code), "it reads no Phoenix CRM table itself — the server files do");
  assert.match(code, /if \(customer\.visited\) return customer\.enteredHere \? "entered" : "already_visited";/, "a customer visited that day keeps the visit he has");
  assert.match(code, /if \(explanation\.reasonCode === "double_visit"\) return \{ skip: /, "a manager's double visit is the rep's to log");
  // Take back only what this request entered.
  assert.match(code, /if \(visit\.visitId !== namedVisitId\(request\.id, visit\.customerId\)\) continue;/);
  assert.match(code, /if \(visit\.enteredId !== namedVisitId\(request\.id, visit\.key\)\) continue;/);

  const missed = source("src/lib/phoenix-crm/server/missed-records.ts");
  const admin = slice(missed, "export async function loadAdminEnteredVisitsOn(", "\n}\n");
  assert.ok(admin.includes('.eq("capture_source", "admin")') && admin.includes('.eq("is_test", false)'), "only the Super Admin's real entries");
  const manager = source("src/lib/phoenix-crm/server/manager-missed-records.ts");
  const list = slice(manager, "export async function loadManagerNamedVisitList(", "\n}\n");
  assert.match(list, /const \{ subject, writer \} = await missedManager\(viewer, managerKey\);/, "the manager is the day page's own gate");
  assert.ok(list.includes('.like("client_ref", "admin:%")'), "his Super Admin entries, by the ref the door writes");
}

export async function runPrivateCalendarNamedVisitsTests() {
  onlyAnAcceptedWholeDayExplainedForOneDayIsRead();
  acceptEntersNothingAndARejectionTakesBack();
  onlyTheTickedVisitsAreEnteredAndTheTickIsCheckedAgain();
  theBrowserHalfOfTheRulesIsPure();
  theVisitsGoThroughTheSuperAdminsOwnDoorsPlannedAndTellNobody();
  yarasDoctorsAreFoundAndOnlyThem();
  aManagersOwnListComesFirstAndAPharmacyLineNamesOnlyPharmacies();
  aSpecialityTypedOntoTheNameIsNotPartOfIt();
  aSentenceIsNeverMinedForNames();
  twoCandidatesIsNobodyUnlessOneIsTheNameWordForWord();
  theSpecialityIsAHintThatCanSayNo();
  aSpaceAndAHamzaAreSpellingsAndANameTwiceIsOneVisit();
  aPharmacyOfOneWordAnswersOnlyAPharmacyLine();
  theVisitIdIsTheSameEveryRun();
}
