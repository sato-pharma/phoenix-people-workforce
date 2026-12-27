// Market Watch — what a headline is about, by its own words. Pure, free and the same every time.
//
// Written against the real week of 17 to 23 Dec 2026: 91 Egyptian headlines with a medicine word, of which about
// half are business a marketing team follows and the rest are health advice, crime, aid and shops for sale.

import { foldText } from "./fold";
import type { NewsHeadline, NewsTopic } from "./types";

/** The letters Arabic writes joined to the front of a word. */
const JOINED = "(?:^| )(?:وال|فال|بال|كال|ال|لل|و|ف|ب|ك|ل)?";
const word = (arabic: string, english = "") => new RegExp(`${JOINED}(?:${arabic})(?: |$)${english ? `|(?:^| )(?:${english})(?: |$)` : ""}`, "u");
/** The same, for the start of a word: تصنيع, تصنيعها. */
const start = (arabic: string, english = "") => new RegExp(`${JOINED}(?:${arabic})${english ? `|(?:^| )(?:${english})` : ""}`, "u");

const MEDICINE = start("دواء|ادويه|دوائي|ادويتها|صيدل|مستحضر|مكمل|لبن الاطفال|البان الاطفال|صناعات الطبيه|مستلزمات الطبيه|علاجات", "pharma|medicine|medication|drug|supplement|infant formula|baby milk");
const EGYPT = start("مصر", "egypt");

const LEFT_OUT = start(
  "تهريب|جمارك|مزاد|غزه|فلسطين|قافله|تجميل|بيطر|اعراض|اخطاء|خاطئ|الاستخدام الامن|دون استشاره|طرق|اضرار|مخاطر|يهدد|نصائح|ارشادات|الفرق بين|نقابه|دعوي|تراخيص|اقتحام|مقتل|قتل|ضحيه|سرقه|مخدر|تريند|حسناء|لقاح جديد|يتفقد عياده|يتفقد مستشفي|يتفقد وحده|يتفقد الوحده|يتفقد المستشفي|دراسه|باحث",
  "smuggl|auction|gaza|cosmetic|veterinar|side effect|symptom|study finds|killed|narcotic|drug traffick|drug deal|drug bust",
);
const ELSEWHERE = start(
  "انجلترا|بريطاني|امريك|العراق|السودان|ليبيا|سوريا|لبنان|الاردن|السعودي|الجزائر|تونس|المغرب|اليمن|تركيا|ايران|الهند|فرنسا|المانيا|روسيا|اوكراني|اسرائيل|باكستان|الكويت",
  "england|britain|uk |u s |america|iraq|sudan|libya|syria|lebanon|jordan|saudi|algeria|tunisia|morocco|yemen|turkey|iran|india|france|germany|russia|ukrain|israel|pakistan|kuwait",
);

const SHORTAGE = start("نقص|نواقص|اختفاء|عجز|ازمه دواء|ازمه ادويه|ازمه الدواء|ازمه الادويه|توافر|توفير|توفر|متوفر|مخزون|ارصده|رصيد|تامين احتياجات", "shortage|short supply|out of stock|stockpile|availab|scarc");
const PRICE = start("سعر|اسعار|تسعير|تسعيره", "price|prices|pricing|priced");
const RECALL = start("سحب|وقف تداول|بوقف تداول|حظر|منعتها|تمنع|غير مسجل|مغشوش|غش|تشغيله|مجهوله المصدر", "recall|withdraw|counterfeit|fake|unregistered|banned|bans ");
const BUSINESS = start(
  "شركه|شركات|مصنع|مصانع|تطلق|اطلاق|طرح|استثمار|صادرات|تصدير|تصدر|استيراد|توطين|تصنيع|صناعه|صناعات|القابضه|سوق|استحواذ|توسع|اندماج|بورصه|ارباح|شراك|تعاون",
  "compan|factor|plant|launch|invest|export|import|locali|manufactur|industr|market|acqui|merger|expan|profit|partner|agreement",
);
const RAID = start("ضبط|تضبط|غلق|تشميع", "seiz|raid");
/** An official met another, praised, toured or asked: on 27 Dec 2026 half of the business headlines, and no market news. */
const OFFICIALS = start(
  "يبحث|تبحث|بحثت|يبحثان|تبحثان|يستقبل|يلتقي|سفير|نظيره|موريتاني|اندونيسيا|التشيك|البحرين|يستعرض|تعلن استعدادها|نائب|النائب|وكيل|حريصه|يتفقد|جوله تفقديه|مدبولي من",
  "ambassador|counterpart|delegation",
);

