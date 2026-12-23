/**
 * READING ONE COMMENT — what somebody wrote under a Satoslim post or ad, and what Phoenix may do about it. Pure.
 *
 * 🔴 IT ANSWERS ONLY WHAT IT UNDERSTANDS WHOLE. The reply is public business, so a comment gets the price only when the
 * WHOLE of it is a way of asking that Phoenix knows (./sentences.ts), and it is left alone only when the WHOLE of it is
 * talk that Phoenix knows (./talk.ts). Everything between the two is a person's to read. Never the other way round, a list
 * of bad words: nobody can list everything a stranger may write. The word lists here only say WHY a person reads it, and
 * stop the health, complaint and shop comments whose words do ask the price.
 *
 * The order is fixed, the safe answer first: health, then a complaint or an order already placed, then a shop, then the
 * price. Hundreds of real ways Egyptians write are pinned in
 * tests/support/satoslim-comment-corpus.ts; a shape or a word added goes there too.
 */

import { mentionsHealth } from "../whatsapp/health-words";
import { normaliseArabic } from "../whatsapp/rules";
import { asksAboutPharmacies, asksForThePrice } from "./sentences";
import { isOnlyTalk } from "./talk";

export type CommentTeamReason = "health" | "complaint" | "wholesale" | "unclear";
export type CommentVerdict =
  /** Asks the price, the details, or how and where to order, and nothing else. */
  | { action: "reply"; /** It asks whether it is in pharmacies and names no price, so that reply goes instead of the prices. */ about?: "pharmacies" }
  /** A person reads it: never an automatic answer. */
  | { action: "team"; why: CommentTeamReason }
  /** Nothing to answer. */
  | { action: "none" };

/** A longer comment is a story: it is never answered, and a person reads it. */
export const COMMENT_LONG = 220;

const wordsOf = (text: string): string[] => text.trim().split(/\s+/);

// ── A person answers these ──

/** Parts of words that make a comment a health matter, beyond the WhatsApp bot's whole words ("للحوامل", "لمرضى الضغط"). */
const HEALTH_PARTS =
  /(سكر|(?<!ا)ضغط|حامل|حوامل|رضع|رضاع|كبد|غده|قولون|جرعه|اعراض|اضرار|ضرر|مضر|(?:^| )(?:ب|هي|بي)?يضر|خطر|دواء|ادويه|علاج|مريض|مرضي|كلوي|القلب|قلبي|امراض قلب|عندي قلب|ضربات|خفقان|سيوله|فقر الدم|فقر دم|دعامه|صرع|روماتيزم|تكميم|كوليسترول|تكيس|حصو(?!ل)|قرحه|ارتجاع|فتاق|فيروس|جلوكوفاج|مونجارو|اوزمب|ساكسندا|انسولين|كورتيزون|جلطه|شرايين|سرطان|ورم|كيماوي|نقرس|اكتئاب|ادمان|مخدر|كافيين|زغلله|دوخ|دايخ|هرمون|تبويض|الدوره|الخلفه|الانجاب|الخصوبه|قيصري|والده من|لسه والده|صايم|صيام|بيسبب|بتسبب|بياثر|(?:^| )(?:ال)?حب(?:تين|ايه|ايات|ايتين)(?= |$)|(?:معمول|متكون|بيتكون|مصنوع) من|لاكتوز|(?:في|ف) الشهر (?:ال)?(?:تاني|تالت|رابع|خامس|سادس|سابع|تامن|تاسع)|الولاده|(?:^| )لحمل(?= |$)|kidney|\bharm|caffeine|lactose|بيوثر|اثار|تعبني|تعبتني|هل صحي|صحي ولا|مرخص|ترخيص|وزاره الصحه|هيئه الدوا|(?:مشكله|مشاكل|تعبان[ه]?) في|بنتي|لبنت|ابني|لابن|طفل|اطفال|مراهق|عمر(?:ي|ها|ه)(?= |$)|\d+ ?(?:سنه|سنين)|سني \d|ينفع ل(?!و )|ينفع مع|ينفع اخد|اخده (?:مع|وانا)|كام (?:حبه|حبايه|حبوب|كبسوله|قرص|مره)|سن كام|من كام سنه|(?:ال)?دكتور (?:منع|قال|كاتب)|منعني|بينيم|بيسهر|نعاس|طفح|حكه|هرش|خطور|بطني|بطنه|بطنها|قلبت علي|بتترعش|بيترعش|رعشه|شعري|شعرها|ريقي|بينشف|نشفان|جفاف|(?:محتاج|عايز|عاوز)\p{L}* (?:اسال |استشير |راي |اكلم )?(?:ال)?دكتور|رقم (?:ال)?دكتور|كام (?:\p{L}+ )?(?:في|ف) اليوم|مستشفي|اللبن|الحمام|المسموح بي|بيتقطع|(?:^| )(?:ال)?طبيب|ممنوع|منشط|تحليل|تحاليل|رياضي|(?:^| )(?:ب?ال)?حمل(?= |$)|احمل(?= |$)|جدتي|جدي (?:عنده|عايز)|ركبها|ركبتي|سقطت|لسه سقط|اجهاض|مكونات|يحتوي|بيحتوي|الماده الفعاله|سيبوترامين|sibutramine|نسيت|علي الريق|يتبلع|بيتبلع|المراره|ترهل|متسجل|استشاره|اكشف|ولدت|البيبي|دعامات|ministry of health|approved|7aba(?:y|ya)|(?:^| )(?:اخلف|بخلف)(?= |$)|معدتي|معدته|معدتها|(?:^| )دخت|سد النفس|الشهيه|بطلته|وقفته|بعد ما اوقف|الظغط|اللولب|الرحم(?!\p{L})|حقنه|قلب مفتوح|روكتان|بتوجع|بيوجع|وجعني|وجعتني|مبنامش|مش بنام|النوم طار|بتلف|diabet|breast ?feed|nursing|\bpills?\b|capsul|y(?:ea)?rs? old|how old|pregnan|heart|asthma|allerg|\bsafe\b|7amla|7amel|7amil|7aml|sokk?ar|barda3|bardaa|bared3|r[ea]da3a|\bhaml\b|7aml|y[ei]?nfa?3|dawa|ghod)/u;
