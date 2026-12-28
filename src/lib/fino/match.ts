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

const bare = (word: string): string => (/^ال..../.test(word) ? word.slice(2) : word);

/** The consonants of an Arabic word of five letters or more, or nothing when too few are left to tell words apart. */
const bones = (word: string): string => {
  const left = /^[\u0600-\u06ff]{5,}$/.test(word) ? word.replace(/[اويهءئؤ]/g, "") : "";
  return left.length >= 4 ? left : "";
};

export function matchScore(question: FinoAsked, typed: string): number {
  const words = normal(typed).split(" ").filter(Boolean).map(bare);
  const own = normal(`${question.t} ${question.ar || ""} ${question.k} ${question.p || ""}`).split(" ").map(bare);
  const spelled = new Set(own.map(bones).filter(Boolean));
  let score = 0;
  for (const word of words) {
    if (word.length < 2 && word !== "0") continue;
    if (own.includes(word)) score += 2;
    else if (spelled.has(bones(word))) score += 1.8;
    else if (word.length > 2 && own.some((known) => known.startsWith(word) || (known.length > 4 && word.endsWith(known)))) score += 1.2;
  }
  // The page's own name, whole, is that page: "CRM" is not every page with CRM in its name.
  if (question.p && normal(question.p) === normal(typed)) score += 4;
  return score / Math.max(1.6, Math.sqrt(words.length));
}

/** Words that carry no meaning of their own, already in the shape `normal` leaves them. */
export const LITTLE = new Set("why what how who did is my i the a in of do have has which me drop dropped مين ايه اي كام انا انت اللي ده دي دول في علي عن من هو هي هل لي ليه بتاعي بتاعتي بتوعي بتاع بتاعت عايز عايزه اعرف".split(" "));

/** Every question with its two scores, the likeliest first: all the words, then the words that carry the meaning. */
export function rankQuestions(questions: ReadonlyArray<readonly [string, FinoAsked]>, typed: string): Array<[string, number, number]> {
  const core = normal(typed).split(" ").filter((word) => !LITTLE.has(word) && word.length > 1).join(" ");
  return questions
    .map(([id, question]): [string, number, number] => [id, matchScore(question, typed), core ? matchScore(question, core) : 0])
    .sort((a, b) => b[2] * 2 + b[1] - (a[2] * 2 + a[1]));
}

/** Below this he says he has no ready answer, and never guesses. */
export const isAnswer = ([, all, core]: readonly [string, number, number]): boolean => core >= 0.9 && all >= 0.9;

/**
 * A long question of which he only knows a word or two is not understood: on 28 Dec 2026 «محتاج ادخل دكتور في الليسته بس
 * مش عارف اعملو validation علشان معندوش يفطه» was answered with the rep's frequency, for «محتاج» and «دكتور».
 */
export function isHalfUnderstood(question: FinoAsked, typed: string): boolean {
  const core = [...new Set(normal(typed).split(" ").filter((word) => !LITTLE.has(word) && word.length > 1))];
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
  const words = normal(typed).split(" ").filter((word) => !LITTLE.has(word) && word.length > 1);
  return !question || words.some((word) => matchScore(question, word) === 0);
}
