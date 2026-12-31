/**
 * Report It — does a visit comment say that a medicine did somebody harm? No I/O and no model: plain rules over
 * the words the rep already wrote, so the same comment always gets the same answer and a missed one can be fixed.
 *
 * A doctor tells a rep "it gives my patients a headache", the rep types it into the visit comment, and until now
 * nobody on the safety desk ever saw it. This finds that sentence; a PERSON on the desk decides what it is.
 *
 * 🔴 A FIND IS A SENTENCE TO READ, NEVER A REPORT AND NEVER A FACT. It files nothing by itself, joins no count of
 * adverse reactions and says nothing about the rep.
 *
 * ## Why a symptom alone is never enough
 *
 * Most comments that name a headache name what the medicine TREATS ("Conviban for migraine"). So a symptom counts
 * only beside words that blame something for it: a causing verb before it, a complaint about it, a patient who got
 * it, or the medicine being stopped for it. A denial ("it does not cause a headache") and a question ("he asked
 * about the side effects") are not finds.
 *
 * Measured on every real comment from 1 Sep to 30 Dec 2026; the account is in `.claude/rules/report-it.md`.
 */

import { visitObjectionLabel } from "@/lib/phoenix-crm/visit-outcome";

export type CommentFindKind = "side_effect" | "taste";

export type CommentFind = {
  kind: CommentFindKind;
  /** The rep's own words around each find, cut at a word and never changed; two far apart are two lines. */
  quote: string;
};

/** Words kept on each side of the find, so the sentence can be understood alone. */
const QUOTE_WORDS_BEFORE = 22;
const QUOTE_WORDS_AFTER = 18;

/** One spelling per word: no marks, one alef, one yeh, one heh, no stretching and no punctuation. */
export function foldCommentWord(word: string): string {
  return word
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/gu, "")
    .replace(/[أإآٱ]/gu, "ا")
    .replace(/ى/gu, "ي")
    .replace(/ئ/gu, "ي")
    .replace(/ؤ/gu, "و")
    .replace(/ة/gu, "ه")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

type Word = { raw: string; fold: string; /** Ends a sentence: what follows is another thought. */ stop: boolean };

function wordsOf(comment: string): Word[] {
  const words: Word[] = [];
  for (const line of comment.split(/\n+/u)) {
    const parts = line.split(/\s+/u).filter(Boolean);
    for (const [index, raw] of parts.entries()) {
      words.push({ raw, fold: foldCommentWord(raw), stop: index === parts.length - 1 || /[.!؟?؛;]$/u.test(raw) });
    }
  }
  return words;
}

/** The small words Arabic glues to the front of a noun: and, the, with, for, from. */
const GLUE = "(?:و|ف)?(?:ال|بال|لل|ب|ل|كال)?";

function anyOf(stems: string): RegExp {
  return new RegExp(`^${GLUE}(?:${stems})$`, "u");
}

/** What a medicine can do to somebody. Never a find by itself: see the note at the top. */
const SYMPTOM = anyOf(
  [
    "صداع|دوخه|دوار|نعاس|خمول|كسل|زغلله|هلوسه|عصبيه|تهيج",
    "غثيان|ترجيع|استفراغ|قيء|اسهال|امساك|مغص|انتفاخ|انتفاخات|غازات|حموضه|حرقان",
    "طفح|راش|حكه|هرش|حساسيه|ارتكاريا|تورم|ورم|هبوط|خفقان|نزيف|تشنج|تشنجات|رعشه|تنميل|نهجان",
    "تمزق|التهاب|تسمم|جفاف|اغماء|اغماءه|تقلصات|قرحه|احمرار|تحسس|ارتجاع",
    "headache|headaches|migraine|dizziness|drowsiness|somnolence|insomnia|nausea|vomiting|diarrhea|diarrhoea",
    "constipation|colic|bloating|heartburn|rash|itching|urticaria|allergy|edema|oedema|swelling|palpitation",
    "palpitations|bleeding|tremor|convulsions|numbness|rupture|tendinitis|tendonitis|hallucinations|hypotension|hypertension",
  ].join("|"),
);

