/**
 * THE SENTENCES PHOENIX ANSWERS — every way of asking the price, the offers, or how and where to order, written as shapes.
 * Pure. Used by ./reader.ts, which first takes out health, complaints and shops.
 *
 * 🔴 KNOWN WORDS ARE NOT AN UNDERSTOOD SENTENCE. "محتاج دكتور", "السعر تمام" and "ممكن اعرف مكان الاوردر" are made of
 * everyday words and none of them asks the price; a list of allowed words answered all three (23 Dec 2026, the second
 * review). So the WHOLE comment must be one of these shapes, or several in a row, and at least one of them must ask. One
 * word left over and a person reads it.
 *
 * 🔴 BESIDE A PRICE WORD MORE MAY BE SAID THAN BESIDE AN ORDER. "ابعتولي السعر بقي" asks the price; "ابعتولي العلبه بقي" is
 * somebody whose box is late, and "خاص يا مدام" is no buyer (the third review). So a comment that never names the price,
 * the details or an offer may carry only plain manners, and a statement ("الشحن مجاني") counts only as a question.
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
    موجود: "mawgood mawgod mwgod mawgoud mwgood",
    الدفع: "daf3 eldaf3 el-daf3",
    عند: "3nd 3and",
    الاستلام: "estlam elestlam estelam elestelam",
    عندكم: "3ndko 3andko 3andoko 3ndoko 3andokom 3ndkom",
    بتبعتو: "btb3to btb3ato btb3ato",
    العلبه: "3elba 3elbt el3elba 3lba",
    علبتين: "3elbten 3elbteen 3elbeteen 3elbetein 3lbten",
    علب: "3elab 3lab",
    ولا: "wla wala walla",
    لا: "la2",
    الواحده: "elwa7da elwahda",
    فين: "feen fen",
    منين: "mnen mneen menen",
    واحده: "wa7da wahda",
    اخد: "a5od akhod a5ud",
    في: "fi fe",
    ل: "l le lel",
    من: "mn men",
    ايه: "eh",
    بتاع: "bta3 beta3",
    توصيل: "delivery tawseel tawsil twsil",
    حد: "7ad had",
    يعرف: "ye3raf y3raf ye3rf",
    بتوصلو: "btwaslo btwslo betwaslo btwasalo btwsalo betwasalo",
    الاسعار: "as3ar elas3ar alas3ar",
    دمنهور: "damanhour",
    شحن: "shipping sha7n sh7n elsha7n elshahn shahn el4a7n",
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
  price: "بكام بكما بكم بكامده بكا بكاك بقام يكام بكان بكلم قداش بقداش شحال بشحال بقديه بقدايه قديش بقديش",
  many: "كام كم",
  q: "كام كم بكام بكم ايه اي وش شو ايش اش",
  priceNoun: "سعر السعر السغر السهر السعؤ اسعر برايس البرايس سعره سعرها سعرو سعرهم سعركم سعركو بسعر الاسعار اسعار اسعاره اسعاركم اسعاركو تمن التمن تمنه تمنها ثمن الثمن ثمنه التكلفه تكلفه",
  /** On its own a bank account: "رقم الحساب". */
  total: "الحساب الاجمالي اجمالي",
  itsPrice: "سعره سعرها سعرو تمنه تمنها ثمنه",
  andPrice: "وبكام وبكم وكام والسعر وسعره وسعرها والتفاصيل وتفاصيله",
  // ── What is sold ──
  theBox: "العلبه الباكت البوكس العبوه الكورس المنتج ساتوسليم الساتوسليم العلبتين العلب الواحده الوحده الباكدج",
  box: "العلبه الباكت البوكس العبوه الكورس المنتج ساتوسليم الساتوسليم العلبتين العلب الواحده الوحده الباكدج علبه باكت بوكس عبوه كورس منتج علبتين علب باكتين",
  forBox: "للعلبه للعلبتين للعلب للكورس للواحده للباكت",
  boxes: "علب علبه العلب باكت كورس كورسات box boxes",
  num: "الثلاث ثلاث الثلاثه ثلاثه 1 2 3 4 5 6 7 8 9 ال1 ال2 ال3 ال4 ال5 ال6 ال7 ال8 ال9 واحد واحده اتنين تلاته تلات تلت التلات التلت التلاته اربع اربعه الاربع الاربعه خمس خمسه الخمس الخمسه ست سته",
  theNum: "الثلاث الثلاثه ال1 ال2 ال3 ال4 ال5 ال6 التلات التلت التلاته الاربع الاربعه الخمس الخمسه الاتنين",
  this: "ده دي دا ديه دول دوت ديت دهو هذا هذه",
  it: "هو هي هوه هيه",
  whole: "الواحده الوحده واحده كامل كامله الكامل كله فقط بس",
  slimming: "التخسيس تخسيس الدايت الرجيم",
  // ── The details and the offers ──
  info: "تفاصيل التفاصيل تفاصل التفاصل تفصيل التفصيل تفاصبل التفاصبل تفصيلات تفاصيله للتفاصيل معلومات المعلومات",
  more: "اكتر اكثر كامله كامل زياده كلها ايه",
  deal: "عرض العرض عروض العروض اوفر الاوفر خصم الخصم خصومات",
  running: "موجود موجوده ساري ساريه شغال شغاله متاح متاحه مستمر",
  have: "في فيه عندكم عندكو ليكم ليكو يوجد عاملين",
  // ── Asking for it ──
  lead: "عرفوني عرفونا عرفني ممكن ياريت ريت اعرف نعرف نعرفو معرفه قول قولو قولي قولولي قوليلي تقول تقولي تقولو تقولولي تقولولنا ابعت ابعتو ابعتي ابعتلي ابعتيلي ابعتولي ابعتولنا ابعتهولي تبعت تبعتلي تبعتولي تبعتو ارسل ارسلو ارسلي ارسال هات هاتو هاتي ارجو هل ياتري",
  tell: "عرفوني عرفونا قول قولو قولولي تقول تقولي تقولو تقولولي تقولولنا ابعت ابعتو ابعتلي ابعتولي تبعتولي",
  want: "عايز عايزه عاوز عاوزه عايزين عاوزين محتاج محتاجه محتاجين ابغي اود اريد رايد رايده داير دايره",
  /** Never "عايزها", which may be said of the woman in the picture. */
  wantIt: "عايزاه عاوزاه محتاجاه",
  give: "هات هاتو هاتولي هاتلي ابعت ابعتو ابعتلي ابعتيلي ابعتولي ابعتولنا ابعتهولي تبعتلي تبعتولي وصلولي",
  wish: "حابه حابب حابين حاب نفسي ناوي ناويه ارغب",
  // ── Ordering ──
  willOrder: "هطلب هطلبه نطلب نطلبه هشتري هشتريه نشتري احجز احجزه احجزولي احجزلي نحجز",
  order: "اطلب اطلبه اطلبها اطلبهم اطلبو نطلب نطلبه نطلبوه هطلب هطلبه اشتري اشتريه اشتريها نشتري هشتري هشتريه احجز احجزه احجزولي احجزلي نحجز احصل اجيبه اجيبها اجيبو",
  ordering: "الطلب الشراء الشرا الحجز الاوردر طلبه شراءه للطلب للشراء للشرا للحجز",
  how: "ازاي ازي ازيي كيف",
  try: "اجرب اجربه اجربها نجرب نجربه",
  // ── Where, delivery, paying, contact ──
  get: "بيتجاب يتجاب اجيبه اجيبها اجيبو الاقيه الاقيها الاقي بلاقيه بلاقيها القاه القاها اشتريه اشتريها اشتري اطلبه اطلبها اطلب بيتباع يتباع تتباع بتتباع بيباع بتبيعو بتبيعوه بتبيعوها",
  there: "موجود موجوده متوفر متوفره متاح متاحه بيتباع يتباع تتباع بتتباع",
  pharmacy: "صيدليه الصيدليه صيدليات الصيدليات",
  inPharmacy: "بالصيدليات بالصيدليه بصيدليات",
  /** For the pharmacy question alone (ASKS_ABOUT_PHARMACIES), with the ways it is mistyped. */
  drugstore: "صيدليه الصيدليه صيدليات الصيدليات صيداليه الصيداليه صيداليات الصيداليات صيدلات الصيدلات صيدلبه الصيدلبه",
  atDrugstore: "بالصيدليات بالصيدليه بصيدليات بصيدليه بالصيداليات بالصيداليه فالصيدليات فالصيدليه",
  inStock: "موجود موجوده متوفر متوفره متوافر متوافره متاح متاحه متواجد متواجده يوجد بيتباع يتباع تتباع بتتباع",
  /** The one chain the reply names. Another chain by its name is a person's to answer: Phoenix does not know it is there. */
  ezaby: "العزبي عزبي",
  address: "المكان عنوان العنوان عنوانكم عنوانكو مكانكم مكانكو فرعكم فروعكم الفرع الفروع المقر مقركم محلكم",
  branch: "فرع فروع محل",
  ship: "شحن الشحن شحنها توصيلها توصيله توصيل التوصيل ديلفري الديلفري دليفري الدليفري دليفيري الدليفيري",
  withShip: "بالشحن بالتوصيل",
  shipCost: "مصاريف سعر تكلفه تمن رسوم حساب",
  weShip: "بتوصلولها بتوصلولنا بتوصلولي بتوصلو توصلو بتوصلوه بتوصلوها بتشحنو تشحنو بتبعتو بتيجو",
  itShips: "بيوصل يوصل بيوصلها بيوصلني بيوصلي يوصلني يوصلي",
  number: "رقم الرقم رقمكم رقمكو نمره النمره",
  phone: "واتس واتساب الواتس الواتساب تليفون التليفون موبايل الموبايل التواصل للتواصل للطلب",
  whatsapp: "واتس واتساب الواتس الواتساب",
  link: "لينك اللينك الينك رابط الرابط",
  linkOf: "الاوردر اوردر الطلب الشراء الشرا الموقع المنتج للطلب للشراء للشرا",
  private: "خاص الخاص انبوكس الانبوكس برايفت رساله الرساله ماسنجر الماسنجر برساله",
  write: "كلموني كلمني ابعت ابعتو ابعتلي ابعتيلي ابعتولي ابعتولنا تبعتلي تبعتولي راسلوني",
  on: "ع علي في ف عال",
  // ── Politeness, and the time ──
  polite: "ها بليز معلش طيب طب مرحبا اهلا هاي هلا الو ياجماعه ياباشا يافندم ياخوي ياسطا ياريس please pls plz hi hello hey لوسمحت لوسمحتم لوسمحتي لوسمحتو",
  /** Impatience, once an order may be on its way. */
  pushing: "بقا بقي بئا بقه بالظبط رجاء الرجاء برجاء ضروري جدا اوي قوي بسرعه يعني برضو برضه ياناس بجد",
  someone: "جماعه فندم باشا استاذ جدعان ادمن ريس معلم اسطا خوي اخوي بوي ابوي شباب اخي اختي عم اخواننا",
  /** The page's admin beside a price; otherwise perhaps a woman in the thread. */
  dear: "بشر مدام انسه استاذه هانم حبايب حبايبي ناس",
  now: "النهارده اليوم الان دلوقتي دلوقت دلوكيت حاليا توا",
  place: `القاهره قاهره الجيزه جيزه اسكندريه الاسكندريه المنصوره الدقهليه الزقازيق الشرقيه طنطا المحله الغربيه المنوفيه البحيره دمنهور دمياط بورسعيد السويس الاسماعيليه الفيوم المنيا سوهاج قنا
    الاقصر اسوان اسيوط الغردقه مطروح بنها القليوبيه العريش سيناء حلوان المعادي الصعيد الدلتا الواحات سيوه المحافظات محافظات الاقاليم شبرا بلبيس
    كفرالشيخ بنيسويف شرم النوبه ملوي العجمي سموحه الحوامديه طوخ قليوب الخانكه ابوكبير فاقوس السنبلاوين بلقاس طلخا دكرنس زفتي سمنود كفرالزيات كفرالدوار دسوق ادكو مغاغه سمالوط ابوقرقاص ديروط منفلوط
    ابوتيج طهطا جرجا اخميم قوص ارمنت اسنا ادفو سفاجا نويبع القنطره المطريه المقطم الدقي المهندسين امبابه العمرانيه البدرشين العياط العباسيه`,
  /** Also ordinary words ("زايد كام", "دهب بكام"), so a place only after "to" or a delivery word. */
  oddPlace: "القصير دهب المعصره المرج الشروق الرحاب مدينتي الزيتون الوراق رشيد اكتوبر زايد التجمع الهرم فيصل العبور العاشر",
  // ── English ──
  enPrice: "price prices cost details detail offer offers",
  enBuy: "order buy get purchase",
} as const;

