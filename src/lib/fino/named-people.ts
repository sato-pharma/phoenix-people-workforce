/**
 * A colleague named inside a sentence, and what is asked about them: «بلان مؤمن اليوم», «الدكاترة المهمين عند هاجر وهي مش
 * بتزورهم». Two managers typed these on 28 Dec 2026 and got nothing: a person was found only when the name stood alone.
 * Pure. Who may be named is the list the server sent, and the server asks its own gate again about whoever is opened.
 */
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";

import { isSlipOf, LITTLE, normal, spokenWords } from "./match.ts";
import type { RepList } from "./team-answers.ts";

type Person = { id: string; name: string; nameAr: string };
export type NamedPeople<T> = { near: boolean; people: T[]; topic: RepList | null };

const TOPIC: ReadonlyArray<readonly [RepList, RegExp]> = [
  ["plan", /(^| )(ال)?(خطه|خطته|خطتها|خطط|بلان|بلانه|بلانها|plan|plans|planned)( |$)/],
  ["sale", /(مبيعات|بيبيع|باعت?( |$)|بيعه|بيعها|تارجت|تحقيق|حقق|اتشيف|sales|sold|target|achiev|performance|بيرفورم|اداء)/],
  ["freq", /(فري?كو|frequen)/],
  ["vis", /(مزار|مازار|ما زار|مش بتزور|مش بيزور|محدش زار|مهمين|كلاس|important|unvisited|not visit|class)/],
  ["cov", /(تغطي|متغط|كافريدج|cover|دكاتر|عملاء|doctors|customers|زيار|visit)/],
];
export const topicOf = (typed: string): RepList | null => TOPIC.find(([, says]) => says.test(normal(typed)))?.[0] ?? null;

const fold = (text: string) => customerNameKey(text).split(" ").filter(Boolean);
/** «لهاجر», «بتاعة هاجر», «عند هاجر»: the small letter before a name is not part of it. */
const readings = (word: string) => [word, ...(/^[لبوع]...+/.test(word) ? [word.slice(1)] : [])];

/** `isAsked`: the word belongs to one of his questions, so it is not taken for a name. */
export function peopleFinder<T extends Person>(people: readonly T[], isAsked: (word: string) => boolean): (typed: string) => NamedPeople<T> | null {
  const known = people.map((person) => ({ person, words: new Set([...fold(person.name), ...fold(person.nameAr)]) }));
  return (typed) => {
    const topic = topicOf(typed);
    const said = spokenWords(typed).filter((word) => word.length > 2 && !LITTLE.has(word) && !isAsked(word) && !topicOf(word));
    if (!said.length || !known.length) return null;
    const asked = said.map((word) => readings(fold(word)[0] ?? word));
    const count = (fits: (word: string, name: string) => boolean) =>
      known.map(({ person, words }) => ({ hits: asked.filter((forms) => forms.some((form) => [...words].some((name) => fits(form, name)))).length, person }));
    const best = (scored: Array<{ hits: number; person: T }>) => {
      const most = Math.max(...scored.map(({ hits }) => hits));
      return most ? scored.filter(({ hits }) => hits === most).map(({ person }) => person) : [];
    };
    const sure = best(count((word, name) => word === name));
    if (sure.length) return { near: false, people: sure, topic };
    // A slip in the name is only followed when the words say what is asked about the person: "arah plan".
    const near = topic ? best(count((word, name) => word.length > 3 && (isSlipOf(word, name) || name.slice(1) === word))) : [];
    return near.length ? { near: true, people: near, topic } : null;
  };
}
