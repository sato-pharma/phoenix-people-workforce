/**
 * READING ONE COMMENT — what somebody wrote under a Satoslim post or ad, and what Phoenix may do about it. Pure.
 *
 * 🔴 IT ANSWERS ONLY WHAT IT UNDERSTANDS WHOLE. The reply is public business, so the list of words is CLOSED: a comment
 * gets the price only when it asks for it AND Phoenix knows every single word in it. A price word beside a word Phoenix
 * does not know ("بكام لبنت 13", "السعر بيتغير لما ...") goes to a person. Never the other way round, a list of bad words:
 * nobody can list everything a stranger may write (23 Dec 2026, the deep audit: the first reader answered 113 of 266
 * comments it should have left alone).
 *
 * The order is fixed, the safe answer first: health, then a complaint or an order already placed, then a shop, then
 * "nobody asked", then the price. Some 600 real ways Egyptians write are pinned in
 * tests/support/satoslim-comment-corpus.ts; a word added here goes there too.
 */

import { mentionsHealth } from "../whatsapp/health-words";
import { normaliseArabic } from "../whatsapp/rules";

export type CommentTeamReason = "health" | "complaint" | "wholesale" | "unclear";
export type CommentVerdict =
  /** Asks the price, the details, or how and where to order, and nothing else. */
  | { action: "reply" }
  /** A person reads it: never an automatic answer. */
  | { action: "team"; why: CommentTeamReason }
  /** Nothing to answer. */
  | { action: "none" };

/** A longer comment is a story, not a question about the price. */
export const COMMENT_LONG = 220;

const wordsOf = (text: string): string[] => text.trim().split(/\s+/);

// ── A person answers these ──

/** Parts of words that make a comment a health matter, beyond the WhatsApp bot's whole words ("للحوامل", "لمرضى الضغط"). */
const HEALTH_PARTS =
  /(سكر|(?<!ا)ضغط|حامل|حوامل|رضع|رضاع|كبد|غده|قولون|جرعه|اعراض|اضرار|ضرر|مضر|(?:^| )(?:ب|هي|بي)?يضر|خطر|دواء|ادويه|علاج|مريض|مرضي|كلوي|القلب|قلبي|امراض قلب|عندي قلب|ضربات|خفقان|سيوله|فقر الدم|فقر دم|دعامه|صرع|روماتيزم|تكميم|كوليسترول|تكيس|حصو|قرحه|ارتجاع|فتاق|فيروس|جلوكوفاج|مونجارو|اوزمب|ساكسندا|انسولين|كورتيزون|جلطه|شرايين|سرطان|ورم|كيماوي|نقرس|اكتئاب|ادمان|مخدر|كافيين|زغلله|دوخ|هرمون|تبويض|الدوره|الخلفه|الانجاب|الخصوبه|قيصري|والده من|لسه والده|صايم|صيام|بيسبب|بتسبب|بياثر|بيوثر|اثار|تعبني|تعبتني|هل صحي|صحي ولا|مرخص|ترخيص|وزاره الصحه|هيئه الدوا|(?:مشكله|مشاكل|تعبان[ه]?) في|بنتي|لبنت|ابني|لابن|طفل|اطفال|مراهق|عمر(?:ي|ها|ه)(?= |$)|\d+ ?(?:سنه|سنين)|سني \d|ينفع ل(?!و )|ينفع مع|ينفع اخد|اخده (?:مع|وانا)|كام (?:حبه|حبايه|حبوب|كبسوله|قرص|مره)|سن كام|من كام سنه|(?:ال)?دكتور (?:منع|قال|كاتب)|منعني|بينيم|بيسهر|نعاس|طفح|حكه|هرش|خطور|بطني|بطنه|بطنها|قلبت علي|بتترعش|بيترعش|رعشه|شعري|شعرها|ريقي|بينشف|نشفان|جفاف|مستشفي|اللبن|الحمام|المسموح بي|بيتقطع|(?:^| )(?:ال)?طبيب|ممنوع|منشط|تحليل|تحاليل|رياضي|(?:^| )(?:ب?ال)?حمل(?= |$)|احمل(?= |$)|جدتي|جدي (?:عنده|عايز)|ركبها|ركبتي|سقطت|لسه سقط|اجهاض|(?:^| )(?:اخلف|بخلف)(?= |$)|معدتي|معدته|معدتها|بتوجع|بيوجع|وجعني|وجعتني|مبنامش|مش بنام|النوم طار|بتلف|diabet|breast ?feed|pregnan|heart|asthma|allerg|\bsafe\b|7amla|7amel|7amil|7aml|sokk?ar|barda3|bardaa|bared3|r[ea]da3a|\bhaml\b|7aml|y[ei]?nfa?3|dawa|ghod)/;
