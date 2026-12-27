import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import { JOBS } from "../scripts/cronjob-sync.mjs";
import { permissionMatrix, type AccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { readNoticesPage } from "../src/lib/market-watch/authority-page.ts";
import { letterFacts, printedMonth, reasonInEnglish } from "../src/lib/market-watch/letter.ts";
import { foldText } from "../src/lib/market-watch/fold.ts";
import { refreshMarketWatch } from "../src/lib/market-watch/more-sources.ts";
import { newsMentions, noticeMentions, readNames } from "../src/lib/market-watch/names.ts";
import { headlineOnly, newsInFile, readNews, toNews } from "../src/lib/market-watch/news-feed.ts";
import { groupStories, newsTopic } from "../src/lib/market-watch/news-topics.ts";
import { tellMarketWatch } from "../src/lib/market-watch/notify.ts";
import { buildNoticeBoard, filterQuery, isOwnDay, noticeDate, readFilters, weekStart, weekStories, weeksWithNews, withMentions } from "../src/lib/market-watch/rules.ts";
import { refreshNotices, saveProductNames } from "../src/lib/market-watch/service.ts";
import { MarketWatchError, type StoredNews, type StoredNotice, type WatchedProduct } from "../src/lib/market-watch/types.ts";
import { INTEGRATIONS } from "../src/lib/integrations/registry.ts";
import { resolveNotificationPolicy } from "../src/lib/notifications/policy.ts";
import { findJobSchedule } from "../src/lib/observability/job-schedule.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// Market Watch (owner, 2026-12-24). Every page and file here is made in the test: no network, no database.

const TODAY = "2026-12-24";

type PageRow = { number: number | string; type?: string; product: string; recallClass?: string; file?: string };

/** One row as the Authority's Arabic page writes it. */
function row({ file, number, product, recallClass = "-", type = "سحب" }: PageRow): string {
  return `<tr style="height: 18px;"><td>${recallClass}</td><td><a rel="noopener" href="/media/${file ?? `f${number}/notice-${number}`}.pdf" target="_blank">منشور رقم (${number}) لسنة 2026</a></td><td>${type}</td><td>${product}</td></tr>`;
}

function page(rows: readonly PageRow[]): string {
  return `<table><tbody><tr><td><strong>Class of Recall</strong></td><td><strong>رقم المنشور</strong></td><td><strong>النوع</strong></td><td><strong>أسم المنشور</strong></td></tr>${rows.map(row).join("")}</tbody></table>`;
}

const EYE = ["eye", "ophthalmic", "tb"];

function product(productName: string, change: Partial<WatchedProduct> = {}): WatchedProduct {
  return { childrenOnly: false, competitorNames: [], ingredients: [], leaveOut: [], ownNames: [productName], productName, sameIngredient: [], watchId: productName.toLowerCase(), ...change };
}

const PRODUCTS = [
  product("Royafloxacin", { competitorNames: ["Tavanic", "تافانيك", "Lee-Flox"], ingredients: ["levofloxacin"], leaveOut: EYE, ownNames: ["Royafloxacin", "رويافلوكساسين"] }),
  product("Lacto Advanced", { childrenOnly: true, competitorNames: ["S-26 Gold", "Aptamil"], ingredients: ["infant formula"] }),
  product("Lacto Basic", { watchId: null }),
];

export function runMarketWatchNoticePageTests() {
  const read = readNoticesPage(
    page([
      { number: 1, product: "DiclacAmpoule 75 mg", recallClass: "II" },
      { number: 2, product: "MuivyPura&nbsp;GABA PLUS<br />ADHD &amp; Control", type: "غش تجاري" },
      { number: "", product: "A row with no number" },
      { number: 117, product: "Dexatobrin sterile ophthalmic suspension", recallClass: "I" },
    ]),
    2026,
  );
  assert.equal(read.broken, 1, "a row that links a letter and cannot be understood is counted, never dropped in silence");
  assert.deepEqual(
    read.notices.map((notice) => [notice.id, notice.kind, notice.recallClass, notice.product]),
    [
      ["2026-1", "recall", "II", "Diclac Ampoule 75 mg"],
      ["2026-2", "fake", null, "Muivy Pura GABA PLUS ADHD & Control"],
      ["2026-117", "recall", "I", "Dexatobrin sterile ophthalmic suspension"],
    ],
  );
  assert.equal(read.notices[0]!.letterUrl, "https://edaegypt.gov.eg/media/f1/notice-1.pdf");
  assert.deepEqual(readNoticesPage("<html><body>2027</body></html>", 2027), { broken: 0, notices: [] });

}

export function runMarketWatchLetterTests() {
  // Notice 117 of 2026 as the reader returns it, with "لا" back to front as the file writes it.
  const rows = [
    ["Dexatobrin sterile ophthalmic\nsuspension", "اسم المستحضر"],
    ["2504559", "رقم التشغيلة"],
    ["05/2027", "تاريخ االنتهاء"],
    ["eipico", "الشركة المصنعة"],
    ["وذلـــك لكـــون التشغيلة الموضحة بعاليه من\nالمســـتحضر مخالفة الشتراطات التصنيع الجيد\nالمنصوص عليها", "سبب التحذير"],
    ["وقف تداول و ضبط وتحريزالتشغيلة", "اإلجراءات\nالتصحيحية"],
    ["II", "Class"],
  ];
  assert.deepEqual(letterFacts([rows], "منشور\nديسمبر\t2026\nسحب"), { batches: "2504559", expiry: "05/2027", issuedMonth: "2026-12", maker: "eipico", reason: "The batch breaks good manufacturing practice." });
  assert.deepEqual(
    letterFacts([[["Tavacin 500", "Tavacin 750", "اسم المستحضر"], ["الحكمة", "", "الشركة المنتجة"], ["287", "285", "رقم التشغيلة"], ["طبقا إلفادة الشركة حول وجود عبوات\nمقلدةمن الصنف المذكور", "سبب التحذير"]]], "يونيو 2025"),
    { batches: "287, 285", expiry: null, issuedMonth: "2025-06", maker: null, reason: "The company reports copies of this product on the market." },
    "two products side by side, and an Arabic maker's name is not shown scrambled",
  );
  assert.equal(letterFacts([[["جميع التشغيالت حتي تاريخه", "رقم التشغيلة"], ["مجهول", "سبب التحذير"]]], "")?.batches, "All");
  // Real rows of 2025 and 2026: a batch number that is on the letter is never lost.
  const facts = (...form: string[][]) => letterFacts([[...form, ["مجهول", "سبب التحذير"]]], "");
  for (const [printed, shown] of [
    ["D877734وD872150وD899702", "D877734, D872150, D899702"],
    ["1587-\n1589", "1587-1589"],
    ["326/48/2025\n36/48/2026", "326/48/2025, 36/48/2026"],
    ["25101132\\ 25101001\\\n25101131", "25101132, 25101001, 25101131"],
    ["BRNOV24", "BRNOV24"],
    ["2283106\nو جميع التشغيالت المطابقة تماما للشكل\nالموضح بالرابط", "2283106 and every pack like it"],
    ["Ibrance® (palbociclib)125 mg\ncapsules", null],
    ["غير مدون على العبوات", null],
  ] as const) assert.equal(facts([printed, "رقم التشغيلة"])?.batches, shown, printed);
  assert.equal(facts(["20240727 (tube)", "رقم التشغيلة المدون على\nالعبوة الداخلية"], ["2407089 (box)", "رقمالتشغيلةالمدونعلى\nالعبوةالخارجية"])?.batches, "20240727 (tube), 2407089 (box)", "the box and the tube each have a batch");
  const tavanic = facts(["EEG006", "رقم التشغيلة"], ["202502", "تاريخ االنتاج المدون على العبوة\nالمقلدة منالتشغيلةالموضحة"], ["202801", "تاريخ االنتهاء المدون على العبوة\nالمقلدة منالتشغيلةالموضحة"]);
  assert.deepEqual([tavanic?.batches, tavanic?.expiry], ["EEG006", "01/2028"], "a date row that names the batch is a date, not a batch");
  for (const [printed, shown] of [
    ["11/2028-11/2025", "11/2028"],
    ["11/24 - 11/27", "11/2027"],
    ["19\\4\\2025 - 20\\12\\2029", "20/12/2029"],
    ["16-11-2024 , 15-11-2026", "15/11/2026"],
    ["10.2024-10.2026", "10/2026"],
    ["027\\12\\024", "12/2027"],
    ["2026/01/2029", "01/2029"],
    ["DEC 2025 – DEC 2028", "DEC 2028"],
  ] as const) assert.equal(facts([printed, "تاريخ اإلنتاج واالنتهاء"])?.expiry, shown, `made and expires: ${printed}`);
  assert.equal(facts(["1/2027-5/2026", "تاريخ االنتهاء"])?.expiry, "1/2027-5/2026", "two expiries stay two");
  assert.equal(letterFacts([[["Something", "Else"]]], "يونيو 2025"), null, "a page that is not the form is not marked as read");
  for (const [arabic, english] of [
    ["صادر له عدم مطابقة من معامل هيئة الدواء المصرية", "The batch failed the Authority's laboratory tests."],
    ["افادت ان العبوات باالختالفات الموضحة ال تخصهاو لميتم تصنيعها بمعرفتها", "The company named on the pack says it did not make these packs."],
    ["هي عبوات مجهولةالمصدرمن\nنفسالتشغيلة", "Packs of unknown origin are on the market."],
    ["بناء على طلب شركة بعمل سحب طوعي للتشغيالت", "The company withdrew the batch itself."],
  ]) assert.equal(reasonInEnglish(arabic!), english);
  assert.equal(reasonInEnglish("نص لا نعرفه"), null, "a reason nobody has seen is left to the letter, never guessed");
  assert.equal(printedMonth("أغسطس 2025"), "2025-08");

  // The Authority moved its older files in September 2025: their date is the move's, not the notice's.
  assert.equal(isOwnDay("2025-09-19", "2025-06"), false);
  assert.equal(isOwnDay("2026-12-01", "2026-11"), true, "a letter may go up early the next month");
  assert.deepEqual([noticeDate({ issuedMonth: "2025-06", publishedOn: null }), noticeDate({ issuedMonth: "2026-12", publishedOn: "2026-12-23" }), noticeDate({ issuedMonth: null, publishedOn: null })], ["Jun 2025", "23 Dec 2026", "Date not given"]);
}

export function runMarketWatchNamesTests() {
  const about = (name: string, change: Partial<StoredNotice> = {}) => noticeMentions({ maker: null, product: name, ...change }, PRODUCTS).map((mention) => `${mention.kind} ${mention.productName}`);
  assert.deepEqual(about("TAVANIC 500 MG5 Film coated tablets"), ["competitor Royafloxacin"], "a real notice of 2026, digits glued to the unit");
  assert.deepEqual(about("Tavanicoated 500"), ["competitor Royafloxacin"], "the page glues words after a name");
  assert.deepEqual(about("Levofloxacin 500 mg"), ["competitor Royafloxacin"], "the generic itself");
  assert.deepEqual(about("Levofloxacin eye drops"), [], "a product's leave-out words hold here too");
  assert.deepEqual(about("S-26 GOLD 1"), ["competitor Lacto Advanced"]);
  assert.deepEqual(about("Lacto Basic 2"), ["ours Lacto Basic"], "a product of ours nobody follows is still ours");
  assert.deepEqual(about("Lactobacillus sachets"), [], "a name inside a longer family is not ours");
  assert.deepEqual(about("Something", { maker: "SATO PHARMA, Egypt" }), ["ours Sato Pharma"]);
  assert.deepEqual(about("DENTINOX INFANT COLIC DROPS"), []);

  const said = (title: string) => newsMentions({ about: "", title }, PRODUCTS).map((mention) => mention.why);
  assert.deepEqual(said("نقص في عقار التافانيك بالصيدليات"), ["Found by the name Tavanic"], "Arabic joins ال to the name, and the two alphabets are one name");
  assert.deepEqual(said("Tavanicoated tablets"), [], "in the news a name stands as its own word");
  assert.equal(foldText("أَدْوِيَة  Tavanic500mg"), "ادويه tavanic 500 mg");

  assert.deepEqual(readNames("Tavanic, تافانيك، tavanic\n Lee-Flox "), { names: ["tavanic", "تافانيك", "Lee-Flox"], ok: true });
  assert.equal(readNames("Nan").ok, false, "three letters would mark half the page");
  assert.equal(readNames(Array.from({ length: 41 }, (_, index) => `Brand ${index}`)).ok, false);
}

// Real headlines of 17 to 23 Dec 2026.
const KEPT: [string, StoredNews["topic"]][] = [
  ["خاص| هيئة الدواء تقرر خفض أسعار بعض المستحضرات (قائمة بالأسماء)", "price"],
  ["هيئة الدواء: تخفيض أسعار أكثر من 40 مستحضرًا لعلاج الأمراض المزمنة", "price"],
  ["طلب إحاطة بشأن نقص الأدوية وقصر صرف الروشتة بالمستشفيات الحكومية على صنف واحد", "shortage"],
  ["الحكومة تكشف موقف المخزون الاستراتيجي للأدوية والمستلزمات الطبية", "shortage"],
  ["هيئة الدواء تأمر بوقف تداول تشغيلة واحدة من «ألفافين 600» وتحذر من عبوات مجهولة المصدر", "recall"],
  ["4 مستحضرات دوائية منعتها هيئة الدواء في نوفمبر وديسمبر 2026.. اعرفها", "recall"],
  ["بعد موافقة هيئة الدواء .. GSK تطلق «نيوكالا» لعلاج الربو الشديد في مصر", "competitor"],
  ["رئيس هيئة الدواء: لدينا 182 مصنعًا و91% إنتاج محلي", "competitor"],
  ["Egypt cuts prices of 40 medicines", "price"],
];
const LEFT_OUT = [
  "هيئة الدواء تحذر من 3 أخطاء شائعة عند استخدام المسكنات",
  "جمارك مطار الأقصر تحبط محاولة تهريب 367 عبوة من الأدوية البشرية والمكملات الغذائية",
  "طرح محال تجارية للبيع بالمزاد العلني بمدينة بدر",
  "قافلة زاد العزة 336 تتحرك إلى غزة بحمولة ضخمة من الغذاء والدواء والوقود",
  "ضبط مصنع مستحضرات تجميل بدون ترخيص بالإسماعيلية",
  "أزمة دواء تضرب إنجلترا ومرضي الضغط والبنكرياس أول المتضررين",
  "رئيس الوزراء يتفقد مشروعات العاصمة",
  "محافظ الدقهلية يتفقد عيادة التأمين الصحي بجديلة ويوجه بتوفير الأدوية وصرف العلاج دون تأخير",
];

function article(title: string, change: Record<string, string> = {}) {
  return { date: "2026-12-22T10:00:00.000Z", desc: "", domain: "youm7.com", lang: "ar", outletName: "اليوم السابع", title, url: `https://www.youm7.com/story/${encodeURIComponent(title)}`, ...change };
}

export async function runMarketWatchNewsTests() {
  for (const [title, topic] of KEPT) assert.equal(newsTopic({ about: "", title }, false), topic, title);
  for (const title of LEFT_OUT) assert.equal(newsTopic({ about: "صيدلية وأدوية", title }, false), null, title);
  assert.equal(newsTopic({ about: "", title: "تافانيك يعود" }, true), "competitor", "a headline that names a competitor is kept on the name alone");

  assert.equal(headlineOnly("مدبولي يتفقد مصنع «المستقبل للأدوية» بمدينة بدر | مصراوي", "مصراوي"), "مدبولي يتفقد مصنع «المستقبل للأدوية» بمدينة بدر");
  assert.equal(headlineOnly("قناة النيل للأخبار | رئيس الوزراء يتفقد مصنع «المستقبل – FPi» بمدينة بدر", "قناة النيل للأخبار"), "رئيس الوزراء يتفقد مصنع «المستقبل – FPi» بمدينة بدر");
  assert.equal(toNews(article("شركة أدوية تطلق منتجا جديدا", { domain: "somewhere.net" }), PRODUCTS), null, "nothing says this is Egypt");
  assert.equal(toNews(article("شركة أدوية تطلق منتجا جديدا", { desc: "في مصر", domain: "somewhere.net" }), PRODUCTS)?.topic, "competitor");
  assert.equal(toNews(article(KEPT[0]![0], { url: "javascript:alert(1)" }), PRODUCTS), null, "only a web address becomes a link");

  // GDELT: most minutes have no file, one file is broken for now, and the reading stops there to go on later.
  const asked: string[] = [];
  let broken = true;
  const file = gzipSync(`${JSON.stringify(article(KEPT[0]![0]))}\n{ not a line\n${JSON.stringify(article("World football", { lang: "en" }))}\n`);
  const fetchImpl = (async (input: unknown) => {
    const name = /(\d{14})\.gal/.exec(String(input))![1]!;
    asked.push(name);
    if (name === "20261222101700") return new Response(file);
    if (name === "20261222113000" && broken) return new Response("busy", { status: 503 });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const span = { fetchImpl, from: new Date("2026-12-22T10:00:00Z"), now: Date.parse("2026-12-22T13:00:00Z"), pause: async () => undefined, products: PRODUCTS, to: new Date("2026-12-22T12:30:00Z") };
  const first = await readNews(span);
  assert.deepEqual([first.files, first.news.map((item) => item.topic), first.readUntil.toISOString()], [1, ["price"], "2026-12-22T11:00:00.000Z"], "it says how far it read whole");
  assert.match(first.problem ?? "", /503/);
  assert.equal(asked.filter((name) => name === "20261222113000").length, 3, "a busy file is asked three times");
  assert.equal((await readNews({ ...span, now: Date.parse("2026-12-24T13:00:00Z") })).problem, null, "a file still broken two days later is passed over");
  broken = false;
  const rest = await readNews({ ...span, from: first.readUntil });
  assert.deepEqual([rest.problem, rest.readUntil.toISOString()], [null, "2026-12-22T12:30:00.000Z"]);
  assert.deepEqual(newsInFile(JSON.stringify(article("World football", { lang: "en" })), PRODUCTS), []);
}

function news(title: string, publishedAt: string, change: Partial<StoredNews> = {}): StoredNews {
  return { about: "", language: "ar", named: [], publishedAt, source: "youm7.com", title, topic: "price", url: `https://x.eg/${encodeURIComponent(title)}-${publishedAt}`, ...change };
}

function notice(change: Partial<StoredNotice> = {}): StoredNotice {
  const number = change.number ?? 1;
  return { batches: null, expiry: null, id: `2026-${number}`, issuedMonth: null, kind: "recall", letterReadAt: null, letterTries: 0, letterUrl: "https://edaegypt.gov.eg/media/a.pdf", maker: null, number, product: "Epikavit", publishedOn: "2026-11-17", reason: null, recallClass: "II", year: 2026, ...change };
}

export function runMarketWatchBoardTests() {
  const weekly = [news("أسعار الدواء اليوم", "2026-12-21T09:00:00Z", { about: "أعلنت هيئة الدواء اليوم قائمة جديدة بأسعار أدوية القلب والسكر، وتشمل القائمة ما يزيد على أربعين مستحضرًا يصرف في الصيدليات العامة وال..." })];
  assert.equal(weekStories(weekly, "2026-12-20", PRODUCTS)[0]?.summary, "أعلنت هيئة الدواء اليوم قائمة جديدة بأسعار أدوية القلب والسكر", "the paper's summary ends where a clause ends, never inside a word");

  const same = groupStories([
    news("هيئة الدواء: تخفيض أسعار أكثر من 40 مستحضرًا لعلاج الأمراض المزمنة", "2026-12-22T09:00:00Z"),
    news("هيئة الدواء: تخفيض أسعار أكثر من 40 مستحضرًا لعلاج الأمراض المزمنة منها القلب والسكر", "2026-12-22T11:00:00Z", { source: "soutalomma.com" }),
    news("خفض أسعار أدوية السكر", "2026-12-22T12:00:00Z"),
  ]);
  assert.deepEqual(same.map((story) => story.alsoIn.length), [1, 0], "one event is one row, with the other papers beside it");
  // Real headlines of 23 and 24 Dec 2026: one decision, told in other words.
  const forty = ["هيئة الدواء: تخفيض أسعار أكثر من 40 مستحضرًا لعلاج الأمراض المزمنة", "مصر تخفض أسعار أكثر من 40 مستحضرا دوائيا", "خفض أسعار أكثر من 40 دواءً.. وقرارات جديدة للحكومة"].map((title, at) => news(title, `2026-12-23T1${at}:00:00Z`));
  assert.deepEqual(groupStories([...forty, news("126 جنيها متوسط سعر العبوة في 2026", "2026-12-23T14:00:00Z"), news("أسعار 50 دواء ترتفع", "2026-12-23T15:00:00Z")]).map((story) => story.alsoIn.length), [2, 0, 0], "the same figure is the same event; another figure is another");

  // The week runs Sunday to Saturday by the Cairo day: 23:30 UTC on Saturday is already Sunday there.
  assert.equal(weekStart("2026-12-26"), "2026-12-20");
  assert.equal(weekStart("2026-12-27"), "2026-12-27");
  const items = [news("أسعار الدواء اليوم", "2026-12-19T23:30:00Z"), news("نقص الأدوية", "2026-12-19T12:00:00Z", { topic: "shortage" })];
  assert.deepEqual(weeksWithNews(items), ["2026-12-20", "2026-12-13"]);
  assert.deepEqual(weekStories(items, "2026-12-13", PRODUCTS).map((story) => story.topic), ["shortage"]);

  const rows = withMentions(
    [notice(), notice({ kind: "fake", number: 2, product: "Tavanic 500mg", publishedOn: "2026-12-10", recallClass: null }), notice({ number: 3, product: "Lacto Basic 1", publishedOn: "2026-12-09" }), notice({ id: "2025-9", number: 9, year: 2025 })],
    PRODUCTS,
    TODAY,
  );
  assert.deepEqual(rows.map((item) => item.fresh), [false, true, false, false], "fresh means fourteen days");
  const everything = { ownOnly: false, products: PRODUCTS, weeks: [], years: [2026, 2025] };
  const show = (params: Record<string, string>) => buildNoticeBoard(rows, readFilters(params, everything, TODAY));
  assert.deepEqual(show({}).rows.map((item) => item.number), [2, 3], "it opens on the notices that name a product of ours or a competitor, the latest first");
  for (const [params, count] of [[{ about: "all" }, 3], [{ about: "all", kind: "recall" }, 2], [{ about: "all", kind: "fake" }, 1], [{ about: "ours" }, 1], [{ about: "competitor" }, 1], [{ about: "all", q: "tavanic 500" }, 1], [{ q: "تافانك" }, 1], [{ about: "all", year: "2025" }, 1]] as [Record<string, string>, number][]) {
    assert.equal(show(params).total, count, JSON.stringify(params));
  }

  const filters = readFilters({ kind: "fake", page: "2", q: "a&b", view: "notices", week: "2020-01-01", year: "1999" }, { ...everything, weeks: ["2026-12-20"], years: [2026] }, TODAY);
  assert.equal(filterQuery(filters, {}), "view=notices&year=2026&kind=fake&q=a%26b", "a change of filter goes back to the first page; an unknown year or week is not kept");
  assert.equal(filterQuery(filters, { view: "market" }), "view=market&week=2026-12-20");
  assert.equal(readFilters({ view: "news" }, everything, TODAY).view, "market", "a link in an old bell still opens the news");

  // Somebody who answers for some products only is never offered what names no product of theirs.
  const ownOnly = { ...everything, ownOnly: true, products: [PRODUCTS[0]!] };
  assert.equal(readFilters({ view: "market" }, ownOnly, TODAY).view, "feed");
  assert.equal(readFilters({ about: "all" }, ownOnly, TODAY).about, "named");
  assert.deepEqual([readFilters({ product: "royafloxacin" }, ownOnly, TODAY).product, readFilters({ product: "lacto advanced" }, ownOnly, TODAY).product], ["royafloxacin", "all"], "a colleague's product in the address is not opened");
}

function database(change: Partial<Record<string, Row[]>> = {}): StandIn {
  const watch = (id: string, product_name: string, more: Row = {}): Row => ({ active: true, children_only: false, confirmed_at: null, confirmed_by_hr_id: null, disease_terms: [], id, ingredient_terms: [], last_checked_at: null, last_error: null, leave_out_terms: [], line: "CNS", product_codes: [], product_name, sort: 1, ...more });
  return {
    tables: {
      audit_logs: [],
      clinical_trial_watches: [watch("a", "Royafloxacin", { ingredient_terms: ["levofloxacin"], product_codes: ["RO001"] }), watch("b", "Conviban", { product_codes: ["CO001"] })],
      drug_authority_notices: [],
      market_news: [],
      market_price_changes: [],
      market_price_lookups: [],
      market_prices: [],
      market_reports: [],
      market_watch_names: [{ competitor_names: ["Tavanic"], own_names: ["رويافلوكساسين"], updated_at: "2026-12-24T00:00:00Z", watch_id: "a" }],
      market_watch_reads: [
        { last_error: null, last_read_at: null, read_until: null, source: "notices" },
        { last_error: null, last_read_at: null, read_until: "2026-12-24T06:00:00.000Z", source: "news" },
      ],
      source_of_sales_products: [
        { family: "Royafloxacin", line: "Anti Infective", product_code: "RO001" },
        { family: "Conviban", line: "CNS", product_code: "CO001" },
        { family: "Lacto Basic", line: "Head Office", product_code: "LA003" },
        { family: "IGNORE", line: "IGNORE", product_code: "IGNORE" },
      ],
      ...change,
    } as Record<string, Row[]>,
  };
}

/** The Authority and GDELT, from memory. A letter with no date in its name gives none, as the site sometimes does. */
function outside(pages: Record<number, string | number>, news404 = true): typeof fetch {
  return (async (input: unknown, init?: RequestInit) => {
    const url = decodeURI(String(input));
    if (url.includes("gdeltproject")) return new Response("", { status: news404 ? 404 : 500 });
    if (init?.method === "HEAD") {
      const day = /notice-(\d{4}-\d{2}-\d{2})/.exec(url)?.[1];
      return new Response(null, { headers: day ? { "last-modified": new Date(`${day}T10:00:00Z`).toUTCString() } : {} });
    }
    const answer = pages[Number(/\/(\d{4})\/$/.exec(url)?.[1])];
    return typeof answer === "number" ? new Response("", { status: answer }) : new Response(answer ?? "", { status: answer === undefined ? 404 : 200 });
  }) as typeof fetch;
}

export async function runMarketWatchRefreshTests() {
  const standIn = database();
  const stored = () => standIn.tables.drug_authority_notices!;
  const one = { file: "x1/notice-2026-01-05", number: 1, product: "Epikavit" };
  const last = page([{ ...one, file: "y1/notice-2025-02-01" }]);
  await withPostgrestStandIn(standIn, async (seen) => {
    const dry = await refreshNotices({ dryRun: true, fetchImpl: outside({ 2025: last, 2026: page([one]) }), now: new Date("2026-12-24T07:00:00Z") });
    assert.deepEqual([dry.added, seen.filter((entry) => entry.kind === "write").length], [2, 0], "a dry run stores nothing");

    await refreshNotices({ fetchImpl: outside({ 2025: last, 2026: page([one, { file: "x2/notice", number: 2, product: "Old" }]) }), now: new Date("2026-12-24T07:00:00Z") });
    assert.deepEqual(stored().map((item) => [item.id, item.published_on]).sort(), [["2025-1", "2025-02-01"], ["2026-1", "2026-01-05"], ["2026-2", null]], "an old notice with no date never passes for today's");

    // The next run: last year is held, so only this year's page is asked; a corrected name is taken over.
    const again = await refreshNotices({ fetchImpl: outside({ 2026: page([{ ...one, product: "Epikavit 10 mg" }, { file: "x2/notice", number: 2, product: "Old" }, { file: "x3/notice", number: 3, product: "Tavanic 500" }]) }), now: new Date("2026-12-24T14:00:00Z") });
    assert.deepEqual([again.added, again.changed, again.problem], [1, 1, null]);
    assert.equal(stored().find((item) => item.id === "2026-3")?.published_on, "2026-12-24", "with no date on the file, a notice that joins a year already held is today's");
    assert.equal(stored().find((item) => item.id === "2026-1")?.product, "Epikavit 10 mg");
    assert.equal(stored().find((item) => item.id === "2026-1")?.published_on, "2026-01-05", "a correction keeps the day");

    // A page that lost its table is a fault, never "no recalls"; and it does not cost the news.
    const down = await refreshMarketWatch({ fetchImpl: outside({ 2026: "<html>maintenance</html>" }), now: new Date("2026-12-24T14:00:00Z"), pause: async () => undefined });
    assert.deepEqual([down.notices, down.prices], [null, null]);
    assert.deepEqual(down.problems.map((problem) => problem.split(":")[0]), ["Drug Authority", "News", "Prices", "Abroad"], "each source says so for itself");
    assert.match(down.problems[0]!, /Drug Authority: .*shows no notice/);
    assert.match(down.problems[1]!, /News: GDELT published no file/, "seven hours with no file at all are not a quiet world");
    const reads = standIn.tables.market_watch_reads!;
    assert.equal(reads.find((item) => item.source === "news")?.read_until, "2026-12-24T06:00:00.000Z", "so those hours are read again");
    assert.match(String(reads.find((item) => item.source === "notices")?.last_error), /shows no notice/);
    assert.match(String(reads.find((item) => item.source === "prices")?.last_error), /price site answered 404/);
    assert.equal(stored().length, 4, "nothing stored is lost");

    // January: the new year's page may not exist yet.
    const january = await refreshNotices({ fetchImpl: outside({ 2026: page([one]) }), now: new Date("2027-01-02T07:00:00Z") });
    assert.equal(january.problem, null);
  });

  const names = database();
  await withPostgrestStandIn(names, async (seen) => {
    const access = { hrId: "MM-1", loginId: "mm", role: "Marketing Manager" } as AccessContext;
    await saveProductNames(access, { competitorNames: ["Topamax"], ownNames: [], watchId: "b" });
    assert.deepEqual(names.tables.market_watch_names!.find((item) => item.watch_id === "b")?.competitor_names, ["Topamax"]);
    assert.equal(writesTo(seen, "audit_logs").length, 1, "who changed the names is in the activity log");
    await assert.rejects(saveProductNames(access, { competitorNames: [], ownNames: [], watchId: "gone" }), MarketWatchError);

    // A Group Product Manager changes the names of their own products, and of nobody else's.
    names.tables.app_auth_users = [{ is_active: true, login_id: "gp", product_scope_override: ["RO001"], role: "Group Product Manager" }];
    const group = { hrId: "GP-1", loginId: "gp", role: "Group Product Manager" } as AccessContext;
    await saveProductNames(group, { competitorNames: ["Levanic"], ownNames: [], watchId: "a" });
    assert.deepEqual(names.tables.market_watch_names!.find((item) => item.watch_id === "a")?.competitor_names, ["Levanic"]);
    await assert.rejects(saveProductNames(group, { competitorNames: ["Levanic"], ownNames: [], watchId: "b" }), MarketWatchError);
    assert.deepEqual(names.tables.market_watch_names!.find((item) => item.watch_id === "b")?.competitor_names, ["Topamax"]);
  });
}

export async function runMarketWatchBellTests() {
  const login = (hr_id: string, role: string, scope: string[] | null = null) => ({ hr_id, is_active: true, is_test_persona: false, login_id: hr_id, product_scope_override: scope, role });
  const saved = (number: number, name: string, published_on: string): Row => ({ batches: null, expiry: null, id: `2026-${number}`, issued_month: null, kind: "recall", letter_read_at: null, letter_tries: 0, letter_url: "https://edaegypt.gov.eg/media/a.pdf", maker: null, number, product: name, published_on, reason: null, recall_class: "II", year: 2026 });
  const people = ["GP-1", "MM-1", "PM-1", "PM-2", "MR-1", "SA-1"];
  const item = (title: string, topic: string, published_at: string): Row => ({ about: "", body_read_at: null, body_tries: 0, language: "ar", named: [], published_at, source: "youm7.com", title, topic, url: `https://x.eg/${topic}/${published_at}` });
  const standIn = database({
    app_auth_users: [login("GP-1", "Group Product Manager", ["RO001"]), login("MM-1", "Marketing Manager"), login("PM-1", "Product Manager", ["RO001"]), login("PM-2", "Product Manager", ["CO001"]), login("MR-1", "Medical Rep"), login("SA-1", "Super Admin")],
    drug_authority_notices: [saved(1, "Tavanic 500", "2026-04-16"), saved(110, "Tavanic 750", "2026-12-28"), saved(111, "Lacto Basic 1", "2026-12-28"), saved(112, "Epikavit", "2026-12-28")],
    employees: people.map((hr_id) => ({ employment_status: "Active", full_name: hr_id, hr_id })),
    market_news: [item("خفض أسعار أدوية القلب", "price", "2026-12-22T10:00:00Z"), item("نقص أدوية السكر", "shortage", "2026-12-23T10:00:00Z"), item("أسعار جديدة للدواء", "price", "2026-12-28T10:00:00Z")],
    market_price_changes: [{ changed_on: "2026-12-23", item_id: 7, name: "تافانيك 500 مجم", new_price: "120.00", old_price: "100.00" }],
    notification_deliveries: [],
    notification_events: [],
    notification_preferences: [],
  });
  const reads = standIn.tables.market_watch_reads!.find((entry) => entry.source === "news")!;
  const stored = () => standIn.tables.notification_events!;
  const who = (eventType: string) => stored().filter((entry) => entry.event_type === eventType).map((entry) => entry.employee_hr_id).sort();
  const now = new Date("2026-12-28T07:00:00Z");
  await withPostgrestStandIn(standIn, async (seen) => {
    // Read only to Saturday noon: last week is not whole yet, so its digest waits.
    reads.read_until = "2026-12-26T10:00:00Z";
    const dry = await tellMarketWatch({ dryRun: true, now });
    assert.deepEqual([dry.notices.filter((entry) => entry.eventType === "weekly_news").length, seen.filter((entry) => entry.kind === "write").length], [0, 0]);

    reads.read_until = "2026-12-28T06:00:00Z";
    assert.equal((await tellMarketWatch({ now })).failed, 0);
    assert.deepEqual(who("competitor_product"), ["GP-1", "MM-1", "PM-1"], "a competitor's recall: the three marketing roles, each Product Manager for their own; April's never rings");
    assert.deepEqual(who("our_product"), ["MM-1", "SA-1"], "our own product also reaches the Super Admin; one nobody answers for reaches no Product Manager");
    assert.deepEqual(who("weekly_news"), ["GP-1", "MM-1", "PM-1"], "PM-2's products had nothing last week, so PM-2 is not rung");
    const words = (hrId: string) => String((digest(hrId).metadata as Row).message);
    const digest = (hrId: string) => stored().find((entry) => entry.event_type === "weekly_news" && entry.employee_hr_id === hrId)!;
    assert.equal(digest("PM-1").subject, "Market Watch last week: Royafloxacin", "the title says which product it is about");
    assert.match(words("PM-1"), /Royafloxacin\. تافانيك 500 مجم: price up from 100 to 120 EGP \(20% higher\)$/);
    assert.match(words("MM-1"), /2 stories on the whole market$/, "this week's story waits for next Sunday");
    assert.doesNotMatch(words("GP-1"), /whole market/, "somebody who answers for some products is told of those only");
    assert.deepEqual([...new Set(standIn.tables.notification_deliveries!.map((entry) => entry.channel))], ["in_app"], "the bell and nothing else");
    assert.equal(seen.filter((entry) => entry.kind === "outbound").length, 0, "nothing leaves: no email, no Telegram, no push");

    const before = stored().length;
    assert.deepEqual([(await tellMarketWatch({ now: new Date("2026-12-29T07:00:00Z") })).notices.length, stored().length], [0, before], "nobody hears the same thing twice");
  });
  for (const eventType of ["our_product", "competitor_product", "weekly_news"]) assert.deepEqual(resolveNotificationPolicy({ eventType, module: "market_watch" }).channels, ["in_app"]);
}

export function runMarketWatchWiringTests() {
  const seats: [PhoenixRole, boolean, boolean][] = [["Product Manager", true, false], ["Group Product Manager", true, true], ["Marketing Manager", true, true], ["Medical Rep", false, false]];
  for (const [role, opens, edits] of seats) {
    const held: readonly string[] = permissionMatrix[role].marketing_functions ?? [];
    assert.deepEqual([held.includes("read"), held.includes("approve")], [opens, edits], `${role}: opens the page, changes the names`);
  }
  const source = (path: string) => stripComments(readFileSync(path, "utf8"));
  assert.match(source("app/api/market-watch/names/route.ts"), /assertPermission\(access, "marketing_functions", "approve"\)/);
  for (const path of ["app/(admin)/admin/market-watch/page.tsx", "app/employee-portals/market-watch/page.tsx"]) {
    assert.match(source(path), /if \(!\(await canAccess\(access, "marketing_functions", "read"\)\)\) \{\s*redirect\(/, `${path} keeps its own gate`);
  }
  const slug = "phoenix-market-watch";
  assert.equal(findJobSchedule(slug)?.schedule, "10 8,16 * * *");
  const job = (JOBS as Record<string, { path: string; schedule: Record<string, number[]> }>)["market-watch"];
  assert.deepEqual([job?.path, job?.schedule.hours, job?.schedule.minutes, job?.schedule.wdays], ["/api/cron/market-watch", [8, 16], [10], [-1]]);
  assert.equal(findAccessRegistryEntry("/api/cron/market-watch", "GET")?.authMode, "cron-secret");
  for (const id of ["gdelt-news", "egyptian-drug-authority-notices"]) assert.deepEqual(INTEGRATIONS.find((entry) => entry.id === id)?.health, { kind: "heartbeat", slugs: [slug] });
}
