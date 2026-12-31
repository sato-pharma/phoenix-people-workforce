/**
 * "On whose list is Dr …", "all paediatric customers in Nasr City": a manager looks for customers over the lists of the
 * whole team. Pure: the rows are the Directory's own (loadDoctorDirectory), read by the server for this person alone.
 *
 * A national sales manager typed the second one on 28 Dec 2026 and got nothing. A rep is never offered it: whose list a
 * customer of somebody else is on is not a rep's to know.
 */
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";

import { AREA, buildAnswer, from, openPage, REP_NAME, t } from "./answers.ts";
import { isSlipOf, normal } from "./match.ts";
import type { FinoAnswer, FinoText } from "./types.ts";
import { countEn, figure } from "./words.ts";

const FIND_KEY = "find:";
export const isFindKey = (key: string): boolean => key.startsWith(FIND_KEY);
/** The words themselves travel: at most what fits a question. */
export const findKey = (typed: string): string => `${FIND_KEY}${typed.trim().replace(/~/g, " ").slice(0, 160)}`;
export const readFindKey = (key: string): string => key.slice(FIND_KEY.length).trim();

const CUSTOMERS = /(^| )(ال)?(عملاء|عميل|دكاتره|دكتور|دكتوره|اطباء|طبيب|customers?|clients?|doctors?|drs?|dr|accounts?)( |$)/;
const WHOSE = /(لسته مين|ليسته مين|لستة مين|مع مين|عند مين|تبع مين|معاه مين|مين معاه|مين معاها|مين عنده|مين بيزور|whose list|which list|which rep|on which|who has|who covers|who visits|on whose)/;
const PLACED = /(^| )(at|in|of|area|في|فى|ف|بتوع|منطقه|تخصص|speciality|specialty|class|كلاس) \S/;
/** Another question of his, which has its own answer: a figure, a visit, a plan. */
const ANOTHER = /(فري?كو|frequen|coverage|كافريدج|متغط|زار|زرت|visited|unvisited|plan|خطه|بلان|sales|مبيعات|target|تارجت|zero|صفر|not (included|on|in)|مش علي|how many|count|كام|عدد|per (line|rep|region|area)|لكل|each|(^| )rx( |$)|validat)/;

/** The words ask for customers by where they are or what they do, or for the rep who has one. */
export function looksForCustomers(typed: string): boolean {
  const text = normal(typed);
  return CUSTOMERS.test(text) && !ANOTHER.test(text) && (WHOSE.test(text) || PLACED.test(text));
}

const AROUND = new Set(
  normal(
    `i need want show give me all the a an of for in at on by with is are and or to please list lists name names potential potenial potentional customers customer clients client doctors doctor dr drs rep reps which who whose has have covers visits area city region speciality specialty class grade
     عايز عاوز محتاج هات هاتلي قولي وريني كل كلهم العملاء عملاء عميل العميل دكاتره الدكاتره دكتور الدكتور دكتوره اطباء اسماء اسامي بتوع في فى ف من علي على عند مع مين معاه معاها عنده لسته ليسته اللسته منطقه مناطق مدينه تخصص كلاس مندوب انهي اي ايه هو هي بوتنشال تبع بيزور`,
  ).split(" "),
);

export type DirectoryEntry = { area: string | null; grade: string | null; list: string; name: string; region: string | null; rep: FinoText | null; speciality: string | null; territory: string | null };
export type FoundCustomers = { dropped: string[]; /** One customer was asked about by name, not a kind of customer. */ oneByName: boolean; rows: DirectoryEntry[]; used: string[] };

const fold = (text: string | null) => customerNameKey(text ?? "").split(" ").filter(Boolean);
/** «بالجندي», «لوائل», «النزهة»: the small letters before a word are not part of it. */
const forms = (word: string) => [...new Set([word, word.replace(/^ال(?=...)/, ""), word.replace(/^[لبوف](?=...)/, "")])];
const isWord = (typed: string, known: string) => forms(typed).some((word) => word === known || word === known.replace(/^ال(?=...)/, "") || (word.length > 3 && known.startsWith(word)) || (known.length > 3 && word.startsWith(known) && word.length - known.length < 4) || isSlipOf(word, known));