const HEALTH_WHOLE = new Set(["امن", "امان", "ربو", "الربو", "السن", "ارق", "حقن", "هبوط"]);
/** "عندي ..." names a condition or an age, unless it is a question, an order or the weight itself. */
const HAVE_A_CONDITION = /(?:^| )(?:و?عندي|و?عندها|و?عنده|w? ?3and[iy]) (?!سوال|استفسار|اوردر|طلب|علب|خصم|كرش|وزن|زياده|دهون|سمنه|\d+ كيلو|كيلو|مشكله ان)/;
/** How to take it. Asked with nothing else, a person answers; asked beside the price, the price still goes. */
const USAGE = /(الاستخدام|الاستعمال|ازاي استخدم|استخدمه ازاي|بيتاخد|يتاخد|بيتشرب|قبل الاكل|بعد الاكل|قبل النوم)/;

/** Somebody unhappy, or asking after an order already placed. A price sent to them makes it worse. */
const COMPLAINT_PARTS =
  /(نصاب|نصب|حرامي|غشاش|مغشوش|مقلب|زباله|فنكوش|محدش رد|محدش بيرد|محدش كلم|محدش اتصل|محدش تواصل|محدش عبر|محدش حل|مشكلتي|خدمه العملا|مفيش رد|ردو بقي|مبتردوش|مش بتردو|مش بيردو|(?:يرد|ترد|تردو|يردو|ردو) علي(?:ا|نا)|كلمتكم|كلمتكو|بكلمكم|مجاش|مجتش|ماجاش|وصلش|وصلنيش|وصلناش|مش وصل|لسه مستني|مستني\p{L}* من|بقال(?:ي|ها|نا) |ناقص|فاضيه|الفاضي|مفتوحه|مكسور|لسه موصل|اتاخر|متاخر|مرتجع|استرجاع|استبدال|استبدل|(?:^| )ابدل|تبديل|ارجعه|ارجعها|ارجع (?:العلب|المنتج|الاوردر)|(?:^| )ت?رجعو(?:لي|لنا)|فلوسي|الفلوس|دفعت|(?:^| )دافع|خصمتو|شحنه|الشحنه|بتاعي|بتاعتي|شكوي|بلاغ|حمايه المستهلك|حسبي الله|حسبنا الله|حرام عليك|مفيش (?:اي )?(?:نتيجه|فايده)|مفيهوش فايده|ملوش (?:لازمه|فايده)|مالوش (?:لازمه|فايده)|مش بيجيب|ولا جرام|ولا كيلو|مش شغال|فاشل|مش (?:ال)?اصلي|كداب|كدب|كذاب|كذب|(?:ضحك|بتضحكو|بيضحكو|تضحكو) علي|متشترو|متشتريش|اوع(?:و|ي) تشتر|بلاش تشتر|محدش يشتري|انصح|بعدم شراء|تصدقو|منتهي|الصلاحيه|غير السعر|السعر غير|رفعتو|غليتو|غيرتو|بيتغير|المندوب|خدعه|وهمي|مضروب|اتحاسبت|مقفول|اختفيتو|(?:ب|ا)?تتصلو|اتصلتو|(?:^| )رجعت|منكم تاني|مصداقي|بتمسحو|مسحتو|حذفتو|بتحذفو|بلوك|تاخير|عربون|محدش ظهر|يشتكي|بشتكي|اشتكي|طلع اي كلام|مبهدل|متبهدل|متطبق|العنوان اتبعت|ردو علي (?:ال)?خاص بق|3arboon|n?t?arg+a3|rag+a3|(?:^| )وصل(?:ت|تلي|لي|ني|تني|نا)(?= |$)|(?:^| )(?:ال)?اسوا(?= |$)|قرف|scam|fake|fraud|refund|cancel|i ordered|my order|where is|(?:don t|never|dont) buy|no ?one|nobody|not answer|talabt|nasab|n9ab|wasal|maksor|mafesh)/u;
