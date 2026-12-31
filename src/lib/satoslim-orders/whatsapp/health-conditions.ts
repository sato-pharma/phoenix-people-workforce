// Which of the six approved health answers a buyer's own words ask for (owner, 31 Dec 2026: "Send the six answers").
//
// 🔒 IT ONLY PICKS AN ANSWER, IT NEVER WRITES ONE. It is asked after the bot already knows the message is a medical
// question (rules.ts `parseAsk`, or the AI reading in smart.ts). A condition it cannot name gets the doctor's page, as
// before: a dose, a result, an age, a side effect the buyer is already having.
//
// It reads the text as `normaliseArabic` leaves it (ة→ه, أإآ→ا, ى→ي, no punctuation). Pure, and no import from rules.ts,
// which imports this file.

import type { SatoslimHealthKey } from "../health-answers";

/** و / ف, then ال / لل / بال / ل / ب, in front of an Arabic word. */
const whole = (words: string): RegExp => new RegExp(`^(?:[وف]?(?:لل|بال|ال|ل|ب)?)(?:${words})$`);

const PREGNANCY = whole("حامل|حوامل|حمل|حملي|pregnan[a-z]*|7amel|7aml|hamel");
const BREASTFEEDING = whole("رضاعه|رضاعتي|مرضعه|مرضع|مرضعات|رضيع|رضيعه|رضع|ارضع|ترضع|راضع|breastfe[a-z]*|nursing|lactat[a-z]*|barda3|brda3");
const LIVER = whole("كبد|كبدي|كبده|كبدها|كبديه|تليف|liver|hepat[a-z]*");
const KIDNEY = whole("كلي|كليتي|كلاوي|كلوي|كلويه|kidneys?|dialysis|renal");
const SUGAR = whole("سكر|سكري|diabet[a-z]*|sokk?ar|elsokk?ar");
const INSULIN = whole("انسولين|insulin");
const PRESSURE = whole("ضغط|ضغطي|pressure|hypertension|daght|eldaght");
const OTHER = whole(
  "غده|غدد|درقيه|معده|معدتي|معدته|معدتها|قولون|قولوني|قرحه|سرطان|ورم|اورام|انيميا|حساسيه|ربو|صرع|اكتئاب|كوليسترول|كولسترول|جلطه|جلطات|سيوله|تكيس|تكيسات|هرمون|هرمونات|" +
    "روماتيزم|روماتويد|نقرس|قسطره|دعامه|تكميم|جراحه|مريض|مريضه|مرضي|مرض|امراض|مزمن|مزمنه|ادويه|" +
    "thyroid|cancer|stomach|colon|allerg[a-z]*|asthma|epilep[a-z]*|cholesterol|anemia|anaemia|surgery|chronic|illness|disease|medicines|medications?",
);
const HEART = whole("قلب|heart");
const OPERATION = whole("عمليه|عمليات");
const MEDICINE = /^(?:دوا|دواء|علاج|ادويه|برشام|حبوب|مسكن|مسكنات|كورتيزون|medicine)$/;
const TAKES = /^و?(?:باخد|بخد|باخذ|بتاخد|باستعمل|بستعمل|باستخدم|بستخدم|بتعاطي|taking|take)$/;

/** "المبلغ الكلي" is the total, not a kidney. */
const TOTAL_OF = new Set(["المبلغ", "السعر", "الاجمالي", "اجمالي", "الحساب", "العدد", "المجموع", "التمن", "الثمن"]);
/** "عمليه الدفع" is a payment, not an operation. */
const NOT_AN_OPERATION = /^(?:ال)?(?:دفع|شراء|توصيل|شحن|طلب|بيع|تاكيد|حجز)$/;
const FROM_THE_HEART = new Set(["من", "حبيب", "حبيبه", "حبيبت", "حبيبة"]);

/** "ضغط علي الطلب بالخطا" is a press by mistake, not blood pressure ... */
const PRESSED_ON = /^(?:علي|ع|عليه|عليها|زر|الزر|زرار|الزرار|الطلب|تاكيد|التاكيد|غلط|بالغلط|خطا|بالخطا|هنا)$/;
/** ... unless the buyer has it, or takes something for it. */
const HAS_IT = /^و?(?:عندي|عنده|عندها|عندنا|مريض|مريضه|لمريض|لمريضه|مرضي|لمرضي|مرض|دوا|دواء|علاج|حبوب|برشام|ارتفاع)$/;

const wordsOf = (flat: string): string[] => flat.split(" ").filter(Boolean);
const isAPress = (words: string[], at: number): boolean => PRESSURE.test(words[at]!) && PRESSED_ON.test(words[at + 1] ?? "") && !HAS_IT.test(words[at - 1] ?? "");

/** The text without a "ضغط" that means pressing a button, so a mis-tap is never read as an illness. Pure. */
export function withoutAPress(flat: string): string {
  const words = wordsOf(flat);
  return words.filter((_word, at) => !isAPress(words, at)).join(" ");
}

