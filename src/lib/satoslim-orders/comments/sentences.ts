/**
 * THE SENTENCES PHOENIX ANSWERS — every way of asking the price, the offers, or how and where to order, written as shapes.
 * Pure. Used by ./reader.ts, which first takes out health, complaints, shops and jokes.
 *
 * 🔴 KNOWN WORDS ARE NOT AN UNDERSTOOD SENTENCE. "محتاج دكتور", "السعر تمام" and "ممكن اعرف مكان الاوردر" are made of
 * everyday words and none of them asks the price; a list of allowed words answered all three (23 Dec 2026, the second
 * review). So the WHOLE comment must be one of these shapes, or several in a row, and at least one of them must ask. One
 * word left over and a person reads it.
 *
 * A shape is words with a space between them:
 *   #name   one word of that list in LISTS         @name   one of that group's shapes in GROUPS
 *   a|b     one of these words                     a?      may be missing
 * Words arrive as normaliseArabic leaves them (ة is ه, أ is ا, ى is ي). A leading و never needs writing.
 */

const wordsOf = (text: string): string[] => text.trim().split(/\s+/);

/** Arabic written in English letters, read as the Arabic word. */
const FRANCO = new Map(
  Object.entries({
    بكام: "bkam bekam bikam b7am bkm bikm bekm pkam",
    كام: "kam",
    السعر: "se3r elsa3r el3r else3r elso3r elsaar s3r sa3r so3r esse3r",
    سعره: "se3ro se3roh s3ro sa3ro so3ro",
    تفاصيل: "tafasel tafasil tfasel tfasil tafaseel tfaseel tafseel tafasell eltafasel eltafasil",
    عرض: "3ard el3ard 3ord",
    عروض: "3orod 3rod",
    اطلب: "atlob atlb otlob atlop",
    اطلبه: "atlobo atlbo atloboh atlobha",
    اشتري: "ashtry ashtery ashtri ashteri",
    اشتريه: "ashtereeh ashtereh ashterih ashtreeh ashtrih",
    اقدر: "a2dar a2der",
    اوردر: "order orders ordr",
    ازاي: "ezay ezzay azay ezai izay",
    عايز: "3ayez 3ayza 3ayz 3aiza 3aiz 3awza 3awz 3awez 3ayzeen",
    ممكن: "momken mumken momkn mmkn",
    اعرف: "a3raf a3rf",
    اعمل: "a3ml a3mel a3mil",
    ابعتلي: "ab3at ab3atly ab3atoly eb3atly ab3atli ab3tly",
    خاص: "5as khas",
    يا: "ya",
    جماعه: "gama3a gma3a",
    فندم: "fandem fndm",
    لو: "lw law low",
    سمحت: "sama7t sam7t sam7ty sam7ti sam7tom sam7to sama7ty sama7tom sm7t sm7ty sm7to sma7t",
    ده: "da dh",
    دي: "di de",
    هو: "howa hwa",
    العلبه: "3elba 3elbt el3elba 3lba",
    علبتين: "3elbten 3elbteen 3elbeteen 3elbetein 3lbten",
    علب: "3elab 3lab",
    ولا: "wla wala walla",
    لا: "la2",
    الواحده: "elwa7da elwahda",
    فين: "feen fen",
    منين: "mnen mneen menen",
    في: "fi fe",
    ل: "l le lel",
    من: "mn men",
    ايه: "eh",
    بتاع: "bta3 beta3",
    توصيل: "delivery tawseel tawsil twsil",
    شحن: "sha7n sh7n elsha7n elshahn shahn el4a7n",
    ساتوسليم: "satoslim satoslem satosleem satoslm",
    واتساب: "whatsapp whatsap wats watsapp whats",
    القاهره: "cairo",
    الجيزه: "giza",
    اسكندريه: "alex alexandria",
    المنصوره: "mansoura mansora",
    طنطا: "tanta",
    الغردقه: "hurghada",
    اسوان: "aswan",
    اسيوط: "assiut asyut asiot",
    سوهاج: "sohag",
    المنيا: "minya menia",
    قنا: "qena",
    الاقصر: "luxor",
    السويس: "suez",
    الاسماعيليه: "ismailia",
    الزقازيق: "zagazig",
    دمياط: "damietta domyat",
    المحله: "mahalla ma7alla",
    الفيوم: "fayoum",
    لينك: "link",
    بورسعيد: "portsaid",
    مصر: "egypt masr",
  }).flatMap(([arabic, latin]) => wordsOf(latin).map((word) => [word, arabic] as const)),
);

