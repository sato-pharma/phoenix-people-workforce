/**
 * What a person means by what they typed: one decision, made here, and drawn by the box (fino-engine.js). Pure, with no
 * AI, so `tests/fino-understands.test.ts` asks it the very sentences people typed.
 *
 * In order: they only talk; they have an idea; they ask if unused leave moves on, which is HR's to answer; the words name a customer of theirs, a colleague or a product; they ask
 * how a thing is done; or they ask one of his questions. What fits two things equally is asked back, never chosen.
 */
import { clarify, fitsMoreThanOne, saysNothingYet, splitAsked, whenText } from "./clarify.ts";
import { closingKey } from "./closing-answers.ts";
import { asksHow, withoutHow } from "./how.ts";
import type { CustomerFinder, NamedCustomers } from "./customers.ts";
import { asksIfLeaveMoves } from "./leave-moves.ts";
import { isAnswer, isHalfUnderstood, isPeriod, isSlipOf, LITTLE, matchScore, meansThePage, normal, rankQuestions, spokenWords } from "./match.ts";
import { peopleFinder, type NamedPeople } from "./named-people.ts";
import { isAnIdea, isOnlyTalk, talkOf, type FinoTalk } from "./talk.ts";
import { repKey, WEAKEST, type RepList } from "./team-answers.ts";
import type { FinoPerson, FinoQuestion, FinoStart, FinoText } from "./types.ts";
import { findKey, looksForCustomers } from "./whose-list.ts";

/** A question made of the person's own words: a colleague's plan, a product's sales, a search. It is on no list. */
export type Made = FinoText & { i: string; id: string; page: string };

export type Meaning = {
  /** `which`: more than one fits. `half`: he is not sure he understood. `what`: the words say nothing yet. */
  ask: "half" | "what" | "which" | null;
  /** The questions and the guides that answer it, the likeliest first. */
  good: string[];
  /** Guides that fit too, shown under the questions. */
  guides: string[];
  idea: boolean;
  made: Made[];
  /** The closest ones, when nothing fits. */
  near: string[];
  /** He knows every word that matters, or the words name somebody or something of theirs. Otherwise the free AI is asked what is meant (`ai-reader.ts`). */
  sure: boolean;
  talk: FinoTalk | null;
  /** The person's own customer that the words name (a rep's). */
  who: NamedCustomers<FinoPerson> | null;
};

type Known = Pick<FinoStart, "about" | "finds" | "guides" | "pages" | "people" | "products" | "questions" | "today">;
type Entry = readonly [string, FinoQuestion];

const entries = (list: readonly FinoQuestion[]): Entry[] => list.map((question) => [question.id, question]);

const ABOUT: Record<RepList, (name: FinoText, when: FinoText | null) => FinoText> = {
  cov: (name, when) => ({ ar: `عملاء ${name.ar} اللي مش متغطيين${when ? ` في ${when.ar}` : ""}`, en: `${name.en}: customers not covered${when ? ` in ${when.en}` : ""}` }),
  freq: (name, when) => ({ ar: `عملاء ${name.ar} اللي ناقصهم زيارات${when ? ` في ${when.ar}` : ""}`, en: `${name.en}: customers short of visits${when ? ` in ${when.en}` : ""}` }),
  plan: (name, when) => ({ ar: `خطة ${name.ar} ${when?.ar ?? "النهارده"}`, en: `${name.en}: the plan for ${when?.en ?? "today"}` }),
  sale: (name, when) => ({ ar: `مبيعات ${name.ar}${when ? ` في ${when.ar}` : ""}`, en: `${name.en}: sales${when ? ` in ${when.en}` : ""}` }),
  vis: (name) => ({ ar: `عملاء ${name.ar} اللي محدش زارهم الشهر ده`, en: `${name.en}: customers nobody visited this month` }),
};
/** The question whose months or days a colleague's list goes by. */
const PERIOD_OF: Record<RepList, string | null> = { cov: "tcov", freq: "tfreq", plan: "rplan", sale: "smon", vis: null };

/** The period the words name, for a thing that has no question of its own; what they leave open is not asked back. */
function periodIn(base: string | null, typed: string, today: string): string | null {
  const read = base ? clarify(base, typed, today) : null;
  return read && "id" in read ? splitAsked(read.id).when : null;
}

const SALES = /(مبيعات|بيع|باع|بعنا|تارجت|تحقيق|حقق|اتشيف|sales|sold|sell|target|achiev|performance)/;
/** Words that stand on many products' names, and name none. */
const PACK = new Set("tab tabs tablet tablets cap caps capsule capsules syrup vial vials amp amps ampoule ampoules susp suspension mg ml gm iu sachet sachets cream gel drops spray ointment advance advanced basic plus forte new".split(" "));

