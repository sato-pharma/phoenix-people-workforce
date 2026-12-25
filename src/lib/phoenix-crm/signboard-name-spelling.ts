import { normalizeContactName } from "@/lib/crm/campaign-contact-match";

/**
 * How a customer's name is SPELLED on the list and on his own plate — the pieces the signboard check
 * (`signboard-rules.ts`) compares with, and nothing that decides a verdict.
 *
 * 🔴 WHERE THESE CAME FROM (16 Dec 2026). The 349 doctor and hospital photos of 30 days that did not
 * confirm were sorted by cause. About half were the photo's or the plate's own fault and stay as they
 * are. The rest were one name written two ways: a doctor listed in English on an Arabic plate, a
 * speciality typed into the name ("مصطفى إيفا gyna"), شرين for شيرين, "كفرالدوار" for
 * "كفر الدوار". Every entry was replayed over every stored reading, with twenty other customers' names
 * per place beside the right one. Account: `docs/phoenix-crm-validation-feedback.md`, "The misses that were ours".
 *
 * 🔴 THE SIGN COMPARISON ONLY. None of this may move into `normalizeContactName` (it keys
 * `phoenix_crm_fold_name`) or `compileArabicWord` (it carries Egypt's brick geography).
 */

// ── One given name, two spellings ───────────────────────────────────────────────────────────────

/**
 * 🔴 A CLOSED LIST OF NAMES, NEVER A RULE ABOUT VOWELS. The owner's ruling stands: a long vowel is never
 * forgiven, because forgiving it merges محمود with محمد. Each pair here is one given name Egypt writes
 * two ways and no other name sits between them. Refused when the list was drawn up, because each is two
 * names: محمود/محمد, عمر/عمرو, حماد/حماده, علا/علاء, امينه/امنيه, عبداللاه/عبدالله, عتمان/عثمان, نصيف/ناصيف.
 * Keys and values are written as `spelledOneWay` leaves the letters.
 */
const ONE_GIVEN_NAME: ReadonlyMap<string, string> = new Map([
  ["شرين", "شيرين"],
  ["رنيا", "رانيا"],
  ["كرستين", "كريستين"],
  ["كرستينا", "كريستينا"],
  ["بشوي", "بيشوي"],
  ["نفين", "نيفين"],
  ["نرمين", "نيرمين"],
  ["اسحق", "اسحاق"],
  ["مشيل", "ميشيل"],
  ["اميل", "ايميل"],
  ["مرقص", "مرقس"],
  ["انتونيوس", "انطونيوس"],
  ["محايل", "ميحايل"],
  ["نشوه", "نشوي"],
  ["نيللي", "نيلي"],
  ["اليا", "ايليا"],
  ["ابرهيم", "ابراهيم"],
  ["شهيناد", "شاهيناد"],
  ["مريام", "ماريام"],
  ["تواضروس", "تاوضروس"],
  ["عبدلله", "عبدالله"],
  ["عبدالطيف", "عبداللطيف"],
]);

/** The word as its other spelling writes it, when it is one of the listed names. */
export function oneGivenNameSpelling(word: string): string {
  return ONE_GIVEN_NAME.get(word) ?? word;
}

// ── The speciality typed into the name ──────────────────────────────────────────────────────────

/**
 * Words the list types after a doctor's name to say what he practises — "كريم ابراهيم surg", "وليد احمد
 * انف واذن". They are not his name: counted, they ask his plate for a word it spells another way, and a
 * plate that does carry "باطنة" spends them on ANOTHER doctor.
 */
const SPECIALITY_WORDS: ReadonlySet<string> = new Set([
  "باطنه", "باطني", "اطفال", "صدر", "صدريه", "انف", "اذن", "واذن", "وادن", "حنجره", "وحنجره",
  "جراحه", "عامه", "مخ", "اعصاب", "واعصاب", "مسالك", "سكر", "وسكر", "قلب", "كلي", "وكلي", "نيورو", "عظام",
  "جلديه", "نساء", "وتوليد", "رمد", "اوعيه", "نفسيه",
  "ent", "int", "im", "neuro", "uro", "surg", "chest", "ortho", "cardio", "gyna", "gyn", "vaso", "ped", "pedia", "derma",
]);