const LISTS = {
  // ── The price ──
  price: "بكام بكما بكم بكا بكاك بقام يكام بكان بكلم قداش بقداش شحال بشحال بقديه بقدايه قديش بقديش",
  many: "كام كم",
  q: "كام كم بكام بكم ايه اي",
  priceNoun: "سعر السعر السغر السعؤ اسعر سعره سعرها سعرو سعرهم سعركم سعركو بسعر الاسعار اسعار اسعاره اسعاركم اسعاركو تمن التمن تمنه تمنها ثمن الثمن ثمنه التكلفه تكلفه الحساب الاجمالي اجمالي",
  itsPrice: "سعره سعرها سعرو تمنه تمنها ثمنه",
  andPrice: "وبكام وبكم وكام والسعر وسعره وسعرها والتفاصيل وتفاصيله",
  // ── What is sold ──
  theBox: "العلبه الباكت البوكس العبوه الكورس المنتج ساتوسليم الساتوسليم العلبتين العلب الواحده الوحده",
  box: "العلبه الباكت البوكس العبوه الكورس المنتج ساتوسليم الساتوسليم العلبتين العلب الواحده الوحده علبه باكت بوكس عبوه كورس منتج علبتين علب باكتين",
  forBox: "للعلبه للعلبتين للعلب للكورس للواحده للباكت",
  boxes: "علب علبه العلب باكت كورس كورسات",
  num: "1 2 3 4 5 6 7 8 9 ال1 ال2 ال3 ال4 ال5 ال6 ال7 ال8 ال9 واحده اتنين تلاته تلات تلت التلات التلت التلاته اربع اربعه الاربع الاربعه خمس خمسه الخمس الخمسه ست سته",
  theNum: "ال1 ال2 ال3 ال4 ال5 ال6 التلات التلت التلاته الاربع الاربعه الخمس الخمسه الاتنين",
  this: "ده دي دا ديه دول دوت ديت دهو هذا هذه",
  it: "هو هي هوه هيه",
  whole: "الواحده الوحده واحده كامل كامله الكامل كله فقط بس",
  slimming: "التخسيس تخسيس الدايت الرجيم",
  // ── The details and the offers ──
  info: "تفاصيل التفاصيل تفاصل التفاصل تفصيل التفصيل تفاصبل التفاصبل تفصيلات تفاصيله تفاصيلها للتفاصيل معلومات المعلومات",
  more: "اكتر اكثر كامله كامل زياده كلها ايه",
  deal: "عرض العرض عروض العروض خصم الخصم خصومات",
  running: "موجود موجوده ساري ساريه شغال شغاله متاح متاحه مستمر",
  have: "في فيه عندكم عندكو ليكم ليكو يوجد عاملين",
  // ── Asking for it ──
  lead: "ممكن ياريت ريت اعرف نعرف معرفه قول قولو قولي قولولي قوليلي تقول تقولي تقولو تقولولي تقولولنا ابعت ابعتو ابعتي ابعتلي ابعتيلي ابعتولي ابعتولنا ابعتهولي تبعت تبعتلي تبعتولي تبعتو ارسل ارسلو ارسلي ارسال هات هاتو هاتي ارجو هل ياتري",
  tell: "قول قولو قولولي تقول تقولي تقولو تقولولي تقولولنا ابعت ابعتو ابعتلي ابعتولي تبعتولي",
  want: "عايز عايزه عاوز عاوزه عايزاه عاوزاه عايزها عاوزها عايزين عاوزين محتاج محتاجه محتاجاه محتاجين ابغي اود اريد رايد رايده هاتولي هاتلي",
  wish: "حابه حابب حابين حاب نفسي ناوي ناويه ارغب",
  // ── Ordering ──
  order: "اطلب اطلبه اطلبها اطلبو نطلب نطلبه هطلب هطلبه اشتري اشتريه اشتريها نشتري هشتري هشتريه احجز احجزه احجزولي احجزلي نحجز احصل اجيبه اجيبها اجيبو",
  ordering: "الطلب الشراء الشرا الحجز الاوردر طلبه شراءه للطلب للشراء للشرا للحجز",
  how: "ازاي ازي ازيي كيف",
  try: "اجرب اجربه اجربها نجرب نجربه",
  // ── Where, delivery, paying, contact ──
  get: "اجيبه اجيبها اجيبو الاقيه الاقيها الاقي بلاقيه بلاقيها القاه القاها اشتريه اشتريها اشتري اطلبه اطلبها اطلب بيتباع يتباع تتباع بتتباع بيباع بتبيعو بتبيعوه بتبيعوها",
  there: "موجود موجوده متوفر متوفره متاح متاحه بيتباع يتباع تتباع بتتباع",
  pharmacy: "صيدليه الصيدليه صيدليات الصيدليات",
  inPharmacy: "بالصيدليات بالصيدليه بصيدليات",
  address: "عنوان العنوان عنوانكم عنوانكو مكانكم مكانكو فرعكم فروعكم الفرع الفروع المقر مقركم محلكم",
  branch: "فرع فروع محل",
  ship: "شحن الشحن شحنها توصيلها توصيله توصيل التوصيل ديلفري الديلفري دليفري الدليفري دليفيري الدليفيري",
  withShip: "بالشحن بالتوصيل",
  shipCost: "مصاريف سعر تكلفه تمن رسوم حساب",
  weShip: "بتوصلو توصلو بتوصلوه بتوصلوها بتشحنو تشحنو بتبعتو",
  itShips: "بيوصل يوصل بيوصلها",
  number: "رقم الرقم رقمكم رقمكو نمره النمره",
  phone: "واتس واتساب الواتس الواتساب تليفون التليفون موبايل الموبايل التواصل للتواصل للطلب",
  whatsapp: "واتس واتساب الواتس الواتساب",
  link: "لينك اللينك رابط الرابط",
  linkOf: "الاوردر اوردر الطلب الشراء الشرا الموقع المنتج للطلب للشراء للشرا",
  private: "خاص الخاص انبوكس الانبوكس برايفت رساله الرساله ماسنجر الماسنجر برساله",
  write: "كلموني كلمني ابعت ابعتو ابعتلي ابعتيلي ابعتولي ابعتولنا تبعتلي تبعتولي راسلوني",
  on: "ع علي في ف عال",
  // ── Politeness, and the time ──
  polite: "بليز بقا بقي بئا بقه بالظبط رجاء الرجاء برجاء ضروري جدا اوي قوي بسرعه معلش طيب طب يعني برضو برضه مرحبا اهلا هاي هلا الو ياجماعه ياباشا يافندم ياخوي ياسطا ياريس ياناس بجد please pls plz hi hello hey لوسمحت لوسمحتم لوسمحتي لوسمحتو",
  someone: "جماعه فندم باشا استاذ استاذه جدعان ادمن مدام انسه ريس معلم اسطا خوي اخوي بوي ابوي هانم حبايب حبايبي شباب ناس اخي اختي عم اخواننا",
  now: "النهارده اليوم الان دلوقتي حاليا",
  place: `القاهره قاهره الجيزه جيزه اسكندريه الاسكندريه المنصوره الدقهليه الزقازيق الشرقيه طنطا المحله الغربيه المنوفيه البحيره دمنهور دمياط بورسعيد السويس الاسماعيليه الفيوم المنيا سوهاج قنا
    الاقصر اسوان اسيوط الغردقه مطروح بنها القليوبيه العريش سيناء حلوان اكتوبر زايد التجمع المعادي الهرم فيصل الصعيد الدلتا المحافظات محافظات الاقاليم شبرا العبور العاشر بلبيس
    كفرالشيخ بنيسويف شرم النوبه ملوي العجمي سموحه الحوامديه طوخ قليوب الخانكه ابوكبير فاقوس السنبلاوين بلقاس طلخا دكرنس زفتي سمنود كفرالزيات كفرالدوار دسوق رشيد ادكو مغاغه سمالوط ابوقرقاص ديروط منفلوط
    ابوتيج طهطا جرجا اخميم قوص ارمنت اسنا ادفو سفاجا القصير دهب نويبع القنطره المعصره المطريه المرج الشروق الرحاب مدينتي المقطم الدقي المهندسين امبابه الوراق العمرانيه البدرشين العياط العباسيه الزيتون`,
  // ── English ──
  en: "is it this that the for a one box boxes of satoslim do does cost price shipping delivery to deliver in egypt now 1 2 3 4 5",
  enPrice: "price prices cost details detail offer offers",
  enBuy: "order buy get purchase",
  enLead: "can could may i know have please send me the want need to tell what whats s is your you",
} as const;

