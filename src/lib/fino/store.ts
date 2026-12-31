/**
 * What Fino keeps: the questions a person saved, the figures of the last day they opened Phoenix, and the stars and
 * questions they gave him. Always the signed-in person's own row, keyed by the session's HR ID, never by anything the
 * browser sent. Every function throws on a failed read or write; the caller decides what the person sees.
 */
import { ApiError } from "@/lib/http/api-errors";
import { hrIdForStorage } from "@/lib/hr-id";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FinoFigures } from "./news.ts";
import { isFinoQuestionId } from "./questions.ts";
import type { FinoNewsLine, FinoRating } from "./types.ts";

export type FinoPersonState = {
  birthdaySeenOn: string | null;
  figures: FinoFigures;
  figuresOn: string | null;
  /** The day his New Year wish was last shown. */
  newYearSeenOn: string | null;
  news: FinoNewsLine[];
  newsSeenOn: string | null;
  newsSince: string | null;
  saved: string[];
};

export const EMPTY_FINO_STATE: FinoPersonState = {
  birthdaySeenOn: null,
  figures: {},
  figuresOn: null,
  newYearSeenOn: null,
  news: [],
  newsSeenOn: null,
  newsSince: null,
  saved: [],
};

function keyOf(hrId: string | null | undefined): string {
  const key = hrIdForStorage(hrId);
  if (!key) throw new ApiError(403, "no_employee", "This account has no employee record.");
  return key;
}

const badRequest = (message: string) => new ApiError(400, "invalid_request", message);

export async function readFinoState(hrId: string | null | undefined): Promise<FinoPersonState> {
  const { data, error } = await getSupabaseAdmin()
    .from("fino_people")
    .select("saved_questions,figures,figures_on,news,news_since,news_seen_on,birthday_seen_on,new_year_seen_on")
    .eq("hr_id", keyOf(hrId))
    .maybeSingle();
  if (error) throw error;
  if (!data) return EMPTY_FINO_STATE;
  const row = data as Record<string, unknown>;
  const day = (value: unknown) => (value ? String(value).slice(0, 10) : null);
  return {
    birthdaySeenOn: day(row.birthday_seen_on),
    figures: (row.figures ?? {}) as FinoFigures,
    figuresOn: day(row.figures_on),
    newYearSeenOn: day(row.new_year_seen_on),
    news: Array.isArray(row.news) ? (row.news as FinoNewsLine[]) : [],
    newsSeenOn: day(row.news_seen_on),
    newsSince: day(row.news_since),
    saved: Array.isArray(row.saved_questions) ? row.saved_questions.map(String).filter(isFinoQuestionId) : [],
  };
}

async function writeState(hrId: string | null | undefined, values: Record<string, unknown>): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("fino_people")
    .upsert({ hr_id: keyOf(hrId), ...values, updated_at: new Date().toISOString() }, { onConflict: "hr_id" });
  if (error) throw error;
}

/** Today's figures, and the news worked out from them. */
export async function keepFinoDay(
  hrId: string | null | undefined,
  day: { figures: FinoFigures; news: FinoNewsLine[]; since: string | null; today: string },
): Promise<void> {
  await writeState(hrId, { figures: day.figures, figures_on: day.today, news: day.news, news_since: day.since });
}

const SEEN_ON = { birthday: "birthday_seen_on", news: "news_seen_on", newYear: "new_year_seen_on" } as const;

export async function markFinoSeen(hrId: string | null | undefined, what: unknown, today: string): Promise<void> {
  const column = typeof what === "string" && Object.hasOwn(SEEN_ON, what) ? SEEN_ON[what as keyof typeof SEEN_ON] : null;
  if (!column) throw badRequest("Say what was shown: the news, the birthday or the New Year wish.");
  await writeState(hrId, { [column]: today });
}

export async function saveFinoQuestions(hrId: string | null | undefined, ids: unknown): Promise<void> {
  if (!Array.isArray(ids) || ids.length > 40 || !ids.every((id) => typeof id === "string" && isFinoQuestionId(id))) {
    throw badRequest("Those questions are not on Fino's list.");
  }
  await writeState(hrId, { saved_questions: [...new Set(ids as string[])] });
}

const REASONS = [1, 2, 3];

export async function rateFinoAnswer(hrId: string | null | undefined, input: Partial<Record<keyof FinoRating, unknown>>, today: string): Promise<void> {
  const question = typeof input.question === "string" ? input.question : "";
  const stars = Number(input.stars);
  if (!isFinoQuestionId(question)) throw badRequest("That question is not on Fino's list.");
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw badRequest("A rating is one to five stars.");
  const why = input.reasons !== undefined || input.comment !== undefined;
  const reasons = Array.isArray(input.reasons) ? REASONS.filter((reason) => (input.reasons as unknown[]).includes(reason)) : [];
  const comment = typeof input.comment === "string" ? input.comment.trim().slice(0, 500) : "";
  const { error } = await getSupabaseAdmin()
    .from("fino_ratings")
    .upsert(
      {
        // The stars go first and the reason after them; a new star count starts with no reason.
        comment: why && comment ? comment : null,
        hr_id: keyOf(hrId),
        question,
        rated_on: today,
        reasons: why ? reasons : [],
        stars,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "hr_id,question,rated_on" },
    );
  if (error) throw error;
}

/** A person may keep this many unanswered questions a day; the rest of that day is not stored. */
const MISSED_A_DAY = 30;

export async function keepMissedQuestion(hrId: string | null | undefined, text: unknown, now = new Date()): Promise<void> {
  const asked = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (asked.length < 2) throw badRequest("Write the question first.");
  const key = keyOf(hrId);
  const db = getSupabaseAdmin();
  const { count, error: countError } = await db
    .from("fino_missed_questions")
    .select("id", { count: "exact", head: true })
    .eq("hr_id", key)
    .gte("created_at", new Date(now.getTime() - 86_400_000).toISOString());
  if (countError) throw countError;
  if ((count ?? 0) >= MISSED_A_DAY) throw new ApiError(429, "too_many", "That is enough questions kept for today.");
  const { error } = await db.from("fino_missed_questions").insert({ asked, hr_id: key });
  if (error) throw error;
}