type Product = Known["products"][number];
/** The products whose name the words hold. A family name brings all of its products, and one word more brings one. */
function productsNamed(typed: string, products: readonly Product[], isAsked: (word: string) => boolean): Product[] {
  const said = spokenWords(typed).filter((word) => word.length > 2 && !LITTLE.has(word));
  const own = products.map((product) => ({ product, words: normal(product.name).split(" ") }));
  const hit = (word: string, name: string) => word === name || (word.length > 3 && name.length > 3 && (isSlipOf(word, name) || name.startsWith(word)));
  const names = said.filter((word) => !PACK.has(word) && !isAsked(word) && own.some(({ words }) => words.some((name) => !PACK.has(name) && hit(word, name))));
  if (!names.length || !(SALES.test(normal(typed)) || said.every((word) => names.includes(word) || PACK.has(word) || /^\d+$/.test(word)))) return [];
  const count = own.map(({ product, words }) => ({ hits: names.filter((word) => words.some((name) => hit(word, name))).length, more: said.filter((word) => PACK.has(word) || /^\d+$/.test(word)).filter((word) => words.some((name) => hit(word, name))).length, product }));
  const most = Math.max(...count.map(({ hits }) => hits));
  const best = count.filter(({ hits }) => hits === most);
  const more = Math.max(...best.map((entry) => entry.more));
  return best.filter((entry) => entry.more === more).map(({ product }) => product);
}

type Ranked = ReturnType<typeof rankQuestions>[number];
const weight = ([, all, core]: Ranked): number => core * 2 + all;
const SEES = /(^| )(اشوف|اعرف|الاقي|see|know|find|check)(?= |$)/;

const LOWEST = /(^| )(ال)?(اقل|اضعف|اوحش|ابعد|lowest|bottom|weakest|worst|least)( |$)/;
const HIGHEST = /(^| )(ال)?(احسن|اعلي|اقوي|best|top|highest|strongest)( |$)/;

const meaningful = (typed: string) => [...new Set(spokenWords(typed).filter((word) => word.length > 1 && !LITTLE.has(word)))];
/** It knows every word that matters: a guide stands under a question only then. */
const knowsAll = (question: FinoQuestion, typed: string): boolean => meaningful(typed).every((word) => matchScore(question, word) > 0);

/** The same, but for when it is asked about and small numbers: «تحقيقي الشهر اللي فات» is about the achievement whatever the month. */
const knowsTheThing = (question: FinoQuestion, typed: string): boolean => {
  const said = meaningful(typed).filter((word) => !isPeriod(word) && !/^\d+$/.test(word));
  return said.length > 0 && said.every((word) => matchScore(question, word) > 0);
};

