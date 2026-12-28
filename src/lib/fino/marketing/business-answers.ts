/**
 * What Fino tells the marketing seats about their requests, the money spent, the market and the target ahead. Pure,
 * like ../answers.ts: every figure arrives worked out by the page it is from, and is only put in words here.
 *
 * Names first, always (owner, 28 Dec 2026: "not only % but reply with names"). Boxes of two products are never added,
 * and a request the page calls "awaiting" is never said to have failed: its months are not over.
 */
import { AREA, buildAnswer, DASH, from, LINE, openPage, t, type Cell } from "../answers.ts";
import type { FinoAnswer, FinoText } from "../types.ts";
import { countAr, countEn, dayText, daysBetween, figure, moneyText, monthText, percentText, wholeText } from "../words.ts";
import { pressMore } from "./press.ts";

const CUSTOMER = t("Customer", "العميل");
const PRODUCT = t("Product", "المنتج");
const PRODUCTS = t("Products", "المنتجات");
const REQUESTS = t("Requests", "الطلبات");
const COST = t("Cost, EGP", "التكلفة، جنيه");
const SPENT = t("Spent, EGP", "اتصرف، جنيه");
const BACK = t("Sales back, EGP", "رجع مبيعات، جنيه");
const ASKED_BY = t("Asked by", "طلبه");
const REP = t("Rep", "المندوب");
const NOW = t("Now", "دلوقتي");
const SINCE = t("Since", "من يوم");
const TARGET = t("Target, EGP", "التارجت، جنيه");
const SOLD = t("Sold so far, EGP", "اتباع لحد دلوقتي، جنيه");
const RESULT = t("Result", "النتيجة");
const NOTHING = t("", "");

const same = (value: string): FinoText => t(value, value);
const orDash = (value: string | null | undefined): FinoText => (value?.trim() ? same(value.trim()) : DASH);
/** Names one after the other: a comma of each language. */
export const listText = (names: ReadonlyArray<FinoText | string>): FinoText => {
  const texts = names.map((name) => (typeof name === "string" ? same(name) : name)).filter((name) => name.en.trim());
  return texts.length ? t(texts.map((name) => name.en).join(", "), texts.map((name) => name.ar).join("، ")) : DASH;
};
const requestsAr = (count: number) => countAr(count, "طلب واحد", "طلبين", "طلبات", "طلب");
const customersAr = (count: number) => countAr(count, "عميل واحد", "عميلين", "عملاء", "عميل");
const repsAr = (count: number) => countAr(count, "مندوب واحد", "مندوبين", "مندوبين", "مندوب");
const productsAr = (count: number) => countAr(count, "منتج واحد", "منتجين", "منتجات", "منتج");
const activitiesAr = (count: number) => countAr(count, "نشاط واحد", "نشاطين", "أنشطة", "نشاط");
const itemsAr = (count: number) => countAr(count, "مهمة واحدة", "مهمتين", "مهام", "مهمة");
const pressFor = (en: string, ar: string): FinoText => t(` Press a name for ${en}.`, ` {اضغط|اضغطي} على الاسم، وأنا أقول لك ${ar}.`);
const sum = <Row>(rows: readonly Row[], of: (row: Row) => number) => rows.reduce((total, row) => total + of(row), 0);
/** The oldest first, and a row with no day after them. */
const byDay = <Row extends { since: string | null }>(rows: readonly Row[]) => [...rows].sort((a, b) => (a.since ?? "9").localeCompare(b.since ?? "9"));
const newest = <Row extends { since: string | null }>(rows: readonly Row[]) => [...rows].sort((a, b) => (b.since ?? "").localeCompare(a.since ?? ""));
const smile = (en: string, ar: string) => ({ ar: [ar, ""] as [string, string], en: [en, ""] as [string, string], feel: "smile" as const });
const cheer = (en: string, ar: string) => ({ ...smile(en, ar), feel: "cheer" as const });

// ── one marketing request, and where it stands ──────────────────────────────────────────────────

const STATUS: Record<string, FinoText> = {
  active: t("Running", "شغال"),
  approved: t("Approved", "اتوافق عليه"),
  archived: t("Archived", "في الأرشيف"),
  cancelled: t("Cancelled", "اتلغى"),
  closed: t("Closed", "اتقفل"),
  draft: t("Draft, not sent", "مسودة، لسه متبعتتش"),
  finance_hold: t("On hold at Finance", "موقوف عند المالية"),
  pending_approval: t("In approval", "بيتوافق عليه"),
  pending_validation: t("Waiting for validation", "مستني الفاليديشن"),
  rejected: t("Rejected", "اترفض"),
  returned: t("Returned", "رجع لصاحبه"),
  roi_tracking: t("Its sales are being counted", "مبيعاته بتتحسب"),
};
export const statusText = (status: string): FinoText => STATUS[status] ?? t("No status", "من غير حالة");

const STEP_AR: Array<[RegExp, string]> = [
  [/finance/i, "المالية"],
  [/\bceo\b/i, "الرئيس التنفيذي"],
  [/marketing/i, "مدير التسويق"],
  [/national/i, "مدير المبيعات القومي"],
  [/regional/i, "مدير المبيعات الإقليمي"],
  [/district/i, "مدير المنطقة"],
  [/group product/i, "مدير مجموعة المنتجات"],
  [/product manager/i, "مدير المنتج"],
  [/sfe/i, "مدير SFE"],
];
export const stepText = (name: string | null | undefined): FinoText => {
  const en = name?.trim();
  return en ? t(en.replace(/ (approval|execution)$/i, ""), STEP_AR.find(([pattern]) => pattern.test(en))?.[1] ?? en) : DASH;
};
/** "Finance, Sherif Adel": the step, and whose desk it is on. */
export const deskText = (step: FinoText, who: FinoText | null): FinoText => (who && who.en !== "—" ? t(`${step.en}, ${who.en}`, `${step.ar}، ${who.ar}`) : step);

const RESULT_OF: Record<string, FinoText> = {
  awaiting_data: t("Its months are not over", "شهوره لسه مخلصتش"),
  behind: t("Below its goal", "أقل من المطلوب"),
  no_data: t("No sales found", "مفيش مبيعات اتلاقت"),
  on_track: t("Reached its goal", "وصل للمطلوب"),
};
export const resultText = (result: string): FinoText => RESULT_OF[result] ?? DASH;

export type FinoStep = { day: string | null; note: string | null; status: string; step: FinoText; who: FinoText };
const ANSWERED: Record<string, FinoText> = {
  approved: t("Approved", "وافق"),
  current: t("Waiting now", "عنده دلوقتي"),
  executed: t("Done", "خلص"),
  rejected: t("Rejected", "رفض"),
  returned: t("Returned it", "رجّعه"),
  skipped: t("Not needed", "مش مطلوب"),
};

/** One request: what it is for, and every step of it with the day it was answered. */
export function requestStepsAnswer(input: { cost: number; customer: string; href: string; next: string[]; page: string; products: string[]; sent: string | null; status: string; steps: FinoStep[]; today: string }): FinoAnswer {
  const at = input.steps.find((step) => step.status === "current") ?? null;
  const why = input.steps.filter((step) => step.note && (step.status === "returned" || step.status === "rejected")).at(-1) ?? null;
  const state = statusText(input.status);
  const products = listText(input.products);
  return buildAnswer({
    actions: [openPage(input.page, input.href)],
    cols: input.steps.length ? [t("Step", "الخطوة"), t("Who", "مين"), t("Answer", "الرد"), t("On", "يوم")] : [],
    head: at
      ? t(`${input.customer}: the request is with ${deskText(at.step, at.who).en}.`, `${input.customer}: الطلب عند ${deskText(at.step, at.who).ar}.`)
      : t(`${input.customer}: ${state.en.charAt(0).toLowerCase()}${state.en.slice(1)}.`, `${input.customer}: ${state.ar}.`),
    line: t(
      `It costs ${moneyText(input.cost).en}${input.products.length ? `, for ${products.en}` : ""}.${input.sent ? ` It was sent on ${dayText(input.sent, input.today).en}.` : ""}${why ? ` ${why.who.en} wrote: ${why.note}` : ""}`,
      `تكلفته ${moneyText(input.cost).ar}${input.products.length ? `، على ${products.ar}` : ""}.${input.sent ? ` اتبعت يوم ${dayText(input.sent, input.today).ar}.` : ""}${why ? ` ملحوظة ${why.who.ar}: ${why.note}` : ""}`,
    ),
    next: input.next,
    rows: input.steps.map((step) => [step.step, step.who, ANSWERED[step.status] ?? t("Its turn has not come", "لسه دوره مجاش"), step.day ? dayText(step.day, input.today) : DASH]),
    source: from(input.page),
  });
}

export type FinoOwnRequest = { cost: number; customer: string; id: string; invoiceLate: number; products: string[]; since: string | null; status: string; where: FinoText };

/** Every request the person sent, whatever became of it. */
export function ownRequestsAnswer(input: { href: string; requests: FinoOwnRequest[]; today: string }): FinoAnswer {
  const rank = (row: FinoOwnRequest) => ["returned", "pending_validation", "pending_approval", "finance_hold", "draft", "approved", "active", "roi_tracking"].indexOf(row.status);
  const rows = newest(input.requests).sort((a, b) => ((rank(a) + 99) % 99) - ((rank(b) + 99) % 99));
  const count = rows.length;
  const of = (...statuses: string[]) => rows.filter((row) => statuses.includes(row.status)).length;
  const parts = ([
    [of("returned"), t("came back to you", "رجع لك")],
    [of("pending_validation", "pending_approval", "finance_hold"), t("still in approval", "لسه بيتوافق عليه")],
    [of("draft"), t("not sent yet", "لسه متبعتش")],
    [of("approved", "active", "roi_tracking", "closed", "archived"), t("approved", "اتوافق عليه")],
    [of("rejected"), t("rejected", "اترفض")],
  ] as Array<[number, FinoText]>).filter(([many]) => many > 0);
  const late = rows.filter((row) => row.invoiceLate > 0);
  return buildAnswer({
    actions: [openPage("Marketing Requests", input.href)],
    after: count ? smile("Press a customer, {n}. I will show every step.", "{اضغط|اضغطي} على أي عميل يا {n}، وأوريك كل خطوة.") : undefined,
    cols: count ? [CUSTOMER, PRODUCTS, COST, t("Where it stands", "واقف فين"), SINCE] : [],
    head: count
      ? t(`You sent ${countEn(count, "marketing request")}, for ${moneyText(sum(rows, (row) => row.cost)).en}.`, `{بعت|بعتي} ${requestsAr(count)} للتسويق، بـ ${moneyText(sum(rows, (row) => row.cost)).ar}.`)
      : t("You have not sent a marketing request yet.", "لسه مفيش طلب تسويق باسمك."),
    line: count
      ? t(
          `${parts.map(([many, words]) => `${figure(many)} ${words.en}`).join(", ")}.${late.length ? ` The invoice is late on ${late.map((row) => row.customer).join(", ")}.` : ""}`,
          `${parts.map(([many, words]) => `${words.ar}: ${figure(many)}`).join("، ")}.${late.length ? ` الفاتورة متأخرة في ${late.map((row) => row.customer).join("، ")}.` : ""}`,
        )
      : t("One you start shows here, with every step it passes.", "أول ما {تبدأ|تبدئي} طلب هيظهر هنا، بكل خطوة بيعديها."),
    next: ["mreq", "roi", "bcome"],
    num: [2],
    rows: rows.map((row) => [
      pressMore(same(row.customer), "bmine", row.status === "draft" ? null : `r:${row.id}`),
      listText(row.products),
      wholeText(row.cost),
      row.invoiceLate ? t(`${row.where.en}, invoice ${countEn(row.invoiceLate, "day")} late`, `${row.where.ar}، والفاتورة متأخرة ${countAr(row.invoiceLate, "يوم", "يومين", "أيام", "يوم")}`) : row.where,
      row.since ? dayText(row.since, input.today) : DASH,
    ]),
    source: from("Marketing Requests"),
  });
}