/** Sleeplessness, read without the glued "ف" and "ب": "فارق" is "a difference", and "بقي" beside it is "became". */
const SLEEPLESS = /^و?(?:ال)?ارق$/u;

/** Pain counts only in a place a medicine is blamed for, because "tired" and "pain" fill ordinary sentences. */
const PAIN = anyOf("الم|الام|وجع|تعب|pain|upset");
const PAIN_PLACE = anyOf("معده|معدته|معدتها|بطن|بطنه|بطنها|stomach|gastric|abdominal");

/** The symptom as a verb, with the medicine after it: "المريض بيدوخ عليه". */
const FEELS = /^(?:و|ف)?(?:بي|بت|ي|ت)?(?:دوخ|دوخت|دوخوا|دوخو|نعس|نعست|هرش|هرشت|استفرغ|استفرغت|رجع|رجعت|تعب|تعبت|تعبوا|تعبو|ورم|ورمت)$/u;
const PATIENT = /^(?:و|ف)?(?:ال|لل)?(?:مريض|مرضي|عيان|عيانين|بيشنت|بيشينت|طفل|اطفال|patient|patients|child|baby)$/u;
const ON_IT = /^(?:عليه|عليها|منه|منها)$/u;
const RETURNS = /رجع|تعب/u;

/** One verb that is the effect itself: "بينيم" makes him sleepy, "بيسهره" keeps him awake. Never "باي نيم", "by name". */
const EFFECT_VERB = /^(?:و|ف)?(?:بي|بت)(?:نيم|سهر|هبط|زغلل)(?:ه|ها|هم|ني)?$/u;
/** Verbs that harm the place after them: "بيعلي الضغط", "بيتعب المعدة", "بيبوظ الكبد". "Pressure on" somebody is not blood pressure. */
const MOVES_PRESSURE = /^(?:و|ف)?(?:بي|بت)(?:علي|رفع|زود|وطي|نزل|هبط)(?:له|لها|لهم)?$/u;
const PRESSURE = /^(?:ال)?ضغط(?:ه|ها|هم)?$/u;
const HARMS = /^(?:و|ف)?(?:بي|بت)(?:تعب|وجع|هيج|حرق|بوظ|ضر|اذي|دمر|لخبط)(?:له|لها|لهم)?$/u;
const ORGAN = /^(?:ال|ل|لل)?(?:معده|معدته|معدتها|بطن|بطنه|بطنها|قولون|كبد|كلي|كليه|قلب|اعصاب|جلد|stomach|liver|kidney|heart)$/u;
const ON = /^(?:علي|ع|عل|on)$/u;

/** "Side effect" in the ways the field types it. */
const SIDE = /^(?:و|ف)?(?:ال|بال|لل|ب|ل)?(?:سايد|side|sideeffect|sideeffects|سايدايفكت|سايدايفيكت)$/u;
const EFFECT = /^(?:ال)?(?:اي?ف[يا]?ك?ت?س?|افيكت|افيكتس|ايفيكت|ايفيكتس|ايفكت|ايفكتس|افكت|افكتس|effect|effects|efect|efects)$/u;
const SIDE_NOUN = /^(?:و|ف|ب|ل)?(?:ال|بال|لل)?(?:اعراض|عرض|اثار|اثر|اضرار|تاثيرات)$/u;
const SIDE_ADJECTIVE = /^(?:ال)?(?:جانبيه|جانبي)$/u;
const ADVERSE = /^(?:adverse|adr|adrs)$/u;

