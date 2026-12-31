import assert from "node:assert/strict";

import type { PhoenixRole } from "@/lib/auth/permissions";
import { repPlanAnswer, type FinoRepStop } from "@/lib/fino/team-answers.ts";
import { foundCustomersAnswer, findCustomers, looksForCustomers, type DirectoryEntry } from "@/lib/fino/whose-list.ts";

import { finoHears, finoKnows, finoSays } from "./support/fino-known.ts";

/**
 * FINO UNDERSTANDS WHAT PEOPLE REALLY TYPE (owner, 30 Dec 2026: "read all employees' questions and check what he was asked
 * and did not reply, and train him on those questions, and make him understand them more").
 *
 * These are the sentences people typed on 28 Dec 2026, with their own spelling, against the answer each one deserves. Before
 * this, 21 of 76 opened the right thing. The names in them are invented.
 */
type Heard = [PhoenixRole, string, string];

/** `vis` opens at once · `? left hol` he asks back between them · `talk hide`, `idea` and `about what?` are what they say. */
const TYPED: Heard[] = [
  ["Medical Rep", "ممكن اخد اجازه", "left"],
  ["Medical Rep", "ممكن اخد اجازة الاسبوع الجاى 3 ايام؟", "left"],
  ["Medical Rep", "فاضل لى قد إجازات ؟", "left"],
  ["Medical Rep", "فاضل لى كام يوم", "left"],
  ["Medical Rep", "هل الإجازات بتترحل للسنه الجديده؟", "carry"],
  ["Medical Rep", "هل يا تري فيه اجازه اخر السنه من الشركه", "hol"],
  ["Medical Rep", "ايه الخصومات اللي عندي ت", "ded"],
  ["Medical Rep", "خطتي انهارده ايه", "plan"],
  ["Medical Rep", "ايه بلاني انهارده", "plan"],
  ["Medical Rep", "Who not covered", "vis"],
  ["Medical Rep", "Un cov", "vis"],
  ["Medical Rep", "Which customers are still to visit this month? In El-Bagour", "vis"],
  ["Medical Rep", "حققت كام الشهر إلى فات", "tar"],
  ["Medical Rep", "جبت قد ايه", "tar"],
  ["Medical Rep", "التارجت", "tar"],
  ["Medical Rep", "انا تحقيقى فى السيمستر لحد شهر 11 كام", "inc"],
  ["Medical Rep", "انا رقم كام على الشركة؟", "rank"],
  ["Medical Rep", "استوك", "stock"],
  ["Medical Rep", "قولي مين اللي منزلش اوردرات الشهر دا", "stopped"],
  ["Medical Rep", "قولي كدا كلس الدكاتره Aالا عندي", "mycu"],
  ["Medical Rep", "قولي مين العملاء المهمين في الاربا", "mycu"],
  ["District Manager", "عايز اعرف البيع بتاعي شهر 12 لحد دلوقتي", "smon"],
  ["District Manager", "Q4 acchicment", "smon"],
  ["District Manager", "How double visit i did", "vride"],
  ["District Manager", "How to know medical Representative am account visits", "tvis"],
  ["National Sales Manager", "هل فى بيع انضاف ليا", "smon"],
  ["National Sales Manager", "في ايه في الانترفيو كالندر", "mint"],
  ["National Sales Manager", "i need all potenial pediatric customers at Naser city not included at Sato list", "kpros"],
  ["Marketing Manager", "How did each product do against target? units", "sprod"],
  ["HR Resourcing", "who was hired in december 2026", "newh"],
  ["Super Admin", "please tell me the count of 0 rx in customer potential per line", "zline"],

  // how a thing is done: a guide, and never the figure that shares its words
  ["Medical Rep", "محتاج ادخل دكتور فى الليسته بس مش عارف اعملو validation علشان معندوش يفطه اى العمل ؟", "@how:fino_no_sign"],
  ["Medical Rep", "How I validation Doctor that not have name in their clinic", "@how:fino_no_sign"],
  ["Medical Rep", "How I validation", "? @how:fino_validate @how:fino_no_sign @how:rep_customer_validation"],
  ["Medical Rep", "ازاي افتح الزيارة بالبصمه", "@how:fino_open_crm"],
  ["Medical Rep", "الزيارات مش ىاضيه تفتح معاي", "@how:fino_open_crm"],
  ["Medical Rep", "ازاي انزل بيعي من الفينكس", "@how:monthly_closing"],
  ["District Manager", "How to correct the direct order", "@how:fino_order_fix"],
  ["District Manager", "Can i cancel direct order", "@how:fino_order_fix"],
  ["District Manager", "ask to eidt plan", "@how:fino_own_plan"],

  // "how do I see it" is answered by showing it; and the word "how" alone is no reason to show the incentive
  ["Medical Rep", "ازاي اشوف خصوماتي", "ded"],
  ["Medical Rep", "ازاي اعرف باقي اجازاتي", "left"],
  ["Medical Rep", "الانسنتف بيتحسب ازاي", "inc"],
  ["Medical Rep", "ازاي اجيب خطاب تعريف", "@how:hr_support_request"],
  ["Medical Rep", "ازاي اسجل زيارة", "@how:crm_visit"],
  ["HR Resourcing", "ازاي اصلح العربية", "no answer"],
  // Talent Acquisition prints papers since HR Forms opened to that seat (31 Dec 2026), so it is offered there.
  ["HR Resourcing", "ازاي اطبع الشهادة الصحية", "? glook eforms"],

  // a colleague, a product or a customer named inside the sentence
  ["District Manager", "بلان شريف اليوم", "@rep:plan:ZZ-0001~2026-12-30"],
  ["Regional Manager", "الدكاترة المهمين عند رنا وهي مش بتزورهم", "? @rep:vis:ZZ-0002 @rep:vis:ZZ-0003"],
  ["National Sales Manager", "sales of tebofortin in november", "@cl:now:prod::P3~2026-11"],
  ["Marketing Manager", "lacto advance sales", "? @cl:months:prod::P0 @cl:months:prod::P1"],
  ["National Sales Manager", "lacto", "? @cl:months:prod::P0 @cl:months:prod::P1"],
  ["National Sales Manager", "i need all potenial pediatric customers at Naser city", "@find:i need all potenial pediatric customers at Naser city"],
  ["District Manager", "مين معاه دكتور هاني سمير", "@find:مين معاه دكتور هاني سمير"],
  ["National Sales Manager", "عاوز اقل ١٠ مناديب في performance", "@weak:reps"],
  ["National Sales Manager", "Who are my best and weakest reps?", "best"],
  ["Medical Rep", "اخر زيارة لدكتور طارق فؤاد امتى", "customer c1"],

  // they only talk, or have an idea: no figure is thrown at them
  ["Medical Rep", "انت بتعرف تعمل ايه", "talk can"],
  ["Medical Rep", "How can I hide you from my screen?", "talk hide"],
  ["District Manager", "Hey how are you", "talk how"],
  ["National Sales Manager", "كله كويس", "talk fine"],
  // what people answer his New Year wish with
  ["Medical Rep", "كل سنة وانت طيب يا فينو", "talk wish"],
  ["District Manager", "وكل سنه وإنت طيب", "talk wish"],
  ["HR Resourcing", "happy new year fino", "talk wish"],
  ["National Sales Manager", "تعرف ايه عني", "talk know"],
  ["National Sales Manager", "you can add national target on weekly sales report", "idea"],

  // the words fit more than one thing, or nothing yet: he asks, and never chooses for them
  ["Medical Rep", "ليا كام", "about what?"],
  ["Medical Rep", "عندى", "about what?"],
  ["Regional Manager", "How to", "about what?"],
  ["Medical Rep", "الصيدليات", "? buy stopped less"],
  ["Medical Rep", "اجازة", "? left hol"],
  ["Medical Rep", "خصم", "? ded cause"],
  ["National Sales Manager", "في ايه في الكالندر", "? mint nvis"],
  ["National Sales Manager", "قولي performance", "? dist best sprod"],
];

