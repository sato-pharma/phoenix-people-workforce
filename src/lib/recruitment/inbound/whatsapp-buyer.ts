/**
 * A BUYER who writes to a hiring WhatsApp number: where is it sold, where is my order, how do I take it.
 *
 * WHY THIS EXISTS (owner, 23 Dec 2026: "Yes, alert me"). People who want a product write to the hiring numbers too. The
 * bot took every one of them for an applicant and asked for a CV: seven real buyers on the HR number between 30 Sep and
 * 20 Dec 2026, among them a customer whose order had arrived one box short and one who wanted to know where to buy.
 * Nobody in the company was told that a customer was waiting.
 *
 * It only decides that a message READS like a buyer's. What the sender is told is unchanged, the message goes on through
 * the recruitment pipeline exactly as before, and a person reads the words and answers (whatsapp-buyer-alert.ts).
 *
 * 🔴 EVERY WORD BELOW WAS TRIED ON THE REAL CHATS FIRST (16,261 inbound messages, 23 Dec 2026): it stays only if buyers
 * write it and applicants do not. The words that look right and are wrong: "متاح" is mostly "is the job still open",
 * "الطلب وصل" and "استلام الطلب" can be a job application, "طالب" is a student, "مبيعات" is the job itself, "العلب" is a
 * box printer selling to us. An applicant flagged as a buyer teaches the reader to ignore the alert, so before adding a
 * word, run it over the real messages again.
 *
 * Keywords and not AI, for the same reasons as classifyTextOnlyEnquiry: inspectable in a diff, pinned by a test, and it
 * runs on every message. Pure: no imports, so the unit suite reads it without a database.
 */

/** One spelling for Arabic typed on a phone, no punctuation, one space at each end so a rule can ask for a whole word. */
function normalize(text: string | null | undefined): string {
  const folded = String(text ?? "")
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىی]/g, "ي")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return folded ? ` ${folded} ` : "";
}

const WANTING = "(?:عايز|عايزه|عاوز|عاوزه|اريد|ابغي|حابب|حابه|محتاج|محتاجه|ممكن)";

const BUYER_RULES: ReadonlyArray<RegExp> = [
  // Their order: "الغي الاوردر", "طلبت اوردار من الموقع".
  / (?:ال)?(?:اوردر|اوردار|اورد|اردر) /u,
  / (?:my order|i ordered|cancel the order) /u,
  / (?:الغي|الغاء|لغيت|هلغي|ازود) الطلب /u,
  / المنتج (?:اتاخر|متاخر|موصلش|مجاش) /u,
  / (?:شحن مجاني|مصاريف الشحن|متاح الشحن) /u,
  // The box in their hand, or the one they want: "كنت طالب ٢ علبه", "٣ علب". Never the bare plural, which printers sell.
  / (?:و|ال)?(?:علبه|علبتين|عبوه|عبوتين) /u,
  /\p{N} ?علب /u,
  / (?:جبت|اشتريت) .{0,20}منكم /u,
  // Where is it sold, or I want to buy it.
  / (?:اين|فين|منين|ازاي|كيف) .{0,20}(?:يباع|تباع|بيتباع|بتتباع|اشتري|اشتريه|اشتريها|نشتري) /u,
  / (?:يباع|تباع|بيتباع|بتتباع) .{0,20}(?:اين|فين|منين) /u,
  new RegExp(` ${WANTING} (?:اشتري|اشتريه|اشتريها|شراء) `, "u"),
  / (?:where can i (?:buy|get|find) (?:it|this|your)|want to buy|how can i buy) /u,
  // What it costs.
  / بكام /u,
  / سعر (?:المنتج|الدواء|الدوا|ساتوسليم) /u,
  // How it is taken and what it does: "بيخسس قد ايه ويتاخد امتي".
  / (?:بيخسس|يخسس|بتخسس) /u,
  / و?(?:طريقه|كيفيه) (?:الاستخدام|الاستعمال) /u,
  / الجرعه /u,
  / (?:اعراض|اعرض) جانبيه /u,
  / (?:ساتوسليم|satoslim) .{0,40}(?:مناسب|ينفع|متاح|متوفر|price|available) /u,
  / (?:هل|عايز|عايزه|عاوز|عاوزه) .{0,20}(?:ساتوسليم|satoslim) /u,
  // Looking for a medicine: "وأبحث عن منتج دوائي".
  / و?(?:ابحث عن|بدور علي|looking for|looking for a) (?:منتج دوائي|دواء|دوا|علاج|medicine|treatment) /u,
  // Wants our sales people to explain the products, or wants to sell them for us.
  / (?:اتواصل|التواصل|تواصل|اكلم) .{0,25}(?:المبيعات|مبيعات|مندوب) .{0,40}(?:المنتجات|منتجاتكم|المنتج) /u,
  / ك?(?:وكيل|وكلاء|موزع|موزعين) (?:معتمد |معتمدين |حصري )?(?:لكم|لمنتجاتكم|لشركتكم) /u,
];

/** Somebody describing their own work or the job, or selling boxes to us. Whatever else it says, it is not a buyer. */
const NOT_A_BUYER =
  / (?:(?:و|ال|لل)?(?:خبره|وظيفه|تقديم|مرتب|راتب|سيره|صيدليات|طباعه)|cv|c v|resume|experience|vacancy|salary|packaging) /u;

/** Does this read like a buyer's message? */
export function isBuyerMessage(text: string | null | undefined): boolean {
  const words = normalize(text);
  return words !== "" && !NOT_A_BUYER.test(words) && BUYER_RULES.some((rule) => rule.test(words));
}

/**
 * "Is it available?" and nothing more ("هل متاح"). On its own it is an applicant asking about the job, so it never makes
 * a buyer. Beside a photo that is not a CV it is somebody asking about the thing in the photo (20 Dec 2026).
 */
const AVAILABILITY_ONLY =
  /^ (?:(?:السلام|عليكم|لو|سمحت|سمحتم|من|فضلك|هل|هو|ده|دي|هذا|المنتج|لسه|is|it|this|still) )*(?:متاح|متاحه|متوفر|متوفره|موجود|موجوده|available) (?:(?:عندكم|لديكم|ده|دي|هذا|المنتج|حاليا|now) )*$/u;

export function asksOnlyIfAvailable(text: string | null | undefined): boolean {
  return AVAILABILITY_ONLY.test(normalize(text));
}