/** Something caused it: "بيعمل صداع", "causes a rash". */
const CAUSES = /^(?:و|ف)?(?:بي|بت|هي|هت|ي|ت)?(?:عمل|عملت|عمله|عملها|عملهم|عملتله|عملله|عملي|سبب|سببت|سببه|سببلهم|سببله)$|^(?:cause|causes|caused|causing|induce|induces|induced)$/u;
/** The patient got it: "جاله صداع". Never "بتجيله", which is a patient arriving with the illness. */
const GOT = /^(?:و|ف)?(?:جاله|جالها|جالهم|جاتله|جاتلها|جتله|جتلها|حصله|حصلها|حصلهم|حصلتله|حصلتلها|جالو|جاتلهم)$/u;
/** Somebody complained of it. */
const COMPLAINT = /^(?:و|ف|ال|ب)*(?:شكوي|شكاوي|شكوه|شكوته|شكوتهم|اشتكي|اشتكت|اشتكوا|اشتكو|بيشتكي|بتشتكي|بيشتكوا|بيشتكو|يشتكي|تشتكي|complain|complains|complained|complaint|complaints|complaining)$/u;
/** A problem with it: "شاف مشكلة في موضوع الترجيع" — never "مشاكل الدوخة", which is the illness itself. */
const PROBLEM = /^(?:و|ف|ال|ب)*(?:مشكله|مشاكل|مشكلته|مشكلتها|problem|problems|issue)$/u;
const IN_OR_WITH = /^(?:في|ف|مع|من|with|of)$/u;
/** The medicine was stopped, and the symptom is why. */
const STOPPED = /^(?:و|ف)?(?:وقف|وقفه|وقفها|وقفته|وقفتها|وقفوه|وقفت|بطل|بطله|بطلته|بطلوه|stopped|discontinued)$/u;
const BECAUSE = /^(?:علشان|عشان|بسبب|لانه|لانها|لان|because|due)$/u;

const DENIAL = /^(?:و|ف)?(?:مش|مفيش|مافيش|ملوش|ملهاش|مالوش|مالهاش|معندوش|معندهاش|بدون|غير|ليس|لا|لم|من?غير|مبقاش|مبقتش|مبقوش|no|not|without|never|doesnt|dont|didnt|nor)$/u;
/** The one-word denial Arabic wraps around a verb: "ميعملش", "معملش", "مبيعملش", "مسببش", "مبيسببش". */
const DENIED_VERB = /^(?:و|ف)?م(?:ا)?(?:بي|بت|ب|ي|ت)?(?:عمل|سبب|جا|حصل|شتك|شتكي|اشتكا|اشتك|بقتش)\p{L}*ش$/u;
const NOBODY = /^(?:و|ف)?(?:محدش|ماحدش|محدس|nobody|noone)$/u;
/** Someone wants to know about it, or fears it: nobody has had it. */
const ASKED = /^(?:و|ف)?(?:سال(?:ت|نا|و|وا|تني|ني)?(?:ه|ها|هم)?|بيسال|بتسال|استفسر|استفسرت|يسال|تسال|هل|ask|asked|asks|asking|هيسال|عايز|عايزه|عاوز|عاوزه|سوال|سواله|سوالها|اسيله)$/u;
/** Fear of a side effect, or one that is only possible, is not one that happened. */
const FEARED = /^(?:و|ف)?(?:خايف|خايفه|بيخاف|بتخاف|يخاف|تخاف|تخوف|تخوفه|تخوفها|متخوف|متخوفه|قلقان|قلقانه|afraid|worried)$/u;
const POSSIBLE = /^(?:ال)?(?:محتمله|محتمل|متوقعه|possible|potential|expected)$/u;
/** "There is no relation between it and what raises the pressure": the denial stands far from the verb. */
const NO_LINK = /^(?:و|ف|ال)?(?:علاقه|relation)$/u;
/** What the medicine is FOR: "مناسب للصداع", "لحالات الدوخة", "علاج الإمساك". */
const TREATS = /^(?:و|ف)?(?:ال|لل|ل|ب)?(?:حالات|حاله|حالته|حالاته|لحالات|علاج|لعلاج|وقايه|مناسب|مناسبه|خيار|اختيار|يعالج|بيعالج|بتعالج|لدعم|for|treat|treats|treatment|indicated|cases|case)$/u;

