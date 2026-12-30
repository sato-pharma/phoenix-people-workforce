/**
 * Every question a person asks Fino, whatever their job, with the answer they were given (owner, 28 Dec 2026: "make
 * admin page for every question a rep asked and the answer he received", then every role "not only the reps"). Written
 * here, read on /admin/fino-questions.
 *
 * Only a question the person really asked: what Fino fetches by himself, to offer it, is not one. Nothing is kept on
 * View as Seat. A row that cannot be written never costs the person the answer.
 */
import { cairoMidnightUtcIso } from "@/lib/attendance/timezone";
import type { AccessContext } from "@/lib/auth/permissions";
import { getEmployeeDirectoryRows, isActiveDirectoryEmployee, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { canonicalHrIdKey, hrIdForStorage } from "@/lib/hr-id";
import { toApiError } from "@/lib/http/api-errors";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { finoKeeps } from "./access.ts";
import type { FinoAskedFilter, FinoAskedRow, KeptAnswer } from "./asked-shape.ts";
import { periodQuestion, splitAsked } from "./clarify.ts";
import { isClosingKey, isPharmacyKey } from "./closing-answers.ts";
import { isCustomerKey } from "./customers.ts";
import { guideTitle } from "./guide-title.ts";
import { isHowKey } from "./how.ts";
import { isMarketingKey } from "./marketing/press.ts";
import { cairoDay, nameOf } from "./people.ts";
import { FINO_LINES } from "./questions.ts";
import { answerFinoQuestion } from "./service.ts";
import { keepMissedQuestion } from "./store.ts";
import { isRepKey, readRepKey, WEAKEST } from "./team-answers.ts";
import type { FinoAnswer, FinoCell, FinoStep, FinoText } from "./types.ts";
import { isFindKey } from "./whose-list.ts";
import { callText, isWoman, shiftDay } from "./words.ts";

const keepsQuestionsOf = (access: AccessContext) => finoKeeps(access) && Boolean(access.hrId?.trim());

/** One clean line of at most 300 letters: jsonb and text refuse a NUL, and half a letter spoils the row. */
const words = (value: unknown): string | null =>
  (typeof value === "string" && [...value.replace(/[\p{Cc}\p{Cs}]+/gu, " ").replace(/\s+/g, " ").trim()].slice(0, 280).join("")) || null;

/** What a press on a name or on a line of an answer was about. The key itself is never shown. */
function cardAsked(question: string, nameIt?: (hrId: string) => FinoText | null): FinoText {
  const key = question.replace(/^@/, "");
  if (isFindKey(key)) return { ar: "بحث عن عملاء الفريق", en: "A search for the team's customers" };
  if (key === WEAKEST.key) return { ar: WEAKEST.ar, en: WEAKEST.en };
  const guide = isHowKey(key) ? guideTitle(key) : null;
  if (guide) return guide;
  if (isCustomerKey(key)) return { ar: "عن عميل واحد", en: "About one customer" };
  if (isPharmacyKey(key)) return { ar: "عن مجموعة صيدليات", en: "About a list of pharmacies" };
  if (isClosingKey(key)) return { ar: "عن سطر من المبيعات", en: "About one line of the sales" };
  if (isMarketingKey(key)) return { ar: "عن سطر من الإجابة", en: "About one line of the answer" };
  const name = nameIt?.(isRepKey(key) ? (readRepKey(key)?.hrId ?? "") : key);
  return name ? { ar: `عن ${name.ar}`, en: `About ${name.en}` } : { ar: "عن شخص واحد", en: "About one person" };
}

type Kept = { answer: FinoAnswer | null; ar: boolean; question: string | null; typed: string | null };

async function keepAsked(access: AccessContext, { answer, ar, question, typed }: Kept): Promise<void> {
  const language = ar ? "ar" : "en";
  // «ded~2026-11» is kept as the question «ded», in the words of the month it was asked about.
  const about = question === null ? null : splitAsked(question).base;
  const line = FINO_LINES.find((entry) => entry.id === about);
  const asked = question === null ? typed : line ? (periodQuestion(question, currentCairoDateOnlyIso())?.[language] ?? (ar ? line.ar : line.t)) : cardAsked(question)[language];
  if (!asked) return;
  try {
    const { error } = await getSupabaseAdmin()
      .from("fino_asked")
      .insert({
        answer: answer && { ...answer[language], source: answer.source[language] },
        asked,
        hr_id: hrIdForStorage(access.hrId),
        language,
        // The words searched for are in `typed`; the key alone says that it was a search.
        question: about && isFindKey(about.slice(1)) ? "@find:" : about,
        typed: question === null ? null : typed,
      });
    if (error) throw error;
  } catch (error) {
    logError("A question asked of Fino was not kept", { error, labels: { event: "fino_asked_not_kept" } });
  }
}

/** The person pressed a question: the answer, and the row of it. A refused question is not kept. */
export async function askFino(access: AccessContext, input: { ar?: unknown; question?: unknown; typed?: unknown }): Promise<FinoAnswer> {
  const question = typeof input.question === "string" ? input.question.slice(0, 200) : "";
  const kept = { ar: input.ar === true, question, typed: words(input.typed) };
  try {
    const answer = await answerFinoQuestion(access, question);
    if (keepsQuestionsOf(access)) await keepAsked(access, { ...kept, answer });
    return answer;
  } catch (error) {
    if (keepsQuestionsOf(access) && toApiError(error, "").status >= 500) await keepAsked(access, { ...kept, answer: null });
    throw error;
  }
}

/** A question with no ready answer, on which the person pressed Enter to keep it. */
export async function keepUnanswered(access: AccessContext, text: unknown): Promise<void> {
  await keepMissedQuestion(access.hrId, text);
  const typed = words(text);
  if (keepsQuestionsOf(access)) await keepAsked(access, { answer: null, ar: /[\u0600-\u06ff]/.test(typed ?? ""), question: null, typed });
}

// ── the page ────────────────────────────────────────────────────────────────────────────────────

const PAGE = 50;

export type FinoAskedBoard = { pages: number; jobs: string[]; people: Array<{ hrId: string; name: string }>; rows: FinoAskedRow[]; total: number };

/** What the browser puts into every line of an answer: the person's name, and how Arabic speaks to a woman. */
function saidTo(person: { displayName: string; gender: string | null; nameAr: string | null } | undefined, ar: boolean) {
  const call = person ? callText(person)[ar ? "ar" : "en"] : "";
  const female = isWoman(person?.gender);
  return (text: string) => text.replaceAll("{n}", call).replace(/\{([^|{}]*)\|([^{}]*)\}/g, (_, man: string, woman: string) => (female ? woman : man));
}

const idOf = (row: EmployeeDirectoryRow) => hrIdForStorage(row.hrId) ?? row.hrId;
const jobOf = (row: EmployeeDirectoryRow) => row.jobTitle?.trim() || null;

type Stored = { answer: (Omit<KeptAnswer, "rows"> & { rows: FinoCell[][] }) | null; asked: string; asked_at: string; hr_id: string; id: string; language: string; question: string | null; typed: string | null };

/** The newest first. The caller has checked that this is the Super Admin. */
export async function loadFinoAsked(filter: FinoAskedFilter): Promise<FinoAskedBoard> {
  const db = getSupabaseAdmin();
  const from = (filter.page - 1) * PAGE;
  const people = await getEmployeeDirectoryRows({ includeInactive: true });
  let query = db.from("fino_asked").select("id,hr_id,question,asked,typed,language,answer,asked_at", { count: "exact" });
  if (filter.person) query = query.eq("hr_id", filter.person);
  // The job is the one on the person's record today.
  if (filter.job) query = query.in("hr_id", people.filter((row) => jobOf(row) === filter.job).map(idOf));
  if (filter.from) query = query.gte("asked_at", cairoMidnightUtcIso(filter.from));
  if (filter.to) query = query.lt("asked_at", cairoMidnightUtcIso(shiftDay(filter.to, 1)));
  if (filter.show === "answered") query = query.not("answer", "is", null);
  if (filter.show === "none") query = query.is("answer", null);
  const { count, data, error } = await query.order("asked_at", { ascending: false }).order("id").range(from, from + PAGE - 1);
  // A page past the last one answers 416 with no rows, which is an empty page and not a failure.
  if (error && error.code !== "PGRST103") throw error;
  const stored = (data ?? []) as unknown as Stored[];
  const byId = new Map(people.map((row) => [canonicalHrIdKey(row.hrId), row]));
  const stars = await starsOf(stored);
  const nameIt = (hrId: string) => {
    const row = byId.get(canonicalHrIdKey(hrId));
    return row ? nameOf(row) : null;
  };

  const rows = stored.map((row): FinoAskedRow => {
    const who = byId.get(canonicalHrIdKey(row.hr_id));
    const ar = row.language === "ar";
    const say = saidTo(who, ar);
    return {
      answer: row.answer && {
        ...row.answer,
        cols: row.answer.cols.map(say),
        d: row.answer.d && [say(row.answer.d[0]), say(row.answer.d[1])],
        h: say(row.answer.h),
        rows: row.answer.rows.map((cells) => cells.map((cell) => say(Array.isArray(cell) ? cell[0] : cell))),
        s: say(row.answer.s),
        ...(row.answer.steps ? { steps: row.answer.steps.map(([mark, line]): FinoStep => [mark, say(line)]) } : {}),
      },
      ar,
      area: who?.areaName ?? null,
      asked: row.question?.startsWith("@") ? cardAsked(row.question, nameIt)[ar ? "ar" : "en"] : say(row.asked),
      at: cairoDateTime12h(row.asked_at),
      id: row.id,
      job: who ? jobOf(who) : null,
      outcome: row.answer ? "answered" : row.question ? "unread" : "none",
      person: who?.displayName ?? "Name not on record",
      stars: stars(row),
      typed: row.typed,
    };
  });
  const working = people.filter(isActiveDirectoryEmployee).sort((a, b) => a.displayName.localeCompare(b.displayName));
  return {
    jobs: [...new Set(working.flatMap((row) => jobOf(row) ?? []))].sort((a, b) => a.localeCompare(b)),
    pages: Math.max(1, Math.ceil((count ?? 0) / PAGE)),
    people: working.map((row) => ({ hrId: idOf(row), name: row.displayName })),
    rows,
    total: count ?? 0,
  };
}

/** The stars are kept once a question a day, so they stand on the last time it was asked that day. */
async function starsOf(rows: Stored[]): Promise<(row: Stored) => number | null> {
  const rated = rows.filter((row) => row.question && row.answer);
  if (!rated.length) return () => null;
  const key = (hrId: string, question: string | null, day: string) => `${canonicalHrIdKey(hrId)}|${question}|${day}`;
  const { data, error } = await getSupabaseAdmin()
    .from("fino_ratings")
    .select("hr_id,question,rated_on,stars")
    .in("hr_id", [...new Set(rated.map((row) => row.hr_id))])
    .gte("rated_on", cairoDay(rated[rated.length - 1].asked_at))
    .lte("rated_on", cairoDay(rated[0].asked_at));
  if (error) throw error;
  const given = new Map((data ?? []).map((row) => [key(String(row.hr_id), String(row.question), String(row.rated_on).slice(0, 10)), Number(row.stars)]));
  const last = new Map<string, string>();
  for (const row of rated) {
    const at = key(row.hr_id, row.question, cairoDay(row.asked_at));
    if (!last.has(at)) last.set(at, row.id);
  }
  return (row) => {
    const at = key(row.hr_id, row.question, cairoDay(row.asked_at));
    return last.get(at) === row.id ? (given.get(at) ?? null) : null;
  };
}
