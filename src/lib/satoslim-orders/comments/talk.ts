/**
 * THE COMMENTS PHOENIX LEAVES ALONE — praise, a prayer, thanks, a tagged friend, "too dear", "not interested". Pure.
 *
 * 🔴 THE SAME RULE AS THE REPLY, THE OTHER WAY ROUND: a comment is left alone only when EVERY word of it is known to be such
 * talk. Whatever is left over goes to a person. A list of the signs of a question was tried first, and a separate writer's
 * 600 comments showed what it lets through: "wrong item delivered", "my face went red after the first one", said without
 * asking anything (23 Dec 2026). A joke on the team's list costs a glance; a woman nobody saw costs far more.
 *
 * So no word here may ask, wish, refuse a delivery or tell what happened to a body or a box: never "مش", "لسه", "ليه",
 * "وصل", "تعبت". A word added goes into tests/support/satoslim-comment-corpus.ts too.
 */

const wordsOf = (text: string): string[] => text.trim().split(/\s+/);

/** What somebody thinks of it, or shows a friend. One of these must be there: small words alone ("في منه") are a question. */
const OPINION = new Set(wordsOf(`
  حلو حلوه حلوين جميل جميله جمال احلي اجمل ممتاز ممتازه ممتازين رائع رائعه روعه تحفه هايل هايله رهيب رهيبه مناسب مناسبه معقول معقوله جامد جامده تمام نار محترم محترمه محترمين احسن افضل
  تسلم تسلمي تسلمو شكرا متشكر متشكره متشكرين مشكور مشكورين ميرسي عاش عاشت برافو شابوه مبروك الف مليون بالتوفيق موفقين توفيق عجبني عجبتني عاجبني بحبكم بحبه يستاهل تستاهلو منور منوره منورين
  شوف شوفي شوفو بص بصي بصو تعال تعالي خدي اهو اهي ليك ليكي قولتلك قلتلك بقولكم
  غالي غاليه اغلي غليت مبالغ مكلف
  nice good great perfect amazing wow thanks thank thx love cool beautiful excellent expensive overpriced
  7elw 7elwa gameel gamil gamila t7fa tohfa ghaly 8aly 8ali ghali shokran bravo tslm tslam shofy shoufi bosy
`));

/** A prayer, a greeting, a laugh, "following": enough alone, never beside the price or the box, where a person looks. */
const SOCIAL = new Set(wordsOf(`
  الله ماشاء ماشاءالله سبحان الحمد اللهم صل صلي صلو استغفر يارب رب ربنا امين بارك تبارك
  السلام سلام صباح مساء ازيك ازيكم اهلا هلا مرحبا هاي جمعه مباركه رمضان كريم
  تم متابع متابعه متابعين رفع م up تثبيت منشن لول lol
  congrats masha mashallah inshallah hello hi mabrook rabena
`));
const LAUGH = /^(?:ه{2,}|(?:ha){2,}h?|(?:he){2,})$/;

/** What is sold and what it costs. */
const GOODS = new Set(wordsOf(`
  السعر سعر سعره سعرها سعركم الاسعار اسعار اسعاركم اسعاركو العرض عرض عروض العروض عروضكم المنتج منتج منتجات منتجاتكم العلبه علبه الشحن شحن ساتوسليم ساتو سليم التفاصيل
  product price offer box se3r se3ro
`));

/** Said beside any of it, and nothing on their own. */
const SMALL = new Set(wordsOf(`
  يا و في ف من علي ع ب ما ده دي دا ديه هو هي انا انت انتي انتو احنا كل كله كلها كلكم كلكو جدا اوي قوي خالص والله بجد بصراحه فعلا كمان برضه برضو اه ايوه طبعا ليكم ليكو لكم لك عليكم عليك عليكو معاكم فيكم فيك فيه منكم اللي ال ان بس كده كنت خلاص بتفرج
  كويس كويسه شكله شكلها الاعلان اعلان اعلانكم التصميم تصميم مصمم الصفحه صفحه الشغل شغل شغلكم الخدمه خدمه خدمتكم التعامل الاغنيه الصوره الكلام كلام الفكره فكره النتيجه نتيجه
  جنيه ج جم مصري الموقع عندهم
  ايدك ايديكم ايديكو يدكم مجهودكم مجهود شاء ورحمه وبركاته ورحمة عليكم الخير النور الفل الورد الجمعه الجميع الناس
  لا اله الا محمد رسول النبي سيدنا نبينا العظيم وبحمده بحمده وسلم اله عليه وعلي اله واصحابه يوفقكم يوفقكو يوفقك يبارك يباركلكم يزيدكم يسعدكم يكرمكم يحفظكم يخليكم يقويكم يعطيكم العافيه ينور لله العالمين المؤمنين فضلك فضله يسهلكم يشفيكم مسهل ارزقنا رزقكم الرزق الذوق الاعجاب المشاركه
  قمر عسل حبيبي حبيبتي حبايبي حبايب قلبي روحي صاحبي صاحبتي اختي اخويا بنتي ماما بابا جماعه رجاله بنات ستات باشا ريس معلم عم حاج فندم كابتن
  مقدما عرفت
  very so much you the it this that for and job work my friend luck el al w ya awy awi gedan gdn gama3a da di ma shaa sha allah god bless
`));

