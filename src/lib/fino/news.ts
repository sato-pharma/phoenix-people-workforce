/**
 * The morning news: what changed since the last day this person opened Phoenix. Pure.
 *
 * It compares the figures kept that day with the figures of today, so it says "since yesterday" only when the last
 * day really was yesterday. A figure that could not be read today is named as unread and keeps its old value; it is
 * never compared as a zero, and "nothing changed" is never said over it. Three lines at most, and what waits for the
 * person comes first.
 */
import { buildAnswer } from "./answers.ts";
import { FINO_QUESTIONS, type FinoQuestionId } from "./questions.ts";
import type { FinoAnswer, FinoNews, FinoNewsLine, FinoText } from "./types.ts";
import { countAr, dayText, daysBetween, figure } from "./words.ts";

type Opinion = "do_not_renew" | "renew" | null;

/** What is kept for one person between two openings. Ids and counts only: no name, no amount. */
export type FinoFigures = {
  /** Deduction disputes waiting for an answer. */
  disputes?: number;
  /** The person's own newest dispute. */
  myDispute?: { favours: boolean | null; ref: string; state: string } | null;
  /** The person's own newest expense claim. */
  myExpense?: { id: string; standing: string } | null;
  /** The person's own newest leave request. */
  myRequest?: { id: string; status: string } | null;
  /** The manager's opinion on each contract due in 30 days, by HR ID. */
  opinions?: Record<string, Opinion>;
  /** People with a probation decision due, by HR ID. */
  probation?: string[];
  /** The figures that could not be read on that day: what is kept for them is older than the day. */
  unread?: FinoFigureKey[];
  /** Leave requests on this person's own turn, by id. */
  waiting?: string[];
};

export type FinoFigureKey = Exclude<keyof FinoFigures, "unread">;

/** The question each figure belongs to: its gate decides who has the figure, and its page is the one named when unread. */
export const FINO_FIGURE_QUESTION = {
  disputes: "disputes",
  myDispute: "disp",
  myExpense: "exp",
  myRequest: "reqw",
  opinions: "contract",
  probation: "prob",
  waiting: "inb",
} as const satisfies Record<FinoFigureKey, FinoQuestionId>;

export const FINO_FIGURE_KEYS = Object.keys(FINO_FIGURE_QUESTION) as FinoFigureKey[];

const NEWS_LINES = 3;

/** Today's figures on top of the old ones: a page that did not answer keeps what it said last time. */
export function mergeFigures(before: FinoFigures, now: FinoFigures, unread: readonly FinoFigureKey[] = []): FinoFigures {
  const out: Record<string, unknown> = {};
  for (const key of FINO_FIGURE_KEYS) {
    const value = now[key] === undefined ? before[key] : now[key];
    if (value !== undefined) out[key] = value;
  }
  if (unread.length) out.unread = [...unread];
  return out as FinoFigures;
}

/** "yesterday", or the day itself when the last opening was earlier. */
function sinceText(since: string, today: string): FinoText {
  if (daysBetween(since, today) === 1) return { ar: "امبارح", en: "yesterday" };
  const day = dayText(since, today);
  return { ar: `يوم ${day.ar}`, en: `on ${day.en}` };
}

