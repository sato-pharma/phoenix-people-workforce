/**
 * What Fino says to the office seats: marketing, finance, hiring, the CEO, the QPPV and the Production Planner. Pure,
 * like answers.ts: the figures come from the page (src/lib/fino/office-sources.ts).
 *
 * No pay is ever written here: an offer, a resignation and a leaver carry theirs, and none of it reaches this file.
 */
import { buildAnswer, DASH, EMPLOYEE, from, JOB, LINE, MANAGER, openPage, person, t, type Cell, type FinoWho } from "./answers.ts";
import type { FinoAnswer, FinoText } from "./types.ts";
import { clockText, countAr, countEn, dayText, daysBetween, daysText, figure, monthText, percentText, wholeText } from "./words.ts";

const CUSTOMER = t("Customer", "العميل");
const ASKED_BY = t("Asked by", "مين طلبه");
const COST = t("Cost, EGP", "التكلفة، جنيه");
const VALUE = t("Value, EGP", "القيمة، جنيه");
const PRODUCT = t("Product", "المنتج");
const PHARMACY = t("Pharmacy", "الصيدلية");
const SINCE = t("Since", "من");
const CANDIDATE = t("Candidate", "المرشح");
const same = (value: string): FinoText => t(value, value);
const orDash = (value: string | null | undefined): FinoText => (value?.trim() ? same(value.trim()) : DASH);
const day = (iso: string | null | undefined, today: string): FinoText => (iso ? dayText(iso, today) : DASH);
const money = (value: number): FinoText => t(`EGP ${wholeText(value)}`, `${wholeText(value)} جنيه`);
const requestsAr = (count: number) => countAr(count, "طلب واحد", "طلبين", "طلبات", "طلب");
const waited = (days: number): FinoText => (days < 1 ? t("Today", "النهارده") : daysText(days));

// ── marketing requests ──────────────────────────────────────────────────────────────────────────

/** `since` is the day the request reached this person, never the day it was sent; null when that day is not known. */
export function requestsForMeAnswer(input: { href: string; requests: Array<{ by: FinoText; cost: number; customer: string; since: string | null }>; today: string }): FinoAnswer {
  const requests = [...input.requests].sort((a, b) => (a.since ?? "9").localeCompare(b.since ?? "9"));
  const count = requests.length;
  const oldest = requests.find((row) => row.since)?.since;
  return buildAnswer({
    actions: [openPage("Marketing Inbox", input.href)],
    after: count ? { ar: ["دول مستنيين ردك إنت يا {n}.", ""], en: ["These wait for your answer, {n}.", ""], feel: "care" } : { ar: ["مكتبك نضيف يا {n}!", ""], en: ["Your desk is clear, {n}!", ""], feel: "proud" },
    cols: count ? [CUSTOMER, ASKED_BY, COST, t("With you since", "عندك من")] : [],
    head: count ? t(`${countEn(count, "marketing request is", "marketing requests are")} waiting for you.`, `${countAr(count, "طلب ماركتنج واحد مستنيك", "طلبين ماركتنج مستنيينك", "طلبات ماركتنج مستنياك", "طلب ماركتنج مستنيك")}.`) : t("No marketing request is waiting for you.", "مفيش طلبات ماركتنج مستنياك."),
    line: oldest ? t(`The oldest reached you on ${dayText(oldest, input.today).en}.`, `أقدمهم وصل لك ${dayText(oldest, input.today).ar}.`) : t("Only requests on your own step are counted.", "الطلبات اللي على خطوتك إنت بس."),
    next: ["allreq", "slim", "close"],
    num: [2],
    rows: requests.map((row) => [same(row.customer), row.by, wholeText(row.cost), day(row.since, input.today)]),
    show: count ? "st" : undefined,
    source: from("Marketing Inbox"),
  });
}

export function everyRequestAnswer(input: { href: string; steps: Array<{ cost: number; count: number; oldestSent: string | null; step: FinoText; who: FinoText | null }>; today: string }): FinoAnswer {
  const steps = [...input.steps].sort((a, b) => b.count - a.count || b.cost - a.cost);
  const total = steps.reduce((sum, row) => sum + row.count, 0);
  const cost = steps.reduce((sum, row) => sum + row.cost, 0);
  const most = steps[0];
  return buildAnswer({
    actions: [openPage("All Marketing Requests", input.href)],
    after: total ? { ar: ["الأكتر مكتوب الأول يا {n}.", ""], en: ["The fullest step is first, {n}.", ""], feel: "curious" } : { ar: ["مفيش حاجة واقفة يا {n}.", ""], en: ["Nothing is held up, {n}.", ""], feel: "proud" },
    cols: total ? [t("Stopped at", "واقف عند"), t("With", "مع مين"), t("Requests", "الطلبات"), COST, t("Oldest one sent", "أقدم واحد اتبعت")] : [],
    head: total ? t(`${countEn(total, "marketing request is", "marketing requests are")} open.`, `فيه ${countAr(total, "طلب ماركتنج واحد مفتوح", "طلبين ماركتنج مفتوحين", "طلبات ماركتنج مفتوحة", "طلب ماركتنج مفتوح")}.`) : t("No marketing request is open.", "مفيش طلبات ماركتنج مفتوحة."),
    line: most ? t(`${most.step.en} has the most: ${figure(most.count)}. Together they are worth ${money(cost).en}.`, `أكتر عدد عند ${most.step.ar}: ${figure(most.count)}. قيمتهم كلهم ${money(cost).ar}.`) : t("Requests sent from Phoenix only.", "الطلبات اللي اتبعتت من Phoenix بس."),
    next: ["wait", "slim", "roi"],
    num: [2, 3],
    rows: steps.map((row) => [row.step, row.who ?? DASH, figure(row.count), wholeText(row.cost), day(row.oldestSent, input.today)]),
    show: "st",
    source: from("All Marketing Requests"),
  });
}

export function financeWaitingAnswer(input: { coming: number | null; href: string; requests: Array<{ by: FinoText; cost: number; customer: string; days: number }>; today: string }): FinoAnswer {
  const requests = [...input.requests].sort((a, b) => b.days - a.days);
  const count = requests.length;
  const cost = requests.reduce((sum, row) => sum + row.cost, 0);
  const coming =
    input.coming === null
      ? t(" I could not read what is still on its way to you.", " مقدرتش أقرا اللي لسه جاي لك.")
      : input.coming
        ? t(` ${countEn(input.coming, "more is", "more are")} with the approvers before you.`, ` وفيه ${requestsAr(input.coming)} لسه عند اللي قبلك.`)
        : t("", "");
  return buildAnswer({
    actions: [openPage("Finance Ageing", input.href)],
    after: count ? { ar: ["الأقدم مكتوب الأول يا {n}.", ""], en: ["The longest wait is first, {n}.", ""], feel: "care" } : { ar: ["مفيش طلب واقف عندكم يا {n}!", ""], en: ["Not one is stopped with you, {n}!", ""], feel: "proud" },
    cols: count ? [CUSTOMER, ASKED_BY, COST, t("Waiting", "مستني من")] : [],
    head: count ? t(`${countEn(count, "marketing request is", "marketing requests are")} stopped at Finance.`, `${countAr(count, "طلب ماركتنج واحد واقف", "طلبين ماركتنج واقفين", "طلبات ماركتنج واقفة", "طلب ماركتنج واقف")} عند المالية.`) : t("No marketing request is stopped at Finance.", "مفيش طلبات ماركتنج واقفة عند المالية."),
    line: t(`${count ? `They are worth ${money(cost).en}.` : ""}${coming.en}`.trim() || "Every approved request is paid.", `${count ? `قيمتهم ${money(cost).ar}.` : ""}${coming.ar}`.trim() || "كل الطلبات المعتمدة اتصرفت."),
    next: ["inb", "dow", "owe"],
    num: [2],
    rows: requests.map((row) => [same(row.customer), row.by, wholeText(row.cost), waited(row.days)]),
    show: "st",
    source: from("Finance Ageing"),
  });
}