/** Requests that will reach this person, and whose desk each is on now. */
export function comingRequestsAnswer(input: { href: string; requests: Array<{ by: FinoText; cost: number; customer: string; id: string; since: string | null; where: FinoText }>; today: string }): FinoAnswer {
  const rows = byDay(input.requests);
  const count = rows.length;
  return buildAnswer({
    actions: [openPage("Marketing Inbox", input.href)],
    cols: count ? [CUSTOMER, ASKED_BY, COST, t("With now", "عند مين دلوقتي"), t("Sent on", "اتبعت يوم")] : [],
    head: count
      ? t(`${countEn(count, "request is", "requests are")} on the way to you, for ${moneyText(sum(rows, (row) => row.cost)).en}.`, `${requestsAr(count)} في السكة لك، بـ ${moneyText(sum(rows, (row) => row.cost)).ar}.`)
      : t("Nothing is on its way to you.", "مفيش طلب في السكة لك."),
    line: count
      ? t(`Your turn comes after the people named here.${pressFor("every step", "كل الخطوات").en}`, `دورك بعد الأسماء اللي هنا.${pressFor("every step", "كل الخطوات").ar}`)
      : t("No open request has a later step of yours in it.", "مفيش طلب مفتوح لسه فيه خطوة عليك."),
    next: ["wait", "bdone", "bopen"],
    num: [2],
    rows: rows.map((row) => [pressMore(same(row.customer), "bcome", `r:${row.id}`), row.by, wholeText(row.cost), row.where, row.since ? dayText(row.since, input.today) : DASH]),
    source: from("Marketing Inbox"),
  });
}

const MY_ANSWER: Record<string, FinoText> = { approved: t("Approved", "موافقة"), rejected: t("Rejected", "رفض"), returned: t("Returned", "رجوع لصاحبه") };
/** What the person already answered, and where each one is today. */
export function decidedRequestsAnswer(input: { cut: boolean; href: string; requests: Array<{ by: FinoText; cost: number; customer: string; id: string; mine: string; now: string; since: string | null; waiting: FinoText | null }>; today: string }): FinoAnswer {
  const rows = newest(input.requests);
  const count = rows.length;
  const NOW_AT: Record<string, FinoText> = { approved: t("Approved", "اتوافق عليه"), awaiting_next_stage: t("Still in approval", "لسه بيتوافق عليه"), cancelled: t("Cancelled", "اتلغى"), rejected: t("Rejected", "اترفض"), returned: t("Returned", "رجع لصاحبه") };
  const many = (now: string) => rows.filter((row) => row.now === now).length;
  const parts = Object.keys(NOW_AT).filter(many).map((now) => [many(now), NOW_AT[now]] as const);
  const said = (row: { mine: string; since: string | null }): FinoText => {
    const answer = MY_ANSWER[row.mine] ?? t("Answered", "اترد");
    const day = row.since ? dayText(row.since, input.today) : null;
    return day ? t(`${answer.en}, ${day.en}`, `${answer.ar}، ${day.ar}`) : answer;
  };
  return buildAnswer({
    actions: [openPage("Marketing Inbox", input.href)],
    cols: count ? [CUSTOMER, ASKED_BY, COST, t("Your answer", "ردك"), NOW] : [],
    head: count ? t(`You answered ${countEn(count, "marketing request")}.`, `{رديت|رديتي} على ${requestsAr(count)}.`) : t("You have not answered a marketing request yet.", "لسه {مرديتش|مرديتيش} على أي طلب تسويق."),
    line: count
      ? t(
          `Now: ${parts.map(([how, words]) => `${figure(how)} ${words.en.toLowerCase()}`).join(", ")}.${input.cut ? " These are the latest ones only." : ""}${pressFor("its steps", "خطواته").en}`,
          `${parts.map(([how, words]) => `${words.ar}: ${figure(how)}`).join("، ")}.${input.cut ? " دول الأحدث بس." : ""}${pressFor("its steps", "خطواته").ar}`,
        )
      : t("One you answer stays here, so you can follow it.", "أي طلب {ترد|تردي} عليه بيفضل هنا عشان {تتابعه|تتابعيه}."),
    next: ["wait", "bcome", "roi"],
    num: [2],
    rows: rows.map((row) => [pressMore(same(row.customer), "bdone", `r:${row.id}`), row.by, wholeText(row.cost), said(row), row.now === "awaiting_next_stage" && row.waiting ? t(`With ${row.waiting.en}`, `عند ${row.waiting.ar}`) : NOW_AT[row.now] ?? DASH]),
    source: from("Marketing Inbox"),
  });
}

export type FinoWatchedRequest = { by: FinoText; cost: number; customer: string; id: string; now: string; products: string[]; since: string | null; waiting: FinoText | null };
const WATCHED: Record<string, FinoText> = { approved: t("Approved", "اتوافق عليه"), cancelled: t("Closed or cancelled", "اتقفل أو اتلغى"), rejected: t("Rejected", "اترفض"), returned: t("Returned", "رجع لصاحبه") };

/** Requests other people sent on the products this person follows. */
export function watchedRequestsAnswer(input: { href: string; names: string[]; requests: FinoWatchedRequest[]; summary: { approved: number; cancelled: number; moving: number; rejected: number; returned: number }; today: string }): FinoAnswer {
  const rows = newest(input.requests).sort((a, b) => Number(b.now === "in_flight") - Number(a.now === "in_flight"));
  const count = rows.length;
  const names = listText(input.names);
  const { approved, cancelled, moving, rejected, returned } = input.summary;
  return buildAnswer({
    actions: [openPage("Watched Products", input.href)],
    cols: count ? [CUSTOMER, PRODUCTS, COST, ASKED_BY, NOW] : [],
    head: count
      ? t(`${countEn(count, "request asks", "requests ask")} for ${names.en}, for ${moneyText(sum(rows, (row) => row.cost)).en}.`, `${requestsAr(count)} على ${names.ar}، بـ ${moneyText(sum(rows, (row) => row.cost)).ar}.`)
      : t(`Nobody has asked for ${names.en} yet.`, `لسه محدش طلب على ${names.ar}.`),
    line: count
      ? t(`${figure(moving)} still in approval, ${figure(approved)} approved, ${figure(returned)} returned, ${figure(rejected)} rejected and ${figure(cancelled)} cancelled.`, `لسه بيتوافق عليه: ${figure(moving)}، اتوافق عليه: ${figure(approved)}، رجع لصاحبه: ${figure(returned)}، اترفض: ${figure(rejected)}، اتلغى: ${figure(cancelled)}.`)
      : t("A new request on them shows here the day it is sent.", "أي طلب جديد عليهم هيظهر هنا يوم ما يتبعت."),
    next: ["bopen", "bprod", "bmine"],
    num: [2],
    rows: rows.map((row) => [pressMore(same(row.customer), "bwatch", `r:${row.id}`), listText(row.products), wholeText(row.cost), row.by, row.now === "in_flight" ? (row.waiting ? t(`With ${row.waiting.en}`, `عند ${row.waiting.ar}`) : statusText("pending_approval")) : WATCHED[row.now] ?? DASH]),
    source: from("Watched Products"),
  });
}

/** The CEO's approvals of the month with their money, and the earlier ones Finance still owes. */
export function ceoApprovalsAnswer(input: { from: string; href: string; requests: Array<{ approved: string; by: FinoText; cost: number; customer: string; earlier: boolean; id: string; money: string }>; today: string }): FinoAnswer {
  const MONEY: Record<string, FinoText> = { closed_out: t("Closed", "اتقفل"), executed: t("Paid", "اتصرف"), held: t("On hold at Finance", "موقوف عند المالية"), waiting_finance: t("Waiting for Finance", "مستني المالية"), waiting_other: t("Waiting for another step", "مستني خطوة تانية") };
  const owed = (row: { money: string }) => row.money === "held" || row.money === "waiting_finance";
  const rows = [...input.requests].sort((a, b) => Number(owed(b)) - Number(owed(a)) || a.approved.localeCompare(b.approved));
  const month = rows.filter((row) => !row.earlier);
  const unpaid = rows.filter(owed);
  const earlier = rows.length - month.length;
  const since = dayText(input.from, input.today);
  return buildAnswer({
    actions: [openPage("CEO Approvals", input.href)],
    cols: rows.length ? [CUSTOMER, ASKED_BY, COST, t("Approved on", "اتوافق عليه يوم"), t("The money", "الفلوس")] : [],
    head: month.length
      ? t(`The CEO approved ${countEn(month.length, "request")} since ${since.en}, for ${moneyText(sum(month, (row) => row.cost)).en}.`, `الرئيس التنفيذي وافق على ${requestsAr(month.length)} من ${since.ar}، بـ ${moneyText(sum(month, (row) => row.cost)).ar}.`)
      : t(`The CEO has approved no request since ${since.en}.`, `الرئيس التنفيذي موافقش على طلبات من ${since.ar}.`),
    line: rows.length
      ? t(
          `Finance has still to pay ${countEn(unpaid.length, "request")}, for ${moneyText(sum(unpaid, (row) => row.cost)).en}${earlier ? `, and ${figure(earlier)} of them ${earlier === 1 ? "is" : "are"} from before this month` : ""}. They are first here.`,
          `المالية لسه عليها ${requestsAr(unpaid.length)}، بـ ${moneyText(sum(unpaid, (row) => row.cost)).ar}${earlier ? `، منهم ${figure(earlier)} من قبل الشهر ده` : ""}. دول مكتوبين الأول.`,
        )
      : t("And no earlier one is waiting for Finance.", "ومفيش حاجة قديمة مستنية المالية."),
    next: ["allreq", "bdone", "bprod"],
    num: [2],
    rows: rows.map((row) => [pressMore(same(row.customer), "bceo", `r:${row.id}`), row.by, wholeText(row.cost), dayText(row.approved, input.today), MONEY[row.money] ?? DASH]),
    source: from("CEO Approvals"),
  });
}

// ── customers ready for a request ───────────────────────────────────────────────────────────────

const GAP: Record<string, FinoText> = {
  "No Ibn Sina or POS code": t("No Ibn Sina or POS code", "مفيش كود ابن سينا أو POS"),
  "No location and code not recognised": t("No location, and its code is not known", "مفيش موقع، والكود مش معروف"),
  "No location and no Ibn Sina or POS code": t("No location, and no Ibn Sina or POS code", "مفيش موقع ولا كود ابن سينا أو POS"),
  "Pharmacy code not recognised": t("Its code is not known", "الكود مش معروف"),
  "Pharmacy has no location": t("No location", "مفيش موقع"),
};
export const gapText = (label: string | null): FinoText | null => (label ? GAP[label] ?? same(label) : null);
export const CUSTOMER_PHOTO = t("The customer's own photo and location", "صورة العميل وموقعه");
export const ONLY_SAVE = t("Already validated in Phoenix CRM: only a save is left", "متفالديت في Phoenix CRM، ناقصه حفظ بس");
export const LINK_WAITS = t("The link to its pharmacy is not approved", "الربط بالصيدلية لسه متوافقش عليه");

export type FinoValidationCustomer = { by: FinoText; id: string; missing: FinoText[]; name: string; pharmacies: Array<{ missing: FinoText | null; name: string; store: string }> };