/** Specialities that are family names too: "عبدالله ابراهيم سكر" is a man called Sokkar, "باطنة وسكر" a practice. */
const ALSO_A_FAMILY_NAME: ReadonlySet<string> = new Set(["سكر", "قلب", "صدر", "عامه"]);

/**
 * The words of his name, without the speciality typed after it. Only from the END, only while two words of
 * the name are left, and a word that is also a family name only beside another speciality.
 */
export function withoutSpecialityWords<T>(words: readonly T[], textOf: (word: T) => string): T[] {
  const isSpeciality = (at: number) => at < words.length && SPECIALITY_WORDS.has(textOf(words[at]));
  let end = words.length;
  while (end > 2 && isSpeciality(end - 1)) {
    if (ALSO_A_FAMILY_NAME.has(textOf(words[end - 1])) && !isSpeciality(end) && !isSpeciality(end - 2)) break;
    end -= 1;
  }
  return words.slice(0, end);
}

// ── A person's name across the two scripts ──────────────────────────────────────────────────────

/** Arabic consonants, as Egyptians write them in a person's name. Doubled Latin letters are already one. */
const LETTERS: Readonly<Record<string, string>> = {
  "ب": "[bp]", "پ": "p", "ت": "t", "ث": "(?:th|s|t)", "ج": "[gj]", "ح": "h", "خ": "kh", "د": "d",
  "ذ": "(?:z|dh|th|d)", "ر": "r", "ز": "z", "س": "[sc]", "ش": "(?:sh|ch)", "ص": "s", "ض": "dh?", "ط": "t",
  "ظ": "(?:z|dh)", "غ": "gh?", "ف": "(?:f|ph|v)", "ڤ": "v", "ق": "[kqcg]", "ك": "[kcq]", "ل": "l", "م": "m",
  "ن": "n", "ه": "h",
};

/**
 * 🔴 NAMES WHOSE ONLY DIFFERENCE IS A VOWEL ARE WRITTEN OUT, never left to the letters: in English محمد
 * and محمود, حسن and حسين, سيد and سعيد, عمر and عمرو are two vowels apart, and the general pattern would
 * let one answer for the other.
 */
const WRITTEN_OUT: ReadonlyMap<string, string> = new Map([
  ["محمد", "m[ou]?ham?[ae]?m?[ae]d"],
  ["محمود", "mahm[ou]{1,2}d"],
  ["احمد", "ahm[ae]d"],
  ["حسن", "has[ae]n"],
  ["حسين", "h[ou]s[ei]{1,2}n"],
  ["سيد", "sa?y[ei]?d"],
  ["سعيد", "sa(?:e|i|ei|ie|ye)d"],
  ["سعد", "sa?ad"],
  ["عمر", "[ou]m[ae]r"],
  ["عمرو", "amro?u?"],
  ["مايكل", "mi?[ae]?[iy]?[ck]h?[ae]{0,2}l"],
  ["مصطفي", "m[ou]sta?fa"],
  ["يحيي", "y[ae]h[iey]a"],
  ["موسي", "m[ou]{1,2}sa"],
  ["عيسي", "[ei]{1,2}sa"],
  ["بشري", "b[ou]shra"],
  ["ميخائيل", "mi?[ckh]{1,2}[ae]{0,2}[iy]{0,2}[ae]?l"],
  ["ليلي", "l[ae][iy]la"],
  ["مني", "m[ou]na"],
  ["هدي", "h[ou]da"],
  ["ندي", "nada"],
  ["سلمي", "salma"],
  ["سلوي", "salwa"],
  ["نجوي", "nagwa"],
]);