export function myStoppedRequestsAnswer(input: { href: string; requests: Array<{ cost: number; customer: string; returned: boolean; sent: string | null; step: FinoText; who: FinoText | null }>; today: string }): FinoAnswer {
  const requests = [...input.requests].sort((a, b) => Number(b.returned) - Number(a.returned) || (a.sent ?? "9").localeCompare(b.sent ?? "9"));
  const back = requests.filter((row) => row.returned).length;
  const count = requests.length;
  return buildAnswer({
    actions: [openPage("Marketing Requests", input.href)],
    after: back
      ? { ar: ["اللي رجع لك مستنيك إنت يا {n}.", ""], en: ["What came back waits for you, {n}.", ""], feel: "care" }
      : count
        ? { ar: ["{ابدأ|ابدئي} بالأقدم يا {n}.", ""], en: ["I would ask about the oldest first, {n}.", ""], feel: "smile" }
        : { ar: ["كله ماشي يا {n}.", ""], en: ["All moving, {n}.", ""], feel: "proud" },
    cols: count ? [CUSTOMER, t("Stopped at", "واقف عند"), t("With", "مع مين"), COST, t("Sent on", "اتبعت يوم")] : [],
    head: count ? t(`${countEn(count, "of your requests is", "of your requests are")} not finished yet.`, `${countAr(count, "طلب واحد من طلباتك لسه مخلصش", "طلبين من طلباتك لسه مخلصوش", "من طلباتك لسه مخلصوش", "من طلباتك لسه مخلصوش")}.`) : t("None of your requests is stopped.", "مفيش طلب من طلباتك واقف."),
    line: back ? t(`${countEn(back, "came", "came")} back to you for a change.`, `${countAr(back, "طلب واحد رجع", "طلبين رجعوا", "طلبات رجعت", "طلب رجع")} لك عشان تعديل.`) : t("Your own requests only.", "طلباتك إنت بس."),
    next: ["roi", "pclose", "said"],
    num: [3],
    rows: requests.map((row) => [same(row.customer), row.returned ? t("Returned to you", "رجع لك") : row.step, row.returned ? DASH : row.who ?? DASH, wholeText(row.cost), day(row.sent, input.today)]),
    show: "st",
    source: from("Marketing Requests"),
  });
}

const RETURN: Record<string, FinoText> = {
  awaiting_data: t("Sales not in yet", "المبيعات لسه مدخلتش"),
  behind: t("Behind", "متأخر"),
  no_data: t("No sales found", "مفيش مبيعات"),
  on_track: t("On track", "ماشي كويس"),
};

/** The total is the page's own, which counts a pharmacy two requests share once: never the rows added up. */
export function returnAnswer(input: { cost: number; href: string; requests: Array<{ cost: number; customer: string; result: string; sales: number }>; sales: number; salesUntil: string | null; today: string }): FinoAnswer {
  const requests = [...input.requests].sort((a, b) => b.sales - a.sales || b.cost - a.cost);
  const count = requests.length;
  const until = input.salesUntil ? monthText(input.salesUntil.slice(0, 7), input.today) : null;
  const times = input.cost > 0 ? Math.round((input.sales / input.cost) * 10) / 10 : null;
  return buildAnswer({
    actions: [openPage("ROI Tracker", input.href)],
    after: !count ? { ar: ["أول ما طلب يتعتمد هتابعه معاك يا {n}.", ""], en: ["Once one is approved I will follow it with you, {n}.", ""], feel: "smile" } : times !== null && times >= 1 ? { ar: [`يعني ${figure(times)} مرة من التكلفة يا {n}.`, ""], en: [`That is ${figure(times)} times the cost, {n}.`, ""], feel: "cheer" } : { ar: ["المبيعات بتاخد وقت يا {n}.", ""], en: ["Sales take their time, {n}.", ""], feel: "smile" },
    cols: count ? [CUSTOMER, COST, t("Sales after it, EGP", "المبيعات بعده، جنيه"), t("Result", "النتيجة")] : [],
    head: count ? t(`Your approved requests brought ${money(input.sales).en} in sales.`, `طلباتك المعتمدة جابت مبيعات ${money(input.sales).ar}.`) : t("You have no approved request yet.", "لسه مفيش طلب معتمد ليك."),
    line: count
      ? t(`${countEn(count, "request")}, worth ${money(input.cost).en}.${until ? ` Sales are loaded to ${until.en}.` : ""}`, `${requestsAr(count)} بـ ${money(input.cost).ar}.${until ? ` المبيعات داخلة لحد ${until.ar}.` : ""}`)
      : t("Your own requests only.", "طلباتك إنت بس."),
    next: ["mreq", "pclose", "said"],
    num: [1, 2],
    rows: requests.map((row) => [same(row.customer), wholeText(row.cost), wholeText(row.sales), RETURN[row.result] ?? same(row.result)]),
    show: "coin",
    source: from("ROI Tracker"),
  });
}

// ── the market ──────────────────────────────────────────────────────────────────────────────────

const TRIAL_STATUS: Record<string, FinoText> = {
  ACTIVE_NOT_RECRUITING: t("Running, full", "شغالة ومكتملة"),
  COMPLETED: t("Finished", "خلصت"),
  ENROLLING_BY_INVITATION: t("By invitation", "بدعوة بس"),
  NOT_YET_RECRUITING: t("Not started yet", "لسه مبدأتش"),
  RECRUITING: t("Taking patients", "بتقبل مرضى"),
  SUSPENDED: t("Paused", "متوقفة مؤقتاً"),
  TERMINATED: t("Stopped", "اتوقفت"),
  WITHDRAWN: t("Withdrawn", "اتسحبت"),
};

export function trialsAnswer(input: { checked: string | null; failed: number; href: string; noProducts: boolean; today: string; total: number; trials: Array<{ inEgypt: boolean; posted: string | null; products: string[]; status: string; title: string }> }): FinoAnswer {
  const { trials } = input;
  const egypt = trials.filter((row) => row.inEgypt).length;
  const checked = input.checked ? t(` Last checked on ${dayText(input.checked, input.today).en}.`, ` آخر مراجعة ${dayText(input.checked, input.today).ar}.`) : t("", "");
  const failed = input.failed ? t(` The last check did not finish for ${countEn(input.failed, "product")}.`, ` آخر مراجعة مكملتش لـ ${countAr(input.failed, "منتج واحد", "منتجين", "منتجات", "منتج")}.`) : t("", "");
  return buildAnswer({
    actions: [openPage("Clinical Trials", input.href)],
    after: input.total ? { ar: ["ممكن تفيد الدكاترة بتوعك يا {n}.", ""], en: ["Your doctors may like one of these, {n}.", ""], feel: "curious" } : { ar: ["أول ما يظهر جديد هقول لك يا {n}.", ""], en: ["I will tell you when one appears, {n}.", ""], feel: "smile" },
    cols: trials.length ? [t("Trial", "الدراسة"), PRODUCT, t("Now", "الحالة"), t("First listed", "اتسجلت يوم")] : [],
    head: input.noProducts
      ? t("No product is followed for you on this page yet.", "لسه مفيش منتجات متابعة ليك في الصفحة دي.")
      : input.total
        ? t(`${countEn(input.total, "new trial", "new trials")} on your active ingredients in the last 30 days.`, `${countAr(input.total, "دراسة جديدة واحدة", "دراستين جداد", "دراسات جديدة", "دراسة جديدة")} على موادك الفعالة في آخر 30 يوم.`)
        : t("No new trial on your active ingredients in the last 30 days.", "مفيش دراسة جديدة على موادك الفعالة في آخر 30 يوم."),
    line: t(`${egypt ? `${countEn(egypt, "is", "are")} in Egypt.` : input.total ? "None of these is in Egypt." : ""}${failed.en}${checked.en}`.trim(), `${egypt ? `${figure(egypt)} منهم في مصر.` : input.total ? "ولا واحدة منهم في مصر." : ""}${failed.ar}${checked.ar}`.trim()),
    next: ["recall", "said", "pclose"],
    rows: trials.map((row) => [same(row.title), orDash(row.products.join(", ")), TRIAL_STATUS[row.status] ?? same(row.status), day(row.posted, input.today)]),
    show: "wr",
    source: from("Clinical Trials"),
  });
}

