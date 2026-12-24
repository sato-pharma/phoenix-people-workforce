import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { judgePair, isASlip, nameRelation, writesTheArticle, type PairEvidence } from "../src/lib/pharmacy-register/match-rules.ts";
import { groupPharmacies, NOTHING_RECORDED, type PharmacyGroup, type RecordedTies, type Tie } from "../src/lib/pharmacy-register/pharmacy-groups.ts";
import { homeBrick, pharmacyTitle, planRegister, type StoredRegister } from "../src/lib/pharmacy-register/register-plan.ts";
import { readRegisterQuery, readRegisterSearch, registerHref } from "../src/lib/pharmacy-register/register-view.ts";
import { runPharmacyRegister } from "../src/lib/pharmacy-register/server/register-run.ts";
import { buildSheetWorld, registerCodeKey, shopKey, type RegisterCompany, type SheetRow, type SheetShop, type SheetWorld } from "../src/lib/pharmacy-register/sheet-shops.ts";
import { readSheetAddress, readSheetName, sheetTitle, sheetWords, wordsMatch } from "../src/lib/pharmacy-register/sheet-text.ts";
import { JOB_SCHEDULES } from "../src/lib/observability/job-schedule.ts";
import { JOBS } from "../scripts/cronjob-sync.mjs";
import { stripComments } from "./support/comment-strip.ts";
import { outboundCalls, rpcCalls, withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// The pharmacy register (owner, 24 Dec 2026): "suspected same name do the linkage … to be accurate … save this pharmacy and
// auto generate a code for it". Every name and address here is made up.

// ── A small country ────────────────────────────────────────────────────────────────────────────

const FIRST = ["كامل", "رفعت", "شوقى", "نبيه", "فكرى", "جمعه", "عطيه", "بدوى", "رمزى", "حلمى"];
const FAMILY = ["الشماع", "البقلى", "العشماوى", "الخياط", "النقاش"];
const STREETS = ["التحرير", "المحطة", "البستان", "الترعة", "المدرسة", "الورشة", "المعهد"];

/** Fifty pharmacies of one brick that are nobody's twin, so its words have something to be rare against. */
function crowd(brickId: string, areaCode: string, regionCode: string, seed: number): SheetRow[] {
  return Array.from({ length: 50 }, (_, at) => ({
    distributorCode: at % 2 ? "PS" : "IS",
    customerCode: `${seed}${String(at).padStart(3, "0")}`,
    name: `${FIRST[at % 10]} ${FAMILY[Math.floor(at / 10)]} ${FIRST[(at * 3 + seed) % 10]}`,
    address: `${at + 100} ش ${STREETS[at % 7]}`,
    brickId, areaCode, regionCode,
  }));
}
const row = (distributorCode: string, customerCode: string, name: string, address: string | null, at: Partial<SheetRow> = {}): SheetRow => ({ distributorCode, customerCode, name, address, brickId: "T1", areaCode: "TA", regionCode: "TR", ...at });
const BRICKS = new Map([["T1", sheetWords("المثال")], ["T2", sheetWords("القرية")], ["T3", sheetWords("البعيدة")]]);
const CROWD = [...crowd("T1", "TA", "TR", 1), ...crowd("T2", "TA", "TR", 2), ...crowd("T3", "TB", "TR", 3)];

const world = (rows: SheetRow[], points: Record<string, [number, number]> = {}) =>
  buildSheetWorld([...CROWD, ...rows], BRICKS, { pointOf: (key) => (points[key] ? { latitude: points[key][0], longitude: points[key][1] } : null) });
const at = (own: SheetWorld, company: RegisterCompany, code: string): SheetShop => {
  const shop = own.byKey.get(shopKey(company, registerCodeKey(code)));
  assert.ok(shop, `${company} ${code} is read`);
  return shop;
};
/** The codes standing with `company code` after a run, itself included, as "IS|700". */
async function together(own: SheetWorld, company: RegisterCompany, code: string, known: Partial<RecordedTies> = {}): Promise<string[]> {
  const { groups } = await groupPharmacies(own, BRICKS, { ...NOTHING_RECORDED, ...known });
  return groupWith(groups, at(own, company, code)).shops.map((shop) => shopKey(shop.company, shop.codeKey)).sort();
}
const groupWith = (groups: PharmacyGroup[], shop: SheetShop) => groups.find((group) => group.shops.includes(shop)) as PharmacyGroup;
const asks = (questions: Tie[], left: string, right: string) => questions.some((tie) => [tie.left, tie.right].map((shop) => shopKey(shop.company, shop.codeKey)).sort().join() === [left, right].sort().join());

// ── The sheet ──────────────────────────────────────────────────────────────────────────────────

function theSheetIsRead() {
  const naming = (name: string) => readSheetName(name).words.join(" ");
  assert.equal(naming("ص/ د. كامل عبد الشماع"), naming("كامل عبدالشماع - القرية ن.م"), "titles, a joined عبد and the place after a dash");
  assert.deepEqual(readSheetName("كامل الشماع - القرية البعيدة").place, ["قريه", "بعيده"]);
  assert.deepEqual(readSheetName("كامل الشماع -بدون سموم - مطلوب ورق حديث").place, [], "a note about the account is no place");
  assert.deepEqual(readSheetName("الشماع ٢").numbers, ["2"]);
  assert.deepEqual(readSheetName("ص").words, [], "a name under three letters names no shop");
  assert.equal(naming("رضا الشماع"), naming("رضا الشماع"));
  assert.ok(wordsMatch("ظريف", "زريف") && wordsMatch("مصطفي", "مسطفى"), "the letters the sheets swap sound alike");

  assert.deepEqual(readSheetAddress("17ش البستان").numbers, ["17"], "a glued house number is parted from its street");
  assert.deepEqual(readSheetAddress("رقم ١٧ شارع البستان").numbers, ["17"]);

  const title = (name: string) => sheetTitle(name, readSheetName(name).words);
  assert.equal(title("ص : د . كامل الشماع ( كامل الشماع محمد )"), "كامل الشماع");
  assert.equal(title("كامل الشماع الجديدة - القرية ن.م"), "كامل الشماع الجديدة");
  assert.equal(title("كامل الشماع o.p"), "كامل الشماع");
  assert.equal(title("ص.الشماع 2"), "الشماع 2", "a branch keeps its number");
}

function howTwoNamesStand() {
  const named = (name: string) => {
    const { words, numbers } = readSheetName(name);
    return Object.assign({ words, numbers, key: words.join(""), sound: "", sortedSound: "" }, soundsOf(words));
  };
  const relation = (left: string, right: string) => nameRelation(named(left), named(right));
  assert.equal(relation("كامل الشماع", "كامل الشماع - القرية"), "same");
  assert.equal(relation("كامل عبدالشماع", "عبدالشماع كامل"), "reordered", "two people more often than one");
  assert.equal(relation("كامل محمد الشماع", "كامل الشماع"), "inside");
  assert.equal(relation("رفعت", "رفعت الشماع"), "one_word");
  assert.equal(relation("الشماع", "رفعت الشماع"), "family_name");
  assert.equal(relation("الشماع 1", "الشماع 2"), null, "two branches are two shops");
  assert.equal(relation("كامل الشماع", "رفعت البقلى"), null);

  const uses = (common: string[]) => (word: string) => (common.includes(word) ? 40 : 1);
  assert.equal(isASlip(named("محمد الشماع"), named("محمود الشماع"), uses(["محمد", "محمود"])), false, "two names in common use are two people");
  assert.equal(isASlip(named("كامل الشماع"), named("كامل الشمااع"), uses(["كامل"])), true);
  assert.equal(writesTheArticle("المنى - القرية", "مني"), true);
  assert.equal(writesTheArticle("منى محمود", "مني"), false);
}
const soundsOf = (words: readonly string[]) => {
  const folded = words.map((word) => word.replace(/ه$/, ""));
  return { sound: folded.join(""), sortedSound: [...folded].sort().join("|") };
};

// ── The odds ───────────────────────────────────────────────────────────────────────────────────

function whatIsCertain() {
  const pair = (evidence: Partial<PairEvidence>) =>
    judgePair({ relation: "same", oneWord: false, bricksElsewhere: 0, address: "same", houseNumbers: 0, sameVillage: false, namesAnotherPlace: false, onlyOneOfTheName: true, articleDiffers: false, recorded: null, metresApart: null, ...evidence });
  assert.equal(pair({}).certain, true);
  assert.equal(pair({ bricksElsewhere: 60 }).certain, true, "a common name at one address");

  // HEADLINE: a common name by itself is never enough, however alone it stands in its brick.
  assert.equal(pair({ bricksElsewhere: 20, address: "none" }).certain, false);
  assert.equal(pair({ bricksElsewhere: 20, address: "different" }).certain, false);
  assert.equal(pair({ bricksElsewhere: 0, address: "none" }).certain, true, "a full name found nowhere else is");
  assert.equal(pair({ bricksElsewhere: 0, address: "none", oneWord: true }).certain, false, "a single word is also a town, a street or a school");
  assert.equal(pair({ bricksElsewhere: 0, address: "different" }).certain, false, "two addresses that disagree are asked about");
  assert.equal(pair({ bricksElsewhere: 0, address: "different", sameVillage: true }).certain, true);

  assert.equal(pair({ houseNumbers: -1 }).certain, false, "one street, two house numbers");
  assert.equal(pair({ relation: "family_name", bricksElsewhere: 0 }).certain, false, "a father and a son share an address");
  assert.equal(pair({ relation: "one_word", bricksElsewhere: 0, oneWord: true, articleDiffers: true }).certain, false);
  assert.equal(pair({ relation: "inside", address: "none" }).certain, false);

  // The map and a person outrank the sheets, and the map outranks a rep's link.
  assert.equal(pair({ metresApart: 900 }).certain, false);
  assert.equal(pair({ metresApart: 900, recorded: "rep_or_map" }).certain, false);
  assert.equal(pair({ bricksElsewhere: 60, address: "different", houseNumbers: -1, recorded: "person" }).certain, true, "a person validated both codes on one pharmacy");
}

// ── The groups ─────────────────────────────────────────────────────────────────────────────────

async function onePharmacyOneGroup() {
  const own = await world([
    row("IS", "700", "سنابل المدينى", "17 ش النخيل بجوار البنك"),
    row("IS-S", "0700", "سنابل المدينى", null),
    row("PS", "0001500700", "سنابل المدينى - المثال ن.م", "17 شارع النخيل"),
    row("RM", "7700", "ص. سنابل المدينى", "ش النخيل - المثال"),
    row("QM", "7", "سنابل المدينى", "17 ش النخيل"),
    row("SF", "88", "مخزن سنابل المدينى", "17 ش النخيل"),
  ]);
  assert.deepEqual(await together(own, "IS", "700"), ["IS|700", "PS|1500700", "RM|7700"], "three distributors, Ibn Sina's channels read as one, no El Qema and no warehouse");
}

async function twoShopsStayTwo() {
  // Two Ramco shops of one name in one brick, at two addresses: the Ibn Sina one joins the shop whose address it has.
  const twins = await world([
    row("RM", "1", "سنابل المدينى", "3 ش النخيل"),
    row("RM", "2", "سنابل المدينى", "90 ش الكورنيش القبلى"),
    row("IS", "9", "سنابل المدينى", "90 ش الكورنيش القبلى بجوار النادى"),
  ]);
  assert.deepEqual(await together(twins, "IS", "9"), ["IS|9", "RM|2"]);
  // One distributor that wrote one shop down twice, name and address, holds one shop under two codes.
  const twice = await world([row("PS", "1", "سنابل المدينى", "17 ش النخيل القبلى"), row("PS", "2", "سنابل المدينى الجديدة", "17 ش النخيل القبلى"), row("IS", "9", "سنابل المدينى", "17ش النخيل القبلى")]);
  assert.deepEqual(await together(twice, "IS", "9"), ["IS|9", "PS|1", "PS|2"]);

  // Two verified direct-order pharmacies are never joined, however alike: a person merges them on their own screen.
  const venues = await world([row("DIRECTREQ", "DOP-000901", "سنابل المدينى", "17 ش النخيل القبلى"), row("DIRECTREQ", "DOP-000902", "سنابل المدينى", "17 ش النخيل القبلى"), row("IS", "9", "سنابل المدينى", "17 ش النخيل القبلى")]);
  const { groups, questions } = await groupPharmacies(venues, BRICKS);
  assert.notEqual(groupWith(groups, at(venues, "DIRECTREQ", "DOP-000901")), groupWith(groups, at(venues, "DIRECTREQ", "DOP-000902")));
  assert.equal(asks(questions, "DIRECTREQ|dop-000901", "DIRECTREQ|dop-000902"), false, "and that is never asked here");

  // Two points on the map 1 km apart are two shops, whatever the sheets say.
  const apart = await world([row("IS", "1", "سنابل المدينى", "17 ش النخيل"), row("PS", "2", "سنابل المدينى", "17 ش النخيل")], { "IS|1": [30.05, 31.25], "PS|2": [30.06, 31.25] });
  assert.deepEqual(await together(apart, "IS", "1"), ["IS|1"]);
}

async function aCommonNameIsAsked() {
  // "الريان" in ten bricks of other areas: in this one, two distributors each have one and neither writes an address.
  const elsewhere = Array.from({ length: 20 }, (_, n) => row("EG", `90${n}`, "الريان", `${n} ش مختلف`, { brickId: `X${n}`, areaCode: `XA${n}`, regionCode: "XR" }));
  const own = await world([...elsewhere, row("IS", "1", "الريان", null), row("PS", "2", "الريان - المثال", null)]);
  const { groups, questions } = await groupPharmacies(own, BRICKS);
  assert.equal(groupWith(groups, at(own, "IS", "1")).shops.length, 1, "not tied");
  assert.equal(asks(questions, "IS|1", "PS|2"), true, "but asked about");
}

async function oneShopUnderTwoBricks() {
  const rows = (address: string) => [row("IS", "1", "سنابل المدينى", "ش النخيل القبلى بجوار البنك"), row("PS", "2", "سنابل المدينى", address, { brickId: "T2" })];
  assert.deepEqual(await together(await world(rows("شارع النخيل القبلى بجوار البنك")), "IS", "1"), ["IS|1", "PS|2"], "one name and one address, whichever brick each files it in");
  assert.deepEqual(await together(await world(rows("ش الكورنيش البحرى")), "IS", "1"), ["IS|1"], "another address is another shop");
  // A nearer shop of that name at the same distributor is the one it is.
  const nearer = await world([...rows("شارع النخيل القبلى بجوار البنك"), row("PS", "3", "سنابل المدينى", "ش الورشة الجديدة")]);
  assert.ok(!(await together(nearer, "IS", "1")).includes("PS|2"));
}

async function whatAPersonSaidStands() {
  const own = await world([row("IS", "1", "سنابل المدينى", "17 ش النخيل"), row("PS", "2", "سنابل المدينى", "17 ش النخيل"), row("RM", "3", "وفاء الخولانى", "4 ش الورشة")]);
  const [ibnSina, overseas, ramco] = [at(own, "IS", "1"), at(own, "PS", "2"), at(own, "RM", "3")];
  assert.deepEqual(await together(own, "IS", "1", { apart: [[ibnSina, overseas]] }), ["IS|1"], "he said they are two");
  assert.deepEqual(await together(own, "IS", "1", { facts: [{ left: ibnSina, right: ramco, reason: "confirmed by a person" }] }), ["IS|1", "PS|2", "RM|3"], "he said two names are one");

  // Two pharmacies that already have a Sato code are never joined by a run; the pair is asked about.
  const stored = new Map([[ibnSina, "p1"], [overseas, "p2"]]);
  const known = { ...NOTHING_RECORDED, storedOf: (shop: SheetShop) => stored.get(shop) ?? null };
  const { groups, questions } = await groupPharmacies(own, BRICKS, known);
  assert.equal(groupWith(groups, ibnSina).shops.length, 1);
  assert.equal(asks(questions, "IS|1", "PS|2"), true);
}

// ── What a run writes ──────────────────────────────────────────────────────────────────────────

async function aRunSavesEachPharmacyOnce() {
  const own = await world([
    row("IS", "1", "سنابل المدينى", "17 ش النخيل"),
    row("PS", "2", "سنابل فؤاد المدينى - المثال", "17 ش النخيل"),
    row("RM", "3", "بيسان الحلوانى", "ش الورشة الجديدة بجوار المعهد"),
    row("DIRECTREQ", "DOP-000900", "بيسان الحلوانى", "ش الورشة الجديدة بجوار المعهد"),
  ]);
  const grouped = await groupPharmacies(own, BRICKS);
  const plan = planRegister(grouped, BRICKS);
  const [snabel, bisan] = ["سنابل فؤاد المدينى", "بيسان الحلوانى"].map((name) => plan.create.find((pharmacy) => pharmacy.name === name));
  assert.ok(snabel && bisan, "named by its fullest name, without the place");
  assert.equal(snabel.satoCode, null, "the database gives the next Sato code");
  assert.equal(bisan.satoCode, "DOP-000900", "a pharmacy that has a Sato code keeps it");
  assert.equal(plan.create.length, 2, "a pharmacy at one distributor alone is not registered");
  assert.ok(snabel.codes.every((code) => code.reason.length > 0 && code.likelihood > 0 && code.likelihood <= 1));

  // The same lists again change nothing; a new code joins its pharmacy; nothing is ever taken out.
  const storedAs = (rows: typeof plan.create): StoredRegister => ({
    pharmacies: new Map(rows.map((pharmacy, n) => [`p${n}`, { id: `p${n}`, name: pharmacy.name, brickId: pharmacy.brickId }])),
    codes: new Map(rows.flatMap((pharmacy, n) => pharmacy.codes.map((code) => [shopKey(code.company, code.codeKey), { pharmacyId: `p${n}`, name: code.name, address: code.address, brickId: code.brickId }]))),
  });
  const again = planRegister(grouped, BRICKS, storedAs(plan.create));
  assert.deepEqual([again.create.length, again.add.length, again.refresh.length], [0, 0, 0]);
  const withoutRamco = storedAs(plan.create);
  (withoutRamco.codes as Map<string, unknown>).delete("RM|3");
  const joined = planRegister(grouped, BRICKS, withoutRamco);
  assert.deepEqual([joined.create.length, joined.add.length], [0, 1]);
  assert.deepEqual(joined.add[0].codes.map((code) => code.customerCode), ["3"]);
}

async function whereAndWhatItIsCalled() {
  const own = await world([
    row("IS", "1", "سنابل المدينى", "ش النخيل"),
    row("PS", "2", "سنابل المدينى", "ش النخيل - القرية", { brickId: "T2" }),
    row("RM", "3", "سنابل المدينى", "ش النخيل", { brickId: "T1" }),
    row("DIRECTREQ", "DOP-000900", "سنابل المدينى", null, { brickId: "T3" }),
  ]);
  const [ibnSina, overseas, ramco, direct] = [at(own, "IS", "1"), at(own, "PS", "2"), at(own, "RM", "3"), at(own, "DIRECTREQ", "DOP-000900")];
  assert.equal(homeBrick([ibnSina, overseas], BRICKS), "T2", "one each: the brick its own address names");
  assert.equal(homeBrick([ibnSina, ramco, overseas], BRICKS), "T1");
  assert.equal(homeBrick([ibnSina, direct], BRICKS), "T3", "the direct-order record is filed from where the pharmacy stands");
  assert.equal(pharmacyTitle([overseas, ibnSina]), "سنابل المدينى");
}

async function aShortReadWritesNothing() {
  // HEADLINE: a night the customer lists are not read must not rewrite the register or close his questions.
  const tables = Object.fromEntries(
    ["source_of_sales_customer_map", "source_of_sales_bricks", "direct_order_pharmacies", "direct_order_pharmacy_distributor_codes", "direct_order_pharmacy_validations", "marketing_pharmacies", "marketing_pharmacy_distributor_codes", "phoenix_crm_pharmacy_distributor_links", "distributor_shop_locations", "distributor_address_pins", "source_of_sales_import_rows", "pharmacy_register", "pharmacy_register_codes", "pharmacy_register_questions"].map((table) => [table, []]),
  );
  const standIn: StandIn = { tables, unknownRpc: () => ({ status: 200, body: {} }) };
  await withPostgrestStandIn(standIn, async (seen) => {
    await assert.rejects(() => runPharmacyRegister(), /Only 0 pharmacies were read/);
    assert.equal(rpcCalls(seen, "phx_pharmacy_register_save").length + rpcCalls(seen, "phx_pharmacy_register_ask").length, 0);
    assert.equal(outboundCalls(seen).length, 0);
  });
}

// ── The screen, the job and the locks ──────────────────────────────────────────────────────────

function theScreensAddress() {
  const query = readRegisterQuery({ q: " سنابل ", region: "TR", area: "TA", brick: "T1", bricks: "two", page: "3", tab: "nothing" });
  assert.deepEqual(query, { tab: "pharmacies", search: "سنابل", region: "TR", area: "TA", brick: "T1", twoBricks: true, page: 3 });
  assert.equal(registerHref(query, { region: "TX" }).includes("area="), false, "a wider territory clears the narrower one");
  assert.equal(registerHref(query, { brick: "T2" }).includes("page="), false, "a new filter starts from the first page");
  assert.equal(registerHref(readRegisterQuery({})), "/admin/pharmacy-master");

  assert.deepEqual(readRegisterSearch("0001500700"), { codeKey: "1500700", satoCode: "", namePattern: "0001500700" });
  assert.equal(readRegisterSearch("sato-000012").satoCode, "SATO-000012");
  assert.equal(readRegisterSearch("عبد الغنى").namePattern, readRegisterSearch("عبد الغني").namePattern, "either spelling finds it");
  assert.equal(/[%*\\]/.test(readRegisterSearch("%").namePattern), false, "a lone wildcard is not a search");
}

function theLocks() {
  const read = (path: string) => stripComments(readFileSync(path, "utf8"));
  const answer = read("app/api/pharmacy-register/answer/route.ts");
  assert.match(answer, /assertSameOriginMutation\(request\)[\s\S]*assertPermission\(access, "customer_identity", "update"\)[\s\S]*answerRegisterQuestion\(/, "the Super Admin alone, checked before anything is written");
  const page = read("app/(admin)/admin/pharmacy-master/page.tsx");
  assert.ok(page.indexOf("canAccessPharmacyMaster(access)") < page.indexOf("countRegister()"), "the page is closed before it reads");

  const cron = read("app/api/cron/pharmacy-register/route.ts");
  assert.ok(cron.indexOf("assertCronAuthorized(") < cron.indexOf("refuseOnPageServer(") && cron.indexOf("refuseOnPageServer(") < cron.indexOf("await runPharmacyRegister("), "never on the page server");
  const job = (JOBS as unknown as Record<string, { base?: string; path: string; schedule: { hours: number[]; minutes: number[] } }>)["pharmacy-register"];
  assert.match(job.base ?? "", /worker/);
  const declared = JOB_SCHEDULES.find((entry) => entry.slug === "phoenix-pharmacy-register");
  assert.equal(declared && "schedule" in declared ? declared.schedule : null, `${job.schedule.minutes[0]} ${job.schedule.hours[0]} * * *`);

  // The register's tables are the server's alone, and no function a signed-in person can call writes them.
  const sql = readFileSync("supabase/migrations/20261224163547_pharmacy_register.sql", "utf8");
  for (const name of ["recount(uuid[])", "save(jsonb, jsonb, jsonb)", "ask(uuid, jsonb, boolean)", "answer(bigint, boolean, text)"]) {
    assert.ok(sql.includes(`revoke execute on function public.phx_pharmacy_register_${name} from public, anon, authenticated;`), name);
  }
  assert.equal(/\bdelete from\b/i.test(sql.replace(/^--.*$/gm, "")), false, "nothing is ever taken out of the register");
}

export async function runPharmacyRegisterTests() {
  theSheetIsRead();
  howTwoNamesStand();
  whatIsCertain();
  await onePharmacyOneGroup();
  await twoShopsStayTwo();
  await aCommonNameIsAsked();
  await oneShopUnderTwoBricks();
  await whatAPersonSaidStands();
  await aRunSavesEachPharmacyOnce();
  await whereAndWhatItIsCalled();
  await aShortReadWritesNothing();
  theScreensAddress();
  theLocks();
}
