// A medicine's name, however it is written. Pure.
//
// Owner, 2026-12-27: "I should not have to write it exactly for Phoenix to read it", as Source of Sales already reads a
// distributor's spelling. So a name is compared by its SOUND, in one alphabet for Arabic and English: الكونفيبان,
// Conviban, Konviban and Convipan are one name, and ليفوفلوكساسين is levofloxacin.
//
// Medicine names stand close to each other and to plain words (Tavanic and Tavacin, Quinsair and cancer), so a name is
// never stretched far: a short one is said exactly, a middling one may lose or change a vowel, only a long one a consonant.
// The nearest known name wins, and a word nearer to another medicine names nothing of ours. Measured on 27 Dec 2026 on
// 6,240 trials, the news and the reps' own comments; what was heard rightly and wrongly is in docs/market-watch-names.md.

const ARABIC_SOUNDS: Record<string, string> = {
  ء: "", آ: "a", أ: "a", ؤ: "o", إ: "a", ئ: "i", ا: "a", ب: "b", ة: "a", ت: "t", ث: "t", ج: "g", ح: "h", خ: "k", د: "d", ذ: "d",
  ر: "r", ز: "s", س: "s", ش: "j", ص: "s", ض: "d", ط: "t", ظ: "s", ع: "a", غ: "g", ف: "f", ق: "k", ك: "k", ل: "l", م: "m",
  ن: "n", ه: "h", و: "o", ى: "i", ي: "i", پ: "b", چ: "g", ڤ: "f", گ: "g",
};
const ARABIC = /[\u0600-\u06ff]/;

/** One letter for each sound, the same in both scripts: vowels a, i, o; "j" is the sh of ش. */
export function soundOf(word: string): string {
  const known = sounds.get(word);
  if (known !== undefined) return known;
  const sound = readSound(word);
  if (sounds.size >= MOST_REMEMBERED) sounds.clear();
  sounds.set(word, sound);
  return sound;
}

const MOST_REMEMBERED = 100_000;
const sounds = new Map<string, string>();

function readSound(word: string): string {
  const lower = word.normalize("NFKC").toLowerCase();
  const letters = ARABIC.test(lower)
    ? [...lower].map((letter) => ARABIC_SOUNDS[letter] ?? "").join("").replace(/h$/, "a")
    : lower
        .normalize("NFD")
        .replace(/[^a-z]/g, "")
        .replace(/ph/g, "f")
        .replace(/sh/g, "\u0001")
        .replace(/j/g, "g")
        .replace(/\u0001|ch(?=[eiy])/g, "j")
        .replace(/([tkgcr])h/g, "$1")
        .replace(/^x|z/g, "s")
        .replace(/x/g, "ks")
        .replace(/c(?=[eiy])/g, "s")
        .replace(/[cq]/g, "k")
        .replace(/v/g, "f")
        .replace(/p/g, "b")
        .replace(/[ey]/g, "i")
        .replace(/[uw]/g, "o");
  // Ginkgo, gingko and ginko are said alike.
  return letters.replace(/kg|gk/g, "k").replace(/(.)\1+/g, "$1");
}

const VOWEL = /[aioh]/;

function skeleton(sound: string): string {
  return sound.replace(/[aioh]/g, "");
}

/** Letters changed, added, dropped or swapped with their neighbour; a vowel costs half a consonant. */
function distance(left: string, right: string, limit: number): number {
  const cost = (letter: string) => (VOWEL.test(letter) ? 0.5 : 1);
  let before: number[] = [];
  let above = [0];
  for (let j = 1; j <= right.length; j += 1) above[j] = above[j - 1]! + cost(right[j - 1]!);
  for (let i = 1; i <= left.length; i += 1) {
    const row = [above[0]! + cost(left[i - 1]!)];
    let best = row[0]!;
    for (let j = 1; j <= right.length; j += 1) {
      const [a, b] = [left[i - 1]!, right[j - 1]!];
      const changed = a === b ? 0 : VOWEL.test(a) && VOWEL.test(b) ? 0.5 : 1;
      let value = Math.min(above[j]! + cost(a), row[j - 1]! + cost(b), above[j - 1]! + changed);
      if (i > 1 && j > 1 && a === right[j - 2] && left[i - 2] === b) value = Math.min(value, before[j - 2]! + 1);
      row[j] = value;
      best = Math.min(best, value);
    }
    if (best > limit) return Number.POSITIVE_INFINITY;
    before = above;
    above = row;
  }
  return above[right.length]!;
}