const HEALTH_WHOLE = new Set(["امن", "امان", "ربو", "الربو", "السن", "ارق", "حقن", "هبوط"]);
/** "عندي ..." names a condition or an age, unless it is a question, an order or the weight itself. */
const HAVE_A_CONDITION = /(?:^| )(?:و?عندي|و?عندها|و?عنده|w? ?3and[iy]) (?!س[وؤ]ال|استفسار|اوردر|طلب|علب|خصم|كرش|وزن|زياده|دهون|سمنه|\d+ كيلو|كيلو|مشكله ان)/;
/** How to take it. Asked with nothing else, a person answers; asked beside the price, the price still goes. */
const USAGE = /(الاستخدام|الاستعمال|استخدامه|استعماله|ازاي استخدم|استخدمه ازاي|بيتاخد|يتاخد|بيتشرب|قبل الاكل|بعد الاكل|قبل النوم)/;

/** Somebody unhappy, or asking after an order already placed. A price sent to them makes it worse. */
const COMPLAINT_PARTS =
  /(نصاب|نصب|حرامي|غشاش|مغشوش|مقلب|زباله|فنكوش|محدش رد|محدش بيرد|محدش كلم|محدش اتصل|محدش تواصل|محدش عبر|محدش حل|مشكلتي|خدمه العملا|مفيش رد|ردو بقي|مبتردوش|مش بتردو|مش بيردو|(?:يرد|ترد|تردو|يردو|ردو) علي(?:ا|نا)|كلمتكم|كلمتكو|بكلمكم|مجاش|مجتش|ماجاش|وصلش|وصلنيش|وصلناش|مش وصل|(?:^| )(?:و)?مستني|مستني\p{L}* من|بقال(?:ي|ها|نا) |ناقص|فاضيه|الفاضي|مفتوحه|مكسور|لسه موصل|اتاخر|متاخر|مرتجع|استرجاع|استبدال|استبدل|(?:^| )ابدل|تبديل|ارجعه|ارجعها|ارجع (?:العلب|المنتج|الاوردر)|(?:^| )ت?رجعو(?:لي|لنا)|فلوسي|الفلوس|دفعت|(?:^| )دافع|خصمتو|شحنه(?!ا)|بتاعي|بتاعتي|شكوي|بلاغ|حمايه المستهلك|حسبي الله|حسبنا الله|حرام عليك|مفيش (?:اي )?(?:نتيجه|فايده)|مفيهوش فايده|ملوش (?:لازمه|فايده)|مالوش (?:لازمه|فايده)|مش بيجيب|ولا جرام|ولا كيلو|مش شغال|فاشل|مش (?:ال)?اصلي|كداب|كدب|كذاب|كذب|(?:ضحك|بتضحكو|بيضحكو|تضحكو) علي|متشترو|متشتريش|اوع(?:و|ي) تشتر|بلاش تشتر|محدش يشتري|انصح|بعدم شراء|تصدقو|منتهي|الصلاحيه|غير السعر|السعر غير|رفعتو|غليتو|استغلال|(?:^| )غلطت|لا حس ولا خبر|من ساعتها|اللي حصل|تجرو رجل|رجلينا|تستهبل|غيرتو|بيتغير|المندوب|خدعه|وهمي|مضروب|اتحاسبت|مقفول|اختفيتو|(?:ب|ا)?تتصلو|اتصلتو|(?:^| )رجعت|منكم تاني|مصداقي|بتمسحو|مسحتو|حذفتو|بتحذفو|بلوك|تاخير|عربون|محدش ظهر|يشتكي|بشتكي|اشتكي|طلع اي كلام|مبهدل|متبهدل|متطبق|العنوان اتبعت|(?:^| )(?:ال)?رد(?:و|ي)? علي (?:الخاص|خاص بق)|(?:ممكن|محتاج\p{L}*|عايز\p{L}*|عاوز\p{L}*|مستني\p{L}*) رد(?= |$)(?! خاص)|(?:رقم|مكان) (?:ال)?(?:شحن|شحنه|طلب|طلبي|اوردر)(?= |$)|3arboon|n?t?arg+a3|rag+a3|(?:^| )وصل(?:ت|تلي|لي|ني|تني|نا)(?= |$)|(?:^| )(?:ال)?اسوا(?= |$)|قرف|زي ما هو|بكره بكره|(?:^| )بعت(?:ت)? (?:ال)?(?:اسم|عنوان|رقم|بيانات)|(?:^| )علبتي(?= |$)|قليل الادب|بيزعق|زعق|اخر مره|ضحكتو علي|(?:^| )فاضي(?= |$)|زهقت|غير الصوره|طلبيتي|خدمه عملا|شركه الشحن|منه لله|فين الهديه|(?:ا?ت)?خصم مني|مستني\p{L}* رد|مش هتعامل|هرفع عليكم|هشتكي|rad 3al|byrod|worst|showed up|i paid|arrived|missing|waiting|et3amalt|scam|fake|fraud|refund|cancel|i ordered|my order|where is|(?:don t|never|dont) buy|no ?one|nobody|not answer|talabt|nasab|n9ab|wasal|maksor|mafesh)/u;