const GROUPS: Record<string, readonly string[]> = {
  /** The box, by a word of its own: "العلبه دي", "3 علب", "علبه من ساتوسليم". */
  product: ["#it? #box ساتوسليم? #whole? #this?", "#num #boxes ساتوسليم?", "#boxes #num بس?", "#box من ساتوسليم", "#theNum", "ساتو|سات سليم|سلم", "كورس|الكورس شهر|الشهر|شهرين"],
  /** One thing that is sold, also by "ده" alone: "بتاع التخسيس ده". */
  thing: ["@product", "#this", "#it", "#it #this", "#num بس", "#it? #box? بتاع|بتاعت #slimming #this?", "#box #slimming #this?", "#this #theBox"],
  /** The same after a bare "كام": "كام علبه" asks how many boxes, "كام العلبه" asks the price. */
  theThing: ["#this", "#it", "#theBox #whole? #this?", "#num #boxes", "#theNum"],
  offer: ["#deal", "#deal #num|#theNum #boxes?", "#deal كلها|كله|كامله", "#deal بتاع|بتاعت? @thing"],
  shipped: ["يشمل|بيشمل #ship", "شامل|شامله #ship", "شامل|شامله كل حاجه", "مع|غير|بدون #ship", "من غير|دون #ship", "#withShip", "بعد|قبل الخصم|العرض", "من غير|دون عرض|عروض|العرض|العروض", "بدون عرض|عروض"],
  place: ["#place", "كفر الشيخ", "بني سويف", "شرم الشيخ", "الشيخ زايد", "شبين الكوم", "المحله الكبري", "مرسي مطروح", "البحر الاحمر", "الوادي الجديد", "العاشر من رمضان", "مدينه نصر", "مصر الجديده", "شمال|جنوب سينا|سيناء", "اي|كل مكان|محافظه|المحافظات", "باب البيت", "6 اكتوبر", "كفر الدوار|الزيات", "نجع حمادي", "ميت غمر", "عين شمس", "كوم امبو", "بني مزار", "حدائق القبه|الاهرام", "راس غارب|سدر"],
  anyPlace: ["@place", "#oddPlace"],
  /** "لاسوان" and "للمنصوره" arrive with the ل taken off (see readings). */
  to: ["@anyPlace", "ل|الي|في|ف|لحد|علي|جوه|عندنا @anyPlace", "عندنا في|ف @anyPlace", "ل|الي|في|ف|لحد|علي? البيت|الساحل"],
  /** "علبه واحده", "3 علب": what somebody orders. "العلبه" may be the one that is late. */
  count: ["#num #boxes", "علبه|علب|باكت|كورس #num?", "علبتين|باكتين"],
  /** What the box is called in English. */
  /** Kind words that open a question, and only beside "كام", never beside the price itself: "حلو السعر" is praise. */
  praise: ["شكله|شكلها? حلو|حلوه|جميل|جميله|تمام|ممتاز|روعه|تحفه اوي|جدا|قوي?", "ما شاء الله تبارك? الله?", "ربنا يوفقكم|يوفقكو|يباركلكم|يكرمكم"],
  enThing: ["it|this|that|one|satoslim", "this|that|the|a|one|1|2|3|4|5 one|box|boxes"],
};

