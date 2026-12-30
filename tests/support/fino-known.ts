import { howKey, HOW, NOT_HERE } from "@/lib/fino/how.ts";
import { customerFinder } from "@/lib/fino/customers.ts";
import { matchScore } from "@/lib/fino/match.ts";
import { OWN_GUIDES } from "@/lib/fino/own-guides.ts";
import { FINO_LINES, pageNameFor } from "@/lib/fino/questions.ts";
import { REP_LISTS } from "@/lib/fino/team-answers.ts";
import type { FinoPerson, FinoQuestion } from "@/lib/fino/types.ts";
import { understander, type Meaning } from "@/lib/fino/understand.ts";
import { SUPPORT_GUIDES } from "@/lib/support-bot/guides";
import type { PhoenixRole } from "@/lib/auth/permissions";

/** What the box of one job knows, with nobody real in it. Pages and permissions are `fino-jobs.test.ts`'s business. */
const IN_THE_ADMIN_MENU: readonly string[] = ["Super Admin", "CEO", "SFE Manager", "HR Resourcing"];
const MANAGERS_OF_REPS: readonly string[] = ["District Manager", "Regional Manager", "National Sales Manager"];
const NO_SALES: readonly string[] = ["HR Resourcing", "Finance Manager"];

const rep = (id: string, name: string, nameAr: string): FinoPerson => ({ href: "/x", id, name, nameAr, note: "Medical Representative · Pedia", page: "Employee 360", rep: true });
/** Two share a first name, so one name alone is asked back. */
const REPS = [rep("ZZ-0001", "Sherif Adel", "شريف عادل"), rep("ZZ-0002", "Rana Fawzy", "رنا فوزي"), rep("ZZ-0003", "Rana Samir", "رنا سمير")];
const customer = (id: string, name: string): FinoPerson => ({ group: "customers", href: "/x", id: `customer:${id}`, name, nameAr: "", note: "PM · class A", page: "Phoenix CRM" });
const CUSTOMERS = [customer("c1", "طارق فؤاد وهبة"), customer("c2", "نادية كامل"), customer("c3", "Hany Samir")];
const PRODUCTS = ["Lacto Advanced Stage 1", "Lacto Advanced Stage 2", "Conviban 100 mg", "Tebofortin 120", "Ivyronc Syrup", "Guamusin"].map((name, index) => ({ code: `P${index}`, name }));

export function finoKnows(role: PhoenixRole) {
  const admin = IN_THE_ADMIN_MENU.includes(role);
  const owner = role === "Super Admin";
  const guides: FinoQuestion[] = [...OWN_GUIDES, ...SUPPORT_GUIDES].flatMap((guide) => {
    const entry = HOW[guide.key];
    if (!entry || NOT_HERE.includes(guide.key)) return [];
    const theirs = owner || entry.for === "everybody" || (!admin && !entry.line && (entry.for === "portal" || (entry.for as readonly string[]).includes(role)));
    return theirs ? [{ ar: guide.title.ar, href: guide.path ?? "", i: "circle-help", id: `@${howKey(guide.key)}`, k: entry.k, p: "", section: "how" as const, t: guide.title.en }] : [];
  });
  const questions: FinoQuestion[] = FINO_LINES.filter((line) => (owner || !line.seats || line.seats.includes(role)) && (admin ? line.admin : line.portal) !== null).map((line) => ({ ar: line.ar, href: "/x", i: line.i, id: line.id, k: line.k, p: pageNameFor(line, role, !admin), section: line.section, t: line.t }));
  return {
    about: MANAGERS_OF_REPS.includes(role) ? [...REP_LISTS] : owner ? REP_LISTS.filter((list) => list !== "vis" && list !== "plan") : [],
    finds: role !== "Medical Rep" && !NO_SALES.includes(role),
    guides,
    pages: [],
    people: role === "Medical Rep" ? CUSTOMERS : REPS,
    products: NO_SALES.includes(role) ? [] : PRODUCTS,
    questions,
    today: "2026-12-30",
  };
}

/** The box of one job, ready to be typed in. */
export function finoHears(role: PhoenixRole): (typed: string) => Meaning {
  const known = finoKnows(role);
  const own = known.people.filter((person) => person.group);
  return understander(known, own.length ? customerFinder(own, (word) => known.questions.some((question) => question.id !== "doc" && matchScore(question, word) >= 1)) : null);
}

/** In one line: `vis` opens at once, `? left hol` asks back between them, and the rest say what they are. */
export function finoSays(meaning: Meaning): string {
  if (meaning.talk) return `talk ${meaning.talk.id}`;
  if (meaning.idea) return "idea";
  if (meaning.who) return `customer ${meaning.who.customers.map((person) => person.id.slice("customer:".length)).join(" ")}`;
  const found = [...meaning.made.map((made) => made.id), ...meaning.good];
  if (!found.length) return meaning.ask === "what" ? "about what?" : "no answer";
  return meaning.ask ? `? ${found.join(" ")}` : found[0];
}