const TASTE = /^(?:و|ف)?(?:ال|بال|لل|ب|ل)?(?:طعم|طعمه|طعمها|طعمو|طعهم|taste|tastes)$/u;
const TASTE_BAD = /^(?:و|ف)?(?:ال)?(?:وحش|وحشه|سيء|سيي|سي|مر|زفت|صعب|صعبه|فظيع|bad|bitter|awful|terrible|unpleasant|مقرف|يقرف)$/u;
/** The taste was refused outright: "معجبهاش", "رافض طعمه", "اعترض على الطعم". */
const TASTE_REFUSED = /^(?:و|ف)?(?:ال)?(?:معجبهاش|معجبهوش|معجبوش|معجبهمش|رافض|رافضه|رافضين|اعترض|اعترضت|اعترضوا|ممرر|ممرره)$/u;
/** The complaint is settled: "حلينا مشكلة الطعم". */
const SOLVED = /^(?:و|ف)?(?:ال)?(?:حلينا|حليناها|حلت|حل|اتحل|اتحلت|انحلت|solved|fixed)$/u;
/** After a denial, a good word is a bad one: "مش حلو", "غير مقبول". */
const TASTE_GOOD = /^(?:و|ف)?(?:ال)?(?:حلو|حلوه|احسن|مقبول|مقبوله|متقبل|متقبله|متقبلين|متقبلينه|عاجب|عاجبه|عاجبها|عاجبهم|كويس|كويسه|لطيف|good|acceptable|accepted|nice)$/u;

function near(words: Word[], from: number, to: number, test: RegExp): number {
  for (let index = Math.max(0, from); index <= Math.min(words.length - 1, to); index += 1) {
    if (test.test(words[index].fold)) return index;
  }
  return -1;
}

/** Where the sentence holding `index` begins and ends, so blame never crosses from one thought to the next. */
function sentence(words: Word[], index: number): { from: number; to: number } {
  let from = index;
  while (from > 0 && !words[from - 1].stop) from -= 1;
  let to = index;
  while (to < words.length - 1 && !words[to].stop) to += 1;
  return { from, to };
}

function denied(words: Word[], index: number, floor: number): boolean {
  return near(words, Math.max(floor, index - 2), index - 1, DENIAL) >= 0
    || near(words, Math.max(floor, index - 3), index - 1, NOBODY) >= 0
    || near(words, Math.max(floor, index - 2), index - 1, DENIED_VERB) >= 0;
}

/** The words that blame something for the symptom at `at`, or -1 when nothing does. */
function blame(words: Word[], at: number, from: number, to: number): number {
  for (let index = at - 1; index >= Math.max(from, at - 4); index -= 1) {
    if (CAUSES.test(words[index].fold) || GOT.test(words[index].fold)) {
      return denied(words, index, from) || near(words, index + 1, at - 1, TREATS) >= 0 ? -1 : index;
    }
    if (DENIED_VERB.test(words[index].fold)) return -1;
  }
  for (let index = Math.max(from, at - 9); index <= Math.min(to, at + 4); index += 1) {
    if (index === at) continue;
    const word = words[index].fold;
    if ((COMPLAINT.test(word) || (PROBLEM.test(word) && at - index >= 2 && at - index <= 4 && IN_OR_WITH.test(words[index + 1].fold))) && !denied(words, index, from)) {
      return near(words, Math.min(index, at) + 1, Math.max(index, at) - 1, TREATS) >= 0 ? -1 : index;
    }
    if (STOPPED.test(word) && index < at && near(words, index + 1, at - 1, BECAUSE) >= 0 && !denied(words, index, from)) return index;
  }
  return -1;
}

function sideEffectAt(words: Word[], index: number): boolean {
  const { from, to } = sentence(words, index);
  const word = words[index].fold;
  const next = words[index + 1]?.fold ?? "";

  const named = (SIDE.test(word) && (EFFECT.test(next) || /effe|ايف|افي|افك/u.test(word)))
    || (SIDE_NOUN.test(word) && SIDE_ADJECTIVE.test(next))
    || (ADVERSE.test(word) && next !== "");
  if (named) {
    return !denied(words, index, from)
      && near(words, Math.max(from, index - 9), index - 1, ASKED) < 0
      && near(words, Math.max(from, index - 4), index - 1, FEARED) < 0
      && near(words, index + 1, Math.min(to, index + 3), POSSIBLE) < 0;
  }

  // "بيرجع منه" is also "he goes back to it" and "تعب منه" is also "he is tired of it", so those two need a patient.
  if (FEELS.test(word) && ON_IT.test(next) && !denied(words, index, from)) {
    return !RETURNS.test(word) || near(words, Math.max(from, index - 4), index - 1, PATIENT) >= 0;
  }

  // The verb carries the blame by itself. A question about it, a fear of it and a "may" are not somebody it happened to.
  const verb = EFFECT_VERB.test(word)
    || (MOVES_PRESSURE.test(word) && PRESSURE.test(next) && !ON.test(words[index + 2]?.fold ?? ""))
    || (HARMS.test(word) && ORGAN.test(next));
  if (verb) {
    return !denied(words, index, from)
      && !/[?؟]/u.test(words[to].raw)
      && near(words, Math.max(from, index - 5), index - 1, ASKED) < 0
      && near(words, Math.max(from, index - 4), index - 1, FEARED) < 0
      && near(words, Math.max(from, index - 9), index - 1, NO_LINK) < 0;
  }

  const symptom = SYMPTOM.test(word) || SLEEPLESS.test(word)
    || (PAIN.test(word) && near(words, index + 1, Math.min(to, index + 3), PAIN_PLACE) >= 0)
    || (PAIN_PLACE.test(word) && /^(?:pain|upset)$/u.test(next));
  if (!symptom) return false;
  const cause = blame(words, index, from, to);
  if (cause < 0) return false;
  return near(words, Math.max(from, Math.min(cause, index) - 3), Math.min(cause, index) - 1, ASKED) < 0;
}

