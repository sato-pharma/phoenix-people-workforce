// Recruitment / ATS — is one person's given name the other's, with nothing left to doubt? Pure.
//
// A family shares a phone, a father's name and often a number on the CV, so the given name is all that tells a
// brother from a sister. Arabic leaves the short vowels out, so no rule about letters can: "Ekram" is his sister's
// إكرام or his own أكرم, "Samar" سمر or سامر, "Osama" أسامة or أسماء.
//
// 🔴 A CLOSED LIST, NEVER A RULE ABOUT LETTERS. Two given names are one when they are typed exactly alike, or when both
// stand on ONE line below. Everything else is a doubt, and a doubt is asked: it costs a minute. A spelling that
// could be two names is on no line, and none is on two: Alaa is علاء or آلاء, Malak ملك or ملاك, Said سعيد or سيد,
// Hassan حسن or حسان, Ekram إكرام or أكرم, علا Ola or علاء. Nor Mena, Karem, Amal, Hala, Hana, Sahar, Hamad, Rashid.
//
// Read on production, 23 Dec 2026: 12 of 757 CVs print the name in Arabic, so the list is rarely needed at all.

const ONE_NAME_EACH = `
محمد mohamed mohammed mohamad mohammad muhammad muhammed muhamed muhamad mohmed
محمود mahmoud mahmud mahmood | احمد ahmed ahmad | مصطفي mostafa moustafa mustafa mustapha | عمرو amr amro amrou
عمر omar omer umar | عمار ammar | عامر amer aamer | امير amir ameer | اميره amira ameera | امين amin ameen | امينه amina ameena
ايمن ayman aiman | ايمان eman iman emaan | مؤمن moamen momen moemen | حسام hossam hosam husam hussam
hassan hasan | حسين hussein hussien husein hossein hussain | حسني hosny hosni | حازم hazem hazim | هاشم hashem hashim
هشام hesham hisham | هيثم haitham haytham | خالد khaled khalid | خلود kholoud khouloud khlood | وليد waleed walid | وائل wael wail
ولاء walaa | عادل adel | عماد emad | عصام essam esam | عاصم assem asem | عاطف atef | علي ali aly
ابراهيم ابرهيم ibrahim ebrahim ebraheem ibraheem | اسلام islam eslam | اسامه osama usama ossama | ادهم adham | اكرم akram | اكرام ikram
كريم karim kareem kariem | كريمه karima kareema | كرم karam | كامل kamel kamil | كمال kamal | نور nour noor | نورا نوره noura nora
نورهان nourhan norhan nurhan | نوران nouran noran | نادر nader | ناديه nadia nadya | نادين nadine nadeen nadin | ندي nada | نهي noha nouha
نهال nehal nihal | نهله nahla | ناهد nahed | نجلاء naglaa nagla | نجوي nagwa | ناصر nasser naser | نصر nasr | نبيل nabil nabeel | نبيله nabila
نشوي نشوه nashwa | نسرين nesreen nisreen nesrine | نرمين نيرمين nermin nermeen nermine nerman | ناريمان nariman | نسمه nesma nesmaa
نانسي nancy | نيره nayera nayra | نيفين نفين neveen nevine nevin niveen | سامر samer | سمر samar | سمير samir sameer | سميره samira sameera
سامح sameh | سماح samah | ساهر saher | سهير soheir sohair | سهام seham siham | سهيله sohaila soheila suhaila
سهي سها soha | سعد saad | سعيد saeed saeid | سعاد soad souad | سيد السيد sayed elsayed alsayed | سليم selim saleem | سالم salem
سلمي salma | سلوي salwa | ساميه samia samya | سامي samy sami | ساره سارا sara sarah | ساندي sandy | سالي sally | سوزان suzan suzanne
سميه somaya sumaya somaia | سما sama | صلاح salah | صالح saleh | صابر saber sabir | صبري sabry sabri | صابرين sabrin sabreen
صفاء safaa | طارق tarek tariq tareq tarik | طه taha | طلعت talaat talat | تامر tamer | تقي toka tuqa toqa | رامي ramy rami | ريم reem rim
ريهام رهام reham riham rehaam | رحاب rehab rihab | رانيا رنيا rania ranya | رنا rana | راندا رندا randa | روان rawan rowan | رويدا rowaida rwaida
رشا rasha | رشاد rashad | رضوي radwa | رافت raafat | رفعت refaat | رباب rabab | رحمه rahma | رقيه rokaya ruqaya rokaia | روضه rawda
رمضان ramadan | رنين raneen | زكريا zakaria zakarya | زياد ziad zeyad zeiad ziyad | زينب zeinab zainab zaynab zienab | زهراء zahraa
ياسر yasser yaser | يسرا yousra yosra yusra | يسري yousry yosry | ياسمين yasmin yasmine yasmeen yassmin yasmen | ياسين yassin yasseen yaseen yassen
يوسف youssef yousef yousif yusuf youssif yosef | يحيي yehia yahia yahya yehya | يمني yomna yumna youmna | يارا yara | يونس younis younes
هاني hany hani | هناء hanaa | هبه هبهالله هبتالله heba hiba hebaallah hebatallah hebatullah hebaalla | هدي hoda huda | هدير hadeer
هادي hady hadi | هايدي هيدي heidi haidy haidi haydi | هاجر hager hajar hagar | هند hend hind | هيام hayam | منال manal | مني mona muna
منه منهالله منتالله menna mennaallah mennatallah mennatullah mennallah mennahallah mennatalla | منار manar | ميرنا mirna merna myrna | مينا mina
مي mai may | مياده mayada | مايا maya | ماهر maher | مها maha | مهاب mohab muhab | مهند mohanad mohaned muhannad mohannad | ميار mayar
مريم mariam maryam mariem | مرام maram | مروه marwa | مروان marwan | مراد mourad morad murad | ماجد maged majed | مجدي magdy magdi
مدحت medhat | مارينا marina | ماريان مريان marian mariane marianne | ماريا maria | مارك mark marc | ماري mary | معتز moataz motaz moutaz
معاذ moaz moaaz muaz | منصور mansour mansoor | منير mounir monir mouneer | مالك malek | مايكل michael micheal maikel | مرفت ميرفت mervat
امل aml | امال amaal | اماني amany amani | امنيه omnia omnya omneya | اميمه omaima omayma | امنه amna | امجد amgad amjad
اشرف ashraf | اسراء esraa israa | اسماء asmaa asma | انس anas | انجي engy ingy | ايناس enas inas ines | ايه aya | ايات ayat | اروي arwa
ايهاب ehab ihab | اندرو andrew | ايريني ereny irene irini | باسم basem bassem basim | بسام bassam | بسمه basma | بسمله basmala
بسنت bassant basant pasant | باسل basel basil bassel | بلال belal bilal | بهاء bahaa | بدر badr | بيتر peter | بيشوي بشوي bishoy beshoy bishoi
جمال gamal jamal | جميل gamil jamil | جميله gamila jamila | جلال galal jalal | جهاد gehad jihad gihad | جرجس gerges girgis | جورج george
جيهان gihan jihan gehan jehan | حاتم hatem | حامد hamed | حماده hamada | حمدي hamdy hamdi | حمزه hamza | حنان hanan
حنين haneen hanin | حبيبه habiba | حسناء hasnaa | حسان hassaan | دعاء doaa duaa | ضياء diaa | دينا dina deena | دنيا donia dunia donya
داليا dalia dalya | دانا dana | شادي shady shadi | شاديه shadia | شريف sherif shereef sharif | شيرين شرين sherine shereen sherin | شهد shahd
شيماء الشيماء shaimaa shaymaa shimaa elshaimaa alshaimaa | شروق shorouk shrouk shorok shourouk | شعبان shaaban shaban | غاده ghada
فادي fady fadi | فاديه fadia | فؤاد fouad foad | فاتن faten | فتحي fathy fathi | فاطمه fatma fatima fatema | فاروق farouk farouq | فارس fares faris
فرح farah | فريد farid fareed | فريده farida fareeda | فايز fayez | فوزي fawzy fawzi | لبني lobna loubna lubna | لمياء lamiaa lamia
ليلي laila layla leila | لينا lina | لؤي loay louay | وفاء wafaa | وسام wessam wesam wisam | عزه azza | عزت ezzat | عبير abeer abir | عائشه aisha aysha
عفاف afaf | مارتينا martina | مادونا madonna | ابانوب abanoub | كيرلس kirolos kerolos kirollos kyrillos | يوستينا youstina | توفيق tawfik tawfeek
تغريد taghreed | تسنيم tasneem tasnim | ثروت tharwat | محسن mohsen | محاسن mahasen | اسماعيل ismail ismael esmail | رضا reda | خديجه khadiga khadija
عبدالله abdallah abdullah abdalla abdulla | سيف seif saif | مازن mazen | ادم adam | شهاب shehab | رغده raghda`;

