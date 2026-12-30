/**
 * Which of the rep's own customers a sentence is about, and what it asks about them. Pure, with no AI.
 *
 * On 28 Dec 2026 a rep asked about six doctors by name («قبل اخر مرة لوائل بكير امتى», «اخر زيارة لدكتور الباهي
 * امتى») and was told eight times to type the customer's name: a name was found only when it stood alone in the box.
 */
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { samePersonNameWord } from "@/lib/phoenix-crm/signboard-name-spelling";

const CUSTOMER_KEY = "customer:";

/** What is asked about a customer. The answer is the same card; its headline and its first line follow the question. */
export const CUSTOMER_ASPECTS = ["last", "before", "said", "hours", "next", "count", "where", "class"] as const;
export type CustomerAspect = (typeof CUSTOMER_ASPECTS)[number];

export const isCustomerKey = (key: string): boolean => key.startsWith(CUSTOMER_KEY);
export const customerKey = (id: string, aspect: CustomerAspect = "last"): string => `${CUSTOMER_KEY}${id}${aspect === "last" ? "" : `.${aspect}`}`;

/** Null for a key that names no customer, or asks something he does not answer. */
export function readCustomerKey(key: string): { aspect: CustomerAspect; id: string } | null {
  if (!isCustomerKey(key)) return null;
  const [id, aspect = "last", ...more] = key.slice(CUSTOMER_KEY.length).split(".");
  const known = CUSTOMER_ASPECTS.find((entry) => entry === aspect);
  return id && known && !more.length ? { aspect: known, id } : null;
}

// ── the words ───────────────────────────────────────────────────────────────────────────────────

/** The module's own spelling of a name; then عبد and ابو joined to their second half, and a hamza on its seat let go. */
const fold = (text: string): string =>
  customerNameKey(text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)))
    .replace(/ئ/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ء/g, "")
    .replace(/(^| )([لبو]?(?:عبد|ابو|ام)) (?=\S)/g, "$1$2");
const wordsOf = (text: string): string[] => fold(text).split(" ").filter(Boolean);
const bare = (word: string): string => (/^ال.../.test(word) ? word.slice(2) : word);

/** Everything people write around the name: the question itself. Never a part of the name being looked for. */
const AROUND = new Set(
  wordsOf(
    `اخر آخر الاخيرة اخيرة مرة مرات مرتين زيارة زياره زيارات زيارتي زياراتي زيارته زيارتها الزيارة الزيارات زرت زرته زرتها زورت زورته زورتها زارت ازور ازوره ازورها هزور هزوره هزورها روحت رحت رحتله روحتله روحتلها
    امتى امتي إمتى متى قبل قبلها قبله اللي الي فات فاتت الجاية جاي الجاي القادمة مواعيد ومواعيد المواعيد مواعيده مواعيدها ميعاد ميعاده معاد معاده وقت اوقات الساعة عيادة عياده العيادة عيادته عيادتها فاتح فاتحة بيفتح بتفتح شغال شغالة موجود موجودة متواجد متواجدة بيستقبل
    يوم اليوم ايام أيام النهاردة النهارده انهاردة بكرة امبارح الاسبوع اسبوع الشهر شهر ده دي دا دول
    دكتور دكتورة لدكتور لدكتورة للدكتور للدكتورة الدكاترة دكاترة دكتر عميل العميل عملاء العملاء عميلي زبون
    ايه إيه اية هي هو هى فيها فيه عنده عندها ليه له كان كانت كام كم هل فين منين مين ليه لي ليا انا انت عن على علي في من مع لحد لغاية عايز عايزة اعرف عاوز عاوزة ممكن قولي قول قوللي قلي هات هاتلي وريني كل حاجة معلومات بيانات تفاصيل
    معاي معايا معانا عندي عندنا بتاعي بتاعتي مش راضي راضية
    مكان مكانه عنوان عنوانه بريك البريك كلاس الكلاس كلاسه تصنيف خطة الخطة خطتي بلان البلان نازل نازلة
    منتج المنتج منتجات المنتجات عرضت عرضتله قلت قلتله قولتله قولت كلمته كلمتها اتكلمت اتكلمنا
    ناقص ناقصه فاضل فاضله محتاج محتاجة فريكونسي الفريكونسي عدد يا لو سمحت
    last latest visit visits visited visiting when did do does i me my we was were is are the a an to of for in on at by with and or see seen saw meet met before previous prior time times one
    hours hour open opens opening clinic clinics day days today tomorrow yesterday week month this that next plan planned
    what which who where how many much customer customers client clients doctors it about tell show give details detail info information please want know
    address place brick class grade product products detailed discussed said talk talked frequency need needs left still count number`,
  ),
);
/** Words that say the sentence is about one customer's visits or clinic, whoever that is. */
const ABOUT_A_VISIT = /(زيار|زرت|زورت|زور|روحت|مواعيد|ميعاد|معاد|عياد|visit|clinic|last seen|see )/;