const TOUR = start("يتفقد|جوله تفقديه|يجري جوله", "tours ");

/**
 * Null: not for this screen. The headline itself must be about medicine and business; what the page says under it
 * only tells which country. `named`: it names one of our products, an ingredient of ours or a competitor.
 */
export function newsTopic(news: Pick<NewsHeadline, "title" | "about">, named: boolean): NewsTopic | null {
  const title = foldText(news.title);
  if (LEFT_OUT.test(title)) return null;
  if (ELSEWHERE.test(title) && !EGYPT.test(title)) return null;
  if (!MEDICINE.test(title) && !named) return null;
  if (PRICE.test(title)) return "price";
  if (RECALL.test(title)) return RAID.test(title) && !named ? null : "recall";
  // A member of parliament who asks about a shortage is shortage news; a tour of a hospital's store is not.
  if (SHORTAGE.test(title)) return TOUR.test(title) && !named ? null : "shortage";
  if (BUSINESS.test(title) && !RAID.test(title) && (named || !OFFICIALS.test(title))) return "competitor";
  return named ? "competitor" : null;
}

const SMALL_WORDS = new Set(["the", "and", "for", "with", "from", "علي", "الي", "عن", "من", "في", "بعد", "قبل", "خلال", "بين", "اكثر", "بعض", "هيئه", "الدواء", "المصريه", "مصر", "رئيس"]);

function storyWords(title: string): Set<string> {
  return new Set(
    foldText(title)
      .split(" ")
      .filter((item) => item.length >= 3 && !SMALL_WORDS.has(item))
      .map((item) => item.replace(/^(?:وال|فال|بال|كال|ال|لل)(?=.{3})/u, "")),
  );
}

const SAME_STORY_DAYS = 3;
const SAME_STORY_SHARE = 0.6;

/** The figures a headline carries, years left out: "أكثر من 40 مستحضرًا" is the same event in every paper that says 40. */
function storyNumbers(title: string): string[] {
  return (foldText(title).match(/(?<![\p{L}\p{N}])\d{2,}(?![\p{L}\p{N}])/gu) ?? []).filter((number) => !/^(?:19|20)\d\d$/.test(number));
}

export type Story<T> = { news: T; alsoIn: T[] };

/**
 * One event, one row, the first headline leading: within three days, headlines on one subject that share most of their
 * words, or one figure and a word. Two that carry different figures are two events.
 */
export function groupStories<T extends Pick<NewsHeadline, "title" | "publishedAt" | "source"> & { topic: NewsTopic }>(items: readonly T[]): Story<T>[] {
  const stories: (Story<T> & { words: Set<string>[]; numbers: Set<string> })[] = [];
  for (const news of [...items].sort((left, right) => left.publishedAt.localeCompare(right.publishedAt))) {
    const words = storyWords(news.title);
    const numbers = storyNumbers(news.title);
    const same = stories.find((story) => {
      if (story.news.topic !== news.topic || Date.parse(news.publishedAt) - Date.parse(story.news.publishedAt) > SAME_STORY_DAYS * 86_400_000) return false;
      const sameFigure = numbers.some((number) => story.numbers.has(number));
      // Two figures, two events: 40 medicines made cheaper are not 50 made dearer.
      if (!sameFigure && numbers.length > 0 && story.numbers.size > 0) return false;
      return story.words.some((other) => {
        const smaller = Math.min(words.size, other.size);
        const shared = [...words].filter((item) => other.has(item)).length;
        return (smaller >= 3 && shared / smaller >= SAME_STORY_SHARE) || (sameFigure && shared > 0);
      });
    });
    if (same) {
      same.alsoIn.push(news);
      same.words.push(words);
      for (const number of numbers) same.numbers.add(number);
    } else stories.push({ alsoIn: [], news, numbers: new Set(numbers), words: [words] });
  }
  return stories.map(({ alsoIn, news }) => ({ alsoIn, news }));
}