export function validationAnswer(input: { customers: FinoValidationCustomer[]; href: string }): FinoAnswer {
  const total = input.customers.length;
  const short = input.customers.filter((customer) => customer.missing.length).sort((a, b) => a.missing.length - b.missing.length || a.name.localeCompare(b.name));
  const shown = short.length ? short : [...input.customers].sort((a, b) => a.name.localeCompare(b.name));
  return buildAnswer({
    actions: [openPage("Customer Validation", input.href)],
    cols: total ? [CUSTOMER, t("Pharmacies", "الصيدليات"), short.length ? t("Still missing", "لسه ناقصه") : NOW, t("Added by", "ضافه")] : [],
    head: !total
      ? t("There is no customer of yours in Customer Validation.", "مفيش عملاء باسمك في Customer Validation.")
      : short.length
        ? t(`${countEn(short.length, "customer is", "customers are")} not ready for a request yet.`, `${customersAr(short.length)} لسه مش ${short.length === 1 ? "جاهز" : "جاهزين"} لطلب.`)
        : t(total === 1 ? "Your one customer can be used in a request." : `All ${countEn(total, "customer")} can be used in a request.`, `كل العملاء جاهزين لطلب: ${customersAr(total)}.`),
    line: !total
      ? t("A request can only name a customer who was validated there first.", "الطلب بيتعمل لعميل اتعمله فاليديشن هناك الأول.")
      : t(
          `Ready: ${figure(total - short.length)} of ${figure(total)}.${pressFor("the customer's pharmacies", "صيدلياته").en}`,
          `الجاهز: ${figure(total - short.length)} من ${figure(total)}.${pressFor("the customer's pharmacies", "صيدلياته").ar}`,
        ),
    next: ["bmine", "bopen", "wait"],
    num: [1],
    rows: shown.map((customer) => [pressMore(same(customer.name), "bval", customer.id), figure(customer.pharmacies.length), customer.missing.length ? listText(customer.missing) : t("Ready", "جاهز"), customer.by]),
    source: from("Customer Validation"),
  });
}

export function validationCustomerAnswer(input: { customer: FinoValidationCustomer; href: string }): FinoAnswer {
  const { missing, name, pharmacies } = input.customer;
  return buildAnswer({
    actions: [openPage("Customer Validation", input.href)],
    cols: [t("Pharmacy", "الصيدلية"), t("Distributor", "الموزع"), t("Still missing", "لسه ناقصها")],
    head: missing.length ? t(`${name}: not ready for a request yet.`, `${name}: لسه مش جاهز لطلب.`) : t(`${name} is ready for a request.`, `${name} جاهز لطلب.`),
    line: missing.length ? t(`Still missing: ${listText(missing).en}.`, `لسه ناقص: ${listText(missing).ar}.`) : t("The customer and every pharmacy linked to the customer stand.", "العميل وكل صيدلية مربوطة بيه تمام."),
    next: ["bval", "bmine"],
    rows: pharmacies.map((pharmacy) => [same(pharmacy.name), same(pharmacy.store), pharmacy.missing ?? t("Nothing", "ولا حاجة")]),
    source: from("Customer Validation"),
  });
}

// ── the money, and what it brought back ─────────────────────────────────────────────────────────

export function productReturnAnswer(input: { cost: number; goal: number; href: string; products: Array<{ code: string; cost: number; goal: number; name: string; requests: number; sales: number }>; requests: number; sales: number; waiting: number }): FinoAnswer {
  const rows = [...input.products].sort((a, b) => b.cost - a.cost);
  const top = rows[0];
  const waiting = input.waiting ? t(` ${countEn(input.waiting, "request is", "requests are")} still inside the months counted, so more sales can come.`, ` ${requestsAr(input.waiting)} لسه جوه شهور الحساب، يعني ممكن ييجي مبيعات كمان.`) : NOTHING;
  return buildAnswer({
    actions: [openPage("ROI Dashboard", input.href)],
    after: top ? smile("Press a product, {n}. I will name its customers.", "{اضغط|اضغطي} على المنتج يا {n}، وأقول لك عملاءه بالاسم.") : undefined,
    cols: top ? [PRODUCT, REQUESTS, SPENT, BACK, t("Goal, EGP", "المطلوب، جنيه")] : [],
    head: top
      ? t(`${moneyText(input.cost).en} went on ${countEn(input.requests, "request")}, and ${moneyText(input.sales).en} of sales came back.`, `اتصرف ${moneyText(input.cost).ar} على ${requestsAr(input.requests)}، ورجع مبيعات بـ ${moneyText(input.sales).ar}.`)
      : t("No approved marketing money is on your products yet.", "لسه مفيش فلوس تسويق متوافق عليها لمنتجاتك."),
    line: top
      ? t(`The most went to ${top.name}: ${moneyText(Math.round(top.cost)).en}. The goal for all of it is ${moneyText(input.goal).en} of sales.${waiting.en}`, `أكتر واحد ${top.name}: ${moneyText(Math.round(top.cost)).ar}. والمطلوب منهم كلهم مبيعات بـ ${moneyText(input.goal).ar}.${waiting.ar}`)
      : t("It counts here once a request is approved and paid.", "بتتحسب هنا بعد ما الطلب يتوافق عليه ويتصرف."),
    next: ["bloss", "bcust", "bwho"],
    num: [1, 2, 3, 4],
    rows: rows.map((row) => [pressMore(same(row.name), "bprod", `p:${row.code}`), figure(row.requests), wholeText(row.cost), wholeText(row.sales), wholeText(row.goal)]),
    source: from("ROI Dashboard"),
  });
}

export type FinoMoneyRow = { cost: number; customer: string; goal: number; id: string; line: string; months: number; paid: string | null; result: string; sales: number };

/** The requests behind one product; the cost of each is the whole request's. */
export function productRequestsAnswer(input: { cost: number; cut: boolean; href: string; product: string; requests: FinoMoneyRow[]; sales: number; today: string }): FinoAnswer {
  const rows = [...input.requests].sort((a, b) => b.cost - a.cost);
  return buildAnswer({
    actions: [openPage("ROI Dashboard", input.href)],
    cols: rows.length ? [CUSTOMER, COST, BACK, t("Pay date", "يوم الصرف"), RESULT] : [],
    head: t(`${input.product}: ${countEn(rows.length, "request")}, ${moneyText(Math.round(input.cost)).en} spent on it.`, `${input.product}: ${requestsAr(rows.length)}، واتصرف عليه ${moneyText(Math.round(input.cost)).ar}.`),
    line: t(
      `It brought back ${moneyText(input.sales).en}.${input.cut ? " Only the first hundred are listed." : ""} The cost beside a customer is the whole request's, with its other products.`,
      `رجّع مبيعات بـ ${moneyText(input.sales).ar}.${input.cut ? " دول أول مية بس." : ""} التكلفة اللي جنب العميل بتاعة الطلب كله، بباقي منتجاته.`,
    ),
    next: ["bprod", "bloss", "bcust"],
    num: [1, 2],
    rows: rows.map((row) => [pressMore(same(row.customer), "bloss", `r:${row.id}`), wholeText(row.cost), wholeText(row.sales), row.paid ? dayText(row.paid, input.today) : DASH, resultText(row.result)]),
    source: from("ROI Dashboard"),
  });
}

/** The page's two bad results, told apart: less than the money itself, and less than the goal. */
const lossText = (row: FinoMoneyRow): FinoText => (row.result === "no_data" ? resultText("no_data") : row.sales < row.cost ? t("Sold less than it cost", "باع أقل من تكلفته") : t("Covered its cost, not its goal", "غطى تكلفته، مش المطلوب"));

export function lossAnswer(input: { cut: boolean; href: string; requests: FinoMoneyRow[]; today: string; total: number }): FinoAnswer {
  const rows = [...input.requests].sort((a, b) => a.sales - a.cost - (b.sales - b.cost));
  const count = rows.length;
  const lost = rows.filter((row) => row.result !== "no_data" && row.sales < row.cost).length;
  const none = rows.filter((row) => row.result === "no_data").length;
  const covered = count - lost - none;
  return buildAnswer({
    actions: [openPage("ROI Dashboard", input.href)],
    after: count || !input.total ? undefined : cheer("Nothing came back short, {n}!", "مفيش حاجة رجعت ناقصة يا {n}!"),
    cols: count ? [CUSTOMER, LINE, SPENT, BACK, RESULT] : [],
    head: count
      ? t(`${countEn(count, "request")} brought back less than the goal, for ${moneyText(sum(rows, (row) => row.cost)).en} spent.`, `${requestsAr(count)} جابوا أقل من المطلوب، واتصرف عليهم ${moneyText(sum(rows, (row) => row.cost)).ar}.`)
      : input.total
        ? t("No request whose months are over is below its goal.", "مفيش طلب شهوره خلصت وجاب أقل من المطلوب.")
        : t("No approved marketing money is on your lines yet.", "لسه مفيش فلوس تسويق متوافق عليها للاين بتاعك."),
    line: count
      ? t(
          `Sold less than they cost: ${figure(lost)}, no sales found: ${figure(none)}, covered their cost only: ${figure(covered)}.${pressFor("its figures", "أرقامه").en}${input.cut ? " Only the first hundred requests were read." : ""}`,
          `باع أقل من تكلفته: ${figure(lost)}، مفيش مبيعات اتلاقت: ${figure(none)}، غطى تكلفته بس: ${figure(covered)}.${pressFor("its figures", "أرقامه").ar}${input.cut ? " دول من أول مية طلب بس." : ""}`,
        )
      : input.total ? t(`${countEn(input.total, "approved request")}, and the ones not at their goal are still inside their months.`, `${requestsAr(input.total)} متوافق عليهم، واللي لسه موصلش للمطلوب لسه جوه شهوره.`) : t("It counts here once a request is approved and paid.", "بتتحسب هنا بعد ما الطلب يتوافق عليه ويتصرف."),
    next: ["bprod", "bcust", "roi"],
    num: [2, 3],
    rows: rows.map((row) => [pressMore(same(row.customer), "bloss", `r:${row.id}`), same(row.line), wholeText(row.cost), wholeText(row.sales), lossText(row)]),
    source: from("ROI Dashboard"),
  });
}

export function moneyCardAnswer(input: { href: string; request: FinoMoneyRow; today: string }): FinoAnswer {
  const row = input.request;
  const left = Math.max(row.goal - row.sales, 0);
  return buildAnswer({
    actions: [openPage("ROI Dashboard", input.href)],
    cols: [t("What", "إيه"), t("Figure", "الرقم")],
    head: t(`${row.customer}: ${moneyText(row.cost).en} spent, ${moneyText(row.sales).en} of sales back.`, `${row.customer}: اتصرف ${moneyText(row.cost).ar}، ورجع مبيعات بـ ${moneyText(row.sales).ar}.`),
    line: row.result === "awaiting_data" ? t("Its months are not over, so this is not its last figure.", "شهوره لسه مخلصتش، يعني ده مش آخر رقم.") : row.result === "on_track" ? t("It reached its goal.", "وصل للمطلوب.") : t(`${lossText(row).en}.`, `${lossText(row).ar}.`),
    next: ["bloss", "bprod", "bcust"],
    num: [1],
    rows: [
      [LINE, same(row.line)],
      [t("Pay date", "يوم الصرف"), row.paid ? dayText(row.paid, input.today) : DASH],
      [t("Months counted", "الشهور المحسوبة"), figure(row.months)],
      [t("Sales it should bring", "المبيعات المطلوبة منه"), moneyText(row.goal)],
      [t("Still to bring", "لسه عليه"), moneyText(left)],
    ],
    source: from("ROI Dashboard"),
  });
}

const TRACKER = "Marketing ROI Tracker";
const untilText = (month: string | null, today: string): FinoText => (month ? t(` Sales are counted up to ${monthText(month, today).en}.`, ` المبيعات محسوبة لحد ${monthText(month, today).ar}.`) : NOTHING);

