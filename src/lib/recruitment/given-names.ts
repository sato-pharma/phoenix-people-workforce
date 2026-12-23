// Recruitment / ATS — is one person's given name the other's, with nothing left to doubt? Pure.
//
// A family shares a phone, a father's name and often a number on the CV, so the given name is all that tells a
// brother from a sister. In one alphabet that is easy. Across two it is not: Arabic leaves the short vowels out, so
// "Samar" can be سمر or سامر, "Kareem" كريم or كارم, "Osama" أسامة or أسماء.
//
// 🔴 A SPELLING THAT COULD BE TWO NAMES IS A DOUBT. The names people have are listed below and every English spelling
// is read against all of them, so a pair nobody thought of is caught too. A name to add goes in the list; the usual
// spelling of one that would be a doubt goes in USUALLY.

import { latinNameWords, samePersonNameWord } from "@/lib/phoenix-crm/signboard-name-spelling";
import { containsArabicLetter } from "@/lib/text/arabic-fold";

const GIVEN_NAMES: readonly string[] = (
  "احمد محمد محمود مصطفي عمرو عمر عمار عامر امير امين ايمن ايمان مؤمن حسام حسن حسين حسني حازم هاشم هشام هيثم خالد خلود وليد وائل ولاء "
  + "عادل عدلي عماد عصام عاصم عاطف علي عليا علاء علا عمران ابراهيم اسلام سلام اسامه ادهم اكرم كارم كريم كرم كامل كمال انور نور نورا نورهان نوران "
  + "نادر نادي ناديه نادين ندي نهي نهال نهله ناهد نهاد ناجي نجلاء نجوي نجاه ناصر نصر نصار نبيل نبيله نشوي نسرين نرمين نانسي نيره نيفين "
  + "سامر سمر سمير سميره سامح سماح ساهر سحر سهر سهير سهام سهيله سهي سعد سعيد سعاد سيد سيف سليم سالم سلامه سلمان سليمان سلمي سلوي سما سماء "
  + "ساميه سامي سميه ساره ساندي سالي سوزان صلاح صالح صابر صبري صابرين صفاء صفوت صفيه طارق طه طلعت تامر تمارا تقي "
  + "رامي ريم ريما راميه رانيا رنا راندا روان رويدا رشا راشد رشاد رشيد رشدي رضا رضوي راضي رافت رفعت رؤوف رباب ربيع رحاب رحمه ريهام رغده رقيه روضه "
  + "زكريا زياد زيد زينب زهراء زاهر زهير ياسر يسري يسرا ياسمين ياسين يوسف يحيي يمني يارا يونس "
  + "هاني هنا هناء هاله هبه هدي هادي هدير هايدي هاجر هند هيام هويدا منال مني منه منار ميرنا مينا مي ميار مياده مايا ماهر مهره مها مهاب مهند "
  + "مريم مرام مروه مروان مراد ماجد مجدي ماجده مجيد مدحت مديحه مارينا ماريان ماريا مارك ماري معتز معاذ منصور منير منيره ملك مالك مايكل ميخائيل "
  + "امل امال اماني امنيه اميمه اميره امينه امنه امجد اشرف اسراء اسماء انس انجي ايناس ايه ايات الاء اروي اريج "
  + "باسم بسام بسمه بسنت بلال بهاء بدر بيتر بيشوي بطرس جمال جميل جميله جلال جهاد جرجس جورج جنا جنه جنات جيهان "
  + "حاتم حامد حمد حماده حمدي حمزه حنان حنين حبيبه حلمي حسناء دعاء ضياء دينا دنيا داليا دلال دانا شادي شاديه شريف شرف شيرين شهد شهيره شيماء شروق شهاب "
  + "غاده فادي فاديه فؤاد فاتن فتحي فتحيه فاطمه فاروق فارس فراس فرح فريد فريده فايز فوزي فوزيه قاسم كيرلس لبني لميس لمياء ليلي لينا "
  + "وفاء وسام وسيم وداد وجدي وجيه عزه عزت عزيز عبير عائشه عواطف عفاف مارتينا ابانوب توفيق تغريد تيسير تسنيم ثروت ثريا"
).split(" ");

/** Which name each of these is when an Egyptian types it: it could be read as two, or as none. */
const USUALLY: ReadonlyMap<string, string> = new Map(
  Object.entries({
    اسامه: "osama", اسماء: "asmaa asma", امير: "amir ameer", امين: "amin", امينه: "amina", ايمان: "eman iman emaan", ايمن: "ayman",
    باسم: "basem bassem", بسام: "bassam", رافت: "raafat", رشاد: "rashad", سالم: "salem", سامر: "samer", ساميه: "samia", ساهر: "saher",
    سحر: "sahar", سعد: "saad", سعيد: "saeed said saied saeid", سلمي: "salma", سليم: "selim saleem", سماح: "samah", سمر: "samar",
    سمير: "samir sameer", سيد: "sayed", صلاح: "salah", عامر: "amer", علا: "ola", علاء: "alaa", عمار: "ammar", عمر: "omar omer umar",
    عمرو: "amr amro", ايه: "aya", تقي: "toka", رضوي: "radwa", سهي: "soha", طلعت: "talaat", مريم: "mariam maryam", مي: "mai may",
    مياده: "mayada", نادين: "nadine", نهي: "noha", يسرا: "yousra yosra", يمني: "yomna", كرم: "karam", كريم: "karim kareem kariem", كمال: "kamal", ماجد: "maged", مايكل: "michael", منه: "menna", مني: "mona muna",
    مينا: "mina", ناصر: "nasser naser", نصر: "nasr", نصار: "nassar", هنا: "hana", هناء: "hanaa",
  }).flatMap(([name, typed]) => typed.split(" ").map((spelling): [string, string] => [spelling, name])),
);

/** A given name both ways: as it was typed, and as one word ("Alaa Eldin" is one name, and not Alaa's). */
export type GivenName = { typed: string; word: string };

const usually = ({ typed, word }: GivenName) => (latinNameWords(typed)[0] === word ? USUALLY.get(typed) : undefined);

function latinIs(arabic: string, latin: GivenName): boolean {
  const usual = usually(latin);
  if (usual) return samePersonNameWord(usual, arabic);
  return samePersonNameWord(arabic, latin.word) && GIVEN_NAMES.every((name) => samePersonNameWord(name, arabic) || !samePersonNameWord(name, latin.word));
}

/** False is a doubt as much as a no. */
export function clearlyOneGivenName(left: GivenName, right: GivenName): boolean {
  const [leftIsArabic, rightIsArabic] = [left, right].map((name) => containsArabicLetter(name.word));
  if (leftIsArabic !== rightIsArabic) return leftIsArabic ? latinIs(left.word, right) : latinIs(right.word, left);
  if (leftIsArabic || (left.typed === right.typed && left.word === right.word)) return samePersonNameWord(left.word, right.word);
  const [ofLeft, ofRight] = [left, right].map(usually);
  return ofLeft || ofRight ? ofLeft === ofRight : samePersonNameWord(left.word, right.word);
}