/** "معملش", "منفعش", "مبيوصلش": a verb said not to have happened. Under an ad it is somebody let down. */
const LET_DOWN = /(?:^| )(?:و|ف)?م(?!عندك|لهاش|الهاش|عرف)\p{L}{3,}ش(?= |$)/u;
const COMPLAINT_WHOLE = new Set(wordsOf(`
  وهم زفت طلبت طلبته طلبتها طلبتو طلبي اوردري وصل وصلت وصلني وصلتني جالي جاني بعتولي بعتلي بعتوه بعتوها بعتلكم استلمت استلمته الغي الغيه الغيت الغاء الغو نلغي يلغي تلغي تلغو اكنسل اتابع تتابعو
`));
/** The order is the subject, and it exists: "الاوردر فين", "الاوردر هيوصل امتى". */
const TWO_PRICES = /\d{3,}\D+\d{3,}/;
/** A shop that wants a quantity: the prices of one box are the wrong answer. */
const WHOLESALE = /(جمله|موزع|توزيع|وكيل|وكاله|كميات|كميه|عندي صيدلي|(?:احنا|انا|صاحب|دكتور) صيدلي|لصيدليتي|خصم الصيدلي|wholesale|distribut)/;

// ── Nobody is asking ──

/** "مش عايز", "غالي": the word is there but nobody is asking. */
const NOT_ASKING = /(مش عايز|مش عاوز|مش محتاج|مش مهتم|مش هطلب|مش هشتري|غالي|اغلي|(?:^| )غلي(?:ت)?(?= |$)|ghaly|8aly|مبالغ|بلاش|بلاها|لا شكرا|ملهاش ثمن|(?:^| )(?:انت|انتي|انتو) ب ?(?:كام|كم)|(?:اطلب|نطلب|بطلب)\p{L}* من (?:ربنا|الله))/u;
/** Other people's business under our post. */
const SPAM = /(للبيع|للايجار|شقه|تواصل معنا|تابعو|متابعين|اشترك|قناتي|صفحتي|وظيف|موظف|شغل(?! ?ال)|الشغل|اشتغل|للعمل|مندوب|متوفر عندي|عندنا بسعر|بسعر اقل|عندي عرض|تصميم|باسعار مميزه|شحن دولي)/;
/** Said about the price, not asked: praise, thanks, showing it to a friend. */
const SAID = /(?:^| )(?:حلو\p{L}*|جميل\p{L}*|احلي|مناسب\p{L}*|كويس\p{L}*|تحفه|ممتاز\p{L}*|رائع\p{L}*|معقول\p{L}*|هايل\p{L}*|رهيب\p{L}*|نار|رخيص\p{L}*|ولعت|عالي\p{L}*|كتير|شكرا|متشكر\p{L}*|تسلم\p{L}*|عرفت|شوف|شوفي|شوفو|بصي|بص|خدي|تعالي|nice|good|thanks|thank)(?= |$)/u;
const ASKED = /[؟?]|(?:^| )و?(?:كام|بكام|بكم|كم|ايه|فين|منين|ازاي|هل|ممكن|عايز\p{L}*|عاوز\p{L}*|اعرف|محتاج\p{L}*|ابعت\p{L}*|ارسل\p{L}*|لو سمحت\p{L}*|بليز|ياريت|how|kam|bkam|please|pls)(?= |$)/u;
/** Laughing or angry faces: a price word beside them is a joke or a quarrel, and a person reads it. */
const NOT_SERIOUS = /[😂🤣😡🤬👎🙄😒😤]|ههه|(?:^| )(?:lol|haha)/u;

// ── What the reply answers ──