export function customerReturnAnswer(input: { cost: number; customers: Array<{ cost: number; name: string; requests: number; sales: number; waiting: number }>; href: string; requests: number; sales: number; salesUntil: string | null; today: string }): FinoAnswer {
  const rows = [...input.customers].sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
  const none = rows.filter((row) => row.sales <= 0).length;
  const again = rows.filter((row) => row.requests > 1).length;
  const until = untilText(input.salesUntil, input.today);
  return buildAnswer({
    actions: [openPage(TRACKER, input.href)],
    after: rows.length ? smile("Press a customer, {n}. I will show every request.", "{اضغط|اضغطي} على أي عميل يا {n}، وأوريك كل طلباته.") : undefined,
    cols: rows.length ? [CUSTOMER, REQUESTS, SPENT, BACK, t("Months not over", "لسه شهوره مخلصتش")] : [],
    head: rows.length
      ? t(`${moneyText(input.cost).en} went on ${countEn(rows.length, "customer")}, and ${moneyText(input.sales).en} of sales came back.`, `اتصرف ${moneyText(input.cost).ar} على ${customersAr(rows.length)}، ورجع مبيعات بـ ${moneyText(input.sales).ar}.`)
      : t("No approved request is on a customer of your lines yet.", "لسه مفيش طلب متوافق عليه لعميل في اللاين بتاعك."),
    line: rows.length
      ? t(`${figure(none)} ${none === 1 ? "has" : "have"} no sales back yet, and ${figure(again)} had more than one request.${until.en}`, `${figure(none)} لسه مرجعش منهم مبيعات، و${figure(again)} ليهم أكتر من طلب.${until.ar}`)
      : t("A customer counts here after the request is approved.", "العميل بيتحسب هنا بعد ما طلبه يتوافق عليه."),
    next: ["bloss", "bwho", "roi"],
    num: [1, 2, 3, 4],
    rows: rows.map((row) => [pressMore(same(row.name), "bcust", `c:${row.name}`), figure(row.requests), wholeText(row.cost), wholeText(row.sales), figure(row.waiting)]),
    source: from(TRACKER),
  });
}

export type FinoTrackedRequest = { by: FinoText; cost: number; customer: string; id: string; paid: string | null; products: string[]; result: string; sales: number; status: string };
/** Money that was not approved has no result to speak of: its place in the approval is said instead. */
const PAID_FOR = new Set(["active", "approved", "archived", "closed", "roi_tracking"]);
const outcomeText = (row: FinoTrackedRequest): FinoText => (PAID_FOR.has(row.status) ? resultText(row.result) : statusText(row.status));

export function customerRequestsAnswer(input: { customer: string; href: string; requests: FinoTrackedRequest[]; sales: number; today: string }): FinoAnswer {
  const rows = [...input.requests].sort((a, b) => (b.paid ?? "").localeCompare(a.paid ?? ""));
  return buildAnswer({
    actions: [openPage(TRACKER, input.href)],
    cols: [PRODUCTS, ASKED_BY, COST, BACK, RESULT],
    head: t(`${input.customer}: ${countEn(rows.length, "request")}, ${moneyText(sum(rows, (row) => row.cost)).en} spent and ${moneyText(input.sales).en} back.`, `${input.customer}: ${requestsAr(rows.length)}، اتصرف ${moneyText(sum(rows, (row) => row.cost)).ar} ورجع ${moneyText(input.sales).ar}.`),
    line: t("Press the products of a request for its steps.", "{اضغط|اضغطي} على منتجات أي طلب عشان {تشوف|تشوفي} خطواته."),
    next: ["bcust", "bloss", "bwho"],
    num: [2, 3],
    rows: rows.map((row) => [pressMore(listText(row.products), "bcust", `r:${row.id}`), row.by, wholeText(row.cost), wholeText(row.sales), outcomeText(row)]),
    source: from(TRACKER),
  });
}

export function openRequestsAnswer(input: { href: string; requests: Array<{ by: FinoText; cost: number; customer: string; id: string; since: string | null; status: string; where: FinoText }>; today: string }): FinoAnswer {
  const rows = byDay(input.requests);
  const count = rows.length;
  const back = rows.filter((row) => row.status === "returned").length;
  const desks = new Map<string, { many: number; where: FinoText }>();
  for (const row of rows) if (row.status !== "returned") desks.set(row.where.en, { many: (desks.get(row.where.en)?.many ?? 0) + 1, where: row.where });
  const busiest = listText([...desks.values()].sort((a, b) => b.many - a.many).slice(0, 3).map(({ many, where }) => t(`${where.en}: ${figure(many)}`, `${where.ar}: ${figure(many)}`)));
  return buildAnswer({
    actions: [openPage(TRACKER, input.href)],
    cols: count ? [CUSTOMER, ASKED_BY, COST, t("Where it is", "واقف فين"), t("There since", "هناك من يوم")] : [],
    head: count ? t(`${countEn(count, "request is", "requests are")} still open, for ${moneyText(sum(rows, (row) => row.cost)).en}.`, `${requestsAr(count)} لسه ${count === 1 ? "مفتوح" : "مفتوحين"}، بـ ${moneyText(sum(rows, (row) => row.cost)).ar}.`) : t("No request of your lines is open.", "مفيش طلب مفتوح في اللاين بتاعك."),
    line: count
      ? t(
          `${desks.size ? `${busiest.en}.` : ""}${back ? ` Went back to the sender: ${figure(back)}.` : ""}${pressFor("every step", "كل الخطوات").en}`.trim(),
          `${desks.size ? `${busiest.ar}.` : ""}${back ? ` رجع لصاحبه: ${figure(back)}.` : ""}${pressFor("every step", "كل الخطوات").ar}`.trim(),
        )
      : t("Every one was answered.", "كلهم اترد عليهم."),
    next: ["wait", "bcome", "bwho"],
    num: [2],
    rows: rows.map((row) => [pressMore(same(row.customer), "bopen", `r:${row.id}`), row.by, wholeText(row.cost), row.where, row.since ? dayText(row.since, input.today) : DASH]),
    source: from(TRACKER),
  });
}

export function requestersAnswer(input: { approved: number; asked: number; href: string; people: Array<{ approved: number; asked: number; code: string; name: FinoText; requests: number; sales: number; waiting: number }>; sales: number; salesUntil: string | null; today: string }): FinoAnswer {
  const rows = [...input.people].sort((a, b) => b.asked - a.asked || a.name.en.localeCompare(b.name.en));
  const [top] = rows;
  const until = untilText(input.salesUntil, input.today);
  return buildAnswer({
    actions: [openPage(TRACKER, input.href)],
    after: top ? smile("Press a name, {n}. I will show what each one asked for.", "{اضغط|اضغطي} على أي اسم يا {n}، وأوريك طلب إيه.") : undefined,
    cols: top ? [ASKED_BY, REQUESTS, t("Asked for, EGP", "طلب بكام، جنيه"), t("Approved, EGP", "اتوافق على، جنيه"), BACK] : [],
    head: top
      ? t(`${countEn(rows.length, "person", "people")} asked for ${moneyText(input.asked).en}, and ${moneyText(input.approved).en} was approved.`, `${countAr(rows.length, "شخص واحد", "شخصين", "أشخاص", "شخص")} ${rows.length === 1 ? "طلب" : "طلبوا"} ${moneyText(input.asked).ar}، واتوافق على ${moneyText(input.approved).ar}.`)
      : t("Nobody on your lines has asked for marketing money yet.", "لسه محدش في اللاين بتاعك طلب فلوس تسويق."),
    line: top
      ? t(`${top.name.en} asked for the most: ${moneyText(top.asked).en}. The approved money brought back ${moneyText(input.sales).en} of sales.${until.en}`, `أكتر طلبات من ${top.name.ar}: ${moneyText(top.asked).ar}. واللي اتوافق عليه رجّع مبيعات بـ ${moneyText(input.sales).ar}.${until.ar}`)
      : t("The first request sent shows here.", "أول طلب يتبعت هيظهر هنا."),
    next: ["bcust", "bopen", "bprod"],
    num: [1, 2, 3, 4],
    rows: rows.map((row) => [pressMore(row.name, "bwho", `m:${row.code}`), figure(row.requests), wholeText(row.asked), wholeText(row.approved), wholeText(row.sales)]),
    source: from(TRACKER),
  });
}

export function requesterAnswer(input: { href: string; name: FinoText; requests: FinoTrackedRequest[] }): FinoAnswer {
  const rows = [...input.requests].sort((a, b) => b.cost - a.cost);
  return buildAnswer({
    actions: [openPage(TRACKER, input.href)],
    cols: rows.length ? [CUSTOMER, PRODUCTS, COST, BACK, NOW] : [],
    head: t(`${input.name.en}: ${countEn(rows.length, "request")}, for ${moneyText(sum(rows, (row) => row.cost)).en}.`, `${input.name.ar}: ${requestsAr(rows.length)}، بـ ${moneyText(sum(rows, (row) => row.cost)).ar}.`),
    line: t("Press a customer for every step of the request.", "{اضغط|اضغطي} على العميل عشان {تشوف|تشوفي} كل خطوات الطلب."),
    next: ["bwho", "bcust", "bopen"],
    num: [2, 3],
    rows: rows.map((row) => [pressMore(same(row.customer), "bwho", `r:${row.id}`), listText(row.products), wholeText(row.cost), PAID_FOR.has(row.status) ? wholeText(row.sales) : DASH, outcomeText(row)]),
    source: from(TRACKER),
  });
}

// ── the target ahead ────────────────────────────────────────────────────────────────────────────

const HAPPEN = "Make It Happen";
const QUARTER_AR = ["الأول", "التاني", "التالت", "الرابع"];
/** "Q4 2026" and «الربع الرابع 2026», for the period the page opens on. */
export function periodText(key: string, today: string): FinoText {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(key);
  if (quarter) return t(`Q${quarter[2]} ${quarter[1]}`, `الربع ${QUARTER_AR[Number(quarter[2]) - 1]} ${quarter[1]}`);
  const half = /^(\d{4})-H([12])$/.exec(key);
  return half ? t(`Semester ${half[2]} ${half[1]}`, `النصف ${half[2] === "1" ? "الأول" : "التاني"} ${half[1]}`) : monthText(key, today);
}

export type FinoPace = { closed: string[]; line: string; open: string[]; period: string };
export type FinoPaceProduct = { code: string; expected: number; name: string; reach: number | null; sold: number; target: number | null };
const shortMonths = (months: string[], today: string): FinoText => listText(months.map((month) => monthText(month, today)));
const reachText = (reach: number | null): FinoText => (reach === null ? t("No target", "مفيش تارجت") : same(percentText(reach)));
const paceOrder = (a: { reach: number | null }, b: { reach: number | null }) => (a.reach ?? 99) - (b.reach ?? 99);
const productRows = (products: FinoPaceProduct[], press: boolean): Cell[][] =>
  [...products].sort(paceOrder).map((row) => [pressMore(same(row.name), "bpace", press ? `p:${row.code}` : null), row.target === null ? DASH : wholeText(row.target), wholeText(row.sold), wholeText(row.sold + row.expected), reachText(row.reach)]);
const PACE_COLS = [PRODUCT, TARGET, SOLD, t("Ends at, EGP", "هيقفل على، جنيه"), t("Of target", "من التارجت")];

const countedText = (pace: Omit<FinoPace, "line">, today: string): FinoText => {
  const closed = shortMonths(pace.closed, today);
  const open = shortMonths(pace.open, today);
  return t(`${pace.closed.length ? `Published sales of ${closed.en}` : "No month is published yet"}${pace.open.length ? `, then the usual pace for ${open.en}` : ""}.`, `${pace.closed.length ? `المبيعات المنشورة لـ ${closed.ar}` : "لسه مفيش شهر اتنشر"}${pace.open.length ? `، وبعدها المعدل المعتاد لـ ${open.ar}` : ""}.`);
};

export function paceAnswer(input: Omit<FinoPace, "line"> & { href: string; products: FinoPaceProduct[]; today: string }): FinoAnswer {
  const measured = input.products.filter((row) => row.reach !== null);
  const miss = [...measured].filter((row) => row.reach! < 1).sort(paceOrder);
  const period = periodText(input.period, input.today);
  const counted = countedText(input, input.today);
  return buildAnswer({
    actions: [openPage(HAPPEN, input.href)],
    after: input.products.length ? smile("Press a product, {n}. I will name the reps who can move it.", "{اضغط|اضغطي} على المنتج يا {n}، وأقول لك المندوبين بالاسم.") : undefined,
    cols: input.products.length ? PACE_COLS : [],
    head: !measured.length
      ? t(`None of your products has a target in ${period.en} yet.`, `لسه مفيش تارجت لمنتجاتك في ${period.ar}.`)
      : miss.length
        ? t(`${figure(miss.length)} of ${countEn(measured.length, "product")} will miss the ${period.en} target at this pace.`, `${productsAr(miss.length)} من ${figure(measured.length)} مش ${miss.length === 1 ? "هيوصل" : "هيوصلوا"} لتارجت ${period.ar} بالمعدل ده.`)
        : t(`Every product reaches the ${period.en} target at this pace.`, `كل المنتجات هتوصل لتارجت ${period.ar} بالمعدل ده.`),
    line: miss.length ? t(`${miss[0].name} is the furthest, at ${percentText(miss[0].reach!)}. ${counted.en}`, `أبعدهم ${miss[0].name}، هيقف عند ${percentText(miss[0].reach!)}. ${counted.ar}`) : counted,
    next: ["brep", "sprod", "sarea"],
    num: [1, 2, 3, 4],
    rows: productRows(input.products, true),
    show: "tgt",
    source: from(HAPPEN),
  });
}