const GROUPS: Record<string, readonly string[]> = {
  /** One thing that is sold: "ده", "العلبه دي", "3 علب", "علبه من ساتوسليم", "بتاع التخسيس ده". */
  thing: ["#this", "#it", "#it #this", "#num بس", "ساتو|سات سليم|سلم", "#it? #box ساتوسليم? #whole? #this?", "#num #boxes ساتوسليم?", "#boxes #num", "#box من ساتوسليم", "#theNum", "#it? #box? بتاع|بتاعت #slimming #this?", "#box #slimming #this?", "كورس|الكورس شهر|الشهر|شهرين", "#this #theBox"],
  /** The same after a bare "كام": "كام علبه" asks how many boxes, "كام العلبه" asks the price. */
  theThing: ["#this", "#it", "#theBox #whole? #this?", "#num #boxes", "#theNum"],
  offer: ["#deal", "#deal كلها|كله|كامله", "#deal بتاع|بتاعت? @thing"],
  shipped: ["شامل|شامله #ship", "شامل|شامله كل حاجه", "مع|غير|بدون #ship", "من غير|دون #ship", "#withShip", "بعد|قبل الخصم|العرض"],
  place: ["#place", "كفر الشيخ", "بني سويف", "شرم الشيخ", "شبين الكوم", "المحله الكبري", "مرسي مطروح", "البحر الاحمر", "الوادي الجديد", "العاشر من رمضان", "مدينه نصر", "مصر الجديده", "شمال|جنوب سينا|سيناء", "اي|كل مكان|محافظه|المحافظات", "باب البيت", "6 اكتوبر", "كفر الدوار|الزيات", "نجع حمادي", "ميت غمر", "عين شمس", "كوم امبو", "بني مزار", "حدائق القبه|الاهرام", "راس غارب|سدر"],
  /** "لاسوان" and "للمنصوره" arrive with the ل taken off (see readings). */
  to: ["@place", "ل|الي|في|ف|لحد|علي|جوه|عندنا @place", "عندنا في|ف @place", "ل|الي|في|ف|لحد|علي? البيت|الساحل"],
  /** "علبه واحده", "3 علب": what somebody orders. */
  count: ["#num #boxes", "#boxes #num?", "علبتين"],
};