/** Friends are tagged by name, and Meta sends the name as plain words. Never a name that is a word too ("مني", "ايه", "علي"). */
const NAMES = new Set(wordsOf(`
  احمد محمد محمود مصطفي عمر عمرو خالد طارق كريم حسن حسين ابراهيم حبيب كامل اسماعيل يوسف ياسر ياسين ايمن اشرف عادل سامي سمير شريف هشام هاني وليد وائل ماجد مازن معتز مينا جورج بيتر مارك رامي رامز رضا سعيد سيد السيد صلاح عماد عصام علاء فادي فتحي كمال مجدي مدحت منير نادر ناصر نبيل هيثم ايهاب تامر جمال حازم حسام حمدي حماده زياد شادي عبدالله عبدالرحمن عبده عزت فارس فاروق مؤمن مروان سيف ادم انس بلال اسلام اكرم امير باسم بسام
  ساره سارة مريم فاطمه عائشه عايشه زينب خديجه نورهان نور نورا نوره نهي نهله هبه هدي هند هاجر هناء هاله اميره امينه امل اماني اسماء ايمان الاء ايات بسمه بسنت دعاء دينا داليا دنيا رانيا رحاب رشا رنا ريم ريهام رضوي رحمه زينه سلمي سلوي سمر سميره سهام سهير سوسن سوسو شيماء شهد شروق شيرين صفاء عبير علا غاده فريده فرح كريمه لميس ليلي مروه مها مي ميار ميرنا مايا منال مني نادين ناديه نجلاء نرمين نسمه نونو وفاء ولاء ياسمين يارا
  ahmed ahmad mohamed mohammed muhammad mahmoud mostafa moustafa ali omar amr khaled tarek karim kareem hassan hussein ibrahim youssef yousef yasser ayman ashraf adel samy sameh sherif hesham hany waleed wael maged mina george peter ramy reda sayed salah emad essam alaa fady kamal kamel habib ehab magdy medhat nader nasser nabil haitham tamer gamal hazem hossam hamdy hamada ziad shady abdallah abdullah abdelrahman abdo
  sara sarah mariam maryam fatma fatima aisha zeinab khadija nourhan nour nora noha nahla heba hoda hend hagar hanaa hala amira amina amal amany asmaa eman iman alaa aya basma doaa dina dalia donia rania rehab rasha rana reem riham reham radwa rahma salma salwa samar samira soha sohair sozan shaimaa shimaa shahd sherine safaa abeer ola ghada farida farah karima lamis laila layla marwa maha mai mayar mirna maya manal mona menna nadine nadia naglaa nermin nesma wafaa walaa yasmin yasmine yara nada toka
`));

