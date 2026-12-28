/** The headings over the HR seats' questions, like the marketing seats' (../marketing/topics.ts). Pure. */
import type { FinoQuestionId } from "../questions.ts";
import { HIRING_QUESTIONS } from "./hiring-questions.ts";
import { PAY_QUESTIONS } from "./pay-questions.ts";
import { RECORDS_QUESTIONS } from "./records-questions.ts";
import { TIME_QUESTIONS } from "./time-questions.ts";

const idsOf = (questions: ReadonlyArray<{ id: string }>) => questions.map((question) => question.id);
const SHARED: Record<"hiring" | "pay" | "records" | "time", FinoQuestionId[]> = {
  hiring: ["iv", "scr", "offers", "papers", "mcv", "vacc"],
  pay: ["disputes", "nocoach", "needs", "survey"],
  records: ["prob", "contract", "join", "gaps", "holds"],
  time: ["inb", "off", "norec"],
};

const TOPICS: ReadonlyArray<readonly [string, ReadonlySet<string>]> = [
  ["Attendance, leave and approvals", new Set([...SHARED.time, ...idsOf(TIME_QUESTIONS)])],
  ["Hiring", new Set([...SHARED.hiring, ...idsOf(HIRING_QUESTIONS)])],
  ["People and records", new Set([...SHARED.records, ...idsOf(RECORDS_QUESTIONS)])],
  ["Payroll, expenses and performance", new Set([...SHARED.pay, ...idsOf(PAY_QUESTIONS)])],
];

export const hrTopicOf = (id: string): string | undefined => TOPICS.find(([, ids]) => ids.has(id))?.[0];
export const HR_TOPIC_NAMES = TOPICS.map(([name]) => name);