function letterPattern(word: string): string | null {
  const bare = word.startsWith("ال") && word.length >= 5 ? word.slice(2) : word;
  const written = WRITTEN_OUT.get(bare);
  if (written) return written;
  const letters = [...bare];
  let source = "";
  let consonants = 0;
  /** What may stand before the next consonant: one short vowel Arabic did not write. */
  let gap = "";
  let sawAlef = false;
  for (const [index, letter] of letters.entries()) {
    const isLast = index === letters.length - 1;
    const consonant = LETTERS[letter];
    if (letter === "ه" && isLast && consonants > 0) return `${source}[ae]h?`;
    if (consonant) {
      source += gap + consonant;
      consonants += 1;
      // "i" is short only early in a word or after a long a (Filib, Khalid): كرم is never "Karim".
      gap = consonants === 1 || sawAlef ? "[aeiou]?" : "[aeou]?";
      continue;
    }
    if (letter === "ا") {
      source += index === 0 ? "[aeiou]" : "e?a";
      sawAlef = true;
      gap = "";
    } else if (letter === "و") {
      if (index === 0) source += "w";
      // A vowel (فاروق, Farouk) or a consonant (ثروت, Tharwat).
      else source += isLast ? "(?:a?[ouw]{1,3})?" : "(?:a?[ouw]{1,3}|[aeou]?w[aeiou]?)";
      if (index === 0) consonants += 1;
      gap = index === 0 ? "[aeiou]?" : "";
    } else if (letter === "ي") {
      if (index === 0) {
        source += "y";
        consonants += 1;
        gap = "[aeiou]?";
      } else {
        // ايهاب is Ehab: after an opening ا the vowel may already be written.
        source += index === 1 && letters[0] === "ا" ? "[iey]?" : "a?[iey]{1,2}";
        gap = "";
      }
    } else if (letter === "ع") {
      source += gap === "" ? "[aeou]?" : "[aeou]{0,2}";
      gap = "";
    } else if (letter === "ؤ") {
      source += "[aeou]{1,3}"; // مؤمن is Moamen, فؤاد is Fouad.
      gap = "";
    } else if (letter === "ئ") {
      source += "[aeiy]{0,2}"; // وائل is Wael.
      gap = "";
    } else if (letter !== "ء") {
      return null;
    }
  }
  return consonants >= 2 || (consonants === 1 && letters.length >= 3) ? source : null;
}

/** One answer a word, kept: a page comparing a few thousand names asks about the same words again and again. */
function rememberedByWord<Answer>(work: (word: string) => Answer): (word: string) => Answer {
  const answers = new Map<string, Answer>();
  return (word) => {
    const known = answers.get(word);
    if (known !== undefined) return known;
    const answer = work(word);
    if (answers.size >= 5_000) answers.clear();
    answers.set(word, answer);
    return answer;
  };
}

/** The Latin spellings one Arabic word of a person's name accepts — a compound is one word. */
const personPattern = rememberedByWord((word: string): RegExp | null => {
  const opened = /^(عبد|ابو)(?:ال)?(.+)$/u.exec(word);
  const closed = /^(.{2,})الدين$/u.exec(word);
  let source: string | null;
  if (word === "عبدالله") source = "abd[aeou]?lah?";
  else if (word.length > 4 && opened) {
    const rest = letterPattern(opened[2]);
    // عبدالرحمن is Abdelrahman, Abd Elrahman and Abdurrahman.
    source = rest && `${opened[1] === "عبد" ? "abd[aeiou]?l?" : "ab[ou]{1,2}(?:[ae]l)?"}${rest}`;
  } else if (word.endsWith("الله") && word.length > 5) {
    const rest = letterPattern(word.slice(0, -4));
    source = rest && `${rest}a?lah?`;
  } else if (word.endsWith("لله") && word.length > 4) {
    const rest = letterPattern(word.slice(0, -3));
    source = rest && `${rest}a?lah?`;
  } else if (closed) {
    const rest = letterPattern(closed[1]);
    source = rest && `${rest}[aeiou]?l?d[ei]{1,2}n`;
  } else source = letterPattern(word);
  return source === null ? null : new RegExp(`^${source}$`);
});

/** The written-out names a Latin word spells, as one text. */
const writtenOutNames = rememberedByWord((word: string): string =>
  [...WRITTEN_OUT].filter(([, source]) => new RegExp(`^(?:${source})$`).test(word)).map(([name]) => name).join(),
);

const LATIN_TITLES: ReadonlySet<string> = new Set([
  "dr",
  "prof",
  "doctor",
  "professor",
  "emergency",
  "clinic",
  "clinics",
  "center",
  "centre",
]);
const LATIN_HEADS = /^(?:abd|abdel|abdal|abdul|abdol|abo|abu|abou|el|al)$/;
const LATIN_TAILS = /^(?:[ea]ldin|[ea]lde?n|alah)$/;