const NOTICE: Record<string, FinoText> = { alert: t("Warning letter", "خطاب تحذير"), fake: t("Fake packs", "عبوات مغشوشة"), recall: t("Recall", "سحب") };

export type FinoNotice = { batches: string | null; day: string | null; kind: string; product: string };

export function noticesAnswer(input: { competitors: { notices: FinoNotice[]; total: number }; href: string; incomplete: boolean; noProducts: boolean; ours: { notices: FinoNotice[]; total: number }; today: string; year: number }): FinoAnswer {
  const { competitors, ours } = input;
  const incomplete = input.incomplete ? t(" The last collection did not finish, so a new one may be missing.", " آخر تجميع مكملش، فممكن يكون فيه جديد لسه مظهرش.") : t("", "");
  const row = (whose: FinoText) => (notice: FinoNotice): Cell[] => [same(notice.product), whose, NOTICE[notice.kind] ?? same(notice.kind), orDash(notice.batches), day(notice.day, input.today)];
  return buildAnswer({
    actions: [openPage("Market Watch", input.href)],
    after: input.noProducts ? { ar: ["أول ما منتجاتك تتسجل هقول لك يا {n}.", ""], en: ["I will tell you once your products are there, {n}.", ""], feel: "smile" } : ours.total ? { ar: ["ده محتاج عينك النهارده يا {n}.", ""], en: ["This one needs your eyes today, {n}.", ""], feel: "care" } : input.incomplete ? { ar: ["هبص تاني بكرة يا {n}.", ""], en: ["I will look again tomorrow, {n}.", ""], feel: "smile" } : { ar: ["{نام|نامي} مرتاح{|ة} يا {n}.", ""], en: ["You can sleep well, {n}.", ""], feel: "smile" },
    cols: ours.notices.length || competitors.notices.length ? [PRODUCT, t("Whose", "بتاع مين"), t("What", "إيه"), t("Batches", "التشغيلات"), t("Published", "اتنشر يوم")] : [],
    head: input.noProducts
      ? t("No product is followed for you on this page yet.", "لسه مفيش منتجات متابعة ليك في الصفحة دي.")
      : ours.total
        ? t(`The Drug Authority named your products ${countEn(ours.total, "time")} in ${input.year}.`, `هيئة الدواء ذكرت منتجاتك ${countAr(ours.total, "مرة واحدة", "مرتين", "مرات", "مرة")} في ${input.year}.`)
        : t(`No recall and no fake-pack warning is on your products in ${input.year}.`, `مفيش سحب ولا تحذير من عبوات مغشوشة على منتجاتك في ${input.year}.`),
    line: t(
      `${competitors.total ? `${countEn(competitors.total, "notice names", "notices name")} a competitor of yours. The newest are below.` : "No notice names a competitor of yours."}${incomplete.en}`,
      `${competitors.total ? `${countAr(competitors.total, "تحذير واحد على", "تحذيرين على", "تحذيرات على", "تحذير على")} منافسين ليك. الأحدث مكتوب تحت.` : "مفيش تحذير على منافس ليك."}${incomplete.ar}`,
    ),
    next: ["trial", "said", "pclose"],
    rows: [...ours.notices.map(row(t("Ours", "بتاعنا"))), ...competitors.notices.map(row(t("A competitor's", "منافس")))],
    show: "mg",
    source: from("Market Watch"),
  });
}

// ── finance ─────────────────────────────────────────────────────────────────────────────────────

export type FinoOrder = { by: FinoText; pharmacy: string; since: string; step: string; value: number };

/** `toBook`: approved orders that still need their sales month. `mine`: choosing it is this person's own step. */
export function ordersWaitingAnswer(input: { href: string; mine: boolean; orders: FinoOrder[]; toBook: FinoOrder[]; today: string }): FinoAnswer {
  const all = [...input.toBook.map((order) => ({ ...order, month: true })), ...input.orders.map((order) => ({ ...order, month: false }))];
  const month = input.mine ? t("You: choose the sales month", "إنت: {اختار|اختاري} شهر المبيعات") : t("Finance: the sales month", "المالية: شهر المبيعات");
  const value = all.reduce((sum, order) => sum + order.value, 0);
  const count = all.length;
  const rows = [...all].sort((a, b) => Number(b.month) - Number(a.month) || a.since.localeCompare(b.since));
  return buildAnswer({
    actions: [openPage("D.Orders Approvals", input.href)],
    after: input.mine && input.toBook.length ? { ar: ["اللي محتاج شهر مستنيك إنت يا {n}.", ""], en: ["Those with no month wait for you, {n}.", ""], feel: "care" } : { ar: ["مفيش حاجة واقفة عليك يا {n}.", ""], en: ["Nothing is stopped on you, {n}.", ""], feel: "proud" },
    cols: count ? [PHARMACY, ASKED_BY, VALUE, t("Waiting for", "مستني"), SINCE] : [],
    head: count ? t(`${countEn(count, "direct order is", "direct orders are")} waiting, worth ${money(value).en}.`, `${countAr(count, "أوردر واحد مستني، قيمته", "أوردرين مستنيين، قيمتهم", "أوردرات مستنية، قيمتهم", "أوردر مستني، قيمتهم")} ${money(value).ar}.`) : t("No direct order is waiting.", "مفيش دايركت أوردرز مستنية."),
    line: input.toBook.length
      ? t(`${countEn(input.toBook.length, "is", "are")} approved and still ${input.toBook.length === 1 ? "needs" : "need"} a sales month.`, `${countAr(input.toBook.length, "أوردر واحد معتمد ولسه محتاج", "أوردرين معتمدين ولسه محتاجين", "أوردرات معتمدة ولسه محتاجة", "أوردر معتمد ولسه محتاج")} شهر مبيعات.`)
      : t("No approved order is missing its sales month.", "مفيش أوردر معتمد ناقصه شهر مبيعات."),
    next: ["dosum", "owe", "fstop"],
    num: [2],
    rows: rows.map((order) => [same(order.pharmacy), order.by, wholeText(order.value), order.month ? month : orDash(order.step), dayText(order.since, input.today)]),
    show: "st",
    source: from("D.Orders Approvals"),
  });
}