/** Manners: said around any question, and never enough on their own. */
const MANNERS: readonly string[] = [
  "بسم الله الرحمن الرحيم",
  "السلام|سلام عليكم|عليكو ورحمه? الله? وبركاته?",
  "ازيكم|ازيكو|ازيك",
  "شكرا|متشكر|متشكره ليكم|لكم|جدا? مقدما?",
  "فضلا ليس? امرا?",
  "حد عارف|يعرف|يقولي|يقول|يعرفني|يبعتلي",
  "كنت? بسال|بستفسر عن|علي",
  "صباح|مساء الخير|النور|الفل|الورد|خير|نور|فل",
  "لو سمحت|سمحتم|سمحتو|سمحتي|تكرمت|تكرمتم|تكرمتو|امكن|ممكن|تسمح|تسمحي|تسمحو",
  "من فضلك|فضلكم|فضلكو",
  "بعد اذنك|اذنكم|اذنكو",
  "اذا|ان امكن|سمحت|سمحتم|سمحتو",
  "يا #someone",
  "يا جماعه الخير",
  "يا ولاد الحلال?",
  "بالله عليك|عليكم|عليكو",
  "والنبي",
  "سوال|سؤال سريع?",
  "يا تري|ريت",
  "#polite",
  "ممكن|ياريت|ارجو|هل|ياتري|اعرف|نعرف|معرفه",
  "#want? اسال|استفسر|استعلم عن|علي",
  "ولكم|ولك? جزيل? الشكر",
  "ساتوسليم",
  "اعمل ايه",
  "ولا لازم? اونلاين",
  "ولا لا|ايه",
  "ام|او لا",
  "انا|احنا? من|في|ف @anyPlace",
  "انا ساكن|ساكنه في|ف @anyPlace",
  "انا? بدور عليه من? زمان?",
  "انا? خلاص? اقتنعت خلاص?",
  "شكرا جزيلا",
  "الدفع عند الاستلام",
];