/** How or why is another question: «ازاي افتح الزيارة بالبصمه» names nobody. */
const HOW_OR_WHY = /(^| )(ازاي|ازي|كيف|ليه|how|why)( |$)(?!many)/;

/** A word with the small letters that stand before a name taken off: «لوائل», «بالجندي», «للباهي». */
const readings = (word: string): string[] => {
  const all = [word, bare(word)];
  for (const from of [word, bare(word)]) {
    if (/^لل.../.test(from)) all.push(from.slice(2));
    if (/^[لبوفك]../.test(from)) all.push(from.slice(1), bare(from.slice(1)));
  }
  return [...new Set(all)];
};

/** «دكتور كشك», «لدكتورة هناء», "Dr Wael": the word after it is a name. */
const TITLED = /(^|\s)(ل|لل|ال|ب|بال)?(د|دكتور|دكتورة|دكتوره|dr|doctor)\.?\s+\S/i;

/** «علي» and «والي» are names, and small words too. */
const NAMES_TOO = new Set(["علي", "لعلي", "والي"]);
/** «دكتور», «صيدلية»: what comes next is a name whatever it is. */
const BEFORE_A_NAME = /^([لب]|لل|ال)?(دكتوره?|صيدليه|dr|doctor)$/;
const PRONOUN = /^(?:s?h[e]|h(?:i[ms]|ers?))$/;
const isAround = (word: string): boolean => AROUND.has(word) || PRONOUN.test(word) || NAMES_TOO.has(word) || (/^[لبوف].../.test(word) && AROUND.has(word.slice(1)));

/** One letter wrong, missing, extra, or two that changed places. */
function oneLetterApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  if (a.length !== b.length) return a.length > b.length ? a.slice(at + 1) === b.slice(at) : a.slice(at) === b.slice(at + 1);
  return a.slice(at + 1) === b.slice(at + 1) || (a[at] === b[at + 1] && a[at + 1] === b[at] && a.slice(at + 2) === b.slice(at + 2));
}

/** How surely a typed word is this word of a name: 1 the same, less for a slip, 0 not at all. `half`: it is still being typed. */
function likeness(typed: string, name: string, half: boolean): number {
  let best = 0;
  for (const word of readings(typed)) {
    if (word === name || word === bare(name)) return 1;
    if (word.length > 1 && samePersonNameWord(word, name)) best = Math.max(best, 0.95);
    else if (half && word.length > (word === typed || word === bare(typed) ? 1 : 3) && name.startsWith(word)) best = Math.max(best, word.length > 2 ? 0.9 : 0.75);
    else if (word.length > 2 && bare(name).length > 2 && oneLetterApart(word, bare(name))) best = Math.max(best, word.length > 4 ? 0.7 : 0.5);
  }
  return best;
}

// ── the customers ───────────────────────────────────────────────────────────────────────────────

export type NamedCustomers<T> = {
  /** What is asked about them. */
  aspect: CustomerAspect;
  /** Who it can be, the likeliest first. */
  customers: T[];
  /** `sure`: every word of the name is on the list. `near`: no name is exactly this one. `none`: a name nobody has. */
  match: "near" | "none" | "sure";
  /** The name as it was typed. */
  name: string;
};

export type CustomerFinder<T> = (typed: string) => NamedCustomers<T> | null;