const PRICE_WORDS = new Set(wordsOf(`
  بكام بكم بكا بكاك قداش بقداش شحال بشحال بقديه بقدايه بقام يكام بكان بكلم قديش بقديش سعر السعر السغر سعره سعرها سعرو بسعر الاسعار اسعار اسعاره اسعاركم تمن التمن تمنه تمنها ثمن الثمن ثمنه سعركم سعركو معلومات المعلومات
  تفاصيل التفاصيل تفصيل التفصيل تفاصبل التفاصبل تفصيلات عرض العرض عروض العروض خصم الخصم خصومات
  price prices cost details detail offer offers bkam bekam bikam b7am kam se3r se3ro s3r sa3r so3r el3r elsa3r else3r elso3r tafasel tafasil tfasel tfasil tafaseel tfaseel 3ard el3ard 3ord 3orod se3roh s3ro bkm bikm
`));
const ORDER_WORDS = new Set(wordsOf(`
  اطلب اطلبه اطلبها اطلبو نطلب اشتري اشتريه اشتريها نشتري الشراء شراء احجز احجزه احجزولي احجزلي نحجز اجيبه اجيبها اجيبو الاقيه الاقيها الاقي القاه للطلب احصل
  buy purchase atlob atlobo atlbo atlobha ashtry ashtery
`));
/** The order as a thing. Answered only when somebody wants one; an order that exists already is for a person. */
const ORDER_NOUNS = new Set(wordsOf("الطلب طلب اوردر الاوردر order orders"));
const ORDER_ASKING = new Set(wordsOf("عايز عايزه عاوز عاوزه رايد رايده اريد ابغي ezay ezzay azay 3ayez 3ayza 3ayz ازاي ممكن اعمل نعمل حابه حابب طريقه لينك رابط بكام how want"));
const WANT_WORDS = new Set(wordsOf("عايز عايزه عاوز عاوزه عايزاه عاوزاه عايزها عاوزها عايزين عاوزين محتاج محتاجه محتاجاه ابغي اريد رايد رايده هاتولي هاتلي 3ayez 3ayza 3ayz 3awza 3awz"));
const PRODUCT_WORDS = new Set(wordsOf("ساتوسليم ساتو سليم علبه علبتين علب العلبه العلبتين العلب المنتج منتج الكورس كورس satoslim satoslem 3elba 3elbt 3elab el3elba"));
const TRY_IT = /(?:عايز|عاوز|حاب|نفسي)\p{L}* (?:اجرب|نجرب)/u;
/** Where it is sold, and whether it is delivered: the reply answers both. */
const WHERE =
  /(?:متوفر|متاح|موجود|بيتباع|يتباع|تتباع|بتبيعو|القاه|الاقي)\p{L}*(?: \p{L}+)? ?(?:فين|منين|ب?الصيدلي|في صيدلي|في الصيدلي|في اي)|(?:فين|منين|في اي|باي) (?:\p{L}+ )?(?:صيدلي|مكان|يتباع|بيتباع|الاقي|القاه)|(?:عندكم|عندكو|ليكم|ليكو|في|فيه) فرع|^في (?:ال)?صيدلي|^منين$|(?:متاح\p{L}*|متوفر\p{L}*|موجود\p{L}*) في |available in|(?:عنوان|العنوان|عنوانكم|مكانكم|فرعكم|فروعكم) ?(?:فين|ايه|لو سمحت|$)/u;
const DELIVERY = new Set(wordsOf("شحن الشحن توصيل التوصيل بتوصلو توصلو بيوصل يوصل بتشحنو تشحنو ديلفري الديلفري دليفري الدليفري دليفيري الدليفيري deliver delivery shipping shipped tawseel"));
const PAYING = /(?:الدفع عند الاستلام|الدفع ازاي|طريقه الدفع)/;
const WHEN = /(امتي|يوم|ايام|when)/;
/** "خاص": send it to me in private, which is what the reply is. */
const PRIVATE = new Set(wordsOf("خاص الخاص انبوكس الانبوكس برايفت رساله الرساله inbox dm pm private 5as khas ماسنجر الماسنجر"));
const CONTACT = new Set(wordsOf("لينك اللينك رابط الرابط واتس واتساب الواتس الواتساب كلموني كلمني link whatsapp"));
const NUMBER = new Set(wordsOf("رقم الرقم رقمكم"));