/** "مش عايزه السعر" is nobody buying; "مش عايزه العلبه" is a box refused at the door. */
const NOT_INTERESTED = /(?:^| )(?:انا )?مش (?:عايز|عايزه|عاوز|عاوزه|مهتم|مهتمه|محتاج|محتاجه|محتاجاه|هطلب|هشتري)(?: (?:حاجه|اشتري|اشتري حاجه|اطلب|خلاص|السعر|اعرف السعر))?(?= |$)/g;
/** Phrases whose words mean something else apart. */
const PHRASES = [
  NOT_INTERESTED,
  /(?:^| )(?:شكرا|متشكر|متشكره)(?: ليكم)? علي (?:الرد|التفاصيل)(?= |$)/g,
  /(?:^| )لا (?:شكرا|متشكر|متشكره)(?: مش هشتري| مش هطلب)?(?= |$)/g,
  /(?:^| )السعر مش مناسب(?= |$)/g,
  /(?:^| )(?:كتير|كثير)(?: (?:علي جيبي|والله|اوي|جدا|بصراحه))*(?= |$)/g,
  /(?:^| )(?:من ربنا|من الله|بالله عليكم|فوق الجميع|اول تعليق)(?= |$)/g,
  /(?:^| )(?:not interested|no thanks?|no thank you|too expensive)(?= |$)/g,
  /(?:^| )(?:انا )?خسيت(?: بيه)? \d+ كيلو(?= |$)/g,
  /(?:^| )(?:جربته|جربتها|اشتريته|اشتريتها|اشتريت منه|انا جربته)(?: وجميل| وحلو| وعجبني| وفرق معايا| وممتاز| وتحفه)+(?= |$)/g,
];
/** The words of the prayers people write under a post. They count only in a comment that opens as one. */
const PRAYER_WORDS = new Set(wordsOf(`
  اللهم بسم الله الا اله لا هو الحي القيوم سبحان سبحانك استغفر استغفرك واتوب اتوب اليه اليك الحمد لله رب العالمين العظيم الاعظم الكريم الرحمن الرحيم العلي الاعلي حمدا كثيرا طيبا مباركا فيه وبحمده بحمده عدد خلقه رضا نفسه زنه عرشه مداد كلماته
  صل صلي صلو علي سيدنا نبينا حبيبنا محمد النبي رسول رسولك الرسول عبدك ونبيك الحبيب المصطفي وسلم سلم وبارك بارك وزد تسليما اله ال واله وصحبه صحبه واصحابه اجمعين كما صليت باركت ابراهيم انك حميد مجيد الامي الطاهر الاطهار قدر كل وقت وحين في الاولين الاخرين الي يوم الدين
  اكبر حول ولا قوه بالله وحده شريك له الملك وله يحيي ويميت وهو شيء قدير انت اني كنت من الظالمين اغفر لي لنا ارحمنا وارحمنا اغفرلي ارزقنا وارزقنا والمسلمين المسلمين المسلمات والمؤمنين امين يارب يا ربنا عليه السلام افضل الصلاه الصلوات وازكي ازكي والسلام اعرضنا عليك وانت راض عنا اسالك نسالك فضلك وكمل قرايه
`));
/** A comment that opens as a prayer is one when every word of it is: "اللهم صل علي سيدنا محمد بكام" asks the price. */
const PRAYER = /^(?:اللهم|بسم الله|لا اله الا الله|سبحان الله|استغفر الله|الحمد لله رب|صل[يو]? علي (?:النبي|محمد|رسول|سيدنا|الحبيب))(?= |$)/;
const PRICE_TOLD = /(?:^| )(?:السعر|سعره|سعرها|ب|جنيه|عندهم)(?= |$)/;
/** "Habib Elsharkawy", "ساره الشرقاوي": a first name and a family's, as Meta writes a tagged friend. */
const FULL_NAME = /^\s*(\p{L}+) (?:[A-Z][a-z]{2,}|ال\p{L}{3,}[يى]|عبد ?ال\p{L}+)\s*$/u;

const isKnown = (word: string): boolean => [OPINION, SOCIAL, GOODS, SMALL, NAMES].some((words) => words.has(word)) || /^\d+$/.test(word) || LAUGH.test(word);

/** True when the whole comment is talk nobody has to answer. `flat` is normaliseArabic's text of `raw`, with no question mark in it. */
export function isOnlyTalk(flat: string, raw: string): boolean {
  if (PRAYER.test(flat) && flat.split(" ").every((word) => PRAYER_WORDS.has(word) || (word.startsWith("و") && PRAYER_WORDS.has(word.slice(1))))) return true;
  if (NAMES.has((FULL_NAME.exec(raw)?.[1] ?? "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه"))) return true;
  let phrases = 0;
  const rest = PHRASES.reduce((text, phrase) => text.replace(phrase, () => { phrases += 1; return " "; }), flat);
  const words = rest.replace(/(?<=^| )يا رب(?= |$)/g, "يارب").split(" ").filter(Boolean).map((word) => (!isKnown(word) && /^[وف]\p{L}{2,}/u.test(word) ? word.slice(1) : word));
  const goods = words.some((word) => GOODS.has(word));
  if (!words.every(isKnown) || (goods && flat.search(NOT_INTERESTED) >= 0)) return false;
  // Whoever is called says nothing by it: "السعر يا غالي" asks the price.
  const said = words.filter((_, at) => words[at - 1] !== "يا");
  if (phrases > 0 || said.some((word) => OPINION.has(word))) return true;
  if (words.some((word) => /^\d+$/.test(word)) && PRICE_TOLD.test(rest)) return true;
  return !goods && said.some((word) => SOCIAL.has(word) || NAMES.has(word) || LAUGH.test(word));
}
