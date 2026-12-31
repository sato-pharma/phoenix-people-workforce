/**
 * The pharmacy register: how a distributor's sheet row is read (owner, 24 Dec 2026).
 *
 * Every distributor writes a pharmacy its own way: "ص/ د. محمد عبد الهادى", "محمد عبدالهادى - طناح ن.م" and "محمد
 * عبدالهادي" are one shop. The words that NAME it are the first part of the name that says anything; the place comes
 * after a dash, a slash or a bracket, or as the last word; notes to the driver ("محظور سموم", "مطلوب ورق") say nothing.
 *
 * Its folds differ from `foldCustomerName` on purpose (docs/customer-master.md): the letters the sheets confuse are
 * also compared by SOUND (ظ/ز, ض/د, ص/س, ط/ت), which would merge names on any screen that shows them.
 *
 * Pure: no read and no server, React or Next import.
 */

/** One text with the letters every sheet writes both ways made one: digits, alefs, ى, ة, ؤ, ئ, ء and the marks. */
export function foldSheetText(text: string | null | undefined): string {
  return String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/(\S)ـ+(?=\S)/g, "$1")
    .replace(/ـ/g, "-")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ء/g, "")
    .replace(/[ًٌٍَُِّْٰ]/g, "");
}

/** What a sheet writes about the account, never about the shop. */
const ACCOUNT_NOTES =
  /محظور\s*سموم|بدون\s*سموم|مطلوب\s*(تحديث|ورق|اوراق)[^-/(]*|تحديث\s*اوراق|نقدي\s*(حسب|شباك)[^-/(]*|بدون\s*سجل\s*تجاري|حسب\s*التعليمات|نقل\s*ملكيه|موجر[ه]?|مغلق[ه]?|\d+\/20\d\d|شيك|كاش/g;

/** The words any pharmacy's name carries, and the initials the sheets put round it ("ن.م", "ص.د"). */
const PHARMACY_WORDS: ReadonlySet<string> = new Set(
  "صيدليه صيدليات صيدلي صيدلانيه اجزخانه ص صي د ل ه ن نم م ت ج ع ق ف س دكتور دكتوره الدكتور الدكتوره دكتره pharmacy pharmacies pharma ph phcy dr ورثه وريث مالك نقدي قطاعي".split(" "),
);
const NEW_WORDS: ReadonlySet<string> = new Set("جديده جديد حديثه حديث".split(" "));

/** Words an address is built from, which place nothing by themselves. */
const ADDRESS_WORDS: ReadonlySet<string> = new Set(
  "شارع ش شا بجوار جوار امام خلف من عند متفرع ميدان مركز عماره مدينه ناصيه تقاطع اول الي علي في ملك بملك بم ب طريق برج عقار رقم مع بعد قبل محل حاره منزل قريه بناحيه ناحيه شقه الدور دور ارضي محافظه قسم منطقه سابقا حاليا بجانب جانب داخل نهايه اخر بدايه تقسيم قطعه مساكن مسكن عزبه كفر ميت منشاه حي شياخه عماير بلوك ا ج ه د و يم".split(" "),
);
const ADDRESS_WORDS_PATTERN =
  /(^| )(شارع|ش|شا|بجوار|جوار|امام|خلف|من|عند|متفرع|ميدان|مركز|عماره|مدينه|ناصيه|تقاطع|اول|علي|في|ملك|بملك|بم|طريق|برج|عقار|رقم|مع|محل|حاره|منزل|قريه|الدور|دور|ارضي|محافظه|قسم|منطقه|داخل|نهايه|اخر|بدايه|قطعه|مساكن|عزبه|كفر|ميت|منشاه|حي|بلوك|و|او)(?= |$)/g;

/** A text's words: "عبد" and "ابو" joined to their name, "ال" off every word long enough to carry one. */
export function sheetWords(text: string | null | undefined): string[] {
  return foldSheetText(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/(^| )عبد (?=\S)/g, "$1عبد")
    .replace(/(^| )(ابو|ابي) (?=\S)/g, "$1ابو")
    .split(" ")
    .map((word) => {
      if (word.startsWith("عبدال") && word.length > 6) return `عبد${word.slice(5)}`;
      if (word.startsWith("ابوال") && word.length > 6) return `ابو${word.slice(5)}`;
      return word.startsWith("ال") && word.length > 3 ? word.slice(2) : word;
    })
    .filter(Boolean);
}

const SOUNDS_LIKE: Readonly<Record<string, string>> = { ظ: "ز", ض: "د", ذ: "د", ث: "ت", ط: "ت", ص: "س" };
/** A word by its sound: the letters the sheets swap made one, a doubled letter single, a last ه off. */
export function soundOf(word: string): string {
  const heard = sounds.get(word);
  if (heard !== undefined) return heard;
  const sound = word
    .replace(/[ظضذثطص]/g, (letter) => SOUNDS_LIKE[letter])
    .replace(/ه$/, "")
    .replace(/(.)\1+/g, "$1");
  if (sounds.size >= SOUNDS_KEPT) sounds.clear();
  sounds.set(word, sound);
  return sound;
}
/** A run asks for the sound of the same few thousand words tens of millions of times. */
const SOUNDS_KEPT = 50_000;
const sounds = new Map<string, string>();

/** Letters changed, added or dropped between two words, counted no further than `most`. */
export function lettersApart(left: string, right: string, most = 2): number {
  if (Math.abs(left.length - right.length) > most) return most + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, at) => at);
  for (let i = 1; i <= left.length; i += 1) {
    const row = [i];
    let lowest = i;
    for (let j = 1; j <= right.length; j += 1) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1));
      lowest = Math.min(lowest, row[j]);
    }
    if (lowest > most) return most + 1;
    previous = row;
  }
  return previous[right.length];
}