function named(words: string[], at: number): SatoslimHealthKey | null {
  const word = words[at]!;
  const before = words[at - 1] ?? "";
  const after = words[at + 1] ?? "";
  if (PREGNANCY.test(word)) return "pregnancy";
  if (BREASTFEEDING.test(word) || (word === "breast" && after.startsWith("feed"))) return "breastfeeding";
  if (LIVER.test(word) || (/^و?في?رو?س$/.test(word) && /^(?:سي|c)$/.test(after))) return "liver";
  if (KIDNEY.test(word)) return TOTAL_OF.has(before) ? null : "kidney";
  if (SUGAR.test(word)) return before === "يا" ? null : "diabetes";
  // Insulin resistance is not diabetes: the answer for any other condition is the exact one.
  if (INSULIN.test(word)) return /^و?(?:ال)?مقاومه$/.test(before) ? "other" : "diabetes";
  if (PRESSURE.test(word)) return "diabetes";
  if (HEART.test(word)) return FROM_THE_HEART.has(before) ? null : "other";
  if (OPERATION.test(word)) return NOT_AN_OPERATION.test(after) ? null : "other";
  if (OTHER.test(word)) return "other";
  if (MEDICINE.test(word) && TAKES.test(before)) return "other";
  return null;
}

/** "معنديش ضغط ولا سكر", "مش حامل": a condition the buyer says they do NOT have. */
const NOT = new Set(["مش", "مو", "ليس", "لست", "no", "not"]);
const HAS_NONE = new Set(["معنديش", "ماعنديش", "معندهاش", "معندوش", "مفيش", "مافيش", "بدون", "without"]);
const HAS = /^و?(?:عندي|عنده|عندها|مريض|مريضه|باخد|بخد|انا)$/;

function denied(words: string[], at: number, deniedBefore: boolean): boolean {
  if (NOT.has(words[at - 1] ?? "")) return true;
  if (deniedBefore && words[at - 1] === "ولا") return true;
  for (let back = at - 1; back >= Math.max(0, at - 6); back -= 1) {
    if (HAS.test(words[back]!)) return false;
    if (HAS_NONE.has(words[back]!)) return true;
  }
  return false;
}

/**
 * A side effect the buyer is having ("الدوا عمل لي حساسيه", "بعد ما اخدته جالي مغص"). None of the six answers is for
 * that: they speak to somebody who has not taken it yet.
 */
const HAVING_A_SIDE_EFFECT =
  /(?:^| )(?:عملي|عمللي|عملتلي|عمل لي|عملت لي|عاملي|عامللي|سببلي|سبب لي|تعبني|تعبتني|(?:من ساعه|من يوم|من وقت|بعد|لما) ما? ?(?:اخدت|خدت)[^ ]*|(?:جالي|جاتلي|جاني|حصلي|حصل لي) .*(?:منه|منها|من (?:الدوا|الدواء|المنتج|العلاج|الحبوب|البرشام|ساتوسليم)))(?: |$)/;

/** What a buyer feels after taking something, as normaliseArabic leaves it. */
const SYMPTOM = whole(
  "مغص|ترجيع|بستفرغ|استفراغ|غثيان|دوخه|دايخ|دايخه|اسهال|امساك|طفح|هرش|حكه|تورم|خفقان|هبوط|زغلله|حرقان|حموضه|صداع|وجع|بيوجعني|بتوجعني|واجعني|وجعاني|تعبت|تعبني|تعبتني|تعبان|تعبانه|" +
    "nausea|vomit[a-z]*|dizz[a-z]*|rash|itch[a-z]*|diarrh[a-z]*|headaches?|palpitations?",
);

/**
 * True when the buyer may be telling us the product did not agree with them. 🔴 WIDE ON PURPOSE: it answers nobody, it only
 * keeps the reorder reminder (reorder.ts) from being sent, so a word too many costs one message that is not sent. Pure.
 */
export function reportsSideEffect(flat: string): boolean {
  const text = withoutAPress(flat);
  return HAVING_A_SIDE_EFFECT.test(text) || wordsOf(text).some((word) => SYMPTOM.test(word));
}

/** The conditions the buyer names, each once, in the order they wrote them. Empty when none can be named. Pure. */
export function healthConditionsIn(flat: string): SatoslimHealthKey[] {
  const text = withoutAPress(flat);
  if (!text || HAVING_A_SIDE_EFFECT.test(text)) return [];
  const words = wordsOf(text);
  const found: SatoslimHealthKey[] = [];
  let deniedBefore = false;
  words.forEach((_word, at) => {
    const key = named(words, at);
    if (!key) return;
    deniedBefore = denied(words, at, deniedBefore);
    if (!deniedBefore && !found.includes(key)) found.push(key);
  });
  return found;
}

/** The three answers that say "do not take it", first. */
export const DO_NOT_TAKE_IT: readonly SatoslimHealthKey[] = ["pregnancy", "breastfeeding", "liver"];

/**
 * Which answers go for what the buyer named. "Do not take it" stands alone, whatever else they have; "any other
 * condition" goes only when nothing nearer was named; kidney and diabetes together get both. Pure.
 */
export function healthAnswersFor(conditions: readonly SatoslimHealthKey[]): SatoslimHealthKey[] {
  const stop = DO_NOT_TAKE_IT.find((key) => conditions.includes(key));
  if (stop) return [stop];
  const near = conditions.filter((key) => key !== "other");
  return near.length > 0 ? near : conditions.slice(0, 1);
}
