/**
 * Which ready question a person means by what they typed. Pure, with no AI: words against the question's own words and
 * its key words. A rep typed «مين واقع الدكاتره اللى ماخدتش فركونسى» on 28 Dec 2026 and was told there was no answer,
 * because the list only knew «فريكونسي»: a foreign word in Arabic letters is spelled as each person hears it, so two
 * spellings with the same consonants are one word.
 */
/** `p`: the page's own name, which is what many people type. */
export type FinoAsked = { ar?: string; k: string; p?: string; t: string };

export const normal = (text: string): string =>
  text.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[^a-z0-9\u0600-\u06ff ]+/g, " ").replace(/\s+/g, " ").trim();

/** Without the small marks over and under its letters: «أعدّل» typed is «أعدل». Never done to a question's own words, where «موقّع» (signed) is not «موقع» (a place). */
export const unmarked = (text: string): string => text.replace(/[\u0640\u064b-\u0652\u0670]/g, "");

const bare = (word: string): string => (/^ال..../.test(word) ? word.slice(2) : word);

/** The consonants of an Arabic word of five letters or more, or nothing when too few are left to tell words apart. */
const bones = (word: string): string => {
  const left = /^[\u0600-\u06ff]{5,}$/.test(word) ? word.replace(/[اويهءئؤ]/g, "") : "";
  return left.length >= 4 ? left : "";
};

/** Politeness and filling: they say nothing about the question, and a long polite sentence is not a harder one. */
const FILLING = new Set("قولي قوللي قول قلي ممكن هل يا تري لو سمحت معلش كدا كده بقي بقا طب طيب عاوز عاوزه عايز عايزه نفسي هات هاتلي بليز فينو please pls can could would you tell need want wanna to i fino hey".split(" "));
/** The words of a sentence, as they are matched: filling gone, unless there is nothing else. */
export function spokenWords(typed: string): string[] {
  const all = normal(typed.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))).split(" ").filter(Boolean);
  const said = all.filter((word) => !FILLING.has(word));
  return said.length ? said : all;
}

/**
 * The same word with a slip of the hand: one letter wrong, missing, extra, or two that changed places ("eidt",
 * «الاربا»), and two in a long English one ("acchicment"). The first letter is right, and short words are never guessed.
 */