/** Said only beside a word that asks the price. Beside an order these are somebody waiting for one, or for a person. */
const WITH_THE_PRICE: readonly string[] = [
  "#pushing",
  "#now",
  "#lead",
  "#forBox",
  "يا #dear",
  "منين",
  "حد يكلمني",
  "لو خدت|اخدت|هاخد|طلبت|هطلب|جبت @count|#theNum|#num",
  "علي بعضه|بعضها|بعضهم|بعض",
  "كنت #want",
  "لو اكتر|اكثر من علبه|واحده|كده",
  "عجبني|عاجبني الاعلان|المنتج|الموضوع|الفكره جدا|اوي?",
  "حلوه|حلو اوي|جدا? الفكره|الاعلان",
  "اخوي|خوي",
  "انا? اطلب|هطلب",
  "من الاخر",
  "نفس السوال|السؤال",
  "عندي سوال|سؤال|استفسار بسيط|سريع?",
  "انا كمان|برضه|برضو",
  "نحب|احب نعرف|اعرف",
  "حبيت الفكره|المنتج|الموضوع",
  "يرجي ارسال|الارسال",
  "im|i? am? interested",
  "بالكامل",
  "عندكم|عندكو",
  "ل|الي|لحد @place",
  "#priceNoun مش مكتوب|ظاهر|باين",
  "كلموني|كلمني",
  "وكده",
  "#how اتواصل معاكم|معاكو",
  "@shipped",
  "#itShips ولا لا",
  "@place",
  "طريقه الاستخدام|الاستعمال|استخدامه|استعماله",
  "العلبه? فيها|فيه كام|كم كيس|اكياس|ظرف|شريط",
];