/** A Latin name's words: doubled letters one, "Abd El Aty" one word, a name typed twice counted once. */
export function latinNameWords(text: string): string[] {
  const words: string[] = [];
  let open = false;
  for (const raw of text.normalize("NFD").replace(/[̀-ͯ'’`]/g, "").toLowerCase().split(/[^a-z]+/)) {
    const word = raw.replace(/([a-z])\1+/g, "$1");
    if (word.length < 2 || LATIN_TITLES.has(raw)) continue;
    const isHead = LATIN_HEADS.test(word);
    if (words.length > 0 && (open || LATIN_TAILS.test(word))) words[words.length - 1] += word;
    else if (words[words.length - 1] !== word) words.push(word);
    open = isHead;
  }
  return withoutSpecialityWords(words, (word) => word);
}

const IS_ARABIC = /\p{Script=Arabic}/u;
const withoutAl = rememberedByWord((word: string) => word.replace(/^(?:ال(?=.{3})|[ea]l(?=.{3}))/u, ""));

/** What two Arabic spellings of one name share, or null for a word in Latin letters. */
const arabicNameKey = rememberedByWord((word: string): string | null => (IS_ARABIC.test(word) ? oneGivenNameSpelling(withoutAl(word)) : null));

/**
 * Is one word of a person's name the same word in the other's, each in either script? For comparing two whole
 * names (a CV and a form); the sign check does not use it. Two English spellings are one only when they are
 * equal, or both spell exactly the same written-out name: "Sayed" and "Saeed" share a pattern and stay two.
 */
export function samePersonNameWord(left: string, right: string): boolean {
  const leftKey = arabicNameKey(left);
  const rightKey = arabicNameKey(right);
  if ((leftKey === null) !== (rightKey === null)) {
    const [arabic, latin] = leftKey === null ? [right, left] : [left, right];
    const pattern = personPattern(arabic);
    return pattern !== null && (pattern.test(latin) || pattern.test(withoutAl(latin)));
  }
  if (leftKey !== null) return leftKey === rightKey;
  const [a, b] = [withoutAl(left), withoutAl(right)];
  if (a === b) return true;
  return writtenOutNames(a) !== "" && writtenOutNames(a) === writtenOutNames(b);
}

/**
 * Which names of a long list a word could be: `samePersonNameWord` asked of every one of them, prepared once. An Arabic
 * word finds its own spelling at once, and a Latin one is held against patterns already made.
 */
export function nameFinder(names: Iterable<string>): (word: string) => string[] {
  const latin: string[] = [];
  const arabic: Array<{ name: string; pattern: RegExp | null }> = [];
  const byKey = new Map<string, string[]>();
  for (const name of new Set(names)) {
    const key = arabicNameKey(name);
    if (key === null) latin.push(name);
    else {
      arabic.push({ name, pattern: personPattern(name) });
      byKey.set(key, [...(byKey.get(key) ?? []), name]);
    }
  }
  return (word) => {
    const key = arabicNameKey(word);
    const among = latin.filter((name) => samePersonNameWord(name, word));
    if (key !== null) return [...(byKey.get(key) ?? []), ...among];
    const bare = withoutAl(word);
    return [...arabic.filter(({ pattern }) => pattern !== null && (pattern.test(word) || (bare !== word && pattern.test(bare)))).map(({ name }) => name), ...among];
  };
}

/**
 * Do an Arabic name and a Latin one name the same PERSON?
 *
 * Both sides are words in order, a compound one word (`arabicWords` is `personNameWords`' answer). The
 * quorum is his own script's (`readsTheCustomersName`): a sign's whole text must carry his words as one run
 * opening on his given name, a name the reader split out must open on one of his words, at most two other
 * words stand between two of his, and a name of three words or more may lose one. One word is never evidence.
 */
export function personNamesAcrossScripts(input: {
  customerIsArabic: boolean;
  arabicWords: readonly string[];
  latinText: string;
  /** True when the READ side is the sign's whole text and not a name the reader split out. */
  isSignText: boolean;
}): boolean {
  const arabic = input.arabicWords.filter((word) => word.length > 1);
  const latin = latinNameWords(input.latinText);
  const customerSize = input.customerIsArabic ? arabic.length : latin.length;
  if (customerSize < 2 || arabic.length === 0 || latin.length === 0) return false;
  const patterns = arabic.map(personPattern);
  const readSize = input.customerIsArabic ? latin.length : arabic.length;

  /** How many Latin words this pair uses: one, two written apart ("Ben Yamen"), or none. */
  const pair = (customerAt: number, readAt: number): number => {
    const pattern = patterns[input.customerIsArabic ? customerAt : readAt];
    const latinAt = input.customerIsArabic ? readAt : customerAt;
    if (!pattern) return 0;
    const fits = (word: string) => pattern.test(word) || (/^[ea]l.{3,}/.test(word) && pattern.test(word.slice(2)));
    if (fits(latin[latinAt])) return 1;
    return latinAt + 1 < latin.length && fits(latin[latinAt] + latin[latinAt + 1]) ? 2 : 0;
  };

  // On a sign's text the run may start anywhere but only on his given name; a split name starts at its
  // first word, where a long name may have lost the given name to the plate's damage.
  const starts = input.isSignText
    ? Array.from({ length: readSize }, (_, at) => ({ customer: 0, read: at }))
    : Array.from({ length: customerSize >= 3 ? 2 : 1 }, (_, at) => ({ customer: at, read: 0 }));
  for (const start of starts) {
    const opening = pair(start.customer, start.read);
    if (opening === 0) continue;
    let size = customerSize;
    let found = 1;
    let customerAt = start.customer + 1;
    let readAt = start.read + 1;
    if (opening === 2 && input.customerIsArabic) readAt += 1;
    if (opening === 2 && !input.customerIsArabic) {
      customerAt += 1;
      size -= 1;
    }
    while (customerAt < customerSize) {
      let used = 0;
      let step = 0;
      for (; step < 3 && readAt + step < readSize; step += 1) {
        used = pair(customerAt, readAt + step);
        if (used > 0) break;
      }
      customerAt += 1;
      if (used === 0) continue;
      found += 1;
      readAt += step + 1;
      if (used === 2 && input.customerIsArabic) readAt += 1;
      if (used === 2 && !input.customerIsArabic) {
        customerAt += 1;
        size -= 1;
      }
    }
    if (found >= 2 && size - found <= (size >= 3 ? 1 : 0)) return true;
  }
  return false;
}

// ── A place's name ──────────────────────────────────────────────────────────────────────────────

/**
 * A place's text as the comparison reads it: ماري مرقص, مار مرقس and مارمرقس are one
 * hospital, Saint Mark's, and "الشفاء العاجل" is a wish on a notice, never the hospital الشفاء.
 */
export function placeTextOneWay(text: string): string {
  return text
    .replace(/مار[يى]?\s*مرق[سص]/gu, "مارمرقس")
    .replace(/الشفاء\s+العاجل/gu, " ");
}

/**
 * 🔴 A FACILITY ON THE DOCTORS' LIST. About forty PM rows are a hospital, a centre or a nursery, and their
 * board names a place, so the place axis is asked for them as well — on the words that say WHICH one, and
 * only those. Replayed first on the whole name, "عيادة مستشفي الهادي اطفال" matched every children's doctor
 * in the country on عيادة and اطفال. A name that carries a title is a doctor's practice and stays a person.
 */
const FACILITY_OPENING = /^\s*(?:مستشف[يى]|مستوصف|مركز|مجمع|حضان[ةه]|عياد(?:ة|ه|ات))\s/u;
const CARRIES_A_TITLE = /(?:^|\s)(?:د|دكتور|دكتوره|دكتورة|الدكتور|الدكتورة|الدكتوره)(?:[\s./\\]|$)/u;

const FACILITY_KIND = /^و?(?:ال)?(?:مستشف[يى]|مستشفيات|مستوصف|مركز|مجمع|حضان[ةه]|حضانات|عياد[ةه]|عيادات|طب|الطبي|طبي|طبي[ةه]|تخصصي|تخصصى|تخصصي[ةه]|كلينك|مصر)$/u;

/** The words that say which facility a doctors'-list row is, or null when the row is a person or names none. */
export function pmFacilityName(name: string | null): string | null {
  if (name === null || !FACILITY_OPENING.test(name) || CARRIES_A_TITLE.test(name)) return null;
  const isSpeciality = (word: string) =>
    SPECIALITY_WORDS.has(normalizeContactName(word).replace(/^و?ال/u, ""));
  const words = name.split(/\s+/).filter((word) => word.length > 1 && !FACILITY_KIND.test(word) && !isSpeciality(word));
  return words.length > 0 ? words.join(" ") : null;
}