function testWhatPeopleTyped() {
  const boxes = new Map<PhoenixRole, ReturnType<typeof finoHears>>();
  const wrong: string[] = [];
  for (const [role, typed, expected] of TYPED) {
    if (!boxes.has(role)) boxes.set(role, finoHears(role));
    const said = finoSays(boxes.get(role)!(typed));
    if (said !== expected) wrong.push(`${role} typed «${typed}»: expected ${expected}, he said ${said}`);
  }
  assert.deepEqual(wrong, []);
}

/** Does unused leave move to the new year: HR's to answer (owner, 31 Dec 2026), so every wording of it lands on the one line that says so. */
const LEAVE_MOVES = [
  "transfer my leave balance", "what happens to my remaining leave", "will I lose my leave", "can I use last year's leave this year", "can i move my unused leave to next year",
  "leave carryover", "does annual leave expire", "how many leave days carry over", "3 days leave transferred", "ينفع ارحل اجازاتي", "رصيدي بيترحّل؟", "الاجازات بتضيع اخر السنه؟",
  "اجازاتي هتروح عليا؟", "هو رصيد السنة اللي فاتت بيتضاف على الجديدة", "ازاي ارحل اجازاتي", "ايه اللي بيحصل للاجازات اللي مخدتهاش", "كام يوم إجازة بيترحل؟", "ترحيل الاجازات", "هل بيترحل 3 ايام اجازة",
];
const NOT_LEAVE_MOVES = [
  "how many leave days do i have", "new year holiday", "how much leave did I take last year", "كام يوم اجازة اخدت السنة اللي فاتت", "فاضل لي كام يوم إجازة؟", "ازاي انقل اجازتي ليوم تاني", "ممكن اخد اجازه",
  "رصيد اجازاتي", "can i take leave next week", "رحلة الشركة امتى", "المرحلة الجاية", "move my visit", "إمتى الإجازة الرسمية الجاية؟", "ازاي أعدّل خطتي؟",
];
function testUnusedLeaveIsKnownAndNeverOffered() {
  for (const role of ["Medical Rep", "District Manager", "HR Resourcing"] as const) {
    const hear = finoHears(role);
    for (const typed of LEAVE_MOVES) assert.equal(finoSays(hear(typed)), "carry", `${role} typed «${typed}»`);
    const others = [...NOT_LEAVE_MOVES, ...TYPED.filter(([, , said]) => said !== "carry").map(([, typed]) => typed)];
    for (const typed of others) assert.ok(!JSON.stringify(hear(typed)).includes('"carry"'), `${role} typed «${typed}» and was offered the question that is HR's`);
  }
  assert.equal(finoSays(finoHears("Medical Rep")("ازاي أعدّل خطتي؟")), "@how:crm_plan", "a shadda is no letter");
}