/** One word written two ways, or cut short by the sheet's column. */
export function wordsMatch(left: string, right: string): boolean {
  if (left === right || soundOf(left) === soundOf(right)) return true;
  if (left.length >= 5 && right.length >= 5 && lettersApart(soundOf(left), soundOf(right), 1) <= 1) return true;
  return Math.min(left.length, right.length) >= 4 && (left.startsWith(right) || right.startsWith(left));
}

/** What parts a name from the place and the notes after it. */
const NAME_PARTS = /[-–—_/\\()،,؛;:=*]+/;

export type SheetName = {
  /** The words that name the shop. */
  words: string[];
  /** The place words written after them. */
  place: string[];
  /** A branch's own number ("العزبى 2"). */
  numbers: string[];
};

/** A sheet's name taken apart. A name under three letters names no shop and has no words. */
export function readSheetName(name: string | null | undefined): SheetName {
  const clean = foldSheetText(name).replace(ACCOUNT_NOTES, " ");
  const own = (text: string) => sheetWords(text).filter((word) => !PHARMACY_WORDS.has(word));
  const parts = clean.split(NAME_PARTS);
  let words: string[] = [];
  let at = -1;
  for (const [index, part] of parts.entries()) {
    const said = own(part).filter((word) => !NEW_WORDS.has(word) && !/^\d+$/.test(word));
    if (said.join("").length < 3) continue;
    words = said;
    at = index;
    break;
  }
  return {
    words,
    place: parts.slice(at + 1).flatMap(own).filter((word) => word.length >= 3 && !NEW_WORDS.has(word)),
    numbers: own(clean).filter((word) => /^\d{1,2}$/.test(word)),
  };
}

/**
 * A name as a person reads it: the part of the sheet's own text that holds `words`, without the "ص/ د." before it and the
 * place or the "ن.م" after it.
 */
export function sheetTitle(name: string | null | undefined, words: readonly string[]): string {
  const naming = new Set(words);
  const said = (text: string) => sheetWords(text).filter((word) => naming.has(word)).length;
  const part = String(name ?? "").split(NAME_PARTS).sort((left, right) => said(right) - said(left))[0] ?? "";
  const written = part
    .replace(/[$*?]/g, " ")
    // Initials the sheets put round a name: "ص.د", "ن.م", "ش.خ", "o.p".
    .replace(/(^|\s)(\p{L}\s*[.:]\s*)+(\p{L}(?=\s|$))?/gu, " ")
    .replace(/[.:]+/g, " ")
    .trim()
    .split(/\s+/);
  const names = (word: string) =>
    /^[0-9٠-٩]{1,2}$/.test(word) || sheetWords(word).some((read) => naming.has(read) || [...naming].some((other) => other.length > read.length && read.length >= 2 && other.includes(read))) || NEW_WORDS.has(sheetWords(word)[0] ?? "");
  while (written.length > 1 && !names(written[0])) written.shift();
  while (written.length > 1 && (!names(written[written.length - 1]) || /^\p{L}$/u.test(written[written.length - 1]))) written.pop();
  return written.join(" ");
}

export type SheetAddress = { words: string[]; numbers: string[] };

/** An address's own words and house numbers. The sheets glue the two together, so they are parted first. */
export function readSheetAddress(address: string | null | undefined): SheetAddress {
  const words = sheetWords(String(address ?? "").replace(/([0-9٠-٩])(?=\p{L})/gu, "$1 ").replace(/(\p{L})(?=[0-9٠-٩])/gu, "$1 "));
  return {
    words: [...new Set(words.filter((word) => word.length >= 3 && !ADDRESS_WORDS.has(word) && !/^\d+$/.test(word)))],
    numbers: [...new Set(words.filter((word) => /^\d{1,4}$/.test(word)))],
  };
}

/**
 * An address as three-letter pieces, without `common` (the brick's own town words) and the street words. The sheets cut,
 * glue and misspell an address, so its letters are compared and never its words.
 */
export function addressPieces(address: string | null | undefined, common: ReadonlySet<string>): Set<string> {
  const text = sheetWords(String(address ?? "").replace(/([0-9٠-٩]+)/g, " $1 "))
    .filter((word) => !/^\d+$/.test(word) && !common.has(word))
    .join(" ")
    .replace(ADDRESS_WORDS_PATTERN, " ")
    .replace(ADDRESS_WORDS_PATTERN, " ");
  const pieces = new Set<string>();
  for (const word of text.split(" ")) {
    const sound = soundOf(word);
    for (let at = 0; at + 3 <= sound.length; at += 1) pieces.add(sound.slice(at, at + 3));
  }
  return pieces;
}