/** Every customer whom all the words fit. A word nobody in the directory has is left out, and said to be. */
export function findCustomers(typed: string, directory: readonly DirectoryEntry[]): FoundCustomers {
  const grade = /(?:class|grade|كلاس) ?([abcd])(?: |$)/.exec(normal(typed))?.[1]?.toUpperCase() ?? null;
  const said = [...new Set(fold(normal(typed)).filter((word) => (word.length > 1 || /\d/.test(word)) && !AROUND.has(word) && !AROUND.has(normal(word))))];
  const known = directory.map((entry) => ({ entry, words: [entry.name, entry.speciality, entry.area, entry.region, entry.territory].flatMap(fold) }));
  const every = new Set(known.flatMap(({ words }) => words));
  // Which words of the directory each typed word can be: worked out once, not once a customer.
  const can = new Map(said.map((word) => [word, new Set([...every].filter((other) => isWord(word, other)))]));
  const used = said.filter((word) => can.get(word)!.size > 0);
  const fits = known.filter(({ entry, words }) => (!grade || entry.grade === grade) && used.every((word) => words.some((other) => can.get(word)!.has(other))));
  return { dropped: said.filter((word) => !used.includes(word)), oneByName: WHOSE.test(normal(typed)), rows: used.length || grade ? fits.map(({ entry }) => entry) : [], used: [...used, ...(grade ? [`class ${grade}`] : [])] };
}

export function foundCustomersAnswer(input: { found: FoundCustomers; href: string }): FinoAnswer {
  const { dropped, oneByName, used } = input.found;
  const rows = [...input.found.rows].sort((a, b) => (a.area ?? "~").localeCompare(b.area ?? "~") || a.list.localeCompare(b.list) || a.name.localeCompare(b.name));
  const of = (list: string) => rows.filter((row) => row.list === list).length;
  const reps = new Set(rows.map((row) => row.rep?.en ?? "")).size;
  const words = t(used.join(", "), used.join("، "));
  // «مين معاه دكتور فلان الفلاني» and only the first name is known: that comes first, before the ones who share it.
  const missed = oneByName && dropped.length > 0;
  const left = dropped.length && !missed ? t(` I found nothing called "${dropped.join('", "')}", so I left it out.`, ` ملقتش حاجة اسمها «${dropped.join("»، «")}»، فسبتها.`) : t("", "");
  const [first] = rows;
  return buildAnswer({
    actions: [openPage("Directory", input.href)],
    after: rows.length ? { ar: ["المندوب مكتوب جنب كل واحد يا {n}.", ""], en: ["The rep is beside each one, {n}.", ""], feel: "smile" } : { ar: ["{جرّب|جرّبي} اسم أو منطقة يا {n}.", ""], en: ["Try a name or an area, {n}.", ""], feel: "curious" },
    cols: rows.length ? [t("Customer", "العميل"), t("List", "اللستة"), AREA, REP_NAME] : [],
    head: !rows.length
      ? t("I found no such customer on your team's lists.", "ملقتش عميل بالمواصفات دي على لستة فريقك.")
      : missed
        ? t(`I found nobody called "${dropped.join(" ")}".`, `ملقتش حد اسمه «${dropped.join(" ")}».`)
        : rows.length === 1
          ? t(`${first.name} is on ${first.rep ? `${first.rep.en}'s list` : "a vacant area's list"}.`, `${first.name} على ${first.rep ? `لستة ${first.rep.ar}` : "لستة منطقة فاضية"}.`)
          : t(`${figure(of("AM"))} AM and ${figure(of("PM"))} PM customers fit, on ${countEn(reps, "list", "lists")}.`, `${figure(of("AM"))} AM و${figure(of("PM"))} PM، على ${reps === 1 ? "لستة واحدة" : reps === 2 ? "لستتين" : `${figure(reps)} لستات`}.`),
    line: t(
      `${missed && rows.length ? `${figure(of("AM"))} AM and ${figure(of("PM"))} PM customers are called "${used.join(" ")}". ` : used.length ? `Looked for: ${words.en}. ` : ""}Validated customers only.${left.en}`,
      `${missed && rows.length ? `فيه ${figure(of("AM"))} AM و${figure(of("PM"))} PM اسمهم «${used.join(" ")}». ` : used.length ? `دورت على: ${words.ar}. ` : ""}العملاء المتفلديتين بس.${left.ar}`,
    ),
    next: ["kpros", "clsa", "tcov"],
    rows: rows.map((row) => [
      row.name,
      t([row.list, row.grade && `class ${row.grade}`, row.speciality].filter(Boolean).join(", "), [row.list, row.grade && `كلاس ${row.grade}`, row.speciality].filter(Boolean).join("، ")),
      [row.area, row.territory].filter((part, index, all) => part && all.indexOf(part) === index).join(", ") || "—",
      row.rep ?? t("Vacant", "فاضية"),
    ]),
    show: rows.length ? "pin" : undefined,
    source: from("Phoenix CRM"),
  });
}