/** Said around the question. Never enough on its own. */
const AROUND: readonly string[] = [
  "السلام|سلام عليكم|عليكو ورحمه? الله? وبركاته?",
  "صباح|مساء الخير|النور|الفل|الورد|خير|نور|فل",
  "لو سمحت|سمحتم|سمحتو|سمحتي|تكرمت|تكرمتم|تكرمتو|امكن|ممكن|تسمح|تسمحي|تسمحو",
  "من فضلك|فضلكم|فضلكو",
  "بعد اذنك|اذنكم|اذنكو",
  "اذا|ان امكن|سمحت|سمحتم|سمحتو",
  "يا #someone",
  "يا جماعه الخير",
  "يا ولاد الحلال",
  "بالله عليك|عليكم|عليكو",
  "والنبي",
  "سوال سريع?",
  "يا تري|ريت",
  "#polite",
  "#now",
  "#lead",
  "#forBox",
  "حد يقولي|يقول|يعرفني|يبعتلي|يكلمني",
  "كلموني|كلمني",
  "#want? اسال|استفسر|استعلم عن|علي",
  "ولكم|ولك? جزيل? الشكر",
  "وكده",
  "ساتوسليم",
  "اعمل ايه",
  "#how اتواصل معاكم|معاكو",
  "ولا لازم? اونلاين",
  "@shipped",
  "ولا لا|ايه",
  "#itShips ولا لا",
  "ام|او لا",
  "انا|احنا? من|في|ف @place",
  "انا ساكن|ساكنه في|ف @place",
  "@place",
  "لسه|لسا #running",
  "#there #now",
  "طريقه الاستخدام|الاستعمال|استخدامه|استعماله",
  "العلبه? فيها|فيه كام|كم كيس|اكياس|ظرف|شريط",
];