const ASKS_THE_PRICE: readonly string[] = [
  "@praise @thing? #price @thing?",
  "@praise #priceNoun @thing? #q",
  "اخد|اجيب @count|#num #price|#many",
  "#priceNoun كله|كلها",
  "@thing? #price @thing? عاد?",
  "@thing? #many @theThing? عاد?",
  "@thing? #price|#many جنيه|بالمصري مصري?",
  "@thing? هيعمل|هتعمل|يعمل|يعملو|هيعملو #price|#many",
  "@thing? تقف|يقف|يقفو|هتقف|هيقف|واقفه|هيقفو|هيقفوا عليا|علينا|علي? #price|#many",
  "@thing? يطلع|بيطلع|هيطلع|تطلع|هتطلع #price|#many @thing?",
  "@thing? هيكلفني|يكلفني|بيكلف|هيتكلف|يتكلف|بيتكلف #price|#many",
  "@thing? قيمته|قيمتها #q",
  "#priceNoun #theNum",
  "ارخص|اقل #deal|#priceNoun عندكم|عندكو|ليكم? #q?",
  "ايه ارخص|اقل #deal|#priceNoun عندكم|عندكو?",
  "#priceNoun|#info فين",
  "#priceNoun كله|كلها? @shipped? @to",
  "#have? #deal علي @count|#num|#theNum",
  "@offer #this? #running? لحد|لغايه? امتي",
  "#it? @offer #this? لسه? #running ولا خلص|لا|انتهي|خلصان",
  "هدفع كام لو|في|علي @count|#num|#theNum @to?",
  "can|could you? send|tell|give me? the? #enPrice",
  "رقم? #num #price",
  "حقه|حقها كام|بكام",
  "#price|#many اوردر|الاوردر كله? @to?",
  "#priceNoun ايه النظام",
  "@thing? عامل|عامله|عاملين #price|#many",
  "#priceNoun قد|اد|كد ايه",
  "فين #priceNoun|#info",
  "قائمه|ليسته الاسعار|اسعار",
  "لو خدت|اخدت|هاخد|اخد|جبت @count|#num|#theNum يبقو|يبقي|تبقي|هيبقو|هتبقي|هيبقي? #price|#many",
  "ايه? الفرق في? السعر? كام|ايه? بين #num|@thing #num|@thing",
  "#priceNoun كله|كلها #now? @shipped? #q @shipped?",
  "#total كله|كلها? #now? @shipped? #price|#many @shipped?",
  "#many #total",
  "@shipped ولا لا #priceNoun #this?",
  "#priceNoun #this? @shipped ولا? لا|لسه?",
  "ايه? نظام #ship|#priceNoun|الدفع|العروض عندكم|عندكو|ايه?",
  "#priceNoun ايه نظامه|نظامها",
  "@thing? قد|بقد|باد|اد|بكد ايه",
  "اخر سعر #q?",
  "اخر كلام #price|#many",
  "@thing? بتبيعو|بتبيعوه|بتبيعوها|عاملينه|عاملينها #price|#many",
  "#priceNoun @thing? #now? @shipped? #q",
  "#q #priceNoun @thing?",
  "#priceNoun الجديد|الحالي|النهائي @shipped? @to? #q?",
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
  "ايه|اي هي|هو? @offer|#info",
  "#have? خصم|عرض|عروض علي @thing",
  "#want|هات|هاتو|هاتولي|هاتلي @offer @to?",
  "#order @offer #how|منين|فين",
  "#want|#wish|ممكن #order @offer",
  "#on? #private بالسعر|بالاسعار|بالتفاصيل|بالعروض",
  "#priceNoun|#info #on الرسايل|الرسائل",
  "اوردر|الاوردر #price|#many",
  // What delivery costs.
  "#shipCost #ship @to? #q? @to?",
  "#ship @to? #q @to?",
  "#q #ship @to?",
  "#it? #ship لوحده|بس #q",
  "#itShips|#weShip @to? #price|#many",
  "#enPrice delivery|shipping to? @place?",
  // English, each sentence written out: loose words also spell "i can send you details".
  "the? #enPrice",
  "how much|mutch",
  "how much|mutch is|are|for? @enThing",
  "how much|mutch does|do @enThing cost",
  "how much|mutch is? the? shipping|delivery to? @place?",
  "what|whats is|s? the? #enPrice of|for? @enThing?",
  "can|could|may i have|know|get|see the? #enPrice of|for? @enThing?",
  "send|give|tell|dm|pm|inbox me? the? #enPrice of|for? @enThing?",
  "i? want|need to? know? the? #enPrice of|for? @enThing?",
  "#enPrice of|for|in @enThing|مصر|egp|pounds",
  "#enPrice how much",
  "is there any|a? discount|offer|offers on|for? @enThing?",
  "do|did you have any? discount|offer|offers",
  "delivery|shipping cost|price to? @place?",
  "delivery|shipping to? @place? how much",
];