/** One product: the reps whose bricks sell it, in boxes, which one product allows. */
export function paceProductAnswer(input: FinoPace & { history: Array<{ boxes: number; month: string }>; href: string; product: FinoPaceProduct; reps: Array<{ boxes: number; bricks: number; manager: FinoText | null; name: FinoText | null }>; today: string }): FinoAnswer {
  const { product } = input;
  const rows = [...input.reps].sort((a, b) => b.boxes - a.boxes);
  const past = listText(input.history.map((month) => t(`${monthText(month.month, input.today).en} ${figure(Math.round(month.boxes))}`, `${monthText(month.month, input.today).ar} ${figure(Math.round(month.boxes))}`)));
  const open = shortMonths(input.open, input.today);
  return buildAnswer({
    actions: [openPage(HAPPEN, input.href)],
    cols: rows.length ? [REP, t("District manager", "مدير المنطقة"), t("Bricks that sell it", "بريكات بتبيعه"), t("Boxes expected", "العلب المتوقعة")] : [],
    head: product.reach === null
      ? t(`${product.name} has no target in ${periodText(input.period, input.today).en} yet.`, `${product.name} لسه ملوش تارجت في ${periodText(input.period, input.today).ar}.`)
      : t(`${product.name} ends ${periodText(input.period, input.today).en} at ${percentText(product.reach)} of target at this pace.`, `${product.name} هيقفل ${periodText(input.period, input.today).ar} على ${percentText(product.reach)} من التارجت بالمعدل ده.`),
    line: t(
      `${input.history.length ? `Boxes sold: ${past.en}.` : "No box is on file yet."}${rows.length ? ` Below is each rep's usual pace${input.open.length ? ` for ${open.en}` : ""}.` : " No brick has a pace for it yet."}`,
      `${input.history.length ? `العلب اللي اتباعت: ${past.ar}.` : "لسه مفيش علب مسجلة."}${rows.length ? ` وتحت المعدل المعتاد لكل مندوب${input.open.length ? ` في ${open.ar}` : ""}.` : " لسه مفيش بريك ليه معدل فيه."}`,
    ),
    next: ["bpace", "brep", "sprod"],
    num: [2, 3],
    rows: rows.map((row) => [row.name ?? t("No rep on these bricks", "بريكات من غير مندوب"), row.manager ?? DASH, figure(row.bricks), figure(row.boxes)]),
    show: "med",
    source: from(HAPPEN),
  });
}

export function paceRepsAnswer(input: { company: boolean; href: string; period: string; reps: Array<{ expected: number; key: string; name: FinoText; reach: number | null; sold: number; target: number | null }>; today: string }): FinoAnswer {
  const measured = input.reps.filter((row) => row.reach !== null);
  const miss = measured.filter((row) => row.reach! < 1).sort(paceOrder);
  const period = periodText(input.period, input.today);
  return buildAnswer({
    actions: [openPage(HAPPEN, input.href)],
    cols: input.reps.length ? [REP, TARGET, SOLD, t("Ends at, EGP", "هيقفل على، جنيه"), t("Of target", "من التارجت")] : [],
    head: !measured.length
      ? t(`No rep has a target in ${period.en} yet.`, `لسه مفيش مندوب ليه تارجت في ${period.ar}.`)
      : miss.length
        ? t(`${figure(miss.length)} of ${countEn(measured.length, "rep")} will miss the ${period.en} target at this pace.`, `${repsAr(miss.length)} من ${figure(measured.length)} مش ${miss.length === 1 ? "هيوصل" : "هيوصلوا"} لتارجت ${period.ar} بالمعدل ده.`)
        : t(`Every rep reaches the ${period.en} target at this pace.`, `كل المندوبين هيوصلوا لتارجت ${period.ar} بالمعدل ده.`),
    line: t(`${input.company ? "All your lines together, the furthest first." : "Your products only, the furthest first."}${pressFor("the rep's products", "منتجات المندوب").en}`, `${input.company ? "كل لايناتك مع بعض، والأبعد الأول." : "منتجاتك بس، والأبعد الأول."}${pressFor("the rep's products", "منتجات المندوب").ar}`),
    next: ["bpace", "sarea", "bdist"],
    num: [1, 2, 3, 4],
    rows: [...input.reps].sort(paceOrder).map((row) => [pressMore(row.name, "brep", row.key), row.target === null ? DASH : wholeText(row.target), wholeText(row.sold), wholeText(row.sold + row.expected), reachText(row.reach)]),
    show: "rp",
    source: from(HAPPEN),
  });
}

export function paceRepAnswer(input: { half: { names: string; reach: number | null } | null; href: string; period: string; products: FinoPaceProduct[]; rep: FinoText; today: string }): FinoAnswer {
  const period = periodText(input.period, input.today);
  const miss = input.products.filter((row) => row.reach !== null && row.reach < 1).length;
  const half = input.half?.reach === null || !input.half ? NOTHING : t(` ${input.half.names} alone: ${percentText(input.half.reach)}.`, ` ${input.half.names} لوحدهم: ${percentText(input.half.reach)}.`);
  return buildAnswer({
    actions: [openPage(HAPPEN, input.href)],
    cols: input.products.length ? PACE_COLS : [],
    head: miss
      ? t(`${input.rep.en}: ${countEn(miss, "product")} will miss the ${period.en} target at this pace.`, `${input.rep.ar}: ${productsAr(miss)} مش ${miss === 1 ? "هيوصل" : "هيوصلوا"} لتارجت ${period.ar} بالمعدل ده.`)
      : t(`${input.rep.en}: no product will miss the ${period.en} target at this pace.`, `${input.rep.ar}: مفيش منتج هيقع من تارجت ${period.ar} بالمعدل ده.`),
    line: t(`The furthest from target is first.${half.en}`, `الأبعد عن التارجت مكتوب الأول.${half.ar}`),
    next: ["brep", "bpace"],
    num: [1, 2, 3, 4],
    rows: productRows(input.products, false),
    show: "med",
    source: from(HAPPEN),
  });
}

// ── the Business Review ─────────────────────────────────────────────────────────────────────────

const REVIEW = "Business Review";
/** `reach` is in percent, and null when there is no target to measure against. */
export type FinoReviewRow = { code: string; name: FinoText; place: string; reach: number | null; sales: number; spent: number };

const ofTarget = (reach: number | null): FinoText => (reach === null ? t("No target", "مفيش تارجت") : same(`${figure(reach)}%`));

export function reviewAnswer(input: { from: string; href: string; lines: Array<{ name: string; reach: number | null; sales: number }>; managers: FinoReviewRow[]; to: string; today: string }): FinoAnswer {
  const rows = [...input.managers].sort((a, b) => (b.reach ?? -1) - (a.reach ?? -1));
  const span = t(`${monthText(input.from, input.today).en} to ${monthText(input.to, input.today).en}`, `${monthText(input.from, input.today).ar} لـ ${monthText(input.to, input.today).ar}`);
  const lines = listText(input.lines.map((line) => t(`${line.name} ${ofTarget(line.reach).en}`, `${line.name} ${ofTarget(line.reach).ar}`)));
  // Nobody without a target is the closest to it, nor the furthest.
  const measured = rows.flatMap((row) => (row.reach === null ? [] : [{ name: row.name, reach: row.reach }]));
  const first = measured[0];
  const last = measured.at(-1);
  return buildAnswer({
    actions: [openPage(REVIEW, input.href)],
    after: rows.length ? smile("Press a manager, {n}. I will show the areas and their reps.", "{اضغط|اضغطي} على أي مدير يا {n}، وأوريك مناطقه ومندوبينه.") : undefined,
    cols: rows.length ? [t("District manager", "مدير المنطقة"), input.lines.length > 1 ? t("Line and region", "اللاين والريجون") : t("Region", "الريجون"), t("Sales, EGP", "المبيعات، جنيه"), t("Of target", "من التارجت"), t("Marketing money, EGP", "فلوس التسويق، جنيه")] : [],
    head: first && last && measured.length > 1
      ? t(`From ${span.en}, ${first.name.en} is the closest to target at ${figure(first.reach)}%, and ${last.name.en} the furthest at ${figure(last.reach)}%.`, `من ${span.ar}، الأقرب للتارجت ${first.name.ar} بـ ${figure(first.reach)}%، والأبعد ${last.name.ar} بـ ${figure(last.reach)}%.`)
      : first
        ? t(`From ${span.en}, ${first.name.en} is at ${figure(first.reach)}% of target.`, `من ${span.ar}، ${first.name.ar} على ${figure(first.reach)}% من التارجت.`)
        : t("No district manager has a target in these months.", "مفيش مدير منطقة ليه تارجت في الشهور دي."),
    line: t(`Whole line: ${lines.en}. Published months only.`, `اللاين كله: ${lines.ar}. الشهور المنشورة بس.`),
    next: ["sarea", "brep", "bprod"],
    num: [2, 3, 4],
    rows: rows.map((row) => [pressMore(row.name, "bdist", row.code), same(row.place), wholeText(row.sales), ofTarget(row.reach), wholeText(row.spent)]),
    show: "rp",
    source: from(REVIEW),
  });
}

export function reviewManagerAnswer(input: { areas: Array<{ name: string; reach: number | null; reps: FinoText[]; sales: number; spent: number }>; href: string; manager: FinoReviewRow }): FinoAnswer {
  const rows = [...input.areas].sort((a, b) => (b.reach ?? -1) - (a.reach ?? -1));
  const { manager } = input;
  return buildAnswer({
    actions: [openPage(REVIEW, input.href)],
    cols: rows.length ? [AREA, REP, t("Sales, EGP", "المبيعات، جنيه"), t("Of target", "من التارجت"), t("Marketing money, EGP", "فلوس التسويق، جنيه")] : [],
    head: t(`${manager.name.en}: ${moneyText(Math.round(manager.sales)).en} of sales, ${manager.reach === null ? "with no target" : `${figure(manager.reach)}% of target`}.`, `${manager.name.ar}: مبيعات بـ ${moneyText(Math.round(manager.sales)).ar}، ${manager.reach === null ? "من غير تارجت" : `${figure(manager.reach)}% من التارجت`}.`),
    line: t(`${countEn(rows.length, "area")}, the best first. Marketing money on the team: ${moneyText(Math.round(manager.spent)).en}.`, `${countAr(rows.length, "منطقة واحدة", "منطقتين", "مناطق", "منطقة")}، الأحسن الأول. فلوس التسويق على الفريق: ${moneyText(Math.round(manager.spent)).ar}.`),
    next: ["bdist", "sarea"],
    num: [2, 3, 4],
    rows: rows.map((row) => [same(row.name), row.reps.length ? listText(row.reps) : t("No rep", "مفيش مندوب"), wholeText(row.sales), ofTarget(row.reach), wholeText(row.spent)]),
    show: "rp",
    source: from(REVIEW),
  });
}