/** An order counts in the month Finance booked it for, never the month it was raised in. */
export function ordersMonthAnswer(input: { href: string; lines: Array<{ count: number; line: string; value: number }>; month: string; today: string; unbooked: { count: number; value: number } }): FinoAnswer {
  const lines = [...input.lines].sort((a, b) => b.value - a.value);
  const month = monthText(input.month, input.today);
  const value = lines.reduce((sum, row) => sum + row.value, 0);
  const count = lines.reduce((sum, row) => sum + row.count, 0);
  const left = input.unbooked.count
    ? t(` ${countEn(input.unbooked.count, "more approved order has", "more approved orders have")} no month yet: ${money(input.unbooked.value).en}.`, ` وفيه ${countAr(input.unbooked.count, "أوردر معتمد كمان ملوش", "أوردرين معتمدين كمان ملهمش", "أوردرات معتمدة كمان ملهاش", "أوردر معتمد كمان ملهمش")} شهر لسه: ${money(input.unbooked.value).ar}.`)
    : t("", "");
  return buildAnswer({
    actions: [openPage("Direct Orders Report", input.href)],
    after: count ? { ar: ["الأوردر بيتحسب في الشهر اللي المالية اختارته يا {n}.", ""], en: ["An order counts in the month Finance booked it, {n}.", ""], feel: "smile" } : { ar: ["لسه بدري يا {n}.", ""], en: ["It is still early, {n}.", ""], feel: "smile" },
    cols: count ? [LINE, t("Orders", "الأوردرات"), VALUE] : [],
    head: count ? t(`Direct orders brought ${money(value).en} in ${month.en}.`, `الدايركت أوردرز جابت ${money(value).ar} في ${month.ar}.`) : t(`No approved order is booked in ${month.en} yet.`, `لسه مفيش أوردر معتمد محسوب في ${month.ar}.`),
    line: t(`${count ? `${countEn(count, "approved order")} in ${countEn(lines.length, "line")}.` : ""}${left.en}`.trim() || "Approved orders only.", `${count ? `${countAr(count, "أوردر واحد معتمد", "أوردرين معتمدين", "أوردرات معتمدة", "أوردر معتمد")} في ${countAr(lines.length, "لاين واحد", "لاينين", "لاينات", "لاين")}.` : ""}${left.ar}`.trim() || "الأوردرات المعتمدة بس."),
    next: ["dow", "owe"],
    num: [1, 2],
    rows: lines.map((row) => [same(row.line), figure(row.count), wholeText(row.value)]),
    show: "coin",
    source: from("Direct Orders Report"),
  });
}

export function receiptsOwedAnswer(input: { awaitingExit: number; href: string; lines: string; noBook: number; orders: Array<{ by: FinoText; due: string; late: boolean; pharmacy: string; value: number }>; today: string }): FinoAnswer {
  const orders = [...input.orders].sort((a, b) => Number(b.late) - Number(a.late) || a.due.localeCompare(b.due));
  const count = orders.length;
  const late = orders.filter((row) => row.late).length;
  const more = [
    input.awaitingExit ? t(`${countEn(input.awaitingExit, "order is", "orders are")} still waiting to leave the warehouse.`, `${countAr(input.awaitingExit, "أوردر واحد لسه مخرجش", "أوردرين لسه مخرجوش", "أوردرات لسه مخرجتش", "أوردر لسه مخرجوش")} من المخزن.`) : null,
    input.noBook ? t(`${countEn(input.noBook, "rep's order has", "reps' orders have")} no receipt book.`, `${countAr(input.noBook, "أوردر واحد مندوبه ملوش", "أوردرين مندوبينهم ملهمش", "أوردرات مندوبينها ملهمش", "أوردر مندوبينهم ملهمش")} دفتر إيصالات.`) : null,
  ].filter((part): part is FinoText => part !== null);
  return buildAnswer({
    actions: [openPage("Receipt Books", input.href)],
    after: late ? { ar: [`${countAr(late, "واحد متأخر", "اتنين متأخرين", "متأخرين", "متأخرين")} يا {n}.`, ""], en: [`${figure(late)} ${late === 1 ? "is" : "are"} late, {n}.`, ""], feel: "care" } : { ar: ["مفيش متأخر يا {n}.", ""], en: ["None is late, {n}.", ""], feel: "proud" },
    cols: count ? [PHARMACY, t("Rep", "المندوب"), VALUE, t("Due", "الميعاد"), t("Now", "دلوقتي")] : [],
    head: count ? t(`${countEn(count, "approved order still owes", "approved orders still owe")} a signed receipt.`, `${countAr(count, "أوردر معتمد واحد لسه ناقصه", "أوردرين معتمدين لسه ناقصهم", "أوردرات معتمدة لسه ناقصها", "أوردر معتمد لسه ناقصهم")} إيصال موقّع.`) : t("No approved order owes a signed receipt.", "مفيش أوردر معتمد ناقصه إيصال موقّع."),
    line: t(`${input.lines} orders only.${more.map((part) => ` ${part.en}`).join("")}`, `أوردرات ${input.lines} بس.${more.map((part) => ` ${part.ar}`).join("")}`),
    next: ["dow", "dosum"],
    num: [2],
    rows: orders.map((row) => [same(row.pharmacy), row.by, wholeText(row.value), dayText(row.due, input.today), row.late ? t("Late", "متأخر") : t("In time", "في ميعاده")]),
    show: "wr",
    source: from("Receipt Books"),
  });
}

export function leaversAnswer(input: { href: string; people: Array<{ approved: boolean; lastDay: string; who: FinoWho }>; today: string }): FinoAnswer {
  const people = [...input.people].sort((a, b) => a.lastDay.localeCompare(b.lastDay));
  const count = people.length;
  const next = people.find((row) => row.lastDay >= input.today);
  const past = people.filter((row) => row.lastDay < input.today).length;
  return buildAnswer({
    actions: [openPage("Resignations", input.href)],
    after: next ? { ar: ["الأقرب مكتوب الأول يا {n}.", ""], en: ["The nearest is first, {n}.", ""], feel: "care" } : count ? { ar: ["ملفاتهم محتاجة تتقفل يا {n}.", ""], en: ["Their files still need closing, {n}.", ""], feel: "care" } : { ar: ["مفيش حد ماشي يا {n}.", ""], en: ["Nobody is leaving, {n}.", ""], feel: "smile" },
    cols: count ? [EMPLOYEE, JOB, t("Last working day", "آخر يوم شغل"), t("Resignation", "الاستقالة")] : [],
    head: count ? t(`${countEn(count, "person is", "people are")} leaving.`, `فيه ${countAr(count, "واحد ماشي", "اتنين ماشيين", "ماشيين", "ماشيين")}.`) : t("Nobody is leaving.", "مفيش حد ماشي."),
    line: next
      ? t(`The next last day is ${dayText(next.lastDay, input.today).en}.${past ? ` ${countEn(past, "file is", "files are")} open after the last day.` : ""}`, `أقرب آخر يوم ${dayText(next.lastDay, input.today).ar}.${past ? ` وفيه ${countAr(past, "ملف واحد لسه مفتوح", "ملفين لسه مفتوحين", "ملفات لسه مفتوحة", "ملف لسه مفتوح")} بعد آخر يوم.` : ""}`)
      : count
        ? t("Every last day has passed, and the files are still open.", "كل آخر أيام الشغل عدّت، والملفات لسه مفتوحة.")
        : t("No resignation is open.", "مفيش استقالات مفتوحة."),
    next: ["inb", "dosum"],
    rows: people.map((row) => [person(row.who), row.who.job, dayText(row.lastDay, input.today), row.approved ? t("Approved", "معتمدة") : t("Not decided yet", "لسه متحسمتش")]),
    show: "wr",
    source: from("Resignations"),
  });
}

// ── hiring ──────────────────────────────────────────────────────────────────────────────────────

const PLATFORM: Record<string, FinoText> = { in_office: t("In the office", "في المكتب"), phone: t("By phone", "بالتليفون"), zoom: t("Zoom", "زووم") };

export type FinoInterview = { candidate: string; date: string; declined: boolean; done: boolean; job: FinoText; place: string | null; platform: string; start: number };