export function newsLines(input: {
  before: FinoFigures;
  nameOf: (hrId: string) => FinoText;
  now: FinoFigures;
  since: string;
  today: string;
}): FinoNewsLine[] {
  const { before, nameOf, now } = input;
  const since = sinceText(input.since, input.today);
  const thenNow = (key: FinoFigureKey, was: number, is: number): FinoText =>
    before.unread?.includes(key)
      ? { ar: `آخر مرة قريتها ${figure(was)}، دلوقتي ${figure(is)}.`, en: `${figure(was)} the last time I could read it, ${figure(is)} now.` }
      : { ar: `${since.ar} ${figure(was)}، دلوقتي ${figure(is)}.`, en: `${figure(was)} ${since.en}, ${figure(is)} now.` };
  const lines: FinoNewsLine[] = [];
  const add = (id: string, show: string, head: FinoText, line: FinoText) => lines.push({ ar: [head.ar, line.ar], en: [head.en, line.en], id, show });

  if (before.waiting && now.waiting) {
    const known = new Set(before.waiting);
    const fresh = now.waiting.filter((id) => !known.has(id)).length;
    if (fresh) {
      add(
        "inb",
        "st",
        {
          ar: `${countAr(fresh, "فيه طلب إجازة جديد مستنيك", "فيه طلبين إجازة جداد مستنيينك", "طلبات إجازة جديدة مستنياك", "طلب إجازة جديد مستنيك")}.`,
          en: `${figure(fresh)} new leave ${fresh === 1 ? "request is" : "requests are"} waiting for you.`,
        },
        thenNow("waiting", before.waiting.length, now.waiting.length),
      );
    }
  }
  if (before.disputes !== undefined && now.disputes !== undefined && now.disputes > before.disputes) {
    const fresh = now.disputes - before.disputes;
    add(
      "disputes",
      "wr",
      {
        ar: `${countAr(fresh, "وصل اعتراض جديد على خصم", "وصل اعتراضين جداد على خصومات", "اعتراضات جديدة على خصومات", "اعتراض جديد على خصومات")}.`,
        en: `${figure(fresh)} new deduction ${fresh === 1 ? "dispute" : "disputes"} came in.`,
      },
      thenNow("disputes", before.disputes, now.disputes),
    );
  }
  if (now.myRequest && before.myRequest?.id === now.myRequest.id && before.myRequest.status !== now.myRequest.status) {
    const word: Record<string, FinoText> = {
      approved: { ar: "طلب إجازتك اتوافق عليه.", en: "Your leave request is approved." },
      rejected: { ar: "طلب إجازتك اترفض.", en: "Your leave request was rejected." },
      returned: { ar: "طلب إجازتك رجع لك تعدّله.", en: "Your leave request came back to you to correct." },
    };
    const head = word[now.myRequest.status];
    if (head) add("reqw", "hol", head, { ar: "الخطوات كلها في الإجابة.", en: "Every step is in the answer." });
  }
  if (now.myDispute && before.myDispute?.ref === now.myDispute.ref && before.myDispute.state !== "decided" && now.myDispute.state === "decided") {
    add(
      "disp",
      "wr",
      now.myDispute.favours
        ? { ar: "الـ HR وافق على اعتراضك.", en: "HR accepted your dispute." }
        : { ar: "الـ HR رد على اعتراضك.", en: "HR answered your dispute." },
      { ar: "الرد في الإجابة.", en: "The answer is inside." },
    );
  }
  if (now.myExpense && before.myExpense?.id === now.myExpense.id && before.myExpense.standing !== now.myExpense.standing) {
    const word: Record<string, FinoText> = {
      paid: { ar: "مصاريفك اتصرفت.", en: "Your expense is paid." },
      passed: { ar: "مصاريفك اتوافق عليها.", en: "Your expense is approved." },
      rejected: { ar: "مصاريفك اترفضت.", en: "Your expense was rejected." },
    };
    const head = word[now.myExpense.standing];
    if (head) add("exp", "coin", head, { ar: "التفاصيل في الإجابة.", en: "The details are in the answer." });
  }
  if (before.opinions && now.opinions) {
    const old = before.opinions;
    const given = Object.entries(now.opinions).filter(([hrId, opinion]) => opinion !== null && hrId in old && old[hrId] === null);
    const silent = Object.values(now.opinions).filter((opinion) => opinion === null).length;
    const missing: FinoText = silent
      ? { ar: `لسه ناقص ${countAr(silent, "رأي واحد", "رأيين", "آراء", "رأي")}.`, en: `${figure(silent)} ${silent === 1 ? "opinion is" : "opinions are"} still missing.` }
      : { ar: "كده كل المديرين قالوا رأيهم.", en: "Every manager has answered now." };
    if (given.length === 1) {
      const name = nameOf(given[0][0]);
      add(
        "contract",
        "cal",
        given[0][1] === "renew"
          ? { ar: `مدير ${name.ar} قال: نجدد العقد.`, en: `${name.en}: the manager said renew the contract.` }
          : { ar: `مدير ${name.ar} قال: منجددش العقد.`, en: `${name.en}: the manager said do not renew.` },
        missing,
      );
    } else if (given.length > 1) {
      add(
        "contract",
        "cal",
        {
          ar: `${countAr(given.length, "", "مديرين اتنين قالوا", "مديرين قالوا", "مدير قالوا")} رأيهم في تجديد العقود.`,
          en: `${figure(given.length)} managers gave their opinion on a contract.`,
        },
        missing,
      );
    }
  }
  if (before.probation && now.probation) {
    const known = new Set(before.probation);
    const fresh = now.probation.filter((hrId) => !known.has(hrId));
    if (fresh.length) {
      const name = nameOf(fresh[0]);
      add(
        "prob",
        "cal",
        {
          ar: `${countAr(fresh.length, "قرار اختبار جديد مطلوب", "قرارين اختبار جداد مطلوبين", "قرارات اختبار جديدة مطلوبة", "قرار اختبار جديد مطلوب")}.`,
          en: `${figure(fresh.length)} more probation ${fresh.length === 1 ? "decision is" : "decisions are"} due.`,
        },
        fresh.length === 1 ? { ar: `${name.ar}.`, en: `${name.en}.` } : thenNow("probation", before.probation.length, now.probation.length),
      );
    }
  }
  return lines.slice(0, NEWS_LINES);
}

const COUNT: FinoText[] = [
  { ar: "مفيش جديد", en: "Nothing changed" },
  { ar: "حاجة واحدة اتغيرت", en: "1 thing changed" },
  { ar: "حاجتين اتغيروا", en: "2 things changed" },
  { ar: "3 حاجات اتغيرت", en: "3 things changed" },
];

/**
 * Nothing changed, and in what. Only the HR Manager's pages are all in the news: anybody else is told which part was
 * compared, so a quiet morning is never read as "nothing new in your sales or your visits".
 */