/** The approvals of a marketing manager are four queues: "what waits for my approval" comes first among them. */
function testTheFirstOfferIsTheLikeliest() {
  const heard = finoHears("Marketing Manager")("any approval pending my approval");
  assert.equal(heard.good[0], "inb");
}

/** Whatever he learns, a question off his own list, typed or pasted as he words it, opens that question. */
function testEveryReadyQuestionFindsItself() {
  const wrong: string[] = [];
  let asked = 0;
  for (const role of ["Medical Rep", "District Manager", "National Sales Manager", "Marketing Manager", "CEO", "HR Resourcing"] as const) {
    const hear = finoHears(role);
    for (const question of finoKnows(role).questions) {
      for (const text of [question.t, question.ar]) {
        const heard = hear(text);
        asked += 1;
        // Two questions may be worded almost alike: then he asks which, and the right one is among them.
        if (!(heard.good.includes(question.id) && (heard.good[0] === question.id || heard.ask === "which"))) wrong.push(`${role}: «${text}» said ${finoSays(heard)}, not ${question.id}`);
      }
    }
  }
  const owner = finoHears("Super Admin");
  for (const guide of finoKnows("Super Admin").guides) {
    for (const text of [guide.t, guide.ar]) if (owner(text).good[0] !== guide.id) wrong.push(`the guide «${text}» said ${finoSays(owner(text))}`);
  }
  assert.ok(asked > 400, `only ${asked} were asked`);
  assert.deepEqual(wrong, []);
}

/** A rep is never told whose list a customer is on, and an HR seat has no team's lists to search. */
function testWhoMaySearchTheLists() {
  const typed = "all pediatric customers at Nasr City";
  assert.ok(looksForCustomers(typed));
  assert.match(finoSays(finoHears("District Manager")(typed)), /^@find:/);
  for (const role of ["Medical Rep", "HR Resourcing"] as const) assert.doesNotMatch(finoSays(finoHears(role)(typed)), /@find:/, role);
}