/** How or where to order, delivery, and writing to them: what the private reply also says. */
const ASKS_TO_ORDER: readonly string[] = [
  // Buying it.
  "@praise #order #how|منين منه?",
  "@praise #how|منين #order منه?",
  "انا|احنا? #want|#wantIt",
  "انا|احنا? #want منه|منها|@product|@count|#num|واحد @to?",
  "انا|احنا? #want #num|@count منه|منها",
  "#want|#wish #order بس? مش عارف|عارفه #order? #how|منين",
  "#order #how انا",
  "اوردر|طلب #how",
  "اكتب|ابعت|اسجل العنوان|عنواني|بياناتي فين|ازاي عشان|علشان #order",
  "انا|احنا? #wantIt @to",
  "#give @count|#num @to?",
  "@count علي|ل|الي|في|ف @anyPlace",
  "#num علي|ل @place",
  "حجز|شراء @count|@product",
  "طلب @count",
  "#want منه|منها @count|#num",
  "#want شراء|طلب|حجز @product|@count?",
  "#want|سجلولي|اعملولي|احجزولي اوردر|طلب @count|@product|#num? @to?",
  "#want الشراء|الشرا|الحجز @to?",
  "#order ساتوسليم|@product|#this|#num? منه|منها|منكم? #how|منين|فين|اونلاين من? @anyPlace?",
  "انا? #willOrder ساتوسليم|@product|#this|#num? منه|منها|منكم?",
  "انا|احنا? #want|#wish|ممكن ممكن? #order ساتوسليم|@product|#this|#num? بس? منه|منها|منكم? #how|منين|فين|اونلاين? من? @anyPlace? #now?",
  "انا #order #how|منين|فين",
  "الطلب|الشراء|الحجز #how|منين",
  "#how ممكن|اقدر? #order|#ordering|#get ساتوسليم|@product|#this? عليه|عليها|منه? من? النت|الموقع|اونلاين|هنا?",
  "الطلب|الاوردر بيتعمل|بيكون|يتم #how|منين بالظبط?",
  "اعمل|نعمل اوردر|طلب #how|منين من? الموقع|النت|هنا?",
  "#want|#wish|ممكن? اعمل|نعمل|هعمل اوردر|طلب #how|منين?",
  "#how اعمل|نعمل اوردر|طلب",
  "طريقه|كيفيه|خطوات #ordering ايه?",
  "طريقه|كيفيه الحصول عليه|عليها ايه?",
  // "عايز الطلب" is somebody whose order is late; only the written "اريد الطلب" is a wish to order.
  "اريد|اود|ارغب|ابغي الطلب|الشراء|الحجز @to?",
  "ممكن|عايز|عايزه|عاوز|عاوزه? اوردر|طلب",
  "انا|احنا? #want|#wish|ممكن #try @product|#this|منه?",
  "للطلب",
  // Where it is.
  "#it? @thing? #get|#there @thing? منين|فين @thing|@to?",
  "لسه? #there ولا خلص|لا|نفذ|خلصان|لسه",
  "#it? @thing? #get|#there في? #pharmacy|#inPharmacy ولا منكم|اونلاين|عندكم|عندكو|النت بس?",
  "في|ف|ب اي|انهي #pharmacy #get|#there?",
  "منين|فين ممكن|اقدر? #get|#there @thing?",
  "#it? @thing? #get|#there? في|ف|ب اي|انهي #pharmacy ايه|اي|بس?",
  "#it? @thing? #get|#there في اي|انهي مكان|محل",
  "#address فين|ايه?",
  "فين #address",
  "#have #branch في|ف|ب? @anyPlace? #get? منه?",
  "#have مندوب @to",
  // Delivery and paying.
  "#ship @to?",
  "#have #ship @to?",
  "#there #ship @to",
  "انتو? #weShip @to|فين|لفين بالظبط?",
  "ينفع|ممكن #weShip @to?",
  "#it? #itShips لفين",
  "@to #weShip",
  "@to ينفع #ship|#weShip|#itShips",
  "ينفع|ممكن #itShips @to?",
  "انتو? #weShip القري|قري|الارياف|المدن ولا المدن|مدن|القري|قري بس?",
  "#want @count توصل|توصلني|توصلي|يوصل @to",
  "#order من? هنا ولا من? الموقع|النت|فين",
  "#have #branch ولا اونلاين|النت|شحن بس?",
  "لازم ادفع مقدم|الاول ولا عند|بعد|لما الاستلام|استلم|الباب",
  "ينفع|ممكن ادفع كاش? للمندوب",
  "is it|this still? available now?",
  "اقدر #order|#get @product|#this? #how|منين|فين",
  "من وين #order|#get @product|#this?",
  "@to #itShips|#weShip ولا لا",
  "@to #itShips|#weShip ولا @place بس",
  "#it? #itShips @to ولا @place? بس|لا",
  "#ship علي مين",
  "#ship عليا ولا عليكم|عليكو",
  "#ship مجاني|ببلاش ولا بفلوس|لا",
  "مجاني|ببلاش #ship ولا بفلوس|لا",
  "الدفع #how? عند الاستلام ولا مقدم|اونلاين|قبل",
  "الدفع|دفع|ادفع #how عند|بعد|وقت? الاستلام?",
  "ينفع|ممكن|اقدر الدفع|ادفع كاش? عند|بعد|وقت|لما الاستلام|استلم|استلمه|يوصل|يوصلني|توصل|توصلني|يجي",
  "بدفع|هدفع|ادفع امتي لما? استلم|استلمه?",
  "الدفع #how",
  "طريقه|طرق الدفع",
  // Writing to them.
  "#number #phone?",
  "#have? #whatsapp",
  "#have #whatsapp|موقع|صفحه #order عليه|منه|منها",
  "#have صفحه|موقع ولا صفحه|موقع #order? منه|منها|عليه?",
  "#have? #link بتاع? #linkOf? فين?",
  "ممكن #link بتاع? #linkOf?",
  "ابعت|ابعتو|ابعتلي|ابعتولي #link #linkOf?",
  "#write #on? #private|#whatsapp|#number",
  "#write #on? #private #phone?",
  "#on? #private",
  "#write? #on? ان بوكس",
  "رد|ردو|الرد خاص|انبوكس|برايفت|برساله",
  "ردو علي خاص",
  // English.
  "how to|can|do i|we? #enBuy it|this|one?",
  "can|could|may i #enBuy it|this|one? online?",
  "how to|can|do i|we? #enBuy #num box|boxes",
  "i? want|need to #enBuy it|this|one|a? box|boxes?",
  "i want|need one|it|this|a? box?",
  "can i pay cash? when|on? it? arrives|delivery?",
  "do|does|can you|it deliver|ship to? @place?",
  "where can|to i? #enBuy|find it|this? in|at? @place?",
  "send? me? in? inbox|private",
];