/** Each one asks for what the private reply says. */
const ASKS: readonly string[] = [
  // The price.
  "@thing? #price @thing? عاد?",
  "@thing? #many @theThing? عاد?",
  "@thing? #price|#many جنيه|بالمصري مصري?",
  "@thing? هيعمل|هتعمل|يعمل #price|#many",
  "@thing? عامل|عامله|عاملين #price|#many",
  "#priceNoun قد|اد|كد ايه",
  "فين #priceNoun|#info",
  "قائمه|ليسته الاسعار|اسعار",
  "لو خدت|اخدت|هاخد|اخد|جبت @count يبقو|يبقي|تبقي|هيبقو|هتبقي|هيبقي? #price|#many",
  "الفرق كام|ايه بين #num|@thing #num|@thing",
  "#priceNoun كله|كلها #now? @shipped? #q @shipped?",
  "@shipped ولا لا #priceNoun #this?",
  "#priceNoun #this? @shipped ولا? لا?",
  "ايه? نظام #ship|#priceNoun|الدفع|العروض عندكم|عندكو|ايه?",
  "#priceNoun ايه نظامه|نظامها",
  "@thing? قد|بقد|باد|اد|بكد ايه",
  "اخر سعر|كلام #q?",
  "@thing? بتبيعو|بتبيعوه|بتبيعوها|عاملينه|عاملينها #price|#many",
  "#priceNoun @thing? #now? @shipped? #q",
  "#q #priceNoun @thing?",
  "#priceNoun الجديد|الحالي #q?",
  "@thing #itsPrice #q",
  "#priceNoun",
  "ساتوسليم #enPrice|#priceNoun",
  "#priceNoun #it? #box ساتوسليم? #whole? #this?",
  "#priceNoun #num #boxes",
  "#priceNoun ساتو|سات سليم|سلم",
  "#tell #priceNoun|#info|@offer هنا",
  "#priceNoun @offer",
  "ايه|اي #this #andPrice",
  "#this|#it ايه|اي #andPrice",
  "pp",
  // The details and the offers.
  "كل|جميع? #info #more?",
  "#info #more? عن|علي|بتاع|بخصوص? @thing|@offer|السعر|الاسعار|الشحن|التوصيل",
  "#it? #have? اي? @offer @to?",
  "ايه|اي? @offer اللي? عندكم|عندكو|موجوده",
  "#have? #deal لو|علي اخدت|خدت|اخد? اكتر من علبه|واحده",
  "@offer فيه|فيها كام|كم علبه|علب",
  "انهي|اي #deal اوفر|احسن #theNum? ولا? #theNum?",
  "مهتم|مهتمه بالعرض|بالعروض|بالمنتج?",
  "انا مهتم|مهتمه",
  "#it? @offer #this? #q",
  "#it? @offer #this? لسه? #running",
  "ايه|اي هي|هو? @offer|#info",
  "#have? خصم|عرض|عروض علي @thing",
  // Buying it.
  "انا|احنا? #want",
  "انا|احنا? #want منه|منها|@thing|@offer|#num|واحد @to?",
  "#write|هات|هاتو|وصلولي @count|#num|@thing @to?",
  "@count علي|ل|الي|في|ف @place",
  "#num علي|ل @place",
  "حجز|شراء|طلب @count|@thing",
  "#want منه|منها @count|#num",
  "#want شراء|طلب|حجز @thing|@count?",
  "#want|سجلولي|اعملولي|احجزولي اوردر|طلب @count|@thing|#num? @to?",
  "#want الشراء|الشرا|الحجز @to?",
  "#order ساتوسليم|@thing|@offer|#num? منه|منها|منكم? #how|منين|فين|اونلاين? من? @place?",
  "انا|احنا? #want|#wish|ممكن ممكن? #order ساتوسليم|@thing|@offer|#num? منه|منها|منكم? #how|منين|فين|اونلاين? من? @place?",
  "انا #order #how|منين|فين",
  "الطلب|الشراء|الحجز #how|منين",
  "#how ممكن|اقدر? #order|#ordering|#get ساتوسليم|@thing|@offer? عليه|عليها|منه? من? النت|الموقع|اونلاين|هنا?",
  "الطلب بيتعمل|بيكون|يتم #how|منين",
  "اعمل|نعمل اوردر|طلب #how|منين من? الموقع|النت|هنا?",
  "#want|#wish|ممكن? اعمل|نعمل|هعمل اوردر|طلب #how|منين?",
  "#how اعمل|نعمل اوردر|طلب",
  "طريقه|كيفيه|خطوات #ordering ايه?",
  // "عايز الطلب" is somebody whose order is late; only the written "اريد الطلب" is a wish to order.
  "اريد|اود|ارغب|ابغي الطلب|الشراء|الحجز @to?",
  "ممكن|عايز|عايزه|عاوز|عاوزه? اوردر|طلب",
  "اوردر|الاوردر #price|#many",
  "انا|احنا? #want|#wish|ممكن #try @thing|منه?",
  "للطلب",
  // Where it is.
  "منين",
  "#it? @thing? #get|#there @thing? منين|فين @thing|@to?",
  "لسه #there ولا? خلص|لا?",
  "في|ف|ب اي|انهي #pharmacy #get|#there?",
  "منين|فين ممكن|اقدر? #get|#there @thing?",
  "#it? @thing? #get|#there? في|ف|ب اي|انهي? #pharmacy ايه|اي|بس|@to?",
  "#it? @thing? #get|#there? #inPharmacy بس?",
  "#it? @thing? #get|#there في اي|انهي مكان|محل",
  "#address فين|ايه?",
  "فين #address",
  "#have #branch في|ف|ب? @place?",
  "#have مندوب @to",
  "#it? @thing? #there في|ف|ل? @place",
  // Delivery and paying.
  "#it|#have? #have? #ship #running|مجاني|ببلاش? @to? #q? #running? @to?",
  "#shipCost #ship @to? #q? @to?",
  "#q #ship @to?",
  "#there #ship @to?",
  "#it? #weShip @to|فين|لفين?",
  "#it? #itShips @to|لفين",
  "@to #itShips|#weShip ولا? لا?",
  "@to #itShips|#weShip ولا @place بس",
  "#it? #ship لوحده|بس #q",
  "#ship علي مين",
  "#ship عليا ولا عليكم|عليكو",
  "#ship مجاني|ببلاش ولا بفلوس|لا",
  "مجاني|ببلاش #ship ولا? بفلوس|لا?",
  "ولا @place بس",
  "#it|#have? الدفع|دفع|ادفع|كاش #how? عند|بعد|وقت الاستلام|استلام صح?",
  "الدفع #how? عند الاستلام ولا مقدم|اونلاين|قبل",
  "الدفع #how",
  "طريقه|طرق الدفع",
  // Writing to them.
  "#number #phone?",
  "#have? #whatsapp",
  "#have #whatsapp|موقع|صفحه #order عليه|منه|منها",
  "#have صفحه|موقع ولا صفحه|موقع #order? منه|منها|عليه?",
  "#have? #link #linkOf? فين?",
  "#write #on? #private|#whatsapp",
  "#on? #private",
  "#on? #private بالسعر|بالاسعار|بالتفاصيل|بالعروض",
  "#priceNoun|#info #on الرسايل|الرسائل",
  "#write? #on? ان بوكس",
  "رد|ردو|الرد خاص|انبوكس|برايفت|برساله",
  "ردو علي خاص",
  // English.
  "how much|mutch #en? #en? #en? #en? #en?",
  "#enLead? #enLead? #enLead? #enLead? #enPrice of|for|in? #en? #en? #en?",
  "how to|can|do i|we? #enBuy it|this|one?",
  "can|could|may i #enBuy it|this|one?",
  "i? want|need to #enBuy it|this|one|a? box|boxes?",
  "i want|need one|it|this|a? box?",
  "is there any|a? discount|offer|offers on? #en? boxes|it?",
  "can i pay cash when|on it? arrives|delivery",
  "order|buy",
  "do|does|can you|it deliver|ship to? @place?",
  "delivery|shipping to? @place? how? much|cost|price|available?",
  "available in|at? @place",
  "where can|to i? #enBuy|find it? in|at? @place?",
  "send? me? in? inbox|pm|dm|private me?",
];