function quiet(compared: readonly FinoFigureKey[]): FinoText {
  if (compared.some((key) => key === "opinions" || key === "probation" || key === "disputes")) return COUNT[0];
  return compared.includes("waiting")
    ? { ar: "مفيش جديد في الإجازات اللي مستنياك ولا في طلباتك إنت", en: "Nothing changed in the leave waiting for you or in your own requests" }
    : { ar: "مفيش جديد في طلباتك إنت", en: "Nothing changed in your own requests" };
}

/** The pages that did not answer, by the name the menu gives them. */
function notRead(unread: readonly FinoFigureKey[]): FinoText {
  const pages = [...new Set(unread.map((key) => FINO_QUESTIONS.find((question) => question.id === FINO_FIGURE_QUESTION[key])?.p ?? ""))].filter(Boolean);
  return pages.length ? { ar: ` مقدرتش أقرا ${pages.join("، ")}.`, en: ` I could not read ${pages.join(", ")}.` } : { ar: "", en: "" };
}

/** The words round the lines. `since` is null on a person's very first day: there is nothing to compare yet. */
export function newsCard(input: { compared: readonly FinoFigureKey[]; lines: FinoNewsLine[]; show: boolean; since: string | null; today: string; unread: readonly FinoFigureKey[] }): FinoNews {
  if (!input.since) return { count: { ar: "", en: "" }, lines: [], show: false, title: { ar: "", en: "" } };
  const yesterday = daysBetween(input.since, input.today) === 1;
  const day = dayText(input.since, input.today);
  const from: FinoText = yesterday ? { ar: "من امبارح", en: "since yesterday" } : { ar: `من يوم ${day.ar}`, en: `since ${day.en}` };
  const missing = notRead(input.unread);
  const count = missing.en && !input.lines.length ? { ar: "مفيش جديد في اللي قدرت أقراه", en: "Nothing changed in what I could read" } : input.lines.length ? COUNT[Math.min(input.lines.length, NEWS_LINES)] : quiet(input.compared);
  return {
    count: { ar: `${count.ar} ${from.ar}.${missing.ar}`, en: `${count.en} ${from.en}.${missing.en}` },
    lines: input.lines,
    show: input.show,
    title: { ar: `${from.ar}`, en: `S${from.en.slice(1)}` },
  };
}

export function newsAnswer(input: { compared: readonly FinoFigureKey[]; lines: FinoNewsLine[]; since: string | null; today: string; unread: readonly FinoFigureKey[] }): FinoAnswer {
  const card = newsCard({ ...input, show: false });
  const source: FinoText = {
    ar: "بقارن أرقام النهارده بآخر يوم فتحت فيه Phoenix.",
    en: "Today's figures beside those of the last day you opened Phoenix.",
  };
  if (!input.since) {
    return buildAnswer({
      after: { ar: ["بكرة هبدأ أحكي لك يا {n}.", ""], en: ["From tomorrow I will tell you, {n}.", ""], feel: "smile" },
      head: { ar: "دي أول مرة أقرا فيها أرقامك.", en: "This is the first time I read your figures." },
      line: { ar: "من المرة الجاية هقول لك إيه اللي اتغير.", en: "From your next day on, I will tell you what changed." },
      next: ["inb", "off"],
      source,
    });
  }
  return buildAnswer({
    after: input.lines.length
      ? { ar: ["اللي مستنيك مكتوب الأول يا {n}.", ""], en: ["What waits for you comes first, {n}.", ""], feel: "smile" }
      : input.unread.length
        ? { ar: ["مش هقول لك هدوء قبل ما أقرا الباقي.", ""], en: ["I will not say all quiet before I read the rest.", ""], feel: "care" }
        : quiet(input.compared) === COUNT[0]
          ? { ar: ["هدوء يا {n}. {استمتع|استمتعي} بيه.", ""], en: ["All quiet, {n}. Enjoy it.", ""], feel: "yum" }
          : { ar: ["{اسألني|اسأليني} عن الباقي يا {n}.", ""], en: ["Ask me about the rest, {n}.", ""], feel: "smile" },
    cols: input.lines.length ? [{ ar: "إيه اللي اتغير", en: "What changed" }, { ar: "التفاصيل", en: "Details" }] : [],
    head: card.count,
    line: input.lines.length
      ? { ar: "اللي مستنيك مكتوب الأول.", en: "What waits for you comes first." }
      : input.unread.length
        ? { ar: "اسألني عن الصفحة دي لوحدها، أو جرّب بعد شوية.", en: "Ask me about that page by itself, or try again later." }
        : { ar: "الصفحات اللي بتابعها لك زي ما هي.", en: "The pages I follow for you are the same." },
    next: input.lines.length ? [...new Set(input.lines.map((line) => line.id))] : input.unread.length ? input.unread.map((key) => FINO_FIGURE_QUESTION[key]) : ["inb", "off"],
    rows: input.lines.map((line) => [
      { ar: line.ar[0], en: line.en[0] },
      { ar: line.ar[1], en: line.en[1] },
    ]),
    source,
  });
}