export function interviewsAnswer(input: { href: string; interviews: FinoInterview[]; others: number; today: string }): FinoAnswer {
  const left = input.interviews.filter((row) => !row.done).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const done = input.interviews.length - left.length;
  const next = left[0];
  const when = (row: FinoInterview): FinoText => {
    const clock = clockText(row.start);
    return row.date === input.today ? t(`Today, ${clock.en}`, `النهارده، ${clock.ar}`) : t(`Tomorrow, ${clock.en}`, `بكرة، ${clock.ar}`);
  };
  const others = input.others ? t(` ${countEn(input.others, "more is", "more are")} on the calendar with other people.`, ` وفيه ${countAr(input.others, "مقابلة كمان", "مقابلتين كمان", "مقابلات كمان", "مقابلة كمان")} على التقويم مع ناس تانية.`) : t("", "");
  return buildAnswer({
    actions: [openPage("Interview Calendar", input.href)],
    after: next ? { ar: [`الجاية مع ${next.candidate} يا {n}.`, ""], en: [`The next one is with ${next.candidate}, {n}.`, ""], feel: "smile" } : { ar: ["مفيش مقابلات عندك يا {n}.", ""], en: ["No interview of yours is left, {n}.", ""], feel: "smile" },
    cols: left.length ? [t("Time", "الميعاد"), CANDIDATE, JOB, t("Where", "فين")] : [],
    head: left.length ? t(`You have ${countEn(left.length, "interview")} left today and tomorrow.`, `فاضل لك ${countAr(left.length, "مقابلة واحدة", "مقابلتين", "مقابلات", "مقابلة")} النهارده وبكرة.`) : t("You have no interview left today or tomorrow.", "مفيش مقابلات فاضلة لك النهارده ولا بكرة."),
    line: t(`${next ? `The next one is ${when(next).en.toLowerCase().replace(/ (am|pm)$/, (half) => half.toUpperCase())}.` : ""}${done ? ` ${countEn(done, "is", "are")} already done.` : ""}${others.en}`.trim() || "Interviews you conduct or sit in.", `${next ? `الجاية ${when(next).ar}.` : ""}${done ? ` ${countAr(done, "واحدة خلصت", "اتنين خلصوا", "خلصوا", "خلصوا")}.` : ""}${others.ar}`.trim() || "المقابلات اللي {إنت|إنتي} فيها."),
    next: ["scr", "offers", "papers"],
    rows: left.map((row) => [when(row), same(row.candidate), row.job, row.declined ? t("The interviewer said no", "اللي هيقابل اعتذر") : row.place ? same(row.place) : PLATFORM[row.platform] ?? same(row.platform)]),
    show: "cal",
    source: from("Interview Calendar"),
  });
}

/** A manager's own interviews: those they conduct, asked for, sit in or were shared. */
export function myInterviewsAnswer(input: { days: number; href: string; interviews: FinoInterview[]; today: string }): FinoAnswer {
  const left = input.interviews.filter((row) => !row.done).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const [next] = left;
  const when = (row: FinoInterview): FinoText => {
    const [day, clock] = [dayText(row.date, input.today), clockText(row.start)];
    return t(`${day.en}, ${clock.en}`, `${day.ar}، ${clock.ar}`);
  };
  return buildAnswer({
    actions: [openPage("Interview Calendar", input.href)],
    after: next ? { ar: [`الجاية مع ${next.candidate} يا {n}.`, ""], en: [`The next one is with ${next.candidate}, {n}.`, ""], feel: "smile" } : { ar: ["جدولك فاضي يا {n}.", ""], en: ["Nothing is booked, {n}.", ""], feel: "smile" },
    cols: left.length ? [t("Time", "الميعاد"), CANDIDATE, JOB, t("Where", "فين")] : [],
    head: left.length ? t(`You have ${countEn(left.length, "interview")} in the next ${figure(input.days)} days.`, `عندك ${countAr(left.length, "مقابلة واحدة", "مقابلتين", "مقابلات", "مقابلة")} في الـ ${figure(input.days)} يوم الجايين.`) : t(`You have no interview in the next ${figure(input.days)} days.`, `مفيش مقابلات عندك في الـ ${figure(input.days)} يوم الجايين.`),
    line: next ? t(`The next one is ${when(next).en}.`, `الجاية ${when(next).ar}.`) : t("Interviews you conduct, asked for or were shared.", "المقابلات اللي {إنت|إنتي} فيها أو {طلبتها|طلبتيها} أو اتشاركت معاك."),
    next: ["vacp", "tprob", "tleave"],
    rows: left.map((row) => [when(row), same(row.candidate), row.job, row.declined ? t("The interviewer said no", "اللي هيقابل اعتذر") : row.place ? same(row.place) : PLATFORM[row.platform] ?? same(row.platform)]),
    show: "cal",
    source: from("Interview Calendar"),
  });
}

export function screeningAnswer(input: { href: string; sources: Array<{ count: number; oldest: string; source: string }>; today: string; total: number; yesterday: number }): FinoAnswer {
  const sources = [...input.sources].sort((a, b) => b.count - a.count);
  return buildAnswer({
    actions: [openPage("Screening Queue", input.href)],
    after: input.total ? { ar: ["{ابدأ|ابدئي} بالأقدم يا {n}.", ""], en: ["I would start with the oldest, {n}.", ""], feel: "care" } : { ar: ["كله اتفرز يا {n}!", ""], en: ["All screened, {n}!", ""], feel: "cheer" },
    cols: sources.length ? [t("Where they came from", "جُم منين"), t("Waiting", "مستنيين"), t("Oldest since", "أقدم واحد من")] : [],
    head: input.total ? t(`${countEn(input.total, "CV is", "CVs are")} not decided yet.`, `${countAr(input.total, "CV واحد مستني", "اتنين CV مستنيين", "CVs مستنية", "CV مستنيين")} قرار.`) : t("No CV is waiting for a decision.", "مفيش CV مستني قرار."),
    line: input.yesterday ? t(`${countEn(input.yesterday, "of them came", "of them came")} since yesterday.`, `${countAr(input.yesterday, "واحد منهم وصل", "اتنين منهم وصلوا", "منهم وصلوا", "منهم وصلوا")} من امبارح.`) : t('The "Not decided yet" tab of the page.', "تبويب \"Not decided yet\" في الصفحة."),
    next: ["iv", "mcv", "offers"],
    num: [1],
    rows: sources.map((row) => [same(row.source), figure(row.count), dayText(row.oldest, input.today)]),
    show: "rp",
    source: from("Screening Queue"),
  });
}