/** The months are not published yet, or the page does not open for this seat: said in the page's place. */
export function reviewClosedAnswer(input: { href: string; reason: "none" | "unpublished" }): FinoAnswer {
  return buildAnswer({
    actions: [openPage(REVIEW, input.href)],
    head: input.reason === "none" ? t("The Business Review has nothing for your job yet.", "Business Review لسه مفيهوش حاجة لوظيفتك.") : t("No month is published on all three lines yet.", "لسه مفيش شهر اتنشر على التلات لاينات."),
    line: input.reason === "none" ? t("It opens by the line on your employee record.", "بيفتح باللاين المكتوب في ملفك.") : t("It opens the day the closing is published.", "بيفتح يوم ما الإقفال يتنشر."),
    next: ["sprod", "sarea"],
    source: from(REVIEW),
  });
}

// ── direct orders ───────────────────────────────────────────────────────────────────────────────

const ORDER: Record<string, FinoText> = {
  approved: t("Approved", "اتوافق عليه"),
  cancelled: t("Withdrawn", "اتسحب"),
  draft: t("Draft", "مسودة"),
  expired: t("Expired", "انتهى وقته"),
  finance: t("Approved, waiting for Finance", "اتوافق عليه، ومستني المالية"),
  held: t("On hold", "موقوف"),
  pending_approval: t("In approval", "بيتوافق عليه"),
  rejected: t("Rejected", "اترفض"),
  returned: t("Returned to the sender", "رجع لصاحبه"),
  reversed: t("Reversed", "اتعكس"),
};

export function directOrdersAnswer(input: { href: string; orders: Array<{ forMe: boolean; id: string; pharmacy: string; products: string; since: string | null; status: string; value: number }>; today: string; waiting: number }): FinoAnswer {
  const rows = newest(input.orders).sort((a, b) => Number(b.forMe) - Number(a.forMe));
  const count = rows.length;
  const waiting = input.waiting ? t(`${countEn(input.waiting, "order waits", "orders wait")} for you.`, `${countAr(input.waiting, "أوردر واحد مستنيك", "أوردرين مستنيينك", "أوردرات مستنياك", "أوردر مستنيك")}.`) : t("No order waits for you.", "مفيش أوردر مستنيك.");
  return buildAnswer({
    actions: [openPage("Direct Orders", input.href)],
    cols: count ? [t("Pharmacy", "الصيدلية"), PRODUCTS, t("Value, EGP", "القيمة، جنيه"), NOW, t("Sent on", "اتبعت يوم")] : [],
    head: count ? t(`You have ${countEn(count, "direct order")}, for ${moneyText(sum(rows, (row) => row.value)).en}.`, `عندك ${countAr(count, "أوردر مباشر واحد", "أوردرين مباشرين", "أوردرات مباشرة", "أوردر مباشر")}، بـ ${moneyText(sum(rows, (row) => row.value)).ar}.`) : t("You have not sent a direct order yet.", "لسه مفيش أوردر مباشر باسمك."),
    line: count ? t(`${waiting.en}${pressFor("every step", "كل الخطوات").en}`, `${waiting.ar}${pressFor("every step", "كل الخطوات").ar}`) : waiting,
    next: ["bmine", "count", "stock"],
    num: [2],
    rows: rows.map((row) => [pressMore(same(row.pharmacy), "border", row.id), same(row.products), wholeText(row.value), row.forMe ? t("Waiting for you", "مستنيك") : ORDER[row.status] ?? DASH, row.since ? dayText(row.since, input.today) : DASH]),
    source: from("Direct Orders"),
  });
}

export function directOrderStepsAnswer(input: { href: string; pharmacy: string; products: string[]; status: string; steps: FinoStep[]; today: string; value: number }): FinoAnswer {
  const open = input.steps.find((step) => step.status === "pending") ?? null;
  const why = input.steps.find((step) => step.status === "rejected" && step.note) ?? null;
  const state = ORDER[input.status] ?? DASH;
  return buildAnswer({
    actions: [openPage("Direct Orders", input.href)],
    cols: input.steps.length ? [t("Step", "الخطوة"), t("Who", "مين"), t("Answer", "الرد"), t("On", "يوم")] : [],
    head: input.status === "pending_approval" && open ? t(`${input.pharmacy}: the order is with ${deskText(open.step, open.who).en}.`, `${input.pharmacy}: الأوردر عند ${deskText(open.step, open.who).ar}.`) : t(`${input.pharmacy}: ${state.en}.`, `${input.pharmacy}: ${state.ar}.`),
    line: t(`${input.products.length ? `${listText(input.products).en}, for` : "Its value is"} ${moneyText(input.value).en}.${why ? ` ${why.who.en} wrote: ${why.note}` : ""}`, `${input.products.length ? `${listText(input.products).ar}، بـ` : "قيمته"} ${moneyText(input.value).ar}.${why ? ` ملحوظة ${why.who.ar}: ${why.note}` : ""}`),
    next: ["border", "bmine"],
    rows: input.steps.map((step) => [step.step, step.who, step.status === "pending" ? (step === open && input.status === "pending_approval" ? ANSWERED.current : t("Not answered", "مردش")) : ANSWERED[step.status] ?? DASH, step.day ? dayText(step.day, input.today) : DASH]),
    source: from("Direct Orders"),
  });
}

// ── Satoslim comments and awareness ─────────────────────────────────────────────────────────────

export function commentsAnswer(input: { answered: number; comments: Array<{ day: string; health: boolean; platform: string; text: string }>; href: string; today: string; total: number; working: boolean }): FinoAnswer {
  const count = input.total;
  const off = input.working ? NOTHING : t(" Phoenix is not reading new comments now, so look at the page on Facebook and Instagram too.", " Phoenix مش بيقرا كومنتات جديدة دلوقتي، {بص|بصي} على الصفحة نفسها في فيسبوك وانستجرام كمان.");
  return buildAnswer({
    actions: [openPage("Satoslim Comments", input.href)],
    after: count || !input.working ? undefined : cheer("Every one was answered, {n}!", "كلهم اترد عليهم يا {n}!"),
    cols: count ? [t("Comment", "الكومنت"), t("Where", "فين"), t("About", "عن إيه"), t("Written on", "اتكتب يوم")] : [],
    head: count ? t(`${countEn(count, "Satoslim comment needs", "Satoslim comments need")} an answer.`, `${countAr(count, "كومنت واحد محتاج", "كومنتين محتاجين", "كومنتات محتاجة", "كومنت محتاج")} رد على ساتوسليم.`) : t("No Satoslim comment waits for an answer.", "مفيش كومنت على ساتوسليم مستني رد."),
    line: t(
      `${count > input.comments.length ? `The newest ${figure(input.comments.length)} are here. ` : ""}${input.answered ? `The team answered ${countEn(input.answered, "comment")}` : "The team answered no comment"} in the last 30 days.${off.en}`,
      `${count > input.comments.length ? `هنا أحدث ${figure(input.comments.length)}. ` : ""}${input.answered ? `الفريق رد على ${countAr(input.answered, "كومنت واحد", "كومنتين", "كومنتات", "كومنت")}` : "الفريق مردش على أي كومنت"} في آخر 30 يوم.${off.ar}`,
    ),
    next: ["slim", "bnews"],
    rows: input.comments.map((row) => [same(row.text), same(row.platform), row.health ? t("A health question", "سؤال صحي") : t("Anything else", "حاجة تانية"), dayText(row.day, input.today)]),
    source: from("Satoslim Comments"),
  });
}

const ACTIVITY: Record<string, FinoText> = {
  approved: t("Approved", "اتوافق عليه"),
  closed: t("Closed", "اتقفل"),
  draft: t("Draft", "مسودة"),
  executed: t("Done", "اتنفذ"),
  on_hold: t("On hold", "موقوف"),
  pending_ceo: t("With the CEO", "عند الرئيس التنفيذي"),
  pending_group: t("With its approvers", "عند اللي بيوافقوا"),
  rejected: t("Rejected", "اترفض"),
  returned: t("Returned for changes", "رجع يتعدل"),
  withdrawn: t("Withdrawn", "اتسحب"),
};
const HELD_ONES = new Set(["approved", "closed", "executed"]);
export const activityText = (status: string): FinoText => ACTIVITY[status] ?? DASH;

export function awarenessAnswer(input: { activities: Array<{ area: string; cost: number; day: string; id: string; products: string[]; status: string; title: string }>; href: string; today: string }): FinoAnswer {
  const rows = [...input.activities].sort((a, b) => b.day.localeCompare(a.day));
  const count = rows.length;
  const yes = rows.filter((row) => HELD_ONES.has(row.status));
  return buildAnswer({
    actions: [openPage("Market Awareness", input.href)],
    after: count ? smile("Press an activity, {n}. I will show its area's sales before it and after it.", "{اضغط|اضغطي} على أي نشاط يا {n}، وأوريك مبيعات منطقته قبله وبعده.") : undefined,
    cols: count ? [t("Activity", "النشاط"), AREA, PRODUCTS, COST, NOW] : [],
    head: count ? t(`${countEn(count, "awareness activity", "awareness activities")}, and ${figure(yes.length)} approved for ${moneyText(sum(yes, (row) => row.cost)).en}.`, `${activitiesAr(count)} توعية، واتوافق على ${figure(yes.length)} بـ ${moneyText(sum(yes, (row) => row.cost)).ar}.`) : t("There is no awareness activity of yours yet.", "لسه مفيش نشاط توعية باسمك."),
    line: count ? t("The newest is first.", "الأحدث الأول.") : t("A conference or a speaker meeting you ask for shows here.", "أي مؤتمر أو ندوة {تطلبها|تطلبيها} هتظهر هنا."),
    next: ["bmine", "bprod"],
    num: [3],
    rows: rows.map((row) => [pressMore(same(row.title), "baware", row.id), same(row.area), listText(row.products), wholeText(row.cost), activityText(row.status)]),
    source: from("Market Awareness"),
  });
}

export function activityAnswer(input: { area: string; closed: string | null; day: string; href: string; months: Array<{ after: boolean; area: number; brick: number; line: string; month: string }>; products: string[]; status: string; title: string; today: string; waiting: FinoText | null }): FinoAnswer {
  const several = new Set(input.months.map((row) => row.line)).size > 1;
  const day = dayText(input.day, input.today);
  const state = activityText(input.status);
  // The same month of two lines is two rows; a month's figure is one line's own.
  const before = input.months.filter((row) => !row.after && row.area > 0);
  const after = input.months.filter((row) => row.after && row.area > 0);
  const average = (rows: typeof input.months) => sum(rows, (row) => row.area) / rows.length;
  // One that was refused or taken back changed nothing, so its months are not compared.
  const move = HELD_ONES.has(input.status) && !several && before.length && after.length ? t(` The average month was ${moneyText(Math.round(average(before))).en} before it, and ${moneyText(Math.round(average(after))).en} since.`, ` متوسط الشهر كان ${moneyText(Math.round(average(before))).ar} قبله، و${moneyText(Math.round(average(after))).ar} من بعده.`) : NOTHING;
  const value = (amount: number) => (amount > 0 ? wholeText(amount) : t("None on file", "مفيش مسجل"));
  return buildAnswer({
    actions: [openPage("Market Awareness", input.href)],
    cols: input.months.length ? [t("Month", "الشهر"), ...(several ? [LINE] : []), t("When", "إمتى"), t("Sales in the area, EGP", "مبيعات المنطقة، جنيه"), t("In its brick, EGP", "في البريك بتاعه، جنيه")] : [],
    head: t(`${input.title}: ${state.en}${input.waiting ? `, waiting for ${input.waiting.en}` : ""}.`, `${input.title}: ${state.ar}${input.waiting ? `، مستني ${input.waiting.ar}` : ""}.`),
    line: input.months.length
      ? t(`${day.en}, ${input.area}, for ${listText(input.products).en}.${move.en} Only these products are counted, and only published months.`, `${day.ar}، ${input.area}، على ${listText(input.products).ar}.${move.ar} المنتجات دي بس، والشهور المنشورة بس.`)
      : t(`${day.en}, ${input.area}, for ${listText(input.products).en}. None of its months is published yet.`, `${day.ar}، ${input.area}، على ${listText(input.products).ar}. لسه مفيش شهر من شهوره اتنشر.`),
    next: ["baware", "bprod", "sarea"],
    num: several ? [3, 4] : [2, 3],
    rows: input.months.map((row) => [monthText(row.month, input.today), ...(several ? [same(row.line)] : []), row.after ? t("From the activity on", "من أول النشاط") : t("Before it", "قبله"), value(row.area), value(row.brick)]),
    source: from("Market Awareness"),
  });
}

