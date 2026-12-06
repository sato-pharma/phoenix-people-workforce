// Phoenix Support — what a failure may hand to the log.
//
// WHY THIS EXISTS. The log (and the error monitor's row made from it) keeps whatever it is handed, and a
// database answer is not a sentence of ours: Postgres QUOTES THE DATA in it. A check violation carries
// `details: "Failing row contains (…)"` with the chat's number, the HR ID and the person's own words in it;
// a duplicate key carries `details: "Key (chat_id)=(…) already exists."`; a value that does not fit a
// column is quoted after a colon in the message itself. Handing the caught error over as it stands would
// put an employee's Telegram number, and what they wrote, where neither is ever meant to be.
//
// THE RULE, for every log call of this module (tests/support-bot-rules.test.ts reads them all):
//   - a database answer is logged as its own CODE and the first clause of its message, cut at the first
//     colon — never `details`, never `hint`, never what follows the colon;
//   - an Error keeps its name and where it was thrown, and its message loses every address, HR ID and run
//     of digits (a chat's number, a code somebody typed);
//   - anything else is logged as "something that is not an error was thrown".
//
// Pure. The one import is the house scrubber, which has none of its own.

import { scrubText } from "@/lib/observability/scrub";

const DIGITS = /\d{4,}/g;
/** An HR ID in any letter case, with or without its dash: "B-10", "b10", "ZZ-9001". */
const HR_ID_ANY_CASE = /\b[A-Za-z]{1,3}-?\d{1,8}\b/g;
const DATABASE_CODE = /^[A-Za-z0-9_]{1,16}$/;
const MAX_MESSAGE = 300;

/** A sentence with no address, no HR ID and no long number left in it. */
export function supportLoggableText(value: string): string {
  const scrubbed = scrubText(value).replace(HR_ID_ANY_CASE, ":id").replace(DIGITS, "[number]");
  return scrubbed.length > MAX_MESSAGE ? `${scrubbed.slice(0, MAX_MESSAGE)} (cut)` : scrubbed;
}

/** What may be logged of anything caught in this module. Never throws. */
export function supportLoggable(error: unknown): Error {
  if (error instanceof Error) {
    const safe = new Error(supportLoggableText(error.message));
    safe.name = error.name;
    // The frames say where it was thrown. The first line of a stack repeats the message, so it is rebuilt.
    const frames = (error.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line));
    safe.stack = [`${safe.name}: ${safe.message}`, ...frames].join("\n");
    return safe;
  }
  const safe = new Error("Something that is not an error was thrown");
  safe.name = "SupportBotFailure";
  try {
    const answer = error && typeof error === "object" ? (error as { code?: unknown; message?: unknown }) : null;
    if (!answer) return safe;
    const code = typeof answer.code === "string" && DATABASE_CODE.test(answer.code) ? answer.code : null;
    const clause = typeof answer.message === "string" ? supportLoggableText(answer.message.split(":")[0]!.trim()) : "";
    safe.message = [code ? `Database error ${code}` : "A database error with no code", clause].filter(Boolean).join(" — ");
  } catch {
    // An object that cannot even be read is logged as the sentence above.
  }
  return safe;
}
