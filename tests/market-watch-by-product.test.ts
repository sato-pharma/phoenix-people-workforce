import assert from "node:assert/strict";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { fetchEmaReports, fetchFdaRecalls, fetchMhraAlerts } from "../src/lib/market-watch/abroad.ts";
import { bestSentence, namedSentences, priceMoves, wholeSummary } from "../src/lib/market-watch/article.ts";
import { readWarningLettersPage } from "../src/lib/market-watch/authority-page.ts";
import { buildFeeds, listFeed, priceMoveText, type FeedSources } from "../src/lib/market-watch/feed.ts";
import { foldText } from "../src/lib/market-watch/fold.ts";
import { namesToPrice, refreshAbroad, refreshPrices } from "../src/lib/market-watch/more-sources.ts";
import { brandsFromPacks, newsMentions, noticeMentions, priceMentions, reportMentions } from "../src/lib/market-watch/names.ts";
import { packName } from "../src/lib/market-watch/packs.ts";
import { fetchPriceLog, findPacks, readPacks, readPriceLog } from "../src/lib/market-watch/price-site.ts";
import { loadMarketWatchPage, readArticles } from "../src/lib/market-watch/service.ts";
import { heardNames, soundsLike, spellingBook } from "../src/lib/market-watch/spelling.ts";
import type { PriceChange, StoredNews, StoredPrice, StoredReport, WatchedProduct } from "../src/lib/market-watch/types.ts";
import { withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// Market Watch, product by product (owner, 2026-12-27). Every page and answer here is made in the test: no network, no database.

const TODAY = "2026-12-27";
const NOW = new Date("2026-12-27T07:00:00Z");

function product(productName: string, change: Partial<WatchedProduct> = {}): WatchedProduct {
  return { childrenOnly: false, competitorNames: [], ingredients: [], leaveOut: [], ownNames: [productName], productName, sameIngredient: [], watchId: productName.toLowerCase(), ...change };
}

const DOPAMINECT = product("Dopaminect", { ingredients: ["rasagiline"], ownNames: ["Dopaminect", "دوبامينكت"] });
const SAGINKO = product("Saginko", { competitorNames: ["Tebonin"], ingredients: ["ginkgo"] });
const TEBOFORTIN = product("Tebofortin", { competitorNames: ["Tebonin"], ingredients: ["ginkgo"], ownNames: ["Tebofortin", "تيبوفورتين"] });
const ROYAFLOXACIN = product("Royafloxacin", { competitorNames: ["Tavanic"], ingredients: ["levofloxacin"], leaveOut: ["eye"] });
const LACTO = product("Lacto Advanced", { childrenOnly: true, ingredients: ["docosahexaenoic acid"] });
const PRODUCTS = [DOPAMINECT, SAGINKO, TEBOFORTIN, ROYAFLOXACIN, LACTO];

export function runMarketWatchSpellingTests() {
  const names = ["Conviban", "Lornoxicam", "Levofloxacin", "Tavanic", "Tavacin", "Uzedy", "Sinuc", "Quinsair", "Trisolvin", "Saginko", "Satoslim", "Vitamin K2", "لورجيك", "ساجينكو"];
  const book = spellingBook(names, ["Resperal"]);
  const heard = (text: string) => [...heardNames(foldText(text), book)];
  // Owner, 2026-12-27: "I should not have to write it exactly for Phoenix to read it".
  for (const [written, name] of [
    ["كونفيبان", "Conviban"],
    ["والكونفيبان", "Conviban"],
    ["Konviban 50 mg", "Conviban"],
    ["Convipan", "Conviban"],
    ["ليفوفلوكساسين", "Levofloxacin"],
    ["Levofloxacine", "Levofloxacin"],
    ["Lornoxicams", "Lornoxicam"],
    ["ساجنكو", "ساجينكو"],
    ["Sato Slim", "Satoslim"],
    ["Tavacin", "Tavacin"],
  ] as const) assert.deepEqual(heard(written), [name], written);
  // Real words of the trials, the news and the reps' comments that stand close to a name.
  for (const other of ["used", "zinc", "cancer", "resolvin", "allergic", "vitamin", "convoy", "soy milk", "في العيادة", "الكونفرانس"]) assert.deepEqual(heard(other), [], other);
  assert.deepEqual([heard("Resperal"), heard("Risperol")], [["Resperal"], []], "a pack nobody typed for us counts only when it is said the same way");

  assert.ok(soundsLike("كونفيبان", "Conviban") && soundsLike("lacto advansed", "Lacto Advanced"));
  assert.ok(!soundsLike("conv", "Conviban") && !soundsLike("Tavanic", "Tebofortin"));
}

export function runMarketWatchWrittenNamesTests() {
  const about = (title: string, ...products: WatchedProduct[]) => reportMentions({ detail: "", title }, products).map((mention) => `${mention.kind} ${mention.productName}`);
  assert.deepEqual(about("Azilect 1 mg", { ...DOPAMINECT, sameIngredient: [{ ingredient: "rasagiline", name: "Azilect" }] }), ["competitor Dopaminect"], "a foreign brand of our ingredient");
  assert.deepEqual(about("Fish enriched with docosahexaenoic acid", LACTO), [], "an ingredient alone is no competitor of a children's product");
  assert.deepEqual(about("Infant drops with docosahexaenoic acid", LACTO), ["competitor Lacto Advanced"]);

  const pack = (name: string, contents: string, nameAr = "") => ({ contents: `${contents} · شركة`, name, nameAr });
  const of = (item: ReturnType<typeof pack>) => priceMentions(item, PRODUCTS).map((mention) => `${mention.kind} ${mention.productName}`);
  assert.deepEqual(of(pack("tebofortin 40 mg 30 tab", "Ginkgo Biloba 40 مجم")), ["ours Tebofortin"], "our own Tebofortin is never a competitor of our own Saginko");
  assert.deepEqual(of(pack("tebonin forte 40 mg", "Ginkgo Biloba 40 مجم")), ["competitor Saginko", "competitor Tebofortin"], "a pack against two products of ours is under both");
  assert.deepEqual(of(pack("parkintreat 1 mg 10 tabs", "Rasagiline 1 مجم")), ["competitor Dopaminect"], "a competitor nobody typed is found by what is in it");
  assert.deepEqual(of(pack("levomix 500 mg", "Levofloxacin 500 مجم + Zinc 5 مجم")), [], "a mixture is another medicine");
  assert.deepEqual(of(pack("levoxin 0.5 % eye drops", "Levofloxacin 5 مجم")), [], "leave-out words hold for packs");
  assert.deepEqual(of(pack("ginkgo hair lotion", "Ginkgo Biloba")), [], "nothing of ours is put on the skin");
  assert.deepEqual(of(pack("cough syrup like tavanic", "Honey")), [], "a pack is named by how its name begins");

  const packs = [pack("parkintreat 1 mg 10 tabs", "Rasagiline 1 مجم", "باركنتريت 1 مجم"), pack("dopaminect 1 mg", "Rasagiline 1 مجم"), pack("brain 1 mg", "Rasagiline 1 مجم"), pack("tavanic 500 mg", "Levofloxacin 500 مجم")];
  assert.deepEqual(brandsFromPacks(packs, DOPAMINECT).map((brand) => brand.name), ["parkintreat", "باركنتريت"], "the price site teaches both alphabets, never our own name, a plain word or another ingredient");
  const learned = { ...DOPAMINECT, sameIngredient: brandsFromPacks(packs, DOPAMINECT) };
  assert.equal(newsMentions({ about: "", named: ["سعر باركنتريت 1 مجم 54 جنيها"], title: "أسعار الدواء" }, [learned])[0]?.ingredient, "rasagiline", "and the news is then read with them");

  assert.deepEqual(noticeMentions({ maker: null, product: "Tebofortin 40 mg" }, PRODUCTS).map((mention) => mention.productName), ["Tebofortin"], "nor in a notice");
}

// The shape of the papers' list of 24 Dec 2026: no headline names a medicine, the list inside does.
const LIST_STORY = `<html><head><style>p{}</style></head><body><nav><a href="/">الرئيسية</a></nav>
<p>أصدرت هيئة الدواء قرارًا بخفض أسعار أكثر من 40 مستحضرًا.</p>
<p>وتضمنت القائمة: Dopaminect 1 mg من ٥٤ إلى ٢٧ جنيهًا، Rispadex 2 mg من 38.50 إلى 17 جنيهًا، Unknownol 5 mg من 2025 إلى 2026، دوبامينكت شراب بدون تغيير، Otherzine 10 mg من 90 إلى 45 جنيهًا</p>
<a href="/other">سعر Dopaminect يتراجع في خبر آخر على الموقع نفسه اليوم</a>
<p>وقال المتحدث إن القرار يسري من أول يناير.</p><script>var x="Dopaminect من 1 إلى 2"</script></body></html>`;

export function runMarketWatchArticleTests() {
  const named = namedSentences(LIST_STORY, "ar", PRODUCTS);
  assert.equal(named.length, 1, "the sentence that names a medicine is kept, not the menu, the script or another story's link");
  assert.deepEqual(
    priceMoves(named, DOPAMINECT.ownNames, "Dopaminect"),
    [{ from: 54, label: "Dopaminect 1 mg", to: 27 }],
    "the price beside the name, in either kind of digits; the syrup that did not move does not take its neighbour's price",
  );
  assert.deepEqual(priceMoves(named, ["Rispadex"], null), [{ from: 38.5, label: "Rispadex 2 mg", to: 17 }]);
  assert.deepEqual(priceMoves(named, ["Unknownol"], null), [], "from 2025 to 2026 is a time");
  assert.deepEqual(priceMoves(["Dopaminect, سعره من 54 إلى 27 جنيها"], ["Dopaminect"], "Dopaminect"), [{ from: 54, label: "Dopaminect", to: 27 }], "the next clause, when it names nothing else");
  assert.equal(priceMoveText({ from: 54, to: 27 }), "price cut from 54 to 27 EGP (50% lower)");
  assert.equal(priceMoveText({ from: 140, to: 362 }), "price up from 140 to 362 EGP (159% higher)");

  const quote = bestSentence([`${"كلام طويل ".repeat(40)}، Dopaminect 1 mg من 54 إلى 27 جنيهًا، ${"كلام طويل ".repeat(40)}`], ["Dopaminect"]);
  assert.equal(quote, "Dopaminect 1 mg من 54 إلى 27 جنيهًا", "out of one long list, the clause about ours, whole");
  assert.equal(wholeSummary("A short line", "A title"), null);
  assert.equal(wholeSummary("The Drug Authority cut the prices of 40 medicines today. The list has heart medi...", "Prices"), "The Drug Authority cut the prices of 40 medicines today");
}

type Card = { id: number; ar: string; en: string; contents: string; price: string };

/** One card and one row, as egyptdwa.com printed them on 27 Dec 2026. */
function card({ ar, contents, en, id, price }: Card): string {
  return `<a href="/m/${id}" class="card card-hover drug-card h-100 p-2 text-decoration-none text-body">
    <span class="drug-card-img"><img src="/uploads/drugs/${id}.jpg" alt="${ar}" loading="lazy"></span>
    <span class="d-flex flex-column"><span class="drug-card-name fw-semibold">${ar}</span>
    <bdi class="drug-card-en text-primary text-truncate" dir="ltr" lang="en">${en}</bdi>
    <small class="drug-card-cat text-truncate"><i class="ph ph-squares-four"></i> ادوية المخ</small>
    <small class="text-body-secondary d-block text-truncate">${contents}</small>
    <span class="mt-auto pt-1"><b class="text-nowrap">${price} جنيه </b></span></span></a>`;
}

const PARKINTREAT: Card = { ar: "باركنتريت 1 مجم 10 اقراص", contents: "Rasagiline 1 مجم · شركة سيديكو", en: "parkintreat 1 mg 10 tabs.", id: 9647, price: "54" };

function results(cards: readonly Card[], next = ""): string {
  return `<form action="/search"></form>${cards.map(card).join("")}${next}`;
}

function logRow(id: number, day: string, name: string, from: string, to: string): string {
  return `<tr><td class="text-nowrap small ps-3">${day}</td><td><a href="/m/${id}" class="fw-semibold">${name}</a></td><td class="text-nowrap">${from} جنيه ← <b>${to}</b> جنيه </td><td class="text-danger">▲ +20%</td></tr>`;
}

export async function runMarketWatchPriceSiteTests() {
  const page = results([PARKINTREAT, { ...PARKINTREAT, en: "parkintreat 1 mg (n/a yet)", id: 1 }, { ...PARKINTREAT, contents: "ادوية المخ", id: 2 }, { ...PARKINTREAT, id: 3, price: "1,250.50" }]);
  assert.deepEqual(readPacks(page).map((pack) => [pack.id, pack.name, pack.nameAr, pack.price]), [[9647, "parkintreat 1 mg 10 tabs.", "باركنتريت 1 مجم 10 اقراص", 54], [3, "parkintreat 1 mg 10 tabs.", "باركنتريت 1 مجم 10 اقراص", 1250.5]], "a pack off the market, and an old copy with no maker, are left");
  assert.deepEqual(readPriceLog(`<table>${logRow(27108, "22/12/2026", "سموفليبيد 20%", "140", "362")}</table>`), [{ changedOn: "2026-12-22", itemId: 27108, name: "سموفليبيد 20%", newPrice: 362, oldPrice: 140 }]);

  const asked: string[] = [];
  const site = (async (input: unknown) => {
    const url = new URL(String(input));
    asked.push(url.searchParams.get("page")!);
    return new Response(url.searchParams.get("page") === "1" ? results([PARKINTREAT], '<a href="?page=2">2</a>') : results([{ ...PARKINTREAT, id: 5 }]));
  }) as typeof fetch;
  assert.deepEqual([(await findPacks("rasagiline", site)).map((pack) => pack.id), asked], [[9647, 5], ["1", "2"]], "every page of the answer, and no more");
  await assert.rejects(findPacks("rasagiline", (async () => new Response("<html>busy</html>")) as typeof fetch), /search page changed/, "a changed page is never read as no packs");
  await assert.rejects(fetchPriceLog(1, (async () => new Response("<html></html>")) as typeof fetch), /shows no change/);
}

export async function runMarketWatchAbroadTests() {
  const asked: string[] = [];
  let busy = 1;
  const recall = (event_id: string, report_date: string, product_description: string) => ({ event_id, product_description, reason_for_recall: "Failed dissolution", recalling_firm: "A Firm", report_date });
  const answer = (url: string): Response => {
    asked.push(url);
    if (url.includes("api.fda.gov/drug")) return Response.json({ results: [recall("1", "20261101", "a.) Trokendi XR, 50 mg, 30 Capsules, Rx only, Manufactured by: X"), recall("1", "20261102", "b.) Trokendi XR, 100 mg"), recall("2", "20200101", "Topiramate")] });
    if (url.includes("api.fda.gov/food")) return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    if (url.includes("search.json")) {
      return Response.json({
        results: [
          { description: "About another medicine", format: "medical_safety_alert", link: "/drug-device-alerts/a", public_timestamp: "2026-11-02T00:00:00Z", title: "Class 2 Medicines Recall: Risperidone Oral Solution, EL (26)A/50" },
          { description: "A line about paliperidone", format: "medical_safety_alert", link: "/drug-device-alerts/b", public_timestamp: "2026-11-02T00:00:00Z", title: "Paliperidone recall" },
          { description: "Everything of the month", format: "drug_safety_update", link: "/c", public_timestamp: "2026-11-02T00:00:00Z", title: "MHRA Safety Roundup: risperidone" },
        ],
      });
    }
    if (url.includes("api/content")) return Response.json({ details: { body: "<p>Paliperidone is what risperidone becomes in the body.</p><p>Paliperidone 100 mg injection.</p>" } });
    if (url.includes("shortages") && busy-- > 0) return new Response("", { status: 429 });
    if (url.includes("shortages")) return Response.json({ data: [{ category: "Human", expected_resolution: "Q1 2026", first_published_date: "10/11/2026", international_non_proprietary_name_inn_or_common_name: "topiramate", medicine_affected: "Topamax", shortage_url: "https://www.ema.europa.eu/en/medicines/human/shortages/topamax", supply_shortage_status: "Resolved" }] });
    return Response.json([{ active_substances: "aspirin", category: "Human", name_of_medicine: "Aspirin", dhpc_url: "https://www.ema.europa.eu/x/y", dissemination_date: "10/11/2026", international_non_proprietary_name_inn_common_name: "aspirin", referral_name: "Aspirin" }]);
  };
  const waits: number[] = [];
  const reader = { fetchImpl: (async (input: unknown) => answer(decodeURIComponent(String(input)))) as typeof fetch, pause: async (ms: number) => void waits.push(ms), since: "2025-01-01" };

  const [fda, ...others] = await fetchFdaRecalls(["topiramate", "Trokendi"], reader);
  assert.deepEqual([fda!.title, fda!.happenedOn, others.length], ["Trokendi XR, 50 mg, 30 Capsules", "2026-11-02", 0], "one recall is one row, whatever its strengths; an old one is left");
  assert.match(fda!.detail, /This recall covers 2 packs/);
  assert.ok(asked[0]!.includes('product_description:("topiramate"+OR+"Trokendi")'), "one field with a list: a field for each name answers nothing at all");

  const mhra = await fetchMhraAlerts("risperidone", reader);
  assert.deepEqual(mhra.map((report) => [report.title, report.kind]), [["Class 2 Medicines Recall: Risperidone Oral Solution", "recall"]], "a page that only speaks of the ingredient is not about it");

  const ema = await fetchEmaReports(["topiramate"], reader);
  assert.deepEqual(ema.map((report) => [report.title, report.ongoing, report.detail]), [["The shortage of Topamax is over", false, "topiramate. Was expected to end: Q1 2026."]]);
  assert.ok(waits.includes(10_000), "the European agency asks for a rest, and gets it");
  await assert.rejects(fetchEmaReports(["topiramate"], { ...reader, fetchImpl: (async () => Response.json([])) as typeof fetch }), /is empty/, "an empty file is never no shortage");
}

function news(title: string, day: string, change: Partial<StoredNews> = {}): StoredNews {
  return { about: "", language: "ar", named: [], publishedAt: `${day}T10:00:00Z`, source: "youm7.com", title, topic: "price", url: `https://x.eg/${encodeURIComponent(title)}-${day}`, ...change };
}

export function runMarketWatchFeedTests() {
  const cut = "Dopaminect 1 mg من 54 إلى 27 جنيهًا";
  const packs: StoredPrice[] = [
    { contents: "Rasagiline 1 مجم · Sedico", id: 9647, name: "parkintreat 1 mg 10 tabs.", nameAr: "باركنتريت", price: 60 },
    { contents: "Rasagiline 1 مجم · Sato", id: 1, name: "dopaminect 1 mg 20 f.c.tab", nameAr: "دوبامينكت", price: 54 },
    { contents: "Rasagiline 1 مجم · Sato", id: 2, name: "dopaminect 1 mg 20 tabs", nameAr: "دوبامينكت", price: 48 },
  ];
  const changes: PriceChange[] = [{ changedOn: "2026-12-20", itemId: 9647, name: "باركنتريت", newPrice: 60, oldPrice: 50 }];
  const report: StoredReport = { detail: "Topiramate", happenedOn: "2024-01-01", id: "ema:x", kind: "shortage", maker: null, ongoing: true, source: "ema", title: "The shortage of Rasagiline Mylan goes on", url: "https://www.ema.europa.eu/x" };
  const sources: FeedSources = {
    changes,
    news: [
      news("خفض أسعار 40 دواء", "2026-12-24", { named: ["قائمة تشمل Dopaminect"] }),
      news("بالأسماء خفض أسعار 40 دواء", "2026-12-25", { named: [cut], source: "masrawy.com" }),
      news("أسعار الدواء بعد شهرين", "2026-10-10", { named: ["سعر Dopaminect لم يتغير"] }),
      news("أسعار الدواء في أسبوع", "2026-12-24", { source: "elbalad.news" }),
    ],
    notices: [{ batches: "A1, A2", expiry: "05/2027", id: "2026-9", issuedMonth: "2026-12", kind: "fake", letterReadAt: null, letterTries: 0, letterUrl: "https://edaegypt.gov.eg/media/a.pdf", maker: null, number: 9, product: "Tavanic 500 mg", publishedOn: "2026-12-10", reason: "The company reports copies of this product on the market.", recallClass: null, year: 2026 }],
    packs,
    reports: [report],
  };
  const feeds = buildFeeds(sources, PRODUCTS, "2026-11-01", TODAY);
  const of = (name: string) => feeds.find((feed) => feed.productName === name)!.items;
  assert.deepEqual(
    of("Dopaminect").map((item) => [item.headline, item.why, item.source]),
    [
      ["Dopaminect 1 mg: price cut from 54 to 27 EGP (50% lower)", "Our product", "masrawy.com"],
      ["Parkintreat 1 mg 10 tablets: price up from 50 to 60 EGP (20% higher)", "Same ingredient: rasagiline", "egyptdwa.com"],
      ["Europe: The shortage of Rasagiline Mylan goes on", "Same ingredient: rasagiline", "European Medicines Agency"],
    ],
    "each item says what it is, whose, and why; two papers on one event are one item, the one with the price leading; a shortage that goes on stays, however old",
  );
  assert.deepEqual(of("Dopaminect")[0]!.alsoIn.map((other) => other.source), ["youm7.com"]);
  assert.equal(of("Dopaminect")[0]!.detail, null, "a price said in the headline is not said again under it");
  const untold = buildFeeds({ ...sources, news: [news("نقص الأدوية", "2026-12-24", { named: ["نقص Dopaminect في الصيدليات"], topic: "shortage" })] }, PRODUCTS, "2026-12-23", TODAY);
  assert.equal(untold.find((feed) => feed.productName === "Dopaminect")!.items[0]!.detail, "نقص Dopaminect في الصيدليات", "a story with no price brings the paper's own sentence");
  assert.deepEqual(of("Royafloxacin").map((item) => [item.headline, item.detail, item.why]), [["Fake packs of Tavanic 500 mg", "The company reports copies of this product on the market. Batches A1, A2. Expiry 05/2027.", "Competitor: Tavanic"]]);
  assert.deepEqual(of("Saginko"), [], "a story that names no product of ours is under none");
  assert.deepEqual([listFeed(feeds, "price", 1).total, listFeed(feeds, "all", 9).counts], [2, { launch: 0, market: 0, price: 2, recall: 1, safety: 0, shortage: 1 }], "each subject's number is what it lists");

  for (const [printed, shown] of [["tavanic 500mg 5 f.c.tab", "Tavanic 500 mg 5 film-coated tablets"], ["octovent plus syrup 100 ml", "Octovent plus syrup 100 ml"], ["limitless vitamin k2 30 caps.", "Limitless vitamin K2 30 capsules"], ["alfaspect 500 mg 5 s.f.c.tab", "Alfaspect 500 mg 5 film-coated tablets"], ["alfacef 500mg/100ml vial for i.v. inf.", "Alfacef 500 mg/100 ml vial for IV infusion"], ["ossofortin 0.25 mg (10.000 i.u.) 30 tab", "Ossofortin 0.25 mg (10,000 IU) 30 tablets"], ["s-26 gold 1 milk 400 gm", "S-26 gold 1 milk 400 g"]] as const) assert.equal(packName(printed), shown);
}

function database(): StandIn {
  const watch = (id: string, product_name: string, code: string, ingredient: string): Row => ({ active: true, children_only: false, confirmed_at: null, confirmed_by_hr_id: null, disease_terms: [], id, ingredient_terms: [ingredient], last_checked_at: null, last_error: null, leave_out_terms: [], line: "CNS", product_codes: [code], product_name, sort: 1 });
  const login = (login_id: string, role: string, scope: string[] | null): Row => ({ hr_id: login_id, is_active: true, login_id, product_scope_override: scope, role });
  const story = (title: string, named: string[], published_at = "2026-12-24T10:00:00Z"): Row => ({ about: "", body_read_at: null, body_tries: 0, language: "ar", named, published_at, source: "youm7.com", title, topic: "price", url: `https://x.eg/${encodeURIComponent(title)}` });
  const saved = (number: number, name: string): Row => ({ batches: null, expiry: null, id: `2026-${number}`, issued_month: null, kind: "recall", letter_read_at: null, letter_tries: 0, letter_url: "https://edaegypt.gov.eg/media/a.pdf", maker: null, number, product: name, published_on: "2026-12-20", reason: null, recall_class: "II", year: 2026 });
  return {
    tables: {
      app_auth_users: [login("PM-1", "Product Manager", ["DP001"]), login("PM-0", "Product Manager", []), login("GP-1", "Group Product Manager", ["RF001"]), login("MM-1", "Marketing Manager", null)],
      audit_logs: [],
      clinical_trial_watches: [watch("d", "Dopaminect", "DP001", "rasagiline"), watch("r", "Royafloxacin", "RF001", "levofloxacin")],
      drug_authority_notices: [saved(1, "Dopaminect 1 mg"), saved(2, "Levofloxacin 500 mg"), saved(3, "Epikavit")],
      market_news: [story("خفض أسعار 40 دواء", ["Dopaminect 1 mg من 54 إلى 27 جنيهًا"]), story("أسعار الدواء اليوم في الصيدليات", [], "2026-12-15T10:00:00Z")],
      market_price_changes: [],
      market_price_lookups: [],
      market_prices: [
        { contents: "Rasagiline 1 مجم · Sedico", first_seen_at: "2026-12-27T00:00:00Z", id: 9647, name: "parkintreat 1 mg 10 tabs", name_ar: "باركنتريت", price: "54.00" },
        { contents: "Levofloxacin 500 مجم · Sanofi", first_seen_at: "2026-12-27T00:00:00Z", id: 7, name: "tavanic 500 mg 5 tab", name_ar: "تافانيك", price: "120.00" },
      ],
      market_reports: [],
      market_watch_names: [],
      market_watch_reads: [],
      source_of_sales_products: [
        { family: "Dopaminect", line: "CNS", product_code: "DP001" },
        { family: "Royafloxacin", line: "Anti Infective", product_code: "RF001" },
        { family: "Lacto Basic", line: "Head Office", product_code: "LA003" },
      ],
    },
  };
}

export async function runMarketWatchOwnProductsTests() {
  const standIn = database();
  await withPostgrestStandIn(standIn, async () => {
    const open = (loginId: string, role: string, params: Record<string, string> = {}) => loadMarketWatchPage({ hrId: loginId, loginId, role } as AccessContext, params, NOW);
    const names = async (loginId: string, role: string, params: Record<string, string> = {}) => {
      const page = await open(loginId, role, params);
      return {
        feed: page.list.items.map((item) => item.productName).sort(),
        names: page.names.map((item) => item.productName),
        notices: page.board.rows.map((row) => row.number).sort(),
        prices: page.prices.map((table) => table.productName),
        products: page.products.map((item) => item.productName),
        stories: page.stories.length,
      };
    };
    const dopaminect = { feed: ["Dopaminect", "Dopaminect"], names: ["Dopaminect"], notices: [1], prices: ["Dopaminect"], products: ["Dopaminect"], stories: 0 };
    assert.deepEqual(await names("PM-1", "Product Manager"), dopaminect, "a Product Manager's page holds their own products alone");
    assert.deepEqual(await names("PM-1", "Product Manager", { about: "all", product: "r", view: "market" }), dopaminect, "whatever the address asks for");
    assert.doesNotMatch(JSON.stringify(await open("PM-1", "Product Manager")), /Royafloxacin|Tavanic|Epikavit/i, "nothing of a colleague's leaves the server");
    assert.deepEqual(await names("PM-0", "Product Manager"), { feed: [], names: [], notices: [], prices: [], products: [], stories: 0 }, "a login with no product sees none, never everybody's");
    assert.deepEqual((await names("GP-1", "Group Product Manager")).products, ["Royafloxacin"]);

    const all = await names("MM-1", "Marketing Manager", { about: "all" });
    assert.deepEqual([all.products, all.notices, all.stories], [["Dopaminect", "Royafloxacin"], [1, 2, 3], 1], "the Marketing Manager sees every product, and the stories that name none");
    const whole = await open("MM-1", "Marketing Manager", { view: "market" });
    assert.deepEqual([whole.packs, whole.weeks, whole.filters.week], [new Map([["d", 1], ["r", 1]]), ["2026-12-13"], "2026-12-13"], "the whole market opens on the latest week that has a story, never on an empty one");
  });
}

export async function runMarketWatchMoreSourcesTests() {
  assert.deepEqual(namesToPrice([product("Conviban", { competitorNames: ["توباماكس", "Topamax 25"], ingredients: ["topiramate"] }), product("Lacto Basic", { watchId: null })]), [{ daily: false, name: "conviban" }, { daily: false, name: "topamax 25" }, { daily: true, name: "topiramate" }], "the site is asked in English letters, for followed products, and for an ingredient every day");

  const standIn = database();
  const pause = async () => undefined;
  let up = true;
  const asked: string[] = [];
  const fetchImpl = (async (input: unknown) => {
    const url = new URL(String(input));
    if (url.pathname === "/price-log") return new Response(logRow(9647, "22/12/2026", "باركنتريت", "50", "54") + logRow(8, "28/09/2026", "قديم", "1", "2"));
    asked.push(url.searchParams.get("q")!);
    if (!up) return new Response("", { status: 503 });
    return new Response(results(url.searchParams.get("q") === "rasagiline" ? [{ ...PARKINTREAT, price: "60" }, { ...PARKINTREAT, ar: "شراب كحة", contents: "Honey · شركة", en: "cough syrup", id: 99 }] : []));
  }) as typeof fetch;
  await withPostgrestStandIn(standIn, async (seen) => {
    const dry = await refreshPrices({ dryRun: true, fetchImpl, now: NOW, pause });
    assert.deepEqual([dry.packs, dry.changes, seen.filter((entry) => entry.kind === "write").length], [1, 1, 0], "a dry run stores nothing");
    asked.length = 0;

    await refreshPrices({ fetchImpl, now: NOW, pause });
    assert.equal(standIn.tables.market_prices!.find((row) => row.id === 9647)?.price, 60);
    assert.ok(!standIn.tables.market_prices!.some((row) => row.id === 99), "the site's nearest guesses are not kept");
    assert.deepEqual(standIn.tables.market_price_changes!.map((row) => row.changed_on), ["2026-12-22"], "the log before October 2026 is the site's own loading, not prices");
    await refreshPrices({ fetchImpl, now: new Date("2026-12-27T14:00:00Z"), pause });
    const first = asked.length;
    await refreshPrices({ fetchImpl, now: new Date("2026-12-28T07:00:00Z"), pause });
    const again = asked.slice(first);
    assert.ok(again.includes("rasagiline") && again.includes("levofloxacin") && !again.includes("dopaminect"), "an ingredient is asked every day, so a new competitor is seen the day after it is listed; a name waits five days");
    asked.length = first;
    up = false;
    const down = await refreshPrices({ fetchImpl, now: new Date("2027-01-03T07:00:00Z"), pause });
    assert.match(down.problem ?? "", /503/, "a site that stops answering says so");
    assert.equal(asked.length, first + 1, "and is left alone until the next run");

    assert.equal(await refreshAbroad({ fetchImpl, lastReadAt: "2026-12-27T00:00:00Z", now: NOW, pause }), null, "the regulators abroad are asked once a day");

    // Each article is opened once; a paper that refuses is tried at three runs, then its headline has to do.
    const stories = standIn.tables.market_news!;
    const papers = (async (input: unknown) => (String(input) === stories[0]!.url ? new Response(LIST_STORY) : new Response("", { status: 403 }))) as typeof fetch;
    assert.deepEqual(await readArticles({ fetchImpl: papers, now: NOW }), { failed: 1, read: 1 });
    assert.match(String((stories[0]!.named as string[])[0]), /Dopaminect 1 mg/);
    for (let run = 0; run < 4; run += 1) await readArticles({ fetchImpl: papers, now: NOW });
    assert.deepEqual([stories[1]!.body_tries, stories[1]!.body_read_at], [3, null]);
    assert.equal(writesTo(seen, "market_news").length, 4, "one that was read is not opened again");
  });

  const letters = readWarningLettersPage(`<table><tr><td>م</td><td>الشهر</td><td>المستحضر</td></tr><tr><td><a href="/media/z/letter-7.pdf">خطاب رقم (7) لسنة 2026</a></td><td>نوفمبر</td><td>Tavanic 500 mg</td></tr></table>`, 2026);
  assert.deepEqual(letters.map((letter) => [letter.id, letter.kind, letter.product]), [["2026-A7", "alert", "Tavanic 500 mg"]], "the Authority numbers its warning letters apart from its recalls");
}
