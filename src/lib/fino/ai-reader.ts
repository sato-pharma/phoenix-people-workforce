/**
 * Fino is not sure what a person typed, so a free AI is asked which of his questions they mean (`reader.ts` says what it is
 * told). When it is not there, out of its day or wrong about the list, he goes on as he did without it.
 */
import { askCloudflareText, canAskCloudflareText } from "@/lib/ai/cloudflare-text";
import { PhoenixOpenAiError } from "@/lib/ai/openai-client";
import type { AccessContext } from "@/lib/auth/permissions";
import { assertApiRateLimit, isApiRateLimitError } from "@/lib/security/api-rate-limit";

import { finoKeeps } from "./access.ts";
import { readerChoice, readerInstructions, readerQuestion, READER_LETTERS } from "./reader.ts";
import { questionsToChooseFrom } from "./service.ts";

/** `read` is false when nobody read it: the box then shows what it would have shown without the AI. */
export type FinoRead = { id: string | null; read: boolean };

const DAY = 86_400_000;
/**
 * Cloudflare gives 10,000 units a day from midnight UTC. A rep's question is about 17 and the longest list about 60, and
 * the CV search reads on the same allowance, so he stops well before the end of it.
 */
export const FINO_READS_A_DAY = 400;
export const FINO_READS_A_PERSON = 40;
const ANSWER_WITHIN_MS = 7_000;

/** `guesses`: what the box makes of the words by itself. Only a question of this person's own list is passed on. */
export async function readForFino(access: AccessContext, typed: unknown, guesses?: unknown): Promise<FinoRead> {
  const text = typeof typed === "string" ? [...typed.replace(/[\p{Cc}\p{Cs}]+/gu, " ").replace(/\s+/g, " ").trim()].slice(0, READER_LETTERS).join("") : "";
  if (text.length < 3 || !finoKeeps(access) || !canAskCloudflareText()) return { id: null, read: false };
  const list = await questionsToChooseFrom(access);
  const own = (Array.isArray(guesses) ? guesses : []).filter((id) => list.some((entry) => entry.id === id)).slice(0, 3);
  try {
    const today = new Date().toISOString().slice(0, 10);
    // His own first: one person at the end of theirs costs the others nothing.
    await assertApiRateLimit({ identifier: `${access.hrId?.trim().toUpperCase()}:${today}`, limit: FINO_READS_A_PERSON, scope: "fino-read-person", windowMs: DAY });
    await assertApiRateLimit({ identifier: today, limit: FINO_READS_A_DAY, scope: "fino-read-day", windowMs: DAY });
    const said = await askCloudflareText({
      component: "fino_reader",
      input: readerQuestion(text, own),
      instructions: readerInstructions(access.role, list),
      maxOutputTokens: 40,
      purpose: "fino_which_question",
      timeoutMs: ANSWER_WITHIN_MS,
    });
    return { id: readerChoice(said, list), read: true };
  } catch (error) {
    // The AI board has the call that failed; a day that is used up is nobody's fault.
    if (error instanceof PhoenixOpenAiError || isApiRateLimitError(error)) return { id: null, read: false };
    throw error;
  }
}