export function awarenessInboxAnswer(input: { answered: number; href: string; open: Array<{ by: FinoText; cost: number; id: string; mine: boolean; since: string | null; title: string; where: FinoText }>; recent: Array<{ by: FinoText; cost: number; id: string; since: string | null; status: string; title: string }>; today: string }): FinoAnswer {
  const open = byDay(input.open).sort((a, b) => Number(b.mine) - Number(a.mine));
  const mine = open.filter((row) => row.mine).length;
  const rows = open.length ? open.map((row) => ({ ...row, now: row.mine ? t("Your answer", "ردك إنت") : row.where })) : newest(input.recent).map((row) => ({ ...row, now: activityText(row.status) }));
  return buildAnswer({
    actions: [openPage("Awareness Inbox", input.href)],
    cols: rows.length ? [t("Activity", "النشاط"), ASKED_BY, COST, open.length ? t("Waiting for", "مستني") : t("Ended as", "خلص على"), open.length ? t("Sent on", "اتبعت يوم") : t("Answered on", "اترد عليه يوم")] : [],
    head: mine
      ? t(`${countEn(mine, "awareness activity waits", "awareness activities wait")} for your decision.`, `${activitiesAr(mine)} توعية مستني قرارك.`)
      : open.length
        ? t(`Nothing waits for you, and ${countEn(open.length, "activity is", "activities are")} with others.`, `مفيش حاجة مستنياك، و${activitiesAr(open.length)} عند غيرك.`)
        : t("No awareness activity waits for a decision.", "مفيش نشاط توعية مستني قرار."),
    line: open.length
      ? t("Press an activity for its details.", "{اضغط|اضغطي} على النشاط عشان {تشوف|تشوفي} تفاصيله.")
      : rows.length
        ? t(`${countEn(input.answered, "activity was", "activities were")} answered before. The latest are here.`, `اترد على ${activitiesAr(input.answered)} قبل كده. والأحدث هنا.`)
        : t("And none was answered before.", "ومفيش حاجة اترد عليها قبل كده."),
    next: ["baware", "wait"],
    num: [2],
    rows: rows.map((row) => [pressMore(same(row.title), "baware", row.id), row.by, wholeText(row.cost), row.now, row.since ? dayText(row.since, input.today) : DASH]),
    source: from("Awareness Inbox"),
  });
}

// ── the marketing team's month, and the field feedback ──────────────────────────────────────────

const FUNCTIONS = "Marketing Functions";
const KIND_AR: Record<string, string> = { admin: "شغل إداري", clinical: "دراسات", digital: "ديجيتال", events: "تجهيز إيفنتات", field: "شغل فيلد", planning: "تخطيط", promotional: "مواد دعائية", trainings: "تدريب" };
export const kindText = (key: string, title: string): FinoText => t(title, KIND_AR[key] ?? title);
const ITEM: Record<string, FinoText> = { cancelled: t("Cancelled", "اتلغى"), done: t("Done", "خلص"), in_progress: t("In progress", "شغالين عليه"), not_started: t("Not started", "لسه مبدأش"), postponed: t("Postponed", "اتأجل") };

export type FinoSheetItem = { due: string | null; late: boolean; status: string | null; text: string; type: FinoText };
export type FinoSheetFigures = { done: number; items: number; late: number; unsaid: number };

export function functionsTeamAnswer(input: { href: string; month: string; people: Array<FinoSheetFigures & { code: string; name: FinoText; opened: boolean }>; today: string }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const rows = [...input.people].sort((a, b) => b.late - a.late || b.items - a.items);
  const opened = rows.filter((row) => row.opened);
  const late = sum(opened, (row) => row.late);
  const missing = rows.filter((row) => !row.opened);
  const empty = missing.length ? t(` No sheet for ${month.en} yet from ${listText(missing.map((row) => row.name)).en}.`, ` لسه مفيش شيت ${month.ar} من ${listText(missing.map((row) => row.name)).ar}.`) : NOTHING;
  return buildAnswer({
    actions: [openPage(FUNCTIONS, input.href)],
    cols: rows.length ? [t("Product manager", "مدير المنتج"), t("Items", "المهام"), t("Done", "خلص"), t("Late", "متأخر"), t("No status", "من غير حالة")] : [],
    head: opened.length
      ? t(`${month.en}: ${figure(sum(opened, (row) => row.done))} of ${countEn(sum(opened, (row) => row.items), "item")} done, and ${figure(late)} late.`, `${month.ar}: خلص ${figure(sum(opened, (row) => row.done))} من ${itemsAr(sum(opened, (row) => row.items))}، والمتأخر ${figure(late)}.`)
      : t(`No marketing functions sheet was opened for ${month.en}.`, `لسه محدش فتح شيت المهام بتاع ${month.ar}.`),
    line: opened.length ? t(`Press a name for the items one by one.${empty.en}`, `{اضغط|اضغطي} على الاسم عشان {تشوف|تشوفي} المهام واحدة واحدة.${empty.ar}`) : t("Each product manager fills one every month.", "كل مدير منتج بيملا شيت كل شهر."),
    next: ["bfeed", "bmine"],
    num: [1, 2, 3, 4],
    rows: rows.map((row) => [pressMore(row.name, "bplan", row.opened ? row.code : null), ...(row.opened ? [row.items, row.done, row.late, row.unsaid].map(figure) : [t("Not opened", "متفتحش"), DASH, DASH, DASH])]),
    source: from(FUNCTIONS),
  });
}

export function functionsSheetAnswer(input: { figures: FinoSheetFigures; href: string; items: FinoSheetItem[]; month: string; own: boolean; today: string; who: FinoText }): FinoAnswer {
  const month = monthText(input.month, input.today);
  const { done, items, late, unsaid } = input.figures;
  const whose = input.own ? t(`Your ${month.en} sheet`, `شيت ${month.ar} بتاعك`) : t(`${input.who.en}, ${month.en}`, `${input.who.ar}، ${month.ar}`);
  const rank = (row: FinoSheetItem) => (row.late ? 0 : row.status === "done" || row.status === "cancelled" ? 2 : 1);
  const rows = [...input.items].sort((a, b) => rank(a) - rank(b) || (a.due ?? "9").localeCompare(b.due ?? "9"));
  return buildAnswer({
    actions: [openPage(FUNCTIONS, input.href)],
    cols: items ? [t("Item", "المهمة"), t("Kind", "النوع"), t("Due", "ميعادها"), NOW] : [],
    head: items ? t(`${whose.en}: ${figure(done)} of ${countEn(items, "item")} done, and ${figure(late)} late.`, `${whose.ar}: خلص ${figure(done)} من ${itemsAr(items)}، والمتأخر ${figure(late)}.`) : t(`${whose.en} has no item yet.`, `${whose.ar} لسه مفيهوش مهام.`),
    line: items ? t(`${figure(unsaid)} ${unsaid === 1 ? "has" : "have"} no status written yet. What is late is first.`, `من غير حالة: ${figure(unsaid)}. المتأخر مكتوب الأول.`) : t("The plan of the month is written there.", "خطة الشهر بتتكتب هناك."),
    next: ["bplan", "bfeed"],
    rows: rows.map((row) => {
      const state = row.status ? ITEM[row.status] ?? DASH : t("No status", "من غير حالة");
      return [same(row.text), row.type, row.due ? dayText(row.due, input.today) : DASH, row.late ? t(`${state.en}, late`, `${state.ar}، ومتأخر`) : state];
    }),
    source: from(FUNCTIONS),
  });
}

const FEEDBACK = "Field Visit Feedback";
const REMARK_AR: Record<string, string> = {
  competitors_knowledge: "معلوماته عن المنافسين",
  conveying_message: "توصيل الرسالة",
  detail_aid: "استخدام الديتيل إيد",
  feedback_collection: "تجميع الفيدباك",
  giveaways: "استخدام الهدايا",
  medical_knowledge: "المعلومات الطبية",
  pharmacies_visits: "زيارات الصيدليات",
  product_knowledge: "معلومات المنتج",
  product_strategy: "الالتزام باستراتيجية المنتج",
  samples: "استخدام العينات",
  selling_points: "نقط البيع",
};
export const remarkText = (key: string, label: string): FinoText => t(label, REMARK_AR[key] ?? label);
const RATING: Record<string, FinoText> = { average: t("Average", "متوسط"), excellent: t("Excellent", "ممتاز"), good: t("Good", "كويس"), poor: t("Poor", "ضعيف") };
const ratingText = (rating: string | null): FinoText => (rating ? RATING[rating] ?? DASH : DASH);

export function feedbackAnswer(input: { forms: number; href: string; reps: Array<{ area: string | null; code: string; gaps: FinoText[]; last: string; name: FinoText; visits: number }>; teamGap: { reps: number; text: FinoText } | null; today: string }): FinoAnswer {
  const rows = [...input.reps].sort((a, b) => b.gaps.length - a.gaps.length || a.name.en.localeCompare(b.name.en));
  const count = rows.length;
  const need = rows.filter((row) => row.gaps.length).length;
  return buildAnswer({
    actions: [openPage(FEEDBACK, input.href)],
    after: count ? smile("Press a rep, {n}. I will show every rating.", "{اضغط|اضغطي} على أي مندوب يا {n}، وأوريك كل تقييم.") : undefined,
    cols: count ? [REP, AREA, t("Visits with feedback", "زيارات عليها فيدباك"), t("Last one", "آخر واحدة"), t("To improve", "يتحسن في")] : [],
    head: count ? t(`${figure(need)} of ${countEn(count, "rep")} ${need === 1 ? "has" : "have"} something to improve.`, `${repsAr(need)} من ${figure(count)} ${need === 1 ? "محتاج يتحسن" : "محتاجين يتحسنوا"} في حاجة.`) : t("No field visit feedback was written yet.", "لسه مفيش فيدباك زيارات اتكتب."),
    line: count
      ? t(
          `From ${countEn(input.forms, "feedback form")}.${input.teamGap ? ` The most common: ${input.teamGap.text.en.toLowerCase()}, with ${countEn(input.teamGap.reps, "rep")}.` : ""}`,
          `من ${countAr(input.forms, "فورم واحد", "فورمين", "فورمات", "فورم")}.${input.teamGap ? ` الأكتر تكرار: ${input.teamGap.text.ar}، عند ${repsAr(input.teamGap.reps)}.` : ""}`,
        )
      : t("It is written after a visit with a rep.", "بيتكتب بعد زيارة مع المندوب."),
    next: ["bplan", "said"],
    num: [2],
    rows: rows.map((row) => [pressMore(row.name, "bfeed", row.code), orDash(row.area), figure(row.visits), dayText(row.last, input.today), row.gaps.length ? listText(row.gaps) : t("Nothing", "ولا حاجة")]),
    source: from(FEEDBACK),
  });
}

export function feedbackRepAnswer(input: { advice: string | null; by: FinoText; href: string; last: string; name: FinoText; ratings: Array<{ before: string | null; now: string | null; strong: boolean; text: FinoText }>; today: string; visits: number }): FinoAnswer {
  const rows = [...input.ratings].filter((row) => row.now).sort((a, b) => Number(a.strong) - Number(b.strong));
  const weak = rows.filter((row) => !row.strong).length;
  return buildAnswer({
    actions: [openPage(FEEDBACK, input.href)],
    cols: rows.length ? [t("What", "إيه"), t("Last time", "آخر مرة"), t("The time before", "المرة اللي قبلها")] : [],
    head: weak ? t(`${input.name.en} has ${countEn(weak, "point")} to improve.`, `${input.name.ar}: ${countAr(weak, "نقطة واحدة محتاجة", "نقطتين محتاجين", "نقط محتاجة", "نقطة محتاجة")} تحسين.`) : t(`${input.name.en} was rated good or better on everything.`, `${input.name.ar}: كل التقييم كويس أو أعلى.`),
    line: t(
      `${countEn(input.visits, "visit")} with feedback, the last on ${dayText(input.last, input.today).en}, by ${input.by.en}.${input.advice ? ` Advice: ${input.advice}` : ""}`,
      `${countAr(input.visits, "زيارة واحدة", "زيارتين", "زيارات", "زيارة")} عليها فيدباك، آخرها ${dayText(input.last, input.today).ar}، من ${input.by.ar}.${input.advice ? ` النصيحة: ${input.advice}` : ""}`,
    ),
    next: ["bfeed", "said"],
    rows: rows.map((row) => [row.text, ratingText(row.now), ratingText(row.before)]),
    source: from(FEEDBACK),
  });
}