/** Two neighbours swapped, everything else the same: سانجكو for ساجنكو. */
function isSwap(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  const at = [...left].findIndex((letter, index) => letter !== right[index]);
  return at >= 0 && left[at] === right[at + 1] && left[at + 1] === right[at] && left.slice(at + 2) === right.slice(at + 2);
}

/** A name this short, or with this few consonants, sounds like plain words: "used" is nearly Uzedy, "zinc" is Sinuc. */
const SHORT = 6;
const FEW_CONSONANTS = 3;

/**
 * How far this sound is from a name's: 0 is the same name said the same way, null is another word. `strict`: only a name
 * said the same way counts.
 */
function apart(sound: string, name: string, strict: boolean): number | null {
  if (sound === name) return 0;
  const size = name.length;
  const [heard, wanted] = [skeleton(sound), skeleton(name)];
  if (strict || size <= SHORT || wanted.length <= FEW_CONSONANTS || Math.abs(sound.length - size) > 4) return null;
  let limit = size === 7 ? 0.5 : size <= 9 ? 1 : 1.5;
  if (heard !== wanted) {
    if (isSwap(heard, wanted)) limit = 1;
    // One consonant wrong, never the first of a name that is not very long: resolvin is not Trisolvin.
    else if (size < 9 || Math.abs(heard.length - wanted.length) > 1 || (size < 12 && heard[0] !== wanted[0]) || distance(heard, wanted, 1) > 1) return null;
    else limit = size < 12 ? 1 : 1.5;
  }
  const found = distance(sound, name, limit);
  return found <= limit ? found : null;
}

/** The letters Arabic joins to the front of a word, the longest first. */
const JOINED = ["وبال", "وعال", "وال", "فال", "بال", "كال", "عال", "لل", "ال", "و", "ف", "ب", "ك", "ل"];

/** A word with and without what may be joined to it: الكونفيبان, and an English plural. */
function readings(word: string): readonly string[] {
  const known = read.get(word);
  if (known) return known;
  const stems = ARABIC.test(word) ? JOINED.filter((front) => word.startsWith(front) && word.length - front.length >= 4).map((front) => word.slice(front.length)) : word.length > 5 && word.endsWith("s") ? [word.slice(0, -1)] : [];
  const answer = [...new Set([word, ...stems].map(soundOf))].filter(Boolean);
  if (read.size >= MOST_REMEMBERED) read.clear();
  read.set(word, answer);
  return answer;
}
const read = new Map<string, readonly string[]>();

/** Said almost like a name we look for, and another thing. */
const OTHER_WORDS: readonly string[] = ["soymilk", "soy milk"];

type Known = { name: string; arabic: boolean; words: string[]; whole: string; ours: boolean; strict: boolean };
export type SpellingBook = { bySkeleton: ReadonlyMap<string, readonly Known[]>; heard: Map<string, readonly string[]>; longest: number };

/** Numbers are strengths, so they are stepped over; a name that carries one (S-26, K2) is only matched as written. */
const NUMBER = /\p{N}/u;

/** The word itself and every way of losing one of its letters: two words one letter apart share one of these. */
function withOneLess(word: string): string[] {
  return [word, ...Array.from(word, (_, at) => word.slice(0, at) + word.slice(at + 1))];
}

/** `strict`: names nobody typed for us, so only the same sound counts. */
export function spellingBook(names: readonly string[], strict: readonly string[] = []): SpellingBook {
  const known = (name: string, more: Pick<Known, "ours" | "strict">): Known[] => {
    const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const said = words.map(soundOf);
    return words.length === 0 || NUMBER.test(name) || said.some((sound) => !sound) ? [] : [{ arabic: ARABIC.test(name), name, whole: soundOf(words.join("")), words: said, ...more }];
  };
  const bySkeleton = new Map<string, Known[]>();
  let longest = 1;
  const typed = new Set(names);
  const entries = [
    ...[...typed].flatMap((name) => known(name, { ours: true, strict: false })),
    ...[...new Set(strict)].filter((name) => !typed.has(name)).flatMap((name) => known(name, { ours: true, strict: true })),
    ...OTHER_WORDS.flatMap((name) => known(name, { ours: false, strict: false })),
  ];
  for (const entry of entries) {
    longest = Math.max(longest, entry.words.length);
    const bones = skeleton(entry.whole);
    for (const key of new Set(entry.strict || entry.whole.length < 7 ? [bones] : withOneLess(bones))) bySkeleton.set(key, [...(bySkeleton.get(key) ?? []), entry]);
  }
  return { bySkeleton, heard: new Map(), longest };
}