/** Without a question mark these are somebody telling others: an answer in the thread, or the page's own words said back. */
const PRICE_IF_A_QUESTION: readonly string[] = ["#it? @offer #this? لسه? #running", "لسه|لسا #running", "#num علب", "#theNum علب?", "@thing ب"];
const ORDER_IF_A_QUESTION: readonly string[] = [
  "#it? @thing? لسه? #there #now?",
  "#it? @thing? #get|#there? في|ف? #pharmacy|#inPharmacy @to?",
  "#it? @thing? #there @to",
  "#it|#have? #ship #running|مجاني|ببلاش @to?",
  "#it|#have? #ship @to? #running|مجاني|ببلاش",
  "مجاني|ببلاش #ship @to?",
  "#it? #itShips @to عادي?",
  "@to #itShips",
  "@to فيها|فيه #ship",
  "#it|#have? الدفع|دفع|ادفع|كاش عند|بعد|وقت الاستلام|استلام صح?",
  "it|this? still? available",
  "cash on delivery",
  "فاضل|باقي منه|منها",
  "ادفع|الدفع كاش للمندوب",
  "available in|at? @place",
  "delivery|shipping to? @place? available?",
];

/**
 * IS IT IN PHARMACIES? (owner, 23 Dec 2026: "Yes, send it") A comment that asks this and names no price gets the pharmacy reply
 * and not the prices. 🔴 IT COUNTS WITH NO QUESTION MARK: most who ask write "موجود في الصيدليات" and stop there, and "yes, in the
 * big chains" harms nobody it reaches by mistake. "مش موجود في الصيدليات" is in no shape: somebody who looked and did not find
 * it is a person's to answer.
 */
const ASKS_ABOUT_PHARMACIES: readonly string[] = [
  "#it? @thing? #inStock|#get? في|ف #drugstore #ezaby? عادي|كلها? @to?",
  "#it? @thing? #inStock|#get? #atDrugstore عادي|كلها? @to?",
  "#it? @thing? #inStock|#get? #atDrugstore|#drugstore ولا منكم|اونلاين|عندكم|عندكو|النت بس?",
  "#it? @thing? #inStock|#get? في|ف #drugstore ولا منكم|اونلاين|عندكم|عندكو|النت بس?",
  "#it? @thing? #inStock|#get? في|ف|ب? اي|انهي #drugstore @to?",
  "#it? @thing? #inStock|#get? في|ف|ب? #drugstore ايه|اي @to?",
  "في|ف|ب اي|انهي #drugstore #get|#inStock? @to?",
  "ايه|اي? #drugstore المتوفر|المتوفره|الموجود|الموجوده|اللي فيها|بها|فيه?",
  "#it? @thing? #inStock|#get? فين|منين في|ف #drugstore @to?",
  "#it? @thing? #inStock|#get في|ف #ezaby @to?",
  "is? it|this|satoslim? available|sold|found in|at? the|any? pharmacies|pharmacy",
];

/** They ask only as the whole comment; inside a longer one they are said to somebody else ("اطلبو يا جماعه", "خصم منين"). */
const WHOLE_COMMENT = new Set(["اطلب", "اشتري", "منين", "order", "buy", "pm", "dm"]);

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
/** What a shape adds to the comment it is part of. */
const PRICE = 1;
const ORDER = 2;
const LOOSE = 4;
const PHARMACY = 8;
const PLAIN = 0;
const shapes: ReadonlyArray<{ shape: readonly Item[]; adds: number; question: boolean }> = (
  [
    [MANNERS, PLAIN, false],
    [WITH_THE_PRICE, LOOSE, false],
    [ASKS_THE_PRICE, PRICE, false],
    [ASKS_TO_ORDER, ORDER, false],
    [PRICE_IF_A_QUESTION, PRICE, true],
    [ORDER_IF_A_QUESTION, ORDER, true],
    [ASKS_ABOUT_PHARMACIES, PHARMACY, false],
  ] as const
).flatMap(([written, adds, question]) => shapesOf(written).map((shape) => ({ adds, question, shape })));