// ── trials, prices and market news ──────────────────────────────────────────────────────────────

const TRIAL_AR: Record<string, string> = { "By invitation": "بالدعوة", Completed: "خلصت", "No recent update": "مفيش تحديث قريب", "Not recruiting yet": "لسه مبدأتش", "On hold": "موقوفة", Recruiting: "بتاخد مرضى", Running: "شغالة", "Stopped early": "وقفت بدري", Withdrawn: "اتسحبت" };
export const trialText = (label: string): FinoText => t(label, TRIAL_AR[label] ?? label);

export function egyptTrialsAnswer(input: { checked: string | null; failed: number; href: string; today: string; trials: Array<{ id: string; ours: boolean; products: string[]; sites: string[]; status: FinoText; title: string }> }): FinoAnswer {
  const rows = [...input.trials].sort((a, b) => Number(b.ours) - Number(a.ours) || a.title.localeCompare(b.title));
  const count = rows.length;
  const ours = rows.filter((row) => row.ours).length;
  const read = input.failed ? t(` ${countEn(input.failed, "product")} could not be read from the registry, so a trial can be missing.`, ` ${productsAr(input.failed)} متقراش من السجل، يعني ممكن دراسة ناقصة.`) : input.checked ? t(` Checked on ${dayText(input.checked, input.today).en}.`, ` آخر قراية ${dayText(input.checked, input.today).ar}.`) : NOTHING;
  return buildAnswer({
    actions: [openPage("Clinical Trials", input.href)],
    after: count ? smile("Press a trial, {n}. I will say who runs it.", "{اضغط|اضغطي} على أي دراسة يا {n}، وأقول لك مين بيعملها.") : undefined,
    cols: count ? [t("Trial", "الدراسة"), PRODUCTS, t("Where in Egypt", "فين في مصر"), NOW] : [],
    head: count ? t(`${countEn(count, "live trial")} in Egypt ${count === 1 ? "touches" : "touch"} your products.`, `${countAr(count, "دراسة واحدة شغالة", "دراستين شغالين", "دراسات شغالة", "دراسة شغالة")} في مصر ليها علاقة بمنتجاتك.`) : t("No live trial in Egypt is on your products.", "مفيش دراسة شغالة في مصر على منتجاتك."),
    line: t(`${count ? `${figure(ours)} ${ours === 1 ? "is" : "are"} on your own active ingredients, and the rest on the same illness.` : "The registry is read every day."}${read.en}`, `${count ? `${figure(ours)} على المواد الفعالة بتاعتك، والباقي على نفس المرض.` : "السجل بيتقرا كل يوم."}${read.ar}`),
    next: ["trial", "bnews", "recall"],
    rows: rows.map((row) => [pressMore(same(row.title), "begypt", row.id), listText(row.products), row.sites.length ? listText(row.sites) : t("Egypt", "مصر"), row.status]),
    source: from("Clinical Trials"),
  });
}

export function trialAnswer(input: { href: string; today: string; trial: { conditions: string[]; ends: string | null; patients: number | null; phase: string | null; products: string[]; researcher: string | null; sites: string[]; sponsor: string | null; starts: string | null; status: FinoText; title: string; tried: string[]; updated: string | null } }): FinoAnswer {
  const { trial } = input;
  const day = (value: string | null) => (value ? (value.length === 7 ? monthText(value, input.today) : dayText(value, input.today)) : DASH);
  return buildAnswer({
    actions: [openPage("Clinical Trials", input.href)],
    cols: [t("What", "إيه"), t("Detail", "التفاصيل")],
    head: t(`${trial.title}: ${trial.status.en}.`, `${trial.title}: ${trial.status.ar}.`),
    line: t(`It is listed under ${listText(trial.products).en}.`, `مكتوبة تحت ${listText(trial.products).ar}.`),
    next: ["begypt", "trial"],
    rows: [
      [t("Run by", "بيعملها"), orDash(trial.sponsor)],
      [t("Lead researcher", "الباحث الرئيسي"), orDash(trial.researcher)],
      [t("Where in Egypt", "فين في مصر"), listText(trial.sites)],
      [t("Illness", "المرض"), listText(trial.conditions)],
      [t("What is tried", "بيجربوا إيه"), listText(trial.tried)],
      [t("Phase", "المرحلة"), orDash(trial.phase)],
      [t("Patients", "المرضى"), trial.patients === null ? DASH : figure(trial.patients)],
      [t("Starts", "البداية"), day(trial.starts)],
      [t("Ends", "النهاية"), day(trial.ends)],
      [t("Last updated", "آخر تحديث"), day(trial.updated)],
    ],
    source: from("Clinical Trials"),
  });
}

const MARKET = "Market Watch";
const staleText = (failed: boolean): FinoText => (failed ? t(" The last reading failed, so something newer can be missing.", " آخر قراية منجحتش، يعني ممكن حاجة أحدث ناقصة.") : NOTHING);

export function pricesAnswer(input: { failed: boolean; href: string; packs: Array<{ cheaper: number; code: string; each: number | null; high: number | null; low: number | null; name: string; old: boolean; others: number; price: number; product: string }>; unmatched: string[] }): FinoAnswer {
  const rows = [...input.packs].sort((a, b) => b.cheaper / Math.max(b.others, 1) - a.cheaper / Math.max(a.others, 1) || a.name.localeCompare(b.name));
  const count = rows.length;
  const compared = rows.filter((row) => row.others > 0);
  const dearest = compared.filter((row) => row.cheaper === row.others).length;
  const cheapest = compared.filter((row) => row.cheaper === 0).length;
  const none = input.unmatched.length ? t(` No pack of ${listText(input.unmatched).en} was found on the price site.`, ` مفيش عبوة لـ ${listText(input.unmatched).ar} على موقع الأسعار.`) : NOTHING;
  return buildAnswer({
    actions: [openPage(MARKET, input.href)],
    after: count ? smile("Press a pack, {n}. I will list the others and their prices.", "{اضغط|اضغطي} على أي عبوة يا {n}، وأقول لك التانيين وأسعارهم.") : undefined,
    cols: count ? [t("Your pack", "عبوتك"), t("Price, EGP", "السعر، جنيه"), t("Others like it", "زيها في السوق"), t("Cheaper than yours", "أرخص منك"), t("One unit: yours, and the others", "الواحدة: عندك، وعند غيرك")] : [],
    head: count
      ? t(`Of ${countEn(compared.length, "pack")} with competitors, ${figure(cheapest)} ${cheapest === 1 ? "is" : "are"} the cheapest and ${figure(dearest)} the most expensive.`, `من ${countAr(compared.length, "عبوة واحدة", "عبوتين", "عبوات", "عبوة")} ليها منافسين، ${figure(cheapest)} الأرخص و${figure(dearest)} الأغلى.`)
      : t("No pack of yours was found on the price site.", "مفيش عبوة ليك على موقع الأسعار."),
    line: t(`Packs are compared by the price of one tablet or the same measure.${none.en}${staleText(input.failed).en}`, `المقارنة بسعر القرص الواحد أو نفس الكمية.${none.ar}${staleText(input.failed).ar}`),
    next: ["bnews", "recall", "bprod"],
    num: [1, 2, 3],
    rows: rows.map((row) => [
      pressMore(same(row.name), "bprice", row.code),
      figure(row.price),
      figure(row.others),
      row.others ? figure(row.cheaper) : DASH,
      row.each === null || row.low === null || row.high === null ? DASH : row.low === row.high ? t(`${figure(row.each)}, others ${figure(row.low)}`, `${figure(row.each)}، وغيرك ${figure(row.low)}`) : t(`${figure(row.each)}, others ${figure(row.low)} to ${figure(row.high)}`, `${figure(row.each)}، وغيرك من ${figure(row.low)} لـ ${figure(row.high)}`),
    ]),
    source: from(MARKET),
  });
}

export function pricePackAnswer(input: { href: string; name: string; packs: Array<{ each: number | null; maker: string; name: string; ours: boolean; price: number }>; size: string }): FinoAnswer {
  const rows = [...input.packs].sort((a, b) => (a.each ?? 1e9) - (b.each ?? 1e9) || a.price - b.price);
  const [first] = rows;
  return buildAnswer({
    actions: [openPage(MARKET, input.href)],
    cols: [t("Pack", "العبوة"), t("Maker", "الشركة"), t("Price, EGP", "السعر، جنيه"), t("One unit, EGP", "الواحدة، جنيه"), t("Whose", "بتاع مين")],
    head: first ? t(`${input.name}: the cheapest of its kind is ${first.name}.`, `${input.name}: أرخص حاجة من نوعها ${first.name}.`) : t(`${input.name}: nothing to compare it with.`, `${input.name}: مفيش حاجة تتقارن بيها.`),
    line: t(`${input.size}. The cheapest is first.`, `${input.size}. الأرخص الأول.`),
    next: ["bprice", "bnews"],
    num: [2, 3],
    rows: rows.map((row) => [same(row.name), same(row.maker), figure(row.price), row.each === null ? DASH : figure(row.each), row.ours ? t("Ours", "بتاعنا") : t("Competitor", "منافس")]),
    source: from(MARKET),
  });
}

const TOPIC: Record<string, FinoText> = { launch: t("New competitor", "منافس جديد"), market: t("Company news", "أخبار شركات"), price: t("Price", "سعر"), recall: t("Recall or fake pack", "سحب أو عبوة مغشوشة"), safety: t("Safety warning", "تحذير أمان"), shortage: t("Shortage", "نقص") };

export function marketNewsAnswer(input: { failed: boolean; href: string; items: Array<{ day: string; headline: string; ours: boolean; product: string; topic: string }>; today: string; total: number }): FinoAnswer {
  const rows = [...input.items].sort((a, b) => b.day.localeCompare(a.day));
  const count = rows.length;
  const ours = rows.filter((row) => row.ours).length;
  const fresh = rows.filter((row) => daysBetween(row.day, input.today) <= 14).length;
  return buildAnswer({
    actions: [openPage(MARKET, input.href)],
    cols: count ? [t("News", "الخبر"), t("Under", "تحت منتج"), t("About", "عن إيه"), t("On", "يوم")] : [],
    head: count ? t(`${countEn(input.total, "piece", "pieces")} of market news in the last year, and ${figure(fresh)} in the last two weeks.`, `${countAr(input.total, "خبر واحد", "خبرين", "أخبار", "خبر")} عن السوق في آخر سنة، منهم ${figure(fresh)} في آخر أسبوعين.`) : t("There is no market news on your products in the last year.", "مفيش أخبار سوق عن منتجاتك في آخر سنة."),
    line: t(`${count ? `${figure(ours)} ${ours === 1 ? "is" : "are"} about our own packs, and the rest about competitors.` : "The sources are read every day."}${staleText(input.failed).en}`, `${count ? `${figure(ours)} عن عبواتنا، والباقي عن المنافسين.` : "المصادر بتتقرا كل يوم."}${staleText(input.failed).ar}`),
    next: ["bprice", "recall", "begypt"],
    rows: rows.map((row) => [same(row.headline), same(row.product), TOPIC[row.topic] ?? DASH, dayText(row.day, input.today)]),
    source: from(MARKET),
  });
}