/** The same book for the same names, so what one page heard the next one remembers. */
const books = new Map<string, SpellingBook>();
export function bookOf(names: readonly string[], strict: readonly string[] = []): SpellingBook {
  const key = `${names.join("|")}#${strict.join("|")}`;
  const book = books.get(key) ?? spellingBook(names, strict);
  if (!books.has(key) && books.size >= 400) books.clear();
  books.set(key, book);
  return book;
}

function between(words: readonly string[], known: Known): number | null {
  // An English word is never read as an Arabic name: "allergic" is not لورجيك, whose English name is on the list too.
  const arabic = ARABIC.test(words[0]!);
  if (known.arabic && !arabic) return null;
  // The other way round the vowels say little, so only the same sound counts.
  const strict = known.strict || known.arabic !== arabic;
  if (strict && known.whole.length <= SHORT) return null;
  if (words.length === known.words.length) {
    let total = 0;
    for (const [at, wanted] of known.words.entries()) {
      const found = readings(words[at]!).flatMap((sound) => apart(sound, wanted, strict) ?? []);
      if (found.length === 0) return null;
      total += Math.min(...found);
    }
    return total;
  }
  // One word written as two, or two as one: Sato Slim. Only when everything else is right.
  if (known.whole.length < 7 || Math.abs(words.length - known.words.length) !== 1) return null;
  const found = Math.min(...readings(words.join("")).map((sound) => apart(sound, known.whole, strict) ?? 9));
  return found <= 0.5 ? found + 0.25 : null;
}

/** The names these words are nearest to: none, one, or several that are said alike. */
function nearest(words: readonly string[], book: SpellingBook): readonly string[] {
  const key = words.join(" ");
  const remembered = book.heard.get(key);
  if (remembered) return remembered;
  const candidates = new Set<Known>();
  for (const sound of readings(words.join(""))) {
    if (sound.length < 4) continue;
    for (const bones of sound.length >= 6 ? withOneLess(skeleton(sound)) : [skeleton(sound)]) for (const known of book.bySkeleton.get(bones) ?? []) candidates.add(known);
  }
  let least = Number.POSITIVE_INFINITY;
  let names: Known[] = [];
  for (const known of candidates) {
    const found = between(words, known);
    if (found === null || found > least) continue;
    if (found < least) names = [];
    least = found;
    names.push(known);
  }
  const answer = names.some((known) => !known.ours) ? [] : names.map((known) => known.name);
  if (book.heard.size >= MOST_REMEMBERED) book.heard.clear();
  book.heard.set(key, answer);
  return answer;
}

/** Every known name this text carries, however it is spelled. `fromStart`: only a name the text begins with. */
export function heardNames(foldedText: string, book: SpellingBook, fromStart = false): ReadonlySet<string> {
  const words = foldedText.split(" ").filter((word) => word && !NUMBER.test(word));
  const names = new Set<string>();
  for (let at = 0; at < (fromStart ? Math.min(1, words.length) : words.length); at += 1) {
    for (let size = 1; size <= book.longest + 1 && at + size <= words.length; size += 1) for (const name of nearest(words.slice(at, at + size), book)) names.add(name);
  }
  return names;
}

/** Is what a person typed in a search box this name, however they spell it? */
export function soundsLike(typed: string, name: string): boolean {
  const wanted = soundOf(name.replace(/[^\p{L}]+/gu, ""));
  return wanted.length >= 4 && readings(typed.toLowerCase().replace(/[^\p{L}]+/gu, "")).some((sound) => apart(sound, wanted, false) !== null);
}