function tasteAt(words: Word[], index: number): boolean {
  if (!TASTE.test(words[index].fold)) return false;
  const { from, to } = sentence(words, index);
  for (let at = Math.max(from, index - 5); at <= Math.min(to, index + 5); at += 1) {
    if (at === index) continue;
    const word = words[at].fold;
    const no = denied(words, at, from);
    if ((TASTE_BAD.test(word) && at > index) || TASTE_REFUSED.test(word) || COMPLAINT.test(word) || PROBLEM.test(word)) {
      const settled = near(words, Math.max(from, at - 2), Math.min(to, at + 2), SOLVED) >= 0;
      const asked = near(words, Math.max(from, at - 4), at - 1, ASKED) >= 0;
      if (!no && !settled && !asked) return true;
    } else if (TASTE_GOOD.test(word) && at > index && near(words, Math.max(index + 1, at - 2), at - 1, DENIAL) >= 0) {
      return true;
    }
  }
  return false;
}

/** The rep's own words around every find: windows that touch become one, and each one left is its own line. */
function quoteAround(words: Word[], finds: number[]): string {
  const windows: Array<{ from: number; to: number }> = [];
  for (const index of finds) {
    const from = Math.max(0, index - QUOTE_WORDS_BEFORE);
    const to = Math.min(words.length, index + QUOTE_WORDS_AFTER + 1);
    const last = windows.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else windows.push({ from, to });
  }
  return windows.map(({ from, to }) => words.slice(from, to).map((word) => word.raw).join(" ")).join("\n");
}

/** What the comment says, a side effect before a taste complaint; null when it says neither. */
export function readCommentForSafety(comment: string | null | undefined): CommentFind | null {
  if (!comment) return null;
  const words = wordsOf(comment);
  const all = (test: (words: Word[], index: number) => boolean) => words.flatMap((_, index) => (test(words, index) ? [index] : []));
  const harm = all(sideEffectAt);
  if (harm.length > 0) return { kind: "side_effect", quote: quoteAround(words, harm) };
  const taste = all(tasteAt);
  if (taste.length > 0) return { kind: "taste", quote: quoteAround(words, taste) };
  return null;
}

/** Words shown from each box of a visit the rep marked himself, whose sentence no rule found. */
const MARKED_WORDS = 45;

/**
 * What a visit says, its comment and the objection picked from the list together. "Side effects or safety" picked by
 * the person who was there needs no rule: the desk reads what he wrote about it (`said`), or else the whole comment.
 */
export function readVisitForSafety(written: string, objection: string | null | undefined, said?: string | null): CommentFind | null {
  const find = readCommentForSafety(written);
  if (find?.kind === "side_effect" || objection !== "safety") return find;
  const boxes = (said?.trim() || written).split("\n").map((box) => box.split(/\s+/u).filter(Boolean).slice(0, MARKED_WORDS).join(" ")).filter(Boolean);
  return { kind: "side_effect", quote: [`Objection picked on the visit: ${visitObjectionLabel("safety")}`, ...boxes].join("\n") };
}