export function offersAnswer(input: { href: string; offers: Array<{ candidate: string; job: FinoText; lapsed: boolean; sent: string | null; validUntil: string | null }>; today: string; waitingApproval: number }): FinoAnswer {
  const offers = [...input.offers].sort((a, b) => (a.sent ?? "9").localeCompare(b.sent ?? "9"));
  const count = offers.length;
  const lapsed = offers.filter((row) => row.lapsed).length;
  const oldest = offers[0]?.sent;
  const days = oldest ? daysText(Math.max(1, daysBetween(oldest, input.today))) : null;
  const approval = input.waitingApproval ? t(` ${countEn(input.waitingApproval, "more waits", "more wait")} for the HR Manager before going out.`, ` وفيه ${countAr(input.waitingApproval, "عرض كمان مستني", "عرضين كمان مستنيين", "عروض كمان مستنية", "عرض كمان مستني")} موافقة مدير الـ HR.`) : t("", "");
  return buildAnswer({
    actions: [openPage("Job Offers", input.href)],
    after: oldest ? { ar: [`{كلّم|كلّمي} ${offers[0].candidate} النهارده يا {n}.`, ""], en: [`I would call ${offers[0].candidate} today, {n}.`, ""], feel: "smile" } : { ar: ["كلهم ردوا يا {n}.", ""], en: ["Everybody answered, {n}.", ""], feel: "proud" },
    cols: count ? [CANDIDATE, JOB, t("Sent on", "اتبعت يوم"), t("Answer by", "الرد قبل")] : [],
    head: count ? t(`${countEn(count, "offer has", "offers have")} no answer yet.`, `${countAr(count, "عرض واحد لسه مجاش رد عليه", "عرضين لسه مجاش رد عليهم", "عروض لسه مجاش رد عليها", "عرض لسه مجاش رد عليهم")}.`) : t("Every offer sent has an answer.", "كل العروض اللي اتبعتت جه رد عليها."),
    line: t(`${days ? `The oldest went out ${days.en} ago.` : ""}${lapsed ? ` ${countEn(lapsed, "is", "are")} past the answer date.` : ""}${approval.en}`.trim() || "Nothing is waiting.", `${days ? `أقدمهم اتبعت من ${days.ar}.` : ""}${lapsed ? ` ${countAr(lapsed, "واحد عدّى", "اتنين عدّوا", "عدّوا", "عدّوا")} ميعاد الرد.` : ""}${approval.ar}`.trim() || "مفيش حاجة مستنية."),
    next: ["papers", "iv", "scr"],
    rows: offers.map((row) => [same(row.candidate), row.job, day(row.sent, input.today), row.lapsed ? t(`${day(row.validUntil, input.today).en}, passed`, `${day(row.validUntil, input.today).ar}، عدّى`) : day(row.validUntil, input.today)]),
    show: "st",
    source: from("Job Offers"),
  });
}