// ── Reading the shapes ──

type Item = { maybe: boolean; oneOf: ReadonlyArray<ReadonlySet<string> | string> };

const listSets = new Map<string, ReadonlySet<string>>(Object.entries(LISTS).map(([name, words]) => [name, new Set(wordsOf(words))]));

function itemOf(written: string): Item {
  const maybe = written.endsWith("?");
  const parts = (maybe ? written.slice(0, -1) : written).split("|");
  const plain = parts.filter((part) => !/^[#@]/.test(part));
  const named = parts.filter((part) => /^[#@]/.test(part)).map((part) => {
    const name = part.slice(1);
    if (part.startsWith("#")) {
      const words = listSets.get(name);
      if (!words) throw new Error(`No list of words is called ${name}.`);
      return words;
    }
    if (!GROUPS[name]) throw new Error(`No group of shapes is called ${name}.`);
    return name;
  });
  return { maybe, oneOf: [...(plain.length > 0 ? [new Set(plain)] : []), ...named] };
}
const shapesOf = (written: readonly string[]): Item[][] => written.map((shape) => shape.split(" ").map(itemOf));

const groups = new Map(Object.entries(GROUPS).map(([name, written]) => [name, shapesOf(written)]));
const around = shapesOf(AROUND);
const asks = shapesOf(ASKS);

/** The first words of the places written as two ("للوادي الجديد", "لكفر الشيخ"). */
const PLACE_STARTS = new Set(["البيت", "الساحل", "الوادي", "كفر", "بني", "شبين", "البحر", "مدينه", "نجع", "عين"]);

/** The ways one written word may be read: "وبكام" is "بكام", "للمنصوره" is "المنصوره", "bkam" is "بكام". */
function readings(word: string): string[] {
  const franco = FRANCO.get(word);
  const found = [word, ...(franco ? [franco] : [])];
  if (/^و\p{L}{2,}/u.test(word)) found.push(word.slice(1));
  for (const one of [...found]) {
    // The ل of "to" only before a place: "للصيدليات" is a shop asking, and never "الصيدليات".
    const place = [one.replace(/^لل/, "ال"), one.replace(/^ل/, "")].find((candidate) => candidate !== one && (listSets.get("place")?.has(candidate) || PLACE_STARTS.has(candidate)));
    if (place) found.push(place);
  }
  return found;
}

/** True when the whole comment is shapes Phoenix knows, and at least one of them asks. `flat` is normaliseArabic's text. */
export function asksForThePrice(flat: string): boolean {
  // "el", "w", "and" and a و on its own add nothing. "ايوه", "يلا" and "نعم" only open a sentence.
  const said = flat.split(" ").filter((word) => !/^(?:el|il|al|w|and|و)$/.test(word));
  const words = (/^(?:اه|ايوه|ايوا|يلا|نعم|yes)$/.test(said[0] ?? "") ? said.slice(1) : said).map(readings);
  if (words.length === 0) return false;

  const seen = new Map<string, number[]>();
  const groupEnds = (name: string, from: number): number[] => {
    const key = `${name} ${from}`;
    const known = seen.get(key);
    if (known) return known;
    const ends = [...new Set((groups.get(name) ?? []).flatMap((shape) => shapeEnds(shape, from)))];
    seen.set(key, ends);
    return ends;
  };
  /** Every place this shape can stop, starting at `from`. */
  const shapeEnds = (shape: readonly Item[], from: number): number[] => {
    let at = new Set([from]);
    for (const item of shape) {
      const next = new Set(item.maybe ? at : []);
      for (const start of at) {
        for (const one of item.oneOf) {
          if (typeof one === "string") for (const end of groupEnds(one, start)) next.add(end);
          else if (words[start]?.some((word) => one.has(word))) next.add(start + 1);
        }
      }
      if (next.size === 0) return [];
      at = next;
    }
    return [...at].filter((end) => end > from);
  };

  // Every place a row of shapes can stop, and whether one of them asked.
  const reached = Array.from({ length: words.length + 1 }, () => ({ asked: false, plain: false }));
  reached[0] = { asked: false, plain: true };
  for (let from = 0; from < words.length; from += 1) {
    const here = reached[from];
    if (!here || (!here.asked && !here.plain)) continue;
    for (const shape of around) {
      for (const end of shapeEnds(shape, from)) {
        const there = reached[end];
        if (there) reached[end] = { asked: there.asked || here.asked, plain: there.plain || here.plain };
      }
    }
    for (const shape of asks) for (const end of shapeEnds(shape, from)) reached[end] = { asked: true, plain: reached[end]?.plain ?? false };
  }
  return reached[words.length]?.asked === true;
}