/** The first words of the places written as two ("للوادي الجديد", "لكفر الشيخ"). */
const PLACE_STARTS = new Set(["البيت", "الساحل", "الوادي", "كفر", "بني", "شبين", "البحر", "مدينه", "نجع", "عين"]);

/** The ways one written word may be read: "وبكام" is "بكام", "للمنصوره" is "المنصوره", "bkam" is "بكام". */
function readings(word: string): string[] {
  const franco = FRANCO.get(word);
  const found = [word, ...(franco ? [franco] : [])];
  if (/^و\p{L}{2,}/u.test(word)) found.push(word.slice(1));
  for (const one of [...found]) {
    // The ل of "to" only before a place: "للصيدليات" is a shop asking, and never "الصيدليات".
    const place = [one.replace(/^لل/, "ال"), one.replace(/^ل/, "")].find((candidate) => candidate !== one && (listSets.get("place")?.has(candidate) || listSets.get("oddPlace")?.has(candidate) || PLACE_STARTS.has(candidate)));
    if (place) found.push(place);
  }
  return found;
}

/** Words that are all known and mean something else: a price shock, "what discount?", today's date. */
const MEANS_SOMETHING_ELSE = [
  /(?:^| )(?:ايه|اي) (?:ال)?(?:سعر|اسعار|تمن|ثمن) (?:ده|دي|دا|ديه|خاص|الخاص)(?= |$)/,
  /(?:^| )(?:السعر|الاسعار) (?:ده|دي|دا|ديه) (?:ايه|اي)(?= |$)/,
  /(?<!(?:^| )(?:في|فيه|عندكم|عندكو|ليكم|ليكو) )(?<=^| )(?:عرض|عروض|خصم|خصومات|تفاصيل) (?:ايه|اي|منين)(?= |$)/,
  /(?:^| )يعني ايه(?= |$)/,
  // "عايز اطلب طلب": a favour, as often as an order.
  /(?:^| )(?:اطلب|اطلبو|نطلب) (?:منكم |منك )?طلب(?= |$)/,
  /^(?:النهارده|اليوم) (?:كام|كم)$/,
];

/**
 * Every way the WHOLE comment can be read as shapes Phoenix knows, as what those shapes add up to; empty when a word is left
 * over. The pharmacy shapes count only for whoever asks for them, so they never change what is a price question.
 */
function whatIsAsked(flat: string, question: boolean, pharmacies: boolean): { arabic: string; asked: readonly number[] } {
  // "el", "w", "and" and a و on its own add nothing. "ايوه", "يلا" and "نعم" only open a sentence.
  const said = flat.split(" ").filter((word) => !/^(?:el|il|al|bel|w|and|و)$/.test(word));
  const words = (/^(?:اه|ايوه|ايوا|يلا|نعم|yes)$/.test(said[0] ?? "") ? said.slice(1) : said).map(readings);
  const arabic = said.map((word) => FRANCO.get(word) ?? word).join(" ");
  if (words.length === 0 || MEANS_SOMETHING_ELSE.some((other) => other.test(arabic))) return { arabic, asked: [] };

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

  // Every place a row of shapes can stop, and what was said on the way there.
  const usable = shapes.filter((shape) => (question || !shape.question) && (pharmacies || shape.adds !== PHARMACY));
  const reached = Array.from({ length: words.length + 1 }, () => new Set<number>());
  reached[0]?.add(PLAIN);
  reached.forEach((here, from) => {
    if (here.size === 0 || from === words.length) return;
    for (const { adds, shape } of usable) for (const end of shapeEnds(shape, from)) for (const before of here) reached[end]?.add(before | adds);
  });
  return { arabic, asked: [...(reached[words.length] ?? [])] };
}

/**
 * True when the whole comment is shapes Phoenix knows, and at least one of them asks. `flat` is normaliseArabic's text;
 * `question` = it carries a question mark or "هل", without which a statement is not an ask.
 */
export function asksForThePrice(flat: string, question: boolean): boolean {
  const { arabic, asked } = whatIsAsked(flat, question, false);
  return WHOLE_COMMENT.has(arabic) || asked.some((all) => (all & PRICE) !== 0 || all === ORDER);
}

/** True when the whole comment asks whether it is in pharmacies, perhaps how to order too, and never what it costs. */
export function asksAboutPharmacies(flat: string, question: boolean): boolean {
  return whatIsAsked(flat, question, true).asked.some((all) => all === PHARMACY || all === (PHARMACY | ORDER));
}