/** "معملش", "منفعش", "مبيوصلش": a verb said not to have happened. Under an ad it is somebody let down. */
const LET_DOWN = /(?:^| )(?:و|ف)?م(?!عندك|لهاش|الهاش|عرف)\p{L}{3,}ش(?= |$)/u;
const COMPLAINT_WHOLE = new Set(wordsOf(`
  وهم زفت طلبت طلبته طلبتها طلبتو طلبي اوردري وصل وصلت وصلني وصلتني جالي جاني بعتولي بعتلي بعتوه بعتوها بعتلكم استلمت استلمته الغي الغيه الغيت الغاء الغو نلغي يلغي تلغي تلغو اكنسل اتابع تتابعو
`));
/** "قالولي 330 والمندوب طلب 420". */
const TWO_PRICES = /\d{3}\D+\d{3}/;
/** A shop that wants a quantity: the prices of one box are the wrong answer. */
const WHOLESALE = /(جمله|gomla|موزع|توزيع|نوزع|اوزعه|(?:^| )ب?بيع (?:اون|علي)|دروب|عموله|سلسله صيدلي|خصم صيدلي|\d{2} (?:علبه|units|boxes)|dropship|وكيل|وكاله|كميات|كميه|عندي صيدلي|(?:احنا|انا|صاحب|دكتور) صيدلي|(?:^| )ل(?:ل)?صيدلي|صيدلي\p{L}* (?:عايز|عاوز|محتاج)|خصم الصيدلي|اتاجر|التجار|(?:^| )(?:ال)?تاجر|الكرتونه|كرتونه|الدسته|دسته|\d{2} قطعه|(?:^| )محل (?!\p{L}*كم)|(?:احنا|انا|عندي|عندنا|صاحب\p{L}*) (?:ال)?(?:محل|سنتر|جيم|مركز)|(?:^| )لمحل|لل(?:محلات|مراكز)|wholesale|distribut|we are a|pharmacy chain)/u;