const entry = (name: string, list: string, more: Partial<DirectoryEntry> = {}): DirectoryEntry => ({ area: "Nasr City", grade: "A", list, name, region: "Cairo", rep: { ar: "شريف عادل", en: "Sherif Adel" }, speciality: "Pediatrics", territory: "Nasr City · Pedia", ...more });
const DIRECTORY = [entry("وائل أنور", "PM"), entry("وائل سمير", "AM", { rep: null }), entry("هاني سمير", "PM"), entry("Nadia Kamel", "PM", { area: "Tanta", region: "Delta", speciality: "Neurology", territory: "Tanta · CNS" })];
const search = (typed: string) => foundCustomersAnswer({ found: findCustomers(typed, DIRECTORY), href: "/x" });

function testTheSearch() {
  const area = search("i need all potenial pediatric customers at Naser city");
  assert.match(area.en.h, /^1 AM and 2 PM customers fit/, "AM and PM stay two counts");
  assert.equal(area.en.rows.length, 3);
  assert.ok(JSON.stringify(area.en.rows).includes("Vacant"), "a customer of an empty territory says so");

  assert.match(search("مين معاه دكتور هاني سمير").ar.h, /هاني سمير على لستة شريف عادل/);

  // Only the first name is known: who was not found is said first, and the two who share it are not called him.
  const half = search("مين معاه دكتور وائل زهران");
  assert.equal(half.ar.h, "ملقتش حد اسمه «زهران».");
  assert.match(half.en.s, /^1 AM and 1 PM customers are called "وائل"\./);

  const none = search("مين معاه دكتور زيزو");
  assert.match(none.en.h, /no such customer/);
  assert.deepEqual(none.en.rows, []);
}

const stop = (name: string, list: string, more: Partial<FinoRepStop> = {}): FinoRepStop => ({ brick: "Tanta", grade: "A", list, name, offPlan: null, standing: "not_yet", visitedAt: null, ...more });
const planOf = (state: Parameters<typeof repPlanAnswer>[0]["state"], stops: FinoRepStop[], day = "2026-12-30") => repPlanAnswer({ activities: [], day, href: "/x", hrId: "ZZ-0001", onLeave: false, rep: { ar: "شريف عادل", en: "Sherif Adel" }, state, stops, today: "2026-12-30" });

/** A visit saved off the plan counts in nothing until it is approved, and a week nobody sent shows no figure of its visits. */
function testARepsPlan() {
  const seen = { standing: "visited", visitedAt: 600 } as const;
  const stops = [stop("One", "AM", seen), stop("Two", "PM", { ...seen, offPlan: "waiting" }), stop("Three", "PM", { ...seen, offPlan: "refused" }), stop("Four", "PM", { ...seen, offPlan: "approved" }), stop("Five", "PM")];
  const today = planOf("approved", stops);
  assert.match(today.en.h, /1 AM and 4 PM customers planned/);
  assert.match(today.en.s, /Visited of them so far: 1 AM and 1 PM\./);
  const said = (name: string) => String(today.en.rows.find((row) => row[0] === name)?.[3]);
  assert.match(said("One"), /^Visited, /);
  assert.match(said("Two"), /^Saved off the plan, waiting for approval/);
  assert.match(said("Three"), /^Saved off the plan, refused/);
  assert.match(planOf("approved", stops, "2026-12-29").en.s, /Visited of them: 1 AM/, "a day that is over is not \"so far\"");
  for (const state of ["draft", "not_sent", "none"] as const) {
    const hidden = planOf(state, stops);
    assert.deepEqual(hidden.en.rows, [], state);
    assert.doesNotMatch(hidden.en.s, /Visited/, `${state} counts visits of customers it does not show`);
  }
}

export async function runFinoUnderstandsTests() {
  testWhatPeopleTyped();
  testUnusedLeaveIsKnownAndNeverOffered();
  testTheFirstOfferIsTheLikeliest();
  testEveryReadyQuestionFindsItself();
  testWhoMaySearchTheLists();
  testTheSearch();
  testARepsPlan();
}