/** What stands after عبد, and the names that carry الدين. Each is a name of its own: "Nour" is not "Nour El Din". */
const AFTER_ABD = `الرحمن rahman rhman | الرحيم rahim raheem | العزيز aziz azeez | الحميد hamid hameed | الحليم halim haleem | الكريم karim kareem
المنعم moneim monem moniem | الفتاح fattah fatah | القادر kader qader | اللطيف latif lateef | الناصر nasser naser | الغني ghany ghani | الوهاب wahab`;
const BEFORE_ELDIN = `نور nour noor | علاء alaa | سيف seif saif | صلاح salah | عز ezz | حسام hossam hosam | عماد emad | جمال gamal | كمال kamal | شمس shams
بهاء bahaa | ضياء diaa | بدر badr | سعد saad | محي mohy mohey | شرف sharaf | زين zain zein | تاج tag`;

const linesOf = (list: string) =>
  list.split(/[|\n]/).map((line) => line.trim().split(/\s+/).filter(Boolean)).filter((words) => words.length > 0);
const isArabic = (word: string) => /\p{Script=Arabic}/u.test(word);

/** Every line, one name in all its spellings. */
export const GIVEN_NAME_LINES: readonly (readonly string[])[] = [
  ...linesOf(ONE_NAME_EACH),
  ...linesOf(AFTER_ABD).map((line) =>
    line.flatMap((word) => (isArabic(word) ? [`عبد${word}`] : ["abd", "abdel", "abdal", "abdul", "abdol"].map((head) => head + word))),
  ),
  ...linesOf(BEFORE_ELDIN).map((line) => line.map((word) => (isArabic(word) ? `${word}الدين` : `${word}eldin`))),
];

const LINE_OF: ReadonlyMap<string, number> = new Map(
  GIVEN_NAME_LINES.flatMap((line, at) => line.map((spelling): [string, number] => [spelling, at])),
);

/** Both as `givenNameAsTyped` writes them. False is a doubt as much as a no. */
export function clearlyOneGivenName(left: string, right: string): boolean {
  if (!left || !right) return false;
  return left === right || (LINE_OF.has(left) && LINE_OF.get(left) === LINE_OF.get(right));
}
