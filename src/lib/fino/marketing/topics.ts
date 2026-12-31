/** The headings over a marketer's questions: about eighty in one flat list is not something anybody reads. Pure. */
import type { FinoQuestionId } from "../questions.ts";
import { BUSINESS_QUESTIONS } from "./business-questions.ts";
import { KPIS_QUESTIONS } from "./kpis-questions.ts";
import { PEOPLE_QUESTIONS } from "./people-questions.ts";
import { VISITS_QUESTIONS } from "./visits-questions.ts";

const idsOf = (questions: ReadonlyArray<{ id: string }>) => questions.map((question) => question.id);
const SHARED: Record<"field" | "marketing" | "sales" | "team" | "visits", FinoQuestionId[]> = {
  field: ["tfreq", "tcov", "zrep", "zreg", "vacp"],
  marketing: ["wait", "mreq", "allreq", "roi", "slim", "trial", "recall"],
  sales: ["smon", "sprod", "sarea", "pclose", "close", "buy", "stopped", "less", "dry", "count", "stock", "inc"],
  team: ["inb", "mint"],
  visits: ["said"],
};

const TOPICS: ReadonlyArray<readonly [string, ReadonlySet<string>]> = [
  ["Sales", new Set<string>(SHARED.sales)],
  ["Marketing", new Set([...SHARED.marketing, ...idsOf(BUSINESS_QUESTIONS)])],
  ["Reps in the field", new Set([...SHARED.field, ...idsOf(KPIS_QUESTIONS)])],
  ["Visits and plans", new Set([...SHARED.visits, ...idsOf(VISITS_QUESTIONS)])],
  ["Team and approvals", new Set([...SHARED.team, ...idsOf(PEOPLE_QUESTIONS)])],
];

/** The heading a question stands under, or nothing for one about the person themselves. */
export const topicOf = (id: string): string | undefined => TOPICS.find(([, ids]) => ids.has(id))?.[0];
export const TOPIC_NAMES = TOPICS.map(([name]) => name);