/** Words that add nothing: with the lists above, ALL the words a comment may hold and still be answered. */
const HARMLESS = new Set(wordsOf(`
  ياتري تري يوجد ارجو ارجوكم ديه عاد خوي اخوي ياخوي بوي ابوي معلم اسطا ياسطا ريس هانم حبايب بتاع بتاعت بتاعه لحد ولا لا او ع ف م ليكم ليكو كلام
  انا احنا انت انتي انتو انتم حضرتك حضراتكم هو هي ده دي دا دول هذا هذه هنا كده يعني بس كمان برضو طب طيب تمام اه ايوه يا جماعه جماعة فندم باشا استاذ دكتور مدام اخي اختي
  ياجماعه اكتر اكثر عليه عليها بوكس
  لو سمحت سمحتم سمحتو سمحتي من فضلك فضلكم رجاء ياريت ريت بليز الرجاء ضروري جدا اوي بجد بسرعه معلش اذا امكن بعد اذنك اذنكم
  ممكن اعرف نعرف معرفه قول قولو قولولي قولي ابعت ابعتو ابعتلي ابعتيلي ابعتولي ابعتولنا ابعتهولي تبعت تبعتلي تبعتولي تقول تقولي تقولو تقولولي تقولولنا ارسل ارسلو ارسلي ارسال رد ردو الرد ردكم تواصل للتواصل التواصل التليفون تليفون موبايل الموبايل
  ايه اي كام كم ازاي هل لي ليا لينا منه منها عنه عنها علي عن في فيه الي مع كل كامل الكامل كامله شامل شامله صح الحساب حساب هيعمل يعمل تعمل اعمل نعمل حابه حابب حابين اخر
  عندكم عندكو لسه متاح متاحه ساري ساريه شغال موجود موجوده متوفر متوفره حاليا دلوقتي النهارده اليوم الان الاعلان الاصلي
  السلام سلام عليكم ورحمه الله وبركاته صباح مساء الخير النور الفل الورد اهلا مرحبا هاي
  فين منين مكان اي صيدليه الصيدليه صيدليات الصيدليات بالصيدليات بيتباع يتباع تتباع بتبيعو عنوان العنوان عنوانكم مكانكم فرعكم فروعكم فرع المحل محل المقر
  طريقه الطريقه الاستخدام الاستعمال استخدامه استعماله الدفع عند الاستلام كاش اونلاين اون لاين الموقع موقع موقعكم اجرب اجربه اجربها نجرب نفسي مصاريف سعرهم
  جنيه جنيهات نص واحد واحده الواحده اتنين تلاته تلات تلت التلات التلت اربعه اربع الاربع خمسه خمس الخمس
  b be hi hello hey the is it this that for of me to i a an can do you have want wanna please pls plz send what whats s much how many get in egypt box boxes one two three price
  ya w l fi fel lel ab3at ab3atly ab3atoly eb3atly momken mumken a3ml a3mel ezay ezzay azay gama3a fandem available cairo giza alex alexandria mansoura tanta hurghada aswan assiut sohag minya qena luxor suez ismailia zagazig
  lw law sama7t sam7t sam7ty sam7ti sam7tom sam7to da di de dh el elsaman eh fen feen fe mn ana
`));
/** Where buyers live, so "التوصيل لاسوان بكام" is a question Phoenix knows. */
const PLACES = new Set(wordsOf(`
  القاهره قاهره الجيزه جيزه اسكندريه الاسكندريه المنصوره الدقهليه الزقازيق الشرقيه طنطا المحله الغربيه المنوفيه شبين البحيره دمنهور دمياط بورسعيد السويس الاسماعيليه الفيوم المنيا سوهاج قنا الاقصر اسوان اسيوط الغردقه
  مطروح بنها القليوبيه العريش سيناء شرم الشيخ كفر بني سويف حلوان اكتوبر زايد التجمع المعادي الهرم فيصل الصعيد الدلتا الساحل مصر محافظه محافظات المحافظات المحافظه البيت للبيت
`));

const PLAIN_SETS: ReadonlyArray<ReadonlySet<string>> = [PRICE_WORDS, ORDER_WORDS, ORDER_NOUNS, WANT_WORDS, PRODUCT_WORDS, DELIVERY, PRIVATE, CONTACT, NUMBER, HARMLESS, PLACES];
const known = (word: string): boolean => /^(?:ال)?[1-9]$/.test(word) || PLAIN_SETS.some((set) => set.has(word));

/**
 * The word itself, without the letters Arabic writes onto it: "وبكام" is "بكام", "للتفاصيل" is "التفاصيل", "لاسوان" is
 * "اسوان". Only when what is left is a word Phoenix knows; an unknown word stays as it was written.
 */
function bare(word: string): string {
  if (known(word)) return word;
  const tries = [word.replace(/^[وف]/, ""), word.replace(/^و?لل/, "ال"), word.replace(/^و?ل/, ""), word.replace(/^و?بال/, "ال")];
  return tries.find((candidate) => candidate !== word && candidate.length > 1 && known(candidate)) ?? word;
}

const latinDigits = (text: string): string => text.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
/** The letters a Persian or Urdu keyboard writes for ي, ك and ه, and the joined forms some phones send. */
const oneAlphabet = (text: string): string => text.normalize("NFKC").replace(/[یې]/g, "ي").replace(/[کڪ]/g, "ك").replace(/[ھہە]/g, "ه");

const team = (why: CommentTeamReason): CommentVerdict => ({ action: "team", why });
type Reading = CommentVerdict | { action: "nobody asked" } | { action: "not sure"; why: CommentTeamReason };