export function isSlipOf(typed: string, known: string): boolean {
  const latin = /^[a-z]+$/.test(typed) && /^[a-z]+$/.test(known);
  if (typed[0] !== known[0] || typed === known || Math.min(typed.length, known.length) < (latin ? 4 : 5)) return false;
  const most = latin && Math.min(typed.length, known.length) >= 8 ? 2 : 1;
  if (Math.abs(typed.length - known.length) > most) return false;
  const rows = Array.from({ length: typed.length + 1 }, (_, i) => Array.from({ length: known.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  for (let i = 1; i <= typed.length; i += 1) for (let j = 1; j <= known.length; j += 1) {
    const swap = i > 1 && j > 1 && typed[i - 1] === known[j - 2] && typed[i - 2] === known[j - 1] ? rows[i - 2][j - 2] + 1 : 9;
    rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (typed[i - 1] === known[j - 1] ? 0 : 1), swap);
  }
  return rows[typed.length][known.length] <= most;
}

/** A question's own words, and what each typed word was worth against them: he is asked again on every key pressed. */
type Heard = { own: Set<string>; spelled: Set<string>; worth: Map<string, number> };
const HEARD = new WeakMap<FinoAsked, Heard>();
function heardBy(question: FinoAsked): Heard {
  let heard = HEARD.get(question);
  if (!heard) {
    const own = new Set(normal(`${question.t} ${question.ar || ""} ${question.k} ${question.p || ""}`).split(" ").map(bare));
    HEARD.set(question, (heard = { own, spelled: new Set([...own].map(bones).filter(Boolean)), worth: new Map() }));
  }
  return heard;
}

/** 2 the word itself, 1.8 another spelling of it, 1.2 a part of it, 1.1 a slip, 0 not a word of this question. */
function wordWorth(question: FinoAsked, word: string): number {
  const { own, spelled, worth } = heardBy(question);
  let found = worth.get(word);
  if (found === undefined) {
    const known = [...own];
    if (own.has(word) || own.has(unmarked(word))) found = 2;
    else if (spelled.has(bones(word))) found = 1.8;
    else if (word.length > 2 && known.some((one) => one.startsWith(word) || (one.length > 4 && word.endsWith(one)))) found = 1.2;
    else found = known.some((one) => isSlipOf(word, one)) ? 1.1 : 0;
    if (worth.size > 400) worth.clear();
    worth.set(word, found);
  }
  return found;
}

/** `weigh`: how much a word tells one question from another. Without it every word counts the same. */
export function matchScore(question: FinoAsked, typed: string, weigh: (word: string) => number = () => 1): number {
  const words = spokenWords(typed).map(bare);
  let score = 0;
  for (const word of words) {
    if (word.length < 2 && word !== "0") continue;
    const worth = wordWorth(question, word);
    score += worth === 2 ? 2 * weigh(word) : worth;
  }
  // The page's own name, whole, is that page: "CRM" is not every page with CRM in its name.
  if (question.p && normal(question.p) === normal(typed)) score += 4;
  // A small word («اللي», "the") makes a sentence longer, not harder.
  return score / Math.max(1.6, Math.sqrt(words.reduce((sum, word) => sum + (LITTLE.has(word) ? 0.5 : 1), 0)));
}

/** Words that carry no meaning of their own, already in the shape `normal` leaves them. */
export const LITTLE: ReadonlySet<string> = new Set("why what whats how who did is my i the a in of do have has which me drop dropped مين ايه اي كام انا انت اللي ده دي دول في علي عن من هو هي هل لي ليا ليه عندي بتاعي بتاعتي بتوعي بتاع بتاعت عايز عايزه اعرف كل لحد بس الي for on at by with from any are is it was be this that been about".split(" ").concat([...FILLING]));

/** They say when, not what: «تحقيق الشهر ده» is about the achievement, though ten questions hold «الشهر». */
const PERIOD = new Set("شهر شهري month monthly يوم نهارده انهارده today اسبوع week سنه year امبارح yesterday بكره tomorrow فات فاتت جاي جايه last next previous اخر دا يناير فبراير مارس ابريل مايو يونيو يوليو اغسطس سبتمبر اكتوبر نوفمبر ديسمبر january february march april june july august september october november december".split(" "));

export const isPeriod = (word: string): boolean => PERIOD.has(word.replace(/^ال/, ""));

/** Every question with its two scores, the likeliest first: all the words, then the words that carry the meaning. */
export function rankQuestions(questions: ReadonlyArray<readonly [string, FinoAsked]>, typed: string): Array<[string, number, number]> {
  const core = spokenWords(typed).filter((word) => !LITTLE.has(word) && word.length > 1).join(" ");
  // «الصيدليات» says more than «الشهر», which half of his questions hold: "pharmacy sales history" is about pharmacies.
  const heard = new Map(core.split(" ").map((word) => [bare(word), questions.filter(([, question]) => matchScore(question, word) >= 1).length]));
  const period = core.split(" ").every((word) => isPeriod(word));
  const weigh = (word: string) => !period && isPeriod(word) ? 0.4 : 1.3 - 0.65 * (Math.log(Math.max(1, heard.get(word) ?? 1)) / Math.log(Math.max(2, questions.length)));
  return questions
    .map(([id, question]): [string, number, number] => [id, matchScore(question, typed), core ? matchScore(question, core, weigh) : 0])
    .sort((a, b) => b[2] * 2 + b[1] - (a[2] * 2 + a[1]));
}

/** Below this he says he has no ready answer, and never guesses. */
export const isAnswer = ([, all, core]: readonly [string, number, number]): boolean => core >= 0.9 && all >= 0.9;

/**
 * A long question of which he only knows a word or two is not understood: on 28 Dec 2026 «محتاج ادخل دكتور في الليسته بس
 * مش عارف اعملو validation علشان معندوش يفطه» was answered with the rep's frequency, for «محتاج» and «دكتور».
 */
export function isHalfUnderstood(question: FinoAsked, typed: string): boolean {
  const core = [...new Set(spokenWords(typed).filter((word) => !LITTLE.has(word) && !isPeriod(word) && word.length > 1))];
  const known = core.filter((word) => matchScore(question, word) > 0).length;
  return core.length >= 4 && known / core.length < 0.4;
}

/**
 * The typed words are the name of a page, and the likeliest question does not know all of them ("View as Seat"): the
 * page is what the person wants, not the nearest question. A question that knows every word stays ("Weekly Sales" is
 * answered by the published closing).
 */
export function meansThePage(question: FinoAsked | undefined, typed: string, pages: ReadonlyArray<{ label: string }>): boolean {
  if (!pages.some((page) => normal(page.label) === normal(typed))) return false;
  const words = spokenWords(typed).filter((word) => !LITTLE.has(word) && word.length > 1);
  return !question || words.some((word) => matchScore(question, word) === 0);
}