// ── Nobody is asking ──

/** What makes a statement a question: "الشحن مجاني؟", "هل متوفر في طنطا", "متوفر ولا لا". */
const IS_A_QUESTION = /[؟?]|(?:^| )(?:هل|ياتري|يا تري)(?= |$)|ولا (?:لا|لسه|خلص|ايه|لازم)(?= |$)/;
/** Impatience beside a box or a delivery, with no price asked: most likely an order that is late. */
const PUSHING = /(?:^| )(?:بقي|بقا|بقه|بئا|ضروري|بسرعه|حالا|فورا|النهارده|دلوقتي)(?= |$)/;

// ── The little pictures ──

/** Beside a question these say nothing. Any other picture may be a joke, an insult or a child, and a person reads it. */
const FRIENDLY = new Set([..."💚❤💙💛🧡💜🤍🖤🩷💕💖💗💓♥🙏🌹🌸🌷💐🌺👀💰💵💸💲😍🥰🥺🤩✋😊🙈🙂☺😀😃😄😁🤔👍👌✨🌟⭐🔥💯🎉🛒🛍📦🚚🙋👋☝👇👆❓❔❗❕‼⁉✅➡⬇🤲♀♂"]);
const HEALTH_PICTURES = /[🤰🫃🫄🤱👶🍼💊💉🩺🩸🏥🚑🤒🤕🤢🤮🤧😷🫀🫁🧬🦠]/u;
/** Under "تحفه" or alone, somebody is unhappy. */
const ANGRY_PICTURES = /[👎😡😠🤬💩🖕😤💔😭😢😞🤮🤢🤡]/u;
const picturesOf = (raw: string): string[] => raw.match(/\p{Extended_Pictographic}/gu) ?? [];

// ── What the reply answers ──

const PRICE_WORDS = new Set(wordsOf(`
  بكام بكم بكا بكاك قداش بقداش شحال بشحال بقديه بقدايه بقام يكام بكان بكلم قديش بقديش سعر السعر السغر سعره سعرها سعرو بسعر الاسعار اسعار اسعاره اسعاركم تمن التمن تمنه تمنها ثمن الثمن ثمنه سعركم سعركو معلومات المعلومات
  تفاصيل التفاصيل تفصيل التفصيل تفاصبل التفاصبل تفصيلات عرض العرض عروض العروض خصم الخصم خصومات
  price prices cost details detail offer offers bkam bekam bikam b7am kam se3r se3ro s3r sa3r so3r el3r elsa3r else3r elso3r tafasel tafasil tfasel tfasil tafaseel tfaseel 3ard el3ard 3ord 3orod se3roh s3ro bkm bikm
`));
const ORDER_WORDS = new Set(wordsOf(`
  اطلب اطلبه اطلبها اطلبو نطلب هطلب هطلبه تطلب تشتري هشتري اشتري اشتريه اشتريها نشتري الشراء شراء حجز احجز احجزه احجزولي احجزلي نحجز اجيبه اجيبها اجيبو الاقيه الاقيها الاقي القاه للطلب احصل
  buy purchase atlob atlobo atlbo atlobha ashtry ashtery
`));
/** The order as a thing. One that exists already is for a person. */
const ORDER_NOUNS = new Set(wordsOf("الطلب طلب اوردر الاوردر order orders"));
const PRODUCT_WORDS = new Set(wordsOf("ساتوسليم ساتو سليم علبه علبتين علب العلبه العلبتين العلب المنتج منتج الكورس كورس satoslim satoslem 3elba 3elbt 3elab el3elba"));
const DELIVERY = new Set(wordsOf("شحن الشحن توصيل التوصيل بتوصلو توصلو هتوصلو هيوصل بيوصل يوصل بتشحنو تشحنو ديلفري الديلفري دليفري الدليفري دليفيري الدليفيري deliver delivery shipping shipped tawseel"));
/** Asked beside the delivery it is about an order on its way: "التوصيل امتي", "فين الشحن", "التوصيل لسه". */
const ON_ITS_WAY = /(?:^| )(?:امتي|يوم|ايام|فين|لسه|اتاكد|when)(?= |$)/;

