/**
 * WHO A COLLEAGUE'S DAY NOTE NAMES — the pure half of the third question Phoenix puts to the Super Admin
 * (`day-record-questions.ts`).
 *
 * Why (24 Dec 2026): on 3 and 10 December a regional manager had no record of his own, and full days were proposed
 * against him. A rep had recorded a scientific event and named him in it on the 3rd, and two more a meeting with him on
 * the 10th, in the free text of their own day. Nothing read it.
 *
 * 🔴 A NAME IN A NOTE IS A QUESTION, NEVER COVERAGE (owner, 2026-11-28: "never automatic … he asks the super admin").
 * So a wrong match costs one unticked box and a missed one costs the question, and the rules below stay narrow:
 *
 *   - only a MANAGER of the same line as the person who wrote the note, or the Training Manager, who serves every
 *     line — never the writer himself (`isNotedManagerOf`);
 *   - his first name AND another of his names, side by side, is him;
 *   - his first name alone counts only straight after "Dr", and only when no other manager of that line answers to it.
 *
 * Reps write in English, in Arabic and in both at once ("ميتنج مع د فادى منصور"), so a word is compared by its
 * consonants: vowels and doubled letters are where the same name is spelled five ways. A name of one consonant ("Ali",
 * "علي") is compared whole. Pure — no database, no AI; pinned by tests/private-calendar-named-in-note.test.ts.
 */

const ARABIC_CONSONANTS: Readonly<Record<string, string>> = {
  ب: "b", ت: "t", ث: "s", ج: "g", ح: "h", خ: "k", د: "d", ذ: "z", ر: "r", ز: "z", س: "s", ش: "s", ص: "s", ض: "d",
  ط: "t", ظ: "z", غ: "g", ف: "f", ق: "k", ك: "k", ل: "l", م: "m", ن: "n", ه: "h",
};

/** The vowels, read only for a name too short to be told by its consonants. */
const ARABIC_VOWELS: Readonly<Record<string, string>> = { ا: "a", أ: "a", إ: "a", آ: "a", ع: "a", ة: "a", و: "o", ي: "i", ى: "i", ئ: "i" };

/** "El" / "Al" / "ال" standing as a word of its own inside a name ("karim el banna"). */
const ARTICLES: ReadonlySet<string> = new Set(["el", "al", "ال"]);

/** The titles written straight before a colleague's first name. */
const TITLE_WORDS: ReadonlySet<string> = new Set(["dr", "d", "doctor", "doc", "mr", "mrs", "ms", "د", "دكتور", "دكتوره", "دكتورة", "ا", "أ", "مستر"]);

/** "محمد" and "محمود" (Mohamed, Mahmoud) share every consonant, so that spelling never stands alone. */
const AMBIGUOUS_ALONE: ReadonlySet<string> = new Set(["mhmd"]);

/** One word by its consonants: "Fady", "Fadi" and "فادي" are all "fd"; "Mansour" and "منصور" are "mnsr". */
export function nameSkeleton(word: string): string {
  const lower = word.normalize("NFKD").replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "").toLowerCase();
  let out = "";
  const push = (letter: string) => {
    if (letter && out[out.length - 1] !== letter) out += letter;
  };
  const latin = lower.replace(/sh|ch/g, "s").replace(/kh/g, "k").replace(/gh/g, "g").replace(/th/g, "s").replace(/ph/g, "f");
  for (const [index, letter] of [...latin].entries()) {
    if (letter in ARABIC_CONSONANTS) {
      // A final ه is the feminine ending ("دكتوره"), a vowel and not the letter.
      if (letter === "ه" && index === [...latin].length - 1 && out.length > 0) continue;
      push(ARABIC_CONSONANTS[letter]);
      continue;
    }
    if (!/[a-z]/.test(letter) || /[aeiouyw]/.test(letter)) continue;
    push(letter === "c" || letter === "q" ? "k" : letter === "j" ? "g" : letter === "v" ? "f" : letter === "x" ? "ks" : letter);
  }
  return out;
}

/** What a word is compared by: its consonants, or the whole word when it holds fewer than two ("Ali", "Aly", "علي"). */
function nameKey(word: string): string {
  const skeleton = nameSkeleton(word);
  if (skeleton.length >= 2) return skeleton;
  let out = "";
  for (const letter of word.toLowerCase()) {
    const plain = ARABIC_VOWELS[letter] ?? ARABIC_CONSONANTS[letter] ?? (letter === "y" ? "i" : letter);
    if (/[a-z]/.test(plain) && out[out.length - 1] !== plain) out += plain;
  }
  return out;
}

/** The words of a note or a name, in order, without punctuation. */
function wordsOf(text: string): string[] {
  return text.normalize("NFC").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
}

export type NoteNameCandidate = { fullName: string | null; hrId: string; nickname: string | null };

/**
 * Whose name in this writer's note is worth asking about: a manager of the writer's own line, or the Training Manager,
 * who serves every line and sits on none. Never the writer.
 */
export function isNotedManagerOf(
  writer: { hrId: string; lineId: string | null },
  person: { hrId: string; jobTitle: string | null; lineId: string | null },
): boolean {
  if (person.hrId.trim().toUpperCase() === writer.hrId.trim().toUpperCase()) return false;
  if (/training\s+manager/i.test(person.jobTitle ?? "")) return true;
  return /manager/i.test(person.jobTitle ?? "") && person.lineId !== null && person.lineId === writer.lineId;
}

/** The first name and the other names a person is written by, as they are compared. */
function namesOf(person: NoteNameCandidate): { first: Set<string>; rest: Set<string> } {
  const first = new Set<string>();
  const rest = new Set<string>();
  for (const name of [person.nickname, person.fullName]) {
    // "El Banna" is two words of one name: the article alone names nobody.
    const parts = wordsOf(String(name ?? "")).filter((word) => !ARTICLES.has(word)).map(nameKey);
    if (parts[0] && parts[0].length >= 2) first.add(parts[0]);
    for (const part of parts.slice(1)) if (part.length >= 2) rest.add(part);
  }
  return { first, rest };
}

/**
 * Whom of these people the note names. See the header for the two ways a name counts. Every person at most once, in
 * the order given.
 */
export function peopleNamedInNote(note: string | null | undefined, people: readonly NoteNameCandidate[]): string[] {
  const words = wordsOf(String(note ?? ""));
  if (words.length === 0) return [];
  const keys = words.map(nameKey);
  const known = people.map((person) => ({ hrId: person.hrId, ...namesOf(person) }));
  const named = new Set<string>();
  keys.forEach((key, index) => {
    if (key.length < 2) return;
    const answering = known.filter((person) => person.first.has(key));
    if (answering.length === 0) return;
    const after = ARTICLES.has(words[index + 1] ?? "") ? keys[index + 2] : keys[index + 1];
    const byFullName = answering.filter((person) => after !== undefined && person.rest.has(after));
    if (byFullName.length > 0) {
      for (const person of byFullName) named.add(person.hrId);
      return;
    }
    if (answering.length === 1 && !AMBIGUOUS_ALONE.has(key) && TITLE_WORDS.has(words[index - 1] ?? "")) named.add(answering[0].hrId);
  });
  return people.flatMap((person) => (named.has(person.hrId) ? [person.hrId] : []));
}