const PAPER_AR: Array<[RegExp, string]> = [
  [/army|military/i, "شهادة الجيش"],
  [/birth/i, "شهادة الميلاد"],
  [/criminal|police|fish/i, "الفيش الجنائي"],
  [/graduat|degree|university/i, "شهادة التخرج"],
  [/national id/i, "البطاقة"],
  [/photo/i, "الصور"],
  [/insurance|form 1|form 6/i, "ورق التأمينات"],
  [/work permit|kaab|work stub|ka'ab/i, "كعب العمل"],
  [/syndicate/i, "كارنيه النقابة"],
];
const paperAr = (label: string) => PAPER_AR.find(([pattern]) => pattern.test(label))?.[1] ?? label;

export function papersAnswer(input: { href: string; people: Array<{ job: FinoText; late: number; name: string; papers: string[]; start: string }>; since: string; today: string }): FinoAnswer {
  const people = [...input.people].sort((a, b) => b.late - a.late || a.start.localeCompare(b.start));
  const count = people.length;
  const late = people.filter((row) => row.late > 0).length;
  const missing = new Map<string, number>();
  for (const row of people) for (const paper of row.papers) missing.set(paper, (missing.get(paper) ?? 0) + 1);
  const most = [...missing].sort((a, b) => b[1] - a[1])[0];
  return buildAnswer({
    actions: [openPage("Hiring Docs Tracker", input.href)],
    after: late ? { ar: [`${countAr(late, "واحد عدّى", "اتنين عدّوا", "عدّوا", "عدّوا")} الميعاد يا {n}.`, ""], en: [`${figure(late)} ${late === 1 ? "is" : "are"} past the date, {n}.`, ""], feel: "care" } : count ? { ar: ["لسه في الميعاد يا {n}.", ""], en: ["Still in time, {n}.", ""], feel: "smile" } : { ar: ["ورق الكل كامل يا {n}!", ""], en: ["Every paper is in, {n}!", ""], feel: "cheer" },
    cols: count ? [t("Joiner", "الموظف الجديد"), JOB, t("Starts", "بيبدأ يوم"), t("Still missing", "لسه ناقصه")] : [],
    head: count ? t(`${countEn(count, "joiner still owes", "joiners still owe")} papers.`, `${countAr(count, "موظف جديد واحد لسه ناقصه", "موظفين جداد لسه ناقصهم", "موظفين جداد لسه ناقصهم", "موظف جديد لسه ناقصهم")} ورق.`) : t("No joiner owes a paper.", "مفيش موظف جديد ناقصه ورق."),
    line: t(`${most ? `Missing most: ${most[0]}. ` : ""}Offers sent since ${dayText(input.since, input.today).en} only.`, `${most ? `أكتر حاجة ناقصة: ${paperAr(most[0])}. ` : ""}العروض اللي اتبعتت من ${dayText(input.since, input.today).ar} بس.`),
    next: ["offers", "iv"],
    rows: people.map((row) => [same(row.name), row.job, dayText(row.start, input.today), t(row.papers.join(", "), row.papers.map(paperAr).join("، "))]),
    show: "wr",
    source: from("Hiring Docs Tracker"),
  });
}

/** A silent report: the managers in it must never learn that it exists, so no other seat is offered the question. */
export function managerCvsAnswer(input: { href: string; managers: Array<{ answered: number; area: string | null; left: boolean; name: FinoText; received: number; unopened: number }> }): FinoAnswer {
  const waiting = (row: { answered: number; received: number }) => row.received - row.answered;
  const managers = input.managers.filter((row) => waiting(row) > 0).sort((a, b) => waiting(b) - waiting(a) || a.name.en.localeCompare(b.name.en));
  const count = managers.length;
  const most = managers[0];
  return buildAnswer({
    actions: [openPage("Manager CV Engagement", input.href)],
    after: count ? { ar: ["مكالمة صغيرة تحلها يا {n}.", ""], en: ["A short call would do it, {n}.", ""], feel: "smile" } : { ar: ["مفيش مدير واقف عنده CV في التقرير يا {n}.", ""], en: ["The report shows no manager with a CV waiting, {n}.", ""], feel: "smile" },
    cols: count ? [MANAGER, t("Area", "المنطقة"), t("CVs in the folder", "CVs في الملف"), t("No answer", "من غير رد"), t("Not opened", "متفتحتش")] : [],
    head: count ? t(`${countEn(count, "manager has", "managers have")} CVs with no answer.`, `${countAr(count, "مدير واحد عنده", "مديرين عندهم", "مديرين عندهم", "مدير عندهم")} CVs من غير رد.`) : t("The report shows no CV without an answer.", "التقرير مفيهوش CV من غير رد."),
    line: most ? t(`${most.name.en} has the most: ${figure(waiting(most))}. An answer is any decision saved on the CV.`, `${most.name.ar} عنده أكتر عدد: ${figure(waiting(most))}. الرد هو أي قرار اتسجل على الـ CV.`) : t("An answer is any decision saved on the CV.", "الرد هو أي قرار اتسجل على الـ CV."),
    next: ["scr", "iv", "vacc"],
    num: [2, 3, 4],
    rows: managers.map((row) => [row.left ? t(`${row.name.en}, has left`, `${row.name.ar}، ساب الشركة`) : row.name, orDash(row.area), figure(row.received), figure(waiting(row)), figure(row.unopened)]),
    show: "rp",
    source: from("Manager CV Engagement"),
  });
}

// ── the CEO ─────────────────────────────────────────────────────────────────────────────────────

export function unpaidAnswer(input: { href: string; requests: Array<{ approved: string; behalf: boolean; by: FinoText; cost: number; customer: string; held: boolean }>; today: string }): FinoAnswer {
  const requests = [...input.requests].sort((a, b) => a.approved.localeCompare(b.approved));
  const count = requests.length;
  const cost = requests.reduce((sum, row) => sum + row.cost, 0);
  const behalf = requests.filter((row) => row.behalf).length;
  const held = requests.filter((row) => row.held).length;
  const oldest = requests[0] ? daysText(Math.max(1, daysBetween(requests[0].approved, input.today))) : null;
  return buildAnswer({
    actions: [openPage("CEO Approvals", input.href)],
    after: oldest ? { ar: [`أقدمهم من ${oldest.ar} يا {n}.`, ""], en: [`The oldest is from ${oldest.en} ago, {n}.`, ""], feel: "curious" } : { ar: ["المالية صرفت كله يا {n}.", ""], en: ["Finance paid them all, {n}.", ""], feel: "proud" },
    cols: count ? [CUSTOMER, ASKED_BY, VALUE, t("Approved on", "اتوافق عليه"), t("Now", "دلوقتي")] : [],
    head: count ? t(`${countEn(count, "approved request is", "approved requests are")} not paid yet.`, `${countAr(count, "طلب معتمد واحد لسه متصرفش", "طلبين معتمدين لسه متصرفوش", "طلبات معتمدة لسه متصرفتش", "طلب معتمد لسه متصرفوش")}.`) : t("Every request you approved is paid.", "كل الطلبات اللي وافقت عليها اتصرفت."),
    line: count
      ? t(`They are worth ${money(cost).en}.${held ? ` ${countEn(held, "is", "are")} on hold at Finance.` : ""}${behalf ? ` ${countEn(behalf, "was", "were")} approved in your place.` : ""}`, `قيمتهم ${money(cost).ar}.${held ? ` ${countAr(held, "واحد موقوف", "اتنين موقوفين", "موقوفين", "موقوفين")} عند المالية.` : ""}${behalf ? ` ${countAr(behalf, "واحد اتوافق", "اتنين اتوافق", "اتوافق", "اتوافق")} عليهم بالنيابة عنك.` : ""}`)
      : t("Marketing requests only.", "طلبات الماركتنج بس."),
    next: ["inb", "close", "mgrleave"],
    num: [2],
    rows: requests.map((row) => [same(row.customer), row.by, wholeText(row.cost), dayText(row.approved, input.today), row.held ? t("On hold", "موقوف") : t("With Finance", "عند المالية")]),
    show: "coin",
    source: from("CEO Approvals"),
  });
}

export function managersAwayAnswer(input: { href: string; people: Array<{ lastDay: string | null; who: FinoWho }>; today: string }): FinoAnswer {
  const count = input.people.length;
  const first = [...input.people].filter((row) => row.lastDay).sort((a, b) => a.lastDay!.localeCompare(b.lastDay!))[0];
  return buildAnswer({
    actions: [openPage("CEO Command Center", input.href)],
    after: first?.lastDay ? { ar: [`${first.who.name.ar} أول واحد راجع يا {n}.`, ""], en: [`${first.who.name.en} is back first, {n}.`, ""], feel: "smile" } : { ar: ["كل المديرين موجودين يا {n}.", ""], en: ["Every manager is at work, {n}.", ""], feel: "proud" },
    cols: count ? [MANAGER, JOB, t("On leave until", "إجازة لحد")] : [],
    head: count ? t(`${countEn(count, "manager is", "managers are")} on leave today.`, `${countAr(count, "مدير واحد", "اتنين من المديرين", "من المديرين", "من المديرين")} إجازة النهارده.`) : t("No manager is on leave today.", "مفيش حد من المديرين إجازة النهارده."),
    line: t("A manager is anybody with people reporting to them. Approved leave only, half days included.", "المدير هو أي حد فيه ناس تحته. الإجازات المعتمدة بس، ونص اليوم محسوب."),
    next: ["inb", "vacc", "unpaid"],
    rows: input.people.map((row) => [person(row.who), row.who.job, day(row.lastDay, input.today)]),
    show: "hol",
    source: from("CEO Command Center"),
  });
}

/** How long people stayed is a middle: half stayed less, half stayed more. */
const stayed = (days: number | null): FinoText => {
  if (days === null) return DASH;
  if (days < 61) return daysText(Math.round(days));
  const months = Math.round((days / 30.44) * 10) / 10;
  if (days < 730) return t(`${figure(months)} months`, `${figure(months)} شهر`);
  const years = Math.round((days / 365.25) * 10) / 10;
  return t(`${figure(years)} years`, `${figure(years)} سنة`);
};

export function leftAnswer(input: { from: string; href: string; left: number; lines: Array<{ here: number; left: number; line: string; middle: number | null }>; middle: number | null; threeMonths: number; today: string; withoutLastDay: number; withStart: number }): FinoAnswer {
  const lines = [...input.lines].sort((a, b) => b.left - a.left);
  const since = dayText(input.from, input.today);
  const early = input.withStart ? percentText(input.threeMonths / input.withStart) : null;
  const missing = input.withoutLastDay ? t(` ${countEn(input.withoutLastDay, "person who left has", "people who left have")} no last day on record and ${input.withoutLastDay === 1 ? "is" : "are"} not counted.`, ` و${countAr(input.withoutLastDay, "واحد ساب وملوش", "اتنين سابوا وملهمش", "سابوا وملهمش", "سابوا وملهمش")} آخر يوم متسجل، فمش محسوبين.`) : t("", "");
  return buildAnswer({
    actions: [openPage("When People Leave", input.href)],
    after: early ? { ar: [`${early} منهم سابوا في أول 3 شهور يا {n}.`, ""], en: [`${early} of them left within 3 months, {n}.`, ""], feel: "curious" } : { ar: ["دي كل الأرقام اللي عندي يا {n}.", ""], en: ["That is all I have, {n}.", ""], feel: "smile" },
    cols: lines.length ? [LINE, t("Here now", "موجودين دلوقتي"), t("Left", "سابوا"), t("Stayed", "قعدوا")] : [],
    head: t(`${countEn(input.left, "person has", "people have")} left since ${since.en}.`, `${countAr(input.left, "واحد ساب", "اتنين سابوا", "سابوا", "سابوا")} من ${since.ar}.`),
    line: t(`${input.middle === null ? "" : `Half of them stayed less than ${stayed(input.middle).en}.`}${missing.en}`.trim(), `${input.middle === null ? "" : `نصهم قعد أقل من ${stayed(input.middle).ar}.`}${missing.ar}`.trim()),
    next: ["vacc", "close"],
    num: [1, 2],
    rows: lines.map((row) => [same(row.line), figure(row.here), figure(row.left), stayed(row.middle)]),
    show: "wr",
    source: from("When People Leave"),
  });
}

// ── the QPPV ────────────────────────────────────────────────────────────────────────────────────

/** A signature on the sheet is attendance: "signed", never "passed", and nobody's present job is set beside it. */
export function signedSheetsAnswer(input: { href: string; order: "name" | "newest"; people: Array<{ date: string; key: string; name: string; sheets: number; training: string }>; today: string }): FinoAnswer {
  const people = [...input.people].sort((a, b) => (input.order === "newest" ? b.date.localeCompare(a.date) : 0) || a.name.localeCompare(b.name));
  const count = people.length;
  const newest = [...input.people].sort((a, b) => b.date.localeCompare(a.date))[0];
  const byName = input.order === "name";
  return buildAnswer({
    actions: [openPage("PV Training Evidence", input.href)],
    after: { ar: ["{اضغط|اضغطي} على الاسم والورقة هتفتح يا {n}.", ""], en: ["Press a name and the sheet opens, {n}.", ""], feel: "smile" },
    cols: [EMPLOYEE, t("Training", "التدريب"), t("Date", "التاريخ"), t("Sheets", "الورق")],
    head: byName ? t("Type a name in the box, or press one here.", "{اكتب|اكتبي} الاسم في الخانة، أو {اضغط|اضغطي} على اسم هنا.") : t(`${countEn(count, "person has", "people have")} signed a training sheet.`, `${countAr(count, "واحد مضى", "اتنين مضوا", "مضوا", "مضوا")} على ورقة التدريب.`),
    line: newest ? t(`The newest sheet is from ${dayText(newest.date, input.today).en}. A signature says the person attended.`, `أحدث ورقة من ${dayText(newest.date, input.today).ar}. الإمضا معناه إنه حضر.`) : t("No sheet is on file.", "مفيش ورق متسجل."),
    next: byName ? ["signed"] : ["sheet"],
    num: [3],
    rows: people.map((row): Cell[] => [{ href: `${input.href}?person=${encodeURIComponent(row.key)}`, text: same(row.name) }, same(row.training), dayText(row.date, input.today), figure(row.sheets)]),
    show: "rp",
    source: from("PV Training Evidence"),
  });
}

// ── the Production Planner ──────────────────────────────────────────────────────────────────────

const STOCK: Record<string, FinoText> = {
  enough: t("Enough", "كفاية"),
  no_delivery_time: t("No delivery time saved", "مدة التوريد مش متسجلة"),
  order_now: t("Order now", "تتطلب دلوقتي"),
  order_soon: t("Order soon", "تتطلب قريب"),
  out_of_stock: t("None left", "خلصت"),
};

/** `atLeast`: the stock outlasts what the planner looks at, so the day is the earliest it can end. */
export type FinoMaterial = { atLeast: boolean; daysLate: number; lastsUntil: string | null; name: FinoText; orderBy: string | null; product: FinoText; status: string };

export function materialsAnswer(input: { href: string; materials: FinoMaterial[]; notTimed: FinoText[]; today: string }): FinoAnswer {
  const gone = input.materials.filter((row) => row.status === "out_of_stock").length;
  const urgent = input.materials.some((row) => row.status === "order_now" || row.status === "order_soon");
  const unknown = input.materials.filter((row) => row.status === "no_delivery_time").length;
  const first = input.materials.find((row) => row.orderBy) ?? null;
  const late = first?.daysLate ? daysText(first.daysLate) : null;
  const orderBy = first?.orderBy ? dayText(first.orderBy, input.today) : null;
  const next = !first || !orderBy ? t("No material has an order date yet.", "مفيش خامة ليها ميعاد طلب لسه.") : late ? t(`${first.name.en} was due to be ordered by ${orderBy.en}.`, `${first.name.ar}: ميعاد الطلب كان ${orderBy.ar}.`) : t(`${first.name.en} is next: order it by ${orderBy.en}.`, `${first.name.ar} الجاية: ميعاد الطلب ${orderBy.ar}.`);
  const skipped = input.notTimed.length ? t(` I cannot time ${input.notTimed.map((name) => name.en).join(", ")}: no published sales are linked.`, ` مقدرش أحسب ميعاد ${input.notTimed.map((name) => name.ar).join("، ")}: مفيش مبيعات منشورة مربوطة بيهم.`) : t("", "");
  const noTime = unknown ? t(` ${countEn(unknown, "material has", "materials have")} no delivery time saved, so no date.`, ` و${countAr(unknown, "خامة واحدة ملهاش", "خامتين ملهمش", "خامات ملهاش", "خامة ملهاش")} مدة توريد متسجلة، فملهاش ميعاد.`) : t("", "");
  return buildAnswer({
    actions: [openPage("Production Planner", input.href)],
    after: late ? { ar: [`عدّى عليها ${late.ar} يا {n}.`, ""], en: [`That was ${late.en} ago, {n}.`, ""], feel: "care" } : gone ? { ar: ["اللي خلص مكتوب الأول يا {n}.", ""], en: ["What has run out is first, {n}.", ""], feel: "care" } : urgent ? { ar: ["الأقرب مكتوب الأول يا {n}.", ""], en: ["The nearest is first, {n}.", ""], feel: "curious" } : { ar: ["المخزون مرتاح يا {n}.", ""], en: ["The stock is comfortable, {n}.", ""], feel: "proud" },
    cols: input.materials.length ? [t("Material", "الخامة"), PRODUCT, t("Order by", "تتطلب قبل"), t("Lasts until", "تكفي لحد"), t("Now", "دلوقتي")] : [],
    head: !input.materials.length
      ? t("I cannot time any material yet.", "مقدرش أحسب ميعاد أي خامة لسه.")
      : gone
        ? t(`${countEn(gone, "material has", "materials have")} run out.`, `${countAr(gone, "خامة واحدة خلصت", "خامتين خلصوا", "خامات خلصت", "خامة خلصت")}.`)
        : next,
    line: t(`${gone ? `${next.en} ` : ""}Timed by the published sales.${noTime.en}${skipped.en}`, `${gone ? `${next.ar} ` : ""}محسوب على المبيعات المنشورة.${noTime.ar}${skipped.ar}`),
    next: ["lots"],
    rows: input.materials.map((row) => [row.name, row.product, day(row.orderBy, input.today), row.atLeast ? t(`After ${day(row.lastsUntil, input.today).en}`, `بعد ${day(row.lastsUntil, input.today).ar}`) : day(row.lastsUntil, input.today), STOCK[row.status] ?? same(row.status)]),
    show: "cal",
    source: from("Production Planner"),
  });
}

export type FinoLot = { days: number; expires: string; left: FinoText; name: FinoText; place: FinoText };

export function lotsAnswer(input: { expired: FinoLot[]; href: string; lots: FinoLot[]; settingRead: boolean; today: string; warnDays: number }): FinoAnswer {
  const lots = [...input.lots].sort((a, b) => a.expires.localeCompare(b.expires));
  const count = lots.length;
  const window = daysText(input.warnDays);
  const setting = input.settingRead ? t("", "") : t(" The page's own warning period could not be confirmed.", " مدة التنبيه بتاعة الصفحة متأكدتش.");
  const expired = input.expired.length ? t(` ${countEn(input.expired.length, "lot has", "lots have")} already expired and left the stock.`, ` و${countAr(input.expired.length, "كمية واحدة انتهت", "كميتين انتهوا", "كميات انتهت", "كمية انتهت")} خلاص وخرجت من المخزون.`) : t("", "");
  const row = (lot: FinoLot, gone: boolean): Cell[] => [lot.name, lot.place, gone ? t(`${dayText(lot.expires, input.today).en}, expired`, `${dayText(lot.expires, input.today).ar}، انتهت`) : dayText(lot.expires, input.today), lot.left];
  return buildAnswer({
    actions: [openPage("Production Planner", input.href)],
    after: count ? { ar: [`{ابدأ|ابدئي} بـ ${lots[0].name.ar} يا {n}.`, ""], en: [`Use ${lots[0].name.en} first, {n}.`, ""], feel: "curious" } : { ar: ["مفيش حاجة قربت تنتهي يا {n}.", ""], en: ["Nothing is close to its date, {n}.", ""], feel: "proud" },
    cols: count || input.expired.length ? [t("Material", "الخامة"), t("Where", "فين"), t("Expires", "بتنتهي"), t("Left", "فاضل")] : [],
    head: count ? t(`${countEn(count, "lot expires", "lots expire")} in the next ${window.en}.`, `${countAr(count, "كمية واحدة بتنتهي", "كميتين بينتهوا", "كميات بتنتهي", "كمية بتنتهي")} خلال ${window.ar}.`) : t(`No lot expires in the next ${window.en}.`, `مفيش كميات بتنتهي خلال ${window.ar}.`),
    line: t(`${count ? `The first one ends on ${dayText(lots[0].expires, input.today).en}.` : "Raw material only: packaging carries no date."}${expired.en}${setting.en}`, `${count ? `أول واحدة بتنتهي ${dayText(lots[0].expires, input.today).ar}.` : "الخامات بس: التغليف ملوش تاريخ."}${expired.ar}${setting.ar}`),
    next: ["order"],
    num: [3],
    rows: [...lots.map((lot) => row(lot, false)), ...input.expired.map((lot) => row(lot, true))],
    show: "mg",
    source: from("Production Planner"),
  });
}