function readWords(flat: string, raw: string): Reading {
  const words = flat.split(" ").map(bare);
  const has = (set: ReadonlySet<string>) => words.some((word) => set.has(word));
  const written = flat.split(" ");
  const wrote = (set: ReadonlySet<string>) => written.some((word) => set.has(word) || (word.startsWith("و") && set.has(word.slice(1))));

  if (mentionsHealth(flat) || HEALTH_PARTS.test(flat) || wrote(HEALTH_WHOLE)) return team("health");
  if (COMPLAINT_PARTS.test(flat) || LET_DOWN.test(flat) || wrote(COMPLAINT_WHOLE) || TWO_PRICES.test(flat)) return team("complaint");
  if (WHOLESALE.test(flat)) return team("wholesale");
  if (SPAM.test(flat)) return { action: "nobody asked" };
  if (HAVE_A_CONDITION.test(flat)) return team("health");
  const order = has(ORDER_NOUNS);
  if (order && (words.includes("فين") || WHEN.test(flat) || /\d{4,}/.test(flat))) return team("complaint");
  if (raw.trim().length > COMMENT_LONG || NOT_ASKING.test(flat)) return { action: "nobody asked" };

  const asked = ASKED.test(raw) || ASKED.test(flat);
  if (!asked && (SAID.test(flat) || /\d{3,}/.test(flat))) return { action: "nobody asked" };

  const strong = has(PRICE_WORDS) || has(ORDER_WORDS) || /how much|how (?:can i|to|do i) (?:order|get|buy)|\bb ?kam\b|\bbe kam\b|ب(?:ق|ا)د ايه|^قد ايه$/.test(flat);
  const all = words.every(known) || /^(?:و?ب(?:ق|ا)د|قد) ايه$/.test(flat);
  if (!strong && order) return all && (words.length === 1 || has(ORDER_ASKING) || has(PRODUCT_WORDS)) ? { action: "reply" } : { action: "not sure", why: "complaint" };
  if (!strong && has(DELIVERY) && WHEN.test(flat)) return team("complaint");
  if (!strong && USAGE.test(flat)) return team("health");

  const short = words.length <= 6;
  const wants = has(WANT_WORDS) && (has(PRODUCT_WORDS) || words.every((word) => WANT_WORDS.has(word) || HARMLESS.has(word)));
  const weak = has(DELIVERY) || PAYING.test(flat) || words.includes("كام") || WHERE.test(flat) || TRY_IT.test(flat) || wants || (short && (has(PRIVATE) || has(CONTACT) || (has(NUMBER) && !/\d{5,}/.test(flat))));
  if (!strong && !weak) return { action: "none" };
  if (all && !NOT_SERIOUS.test(raw)) return { action: "reply" };
  // The price word is there, and so is something Phoenix does not understand: a person reads it.
  return strong || has(PRODUCT_WORDS) || has(DELIVERY) ? { action: "not sure", why: "unclear" } : { action: "none" };
}

/** "ردوا" and "بتوصلوا" are written with and without the last ا; a real word that ends that way keeps it. */
const oneEnding = (flat: string): string => flat.replace(/(?<=^| )(\p{L}{2,}و)ا(?= |$)/gu, (whole, stem: string) => (/^(?:ال|و)*(?:د|ه|س)و$/.test(stem) ? whole : stem));

/** What one comment asks for. */
export function readComment(text: string): CommentVerdict {
  // A tag ("@mona_a بكام") is a name, not a word.
  const raw = latinDigits(oneAlphabet(text)).replace(/@[\p{L}\p{N}_.]+/gu, " ");
  // "ينفع تقولولي السعر" is manners; "ينفع" before anything else is a question about the body.
  const flat = oneEnding(normaliseArabic(raw).replace(/(?<=^| )ينفع (?=(?:تقول|تبعت|اعرف|نعرف))/g, "")).replace(/(?<=^| )(و?ب) (?=(?:كام|كم)(?: |$))/g, "$1");
  if (!flat) return { action: "none" };
  // "بكااااام" and "السعررر": three or more of a letter are one, and so are two, which costs a real double letter
  // ("اللي") nothing, because every spelling is read and the safer reading wins.
  const forms = [...new Set([flat, flat.replace(/(\p{L})\1{2,}/gu, "$1"), flat.replace(/(\p{L})\1+/gu, "$1")])];
  const readings = forms.map((form) => readWords(form, raw));
  // "Not sure" comes last: one spelling with every word known is a comment Phoenix understood.
  for (const action of ["team", "nobody asked", "reply", "not sure"] as const) {
    const found = readings.find((reading) => reading.action === action);
    if (!found) continue;
    if (found.action === "nobody asked") return { action: "none" };
    return found.action === "not sure" ? team(found.why) : found;
  }
  return { action: "none" };
}