/** Prepared once for a person, then asked on every key they press. */
export function understander(known: Known, customers: CustomerFinder<FinoPerson> | null): (typed: string) => Meaning {
  // A `typed` question is known by a rule of its own, so it is never one of several offered.
  const questions = entries(known.questions.filter((question) => question.section !== "typed"));
  const leaveMoves = known.questions.find((question) => question.id === "carry")?.id;
  const guides = entries(known.guides);
  const byId = new Map<string, FinoQuestion>([...questions, ...guides]);
  const titles = new Map(guides.flatMap(([id, guide]) => [[normal(guide.t), id], [normal(guide.ar), id]] as const));
  const isAsked = (word: string) => questions.some(([, question]) => matchScore(question, word) >= 1);
  const colleagues = known.people.filter((person) => person.rep);
  const named = known.about.length ? peopleFinder(colleagues, isAsked) : null;
  const pageOf = (id: string) => byId.get(id)?.p ?? "Phoenix";

  function aColleague(found: NamedPeople<FinoPerson>, typed: string): Made[] {
    const { people, topic } = found;
    if (!topic || !known.about.includes(topic)) return [];
    const when = periodIn(PERIOD_OF[topic], typed, known.today);
    return people.slice(0, 5).map((person) => ({
      ...ABOUT[topic]({ ar: person.nameAr || person.name, en: person.name }, when ? whenText(when, known.today) : null),
      i: "user-round",
      id: `@${repKey(topic, person.id)}${when ? `~${when}` : ""}`,
      page: topic === "sale" ? "Sales vs Target" : "Phoenix CRM",
    }));
  }

  const aProduct = (typed: string): Made[] => {
    const found = productsNamed(typed, known.products, isAsked);
    const when = periodIn("smon", typed, known.today);
    const said = when ? whenText(when, known.today) : null;
    return found.slice(0, 5).map(({ code, name }) => ({
      ar: `مبيعات ${name}${said ? ` في ${said.ar}` : "، شهر بشهر"}`,
      en: `${name}: sales${said ? ` in ${said.en}` : " month by month"}`,
      i: "pill",
      id: `@${closingKey({ code, level: "prod", line: "", view: when ? "now" : "months" })}${when ? `~${when}` : ""}`,
      page: pageOf("smon"),
    }));
  };

  /** «ازاي اشوف خصوماتي»: they want to see a thing he can show, so he shows it. A guide that knows the thing better wins. */
  function toSee(typed: string): Ranked[] | null {
    const thing = asksHow(typed) ? withoutHow(typed) : "";
    if (!SEES.test(thing)) return null;
    const seen = thing.replace(SEES, " ").trim();
    const [asked, told] = [rankQuestions(questions, seen).filter(isAnswer).slice(0, 5), rankQuestions(guides, seen).filter(isAnswer)];
    return asked.length && (!told.length || weight(asked[0]) >= weight(told[0])) ? asked : null;
  }

  return (typed) => {
    const nothing: Meaning = { ask: null, good: [], guides: [], idea: false, made: [], near: [], sure: false, talk: null, who: null };
    const certain: Meaning = { ...nothing, sure: true };
    if (isOnlyTalk(typed)) return { ...certain, talk: talkOf(typed)! };

    const ranked = rankQuestions(questions, typed);
    // The name of a page nobody asks a question about: the page is offered, not the nearest question.
    if (ranked.length && meansThePage(byId.get(ranked[0][0]), typed, known.pages)) return certain;
    // A guide's own title, pressed or typed whole, is that guide.
    const titled = titles.get(normal(typed));
    if (titled) return { ...certain, good: [titled] };
    if (isAnIdea(typed)) return { ...certain, idea: true, near: ranked.slice(0, 3).map(([id]) => id) };

    if (leaveMoves && asksIfLeaveMoves(typed)) return { ...certain, good: [leaveMoves] };

    const seen = toSee(typed);
    const good = seen ?? ranked.filter(isAnswer).slice(0, 5);
    // One of his own questions, word for word or nearly, is that question, whatever else its words look like.
    const own = good.length > 0 && meaningful(typed).length > 2 && knowsAll(byId.get(good[0][0])!, typed);
    const how = !own && !seen && asksHow(typed);
    const steps = rankQuestions(guides, how ? withoutHow(typed) : typed).filter(isAnswer);

    // A sentence that names a customer is about the customer, and no ready question stands in front of the name. How
    // something is done is another question, unless the name is surely one of theirs.
    const who = customers?.(typed) ?? null;
    const talksOfThem = who && (who.match === "sure" ? !(how && steps.length) : !how && ranked.length > 0 && (ranked[0][0] === "doc" || !isAnswer(ranked[0])));
    // A name nobody has may be no name at all: «دكتور mazorthomsh».
    if (talksOfThem) return { ...nothing, sure: who.match !== "none", who };

    const person = how ? null : named?.(typed) ?? null;
    const made = person ? aColleague(person, typed) : [];
    if (made.length) return { ...certain, ask: made.length > 1 ? "which" : null, made };
    if (!how) {
      const products = known.products.length ? aProduct(typed) : [];
      if (products.length) return { ...certain, ask: products.length > 1 ? "which" : null, made: products };
      if (known.finds && !own && looksForCustomers(typed)) return { ...certain, made: [{ ar: `دوّر في لستات الفريق: ${typed.trim()}`, en: `Search the team's lists: ${typed.trim()}`, i: "map-pin", id: `@${findKey(typed)}`, page: "Phoenix CRM" }] };
    }

    if (how && steps.length) {
      const best = steps.slice(0, 4);
      return { ...nothing, ask: fitsMoreThanOne(best) ? "which" : null, good: best.map(([id]) => id), guides: [], sure: knowsTheThing(byId.get(best[0][0])!, withoutHow(typed)) };
    }
    // «ازاي اطبع الشهادة» shares only its «ازاي» with a question about the incentive: the word for "how" is no answer.
    const thing = how ? withoutHow(typed) : typed;
    if (how && thing && !rankQuestions(questions, thing).some(isAnswer)) return { ...nothing };
    if (!good.length) {
      if (steps.length) return { ...nothing, ask: fitsMoreThanOne(steps) ? "which" : null, good: steps.slice(0, 4).map(([id]) => id), sure: knowsTheThing(byId.get(steps[0][0])!, typed) };
      if (saysNothingYet(typed)) return { ...certain, ask: "what" };
      return { ...nothing, near: ranked.slice(0, 3).map(([id]) => id) };
    }
    // "The lowest ten reps" is the ranking read from its other end; both ends asked together is the question itself.
    if (good[0][0] === "best" && LOWEST.test(normal(typed)) && !HIGHEST.test(normal(typed))) return { ...certain, made: [{ ar: WEAKEST.ar, en: WEAKEST.en, i: "target", id: `@${WEAKEST.key}`, page: pageOf("best") }] };
    const half = good.every(([id]) => isHalfUnderstood(byId.get(id)!, typed));
    return { ...nothing, ask: half ? "half" : fitsMoreThanOne(good) ? "which" : null, good: good.map(([id]) => id), guides: steps.map(([id]) => id).filter((id) => knowsAll(byId.get(id)!, typed)).slice(0, 2), sure: !half && knowsTheThing(byId.get(good[0][0])!, seen ? withoutHow(typed).replace(SEES, " ") : typed) };
  };
}