const TRIGGERS: ReadonlyArray<ReadonlySet<string>> = [PRICE_WORDS, ORDER_WORDS, ORDER_NOUNS, PRODUCT_WORDS, DELIVERY];
const known = (word: string): boolean => TRIGGERS.some((set) => set.has(word));

/** The word without the letters Arabic writes onto it ("وبكام", "للتفاصيل"), when what is left is one of the lists above. */
function bare(word: string): string {
  if (known(word)) return word;
  const tries = [word.replace(/^[وف]/, ""), word.replace(/^و?لل/, "ال"), word.replace(/^و?ل/, ""), word.replace(/^و?بال/, "ال")];
  return tries.find((candidate) => candidate !== word && candidate.length > 1 && known(candidate)) ?? word;
}

const latinDigits = (text: string): string => text.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
/** The letters a Persian or Urdu keyboard writes for ي, ك and ه, and the joined forms some phones send. */
const oneAlphabet = (text: string): string => text.normalize("NFKC").replace(/[یې]/g, "ي").replace(/[کڪ]/g, "ك").replace(/[ھہە]/g, "ه");

const team = (why: CommentTeamReason): CommentVerdict => ({ action: "team", why });
/** "not sure": not understood in this spelling, so a person reads it unless it is only talk. */
type Reading = CommentVerdict | { action: "not sure"; why: CommentTeamReason };

function readWords(flat: string, raw: string): Reading {
  const words = flat.split(" ").map(bare);
  const has = (set: ReadonlySet<string>) => words.some((word) => set.has(word));
  const written = flat.split(" ");
  const wrote = (set: ReadonlySet<string>) => written.some((word) => set.has(word) || (word.startsWith("و") && set.has(word.slice(1))));

  if (mentionsHealth(flat) || HEALTH_PARTS.test(flat) || wrote(HEALTH_WHOLE) || HEALTH_PICTURES.test(raw)) return team("health");
  if (COMPLAINT_PARTS.test(flat) || LET_DOWN.test(flat) || wrote(COMPLAINT_WHOLE) || TWO_PRICES.test(flat)) return team("complaint");
  if (WHOLESALE.test(flat)) return team("wholesale");
  if (HAVE_A_CONDITION.test(flat)) return team("health");
  const order = has(ORDER_NOUNS);
  if (order && !/(?:لينك|رابط) (?:ال)?(?:طلب|اوردر)/.test(flat) && (words.includes("فين") || ON_ITS_WAY.test(flat) || /\d{4,}/.test(flat))) return team("complaint");

  const strong = has(PRICE_WORDS) || has(ORDER_WORDS) || /how much|ب(?:ق|ا)د ايه/.test(flat);
  // "عايزه اعرف طريقة استخدامه": how to take it, with no price beside it.
  if (!strong && !order && USAGE.test(flat)) return team("health");
  if (raw.trim().length > COMMENT_LONG) return { action: "not sure", why: "unclear" };
  const question = IS_A_QUESTION.test(raw) || IS_A_QUESTION.test(flat);
  const pharmacies = asksAboutPharmacies(flat, question);
  if (pharmacies || asksForThePrice(flat, question)) {
    if (!picturesOf(raw).every((picture) => FRIENDLY.has(picture))) return team("unclear");
    return pharmacies ? { about: "pharmacies", action: "reply" } : { action: "reply" };
  }

  // Not understood whole, so nobody is answered. An order chased with no price asked is most likely a late one.
  if (!strong && (order || (PUSHING.test(flat) && (has(PRODUCT_WORDS) || has(DELIVERY))))) return { action: "not sure", why: "complaint" };
  if (!strong && has(DELIVERY) && ON_ITS_WAY.test(flat)) return team("complaint");
  return { action: "not sure", why: "unclear" };
}

/** "ردوا" and "بتوصلوا" are written with and without the last ا; a real word that ends that way keeps it. */
const oneEnding = (flat: string): string => flat.replace(/(?<=^| )(\p{L}{2,}و)ا(?= |$)/gu, (whole, stem: string) => (/^(?:ال|و)*(?:د|ه|س)و$/.test(stem) ? whole : stem));