/** Prepared once for the whole list, then asked on every key pressed. `isAsked`: the word belongs to one of his questions. */
export function customerFinder<T extends { name: string }>(list: readonly T[], isAsked: (word: string) => boolean = () => false): CustomerFinder<T> {
  const known = list.map((customer) => ({ customer, whole: fold(customer.name), words: wordsOf(customer.name) }));
  const every = [...new Set(known.flatMap(({ words }) => words))];
  const heldBy = new Map<string, number>();
  for (const { words } of known) for (const word of new Set(words)) heldBy.set(word, (heldBy.get(word) ?? 0) + 1);
  // A family name one customer has says far more than محمد, which forty have.
  const weight = (count: number) => Math.log(1 + (known.length + 1) / Math.max(count, 0.5));

  return (typed) => {
    const text = typed.trim();
    if (!text || !known.length) return null;
    const all = wordsOf(text);
    // A customer whose name holds one of the question's own words («عيادة النور») is found by the rest of it.
    // «علي» is a name beside another word of the name, and the word "on" anywhere else; «آية» is not «إيه».
    const besideName = (index: number) => all.length === 1 || BEFORE_A_NAME.test(all[index - 1] ?? "") || !isAround(all[index - 1] ?? all[1]);
    const called = /(^|\s)[لب]?(آي[ةه]|اية)(\s|$)/.test(text);
    const asked = all.filter((word, index) => (!isAround(word) || word === "لعلي" || (NAMES_TOO.has(word) && besideName(index)) || (called && /^[لب]?ايه$/.test(word))) && (word.length > 1 || /\d/.test(word)));
    if (!asked.length) return null;
    const titled = TITLED.test(text);
    const elsewhere = !titled && asked.every(isAsked);
    const aspect = customerAspect(text);
    const spoken = text.split(/\s+/).filter((word) => wordsOf(word).some((part) => asked.some((entry) => entry === part || (part.length > 2 && entry.includes(part))))).join(" ");

    const typing = /\S$/.test(typed) ? all[all.length - 1] : null;
    const heard = asked.map((word) => {
      const like = new Map<string, number>();
      for (const name of every) {
        const score = likeness(word, name, word === typing);
        if (score) like.set(name, score);
      }
      return { like, weight: weight([...like].reduce((sum, [name, score]) => sum + (score >= 0.75 ? heldBy.get(name) ?? 0 : 0), 0)), word };
    });
    const most = heard.reduce((sum, entry) => sum + entry.weight, 0);
    const ranked = known
      .map(({ customer, whole, words }) => {
        const parts = heard.map(({ like }) => Math.max(0, ...words.map((name) => like.get(name) ?? 0)));
        const score = parts.reduce((sum, part, index) => sum + part * heard[index].weight, 0) / most;
        // The name opens with the words typed, in their order: «محمد علي» is محمد علي before he is احمد محمد علي.
        let opens = 0;
        while (opens < heard.length && (heard[opens].like.get(words[opens] ?? "") ?? 0) >= 0.75) opens += 1;
        return { customer, opens, parts, score, sure: parts.every((part) => part >= 0.75), whole };
      })
      .filter(({ parts, score }) => score >= 0.4 && parts.some((part) => part >= 0.7 || (part >= 0.5 && asked.length > 1) || (part >= 0.5 && ABOUT_A_VISIT.test(fold(text)))))
      .sort((a, b) => Number(b.sure) - Number(a.sure) || Math.round(b.score * 20) - Math.round(a.score * 20) || b.opens - a.opens || b.score - a.score || a.whole.localeCompare(b.whole));

    const sure = ranked.filter((entry) => entry.sure);
    // «اجازة» or «التارجت» is a question of his even where a customer's name holds the same word.
    if (sure.length && !(elsewhere && !sure.some(({ whole }) => whole === fold(text)))) return { aspect, customers: sure.map(({ customer }) => customer), match: "sure", name: spoken };
    if (asked.length > 4 || elsewhere || HOW_OR_WHY.test(fold(text)) || !(titled || ABOUT_A_VISIT.test(fold(text)))) return null;
    const near = ranked.slice(0, 5).map(({ customer }) => customer);
    return { aspect, customers: near, match: near.length ? "near" : "none", name: spoken };
  };
}

/** What the words ask about the customer. The last visit is what a name alone means. */
export function customerAspect(typed: string): CustomerAspect {
  const text = fold(typed);
  if (/(قبل (ال)?اخر|قبل الاخير|قبل كده|اللي قبل|الي قبل|before (the |my )?last|(second|2nd) (to )?last|previous|prior)/.test(text)) return "before";
  if (/(منتج|عرضت|قلت|قولت|كلمت|اتكلم|product|detailed|discuss|said|talk)/.test(text)) return "said";
  if (/(^| )(اخر|last|latest)( |$)/.test(text)) return "last";
  if (/(^| )(فين|منين|مكانه|عنوان|عنوانه|where|address)( |$)/.test(text)) return "where";
  if (/(مواعيد|ميعاد|معاد|اوقات|فاتح|بيفتح|بتفتح|شغال|موجود|متواجد|بيستقبل|عياد|hour|open|clinic)/.test(text)) return "hours";
  if (/(خطه|خطتي|بلان|نازل|هزور|ازور|الجاي|plan|next)/.test(text)) return "next";
  if (/(كام مره|كام زيار|عدد|مرات|ناقص|فاضل|محتاج|فريكونسي|frequency|how many|times|need|left|count)/.test(text)) return "count";
  if (/(^| )(مكان|بريك|البريك|brick|place)( |$)/.test(text)) return "where";
  if (/(كلاس|تصنيف|class|grade)/.test(text)) return "class";
  return "last";
}