const typedOddly = (flat: string): string =>
  (/^(?:\p{L} ){2,}\p{L}$/u.test(flat) ? flat.replace(/ /g, "") : flat)
    .replace(/(?<=^| )بكا م(?= |$)/g, "بكام")
    .replace(/(?<=^| )(السعر|سعر|التفاصيل|بكام)(لو ?سمحت\p{L}?|ده|دا|دي|كام|يا\p{L}+)(?= |$)/gu, "$1 $2")
    .replace(/(?<=^| )(السعر|سعر)(بكام|كام|العلبه|العلبتين)(?= |$)/g, "$1 $2")
    .replace(/(?<=^| )(عايزه?|عاوزه?)(اعرف|اطلب|اشتري)(?= |$)/g, "$1 $2")
    .replace(/(?<=^| )ع(?= )/g, "علي");

/** What one comment asks for. */
export function readComment(text: string): CommentVerdict {
  // A tag ("@mona_a بكام") is a name, not a word.
  const raw = latinDigits(oneAlphabet(text)).replace(/@[\p{L}\p{N}_.]+/gu, " ");
  // "س ع ر" and "بكا م" are one word, "السعرلوسمحت" is three, and "ع الخاص" is "علي الخاص".
  // "ينفع تقولولي السعر" is manners; "ينفع" before anything else is a question about the body.
  const flat = oneEnding(typedOddly(normaliseArabic(raw)).replace(/(?<=^| )ينفع (?=(?:تقول|تبعت|اعرف|نعرف))/g, ""));
  // Pictures alone say nothing, unless one is ill or angry, or a question mark stands beside them ("💰💰؟").
  if (!flat) return HEALTH_PICTURES.test(raw) ? team("health") : /[؟?]/.test(raw) || ANGRY_PICTURES.test(raw) ? team("unclear") : { action: "none" };
  // "بكااااام" and "السعررر": three or more of a letter are one, and so are two, which costs a real double letter
  // ("اللي") nothing, because every spelling is read and the safer reading wins.
  const forms = [...new Set([flat, flat.replace(/(\p{L})\1{2,}/gu, "$1"), flat.replace(/(\p{L})\1+/gu, "$1")])];
  // "ب كام" and "b kam" are one word.
  const readings = forms.map((form) => readWords(form.replace(/(?<=^| )(و?ب)ي? (?=(?:كام|كم)(?: |$))/g, "$1").replace(/(?<=^| )be? kam(?= |$)/g, "bkam"), raw));
  // "Not sure" comes last: one spelling with every word known is a comment Phoenix understood.
  const found = (["team", "reply", "not sure"] as const).flatMap((action) => readings.filter((reading) => reading.action === action))[0];
  if (found && found.action !== "not sure") return found;
  // 🔴 LEFT ALONE ONLY WHEN EVERY WORD IS KNOWN TO BE TALK. Whatever Phoenix does not know, a person reads.
  if (!/[؟?]/.test(raw) && !ANGRY_PICTURES.test(raw) && forms.some((form) => isOnlyTalk(form, raw))) return { action: "none" };
  return team(found?.why ?? "unclear");
}

/**
 * A comment the rules did not understand, which the two readings (./readings.ts) may look at. A long story and a picture
 * Phoenix does not know (a joke, an insult, a child) stay a person's to read, and so does whatever has no word in it.
 * 🔴 So does a word typed in English letters that Phoenix does not know: "a3rad" is side effects (أعراض), and both models read
 * "se3ro kam w fe a3rad?" as a question about offers (measured 23 Dec 2026).
 */
export function worthReadingAgain(text: string): boolean {
  const verdict = readComment(text);
  return verdict.action === "team" && verdict.why === "unclear" && text.trim().length <= COMMENT_LONG && /\p{L}{2}/u.test(text) && picturesOf(text).every((picture) => FRIENDLY.has(picture)) && englishLettersKnown(text);
}

/** Every word typed in English letters ("bkam", "satoslim") is one of the words the reply answers. A tag is a name. */
function englishLettersKnown(text: string): boolean {
  const words = oneAlphabet(text).toLowerCase().replace(/@[\p{L}\p{N}_.]+/gu, " ").match(/[a-z0-9']*[a-z][a-z0-9']*/g) ?? [];
  return words.every(known);
}
