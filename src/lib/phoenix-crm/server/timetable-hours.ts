import { createOpenAiResponseText, hasAiApiKey } from "@/lib/ai/openai-client";
import { parseAiJson } from "@/lib/ai/parse-ai-json";
import { PHOENIX_CRM_SCHEDULE_MODEL } from "@/lib/phoenix-crm/server/schedule-check";
import { cropStampBand } from "@/lib/phoenix-crm/server/signboard-check";
import { hoursFromReading, SUGGESTION_DAY_KEYS, type SuggestionHours } from "@/lib/phoenix-crm/timetable-suggestions";

// ───────────────────────────────────────────────────────────────────────────
// One name's days and hours on a timetable photo (owner, 27 Dec 2026), for the Super Admin's card of a waiting
// customer the timetable names. The door's own reader (`schedule-check.ts`) lists the names and never spends its
// answer on the grid; this asks about one line of it, once, when his card is drawn.
//
// 🔴 IT FILLS THE HOURS BOX AND NOTHING ELSE. The Super Admin reads the photo beside it, corrects what is wrong
// and presses: no reading here is ever saved on a customer by itself. An hour the photo does not show comes back
// empty, never guessed. It never throws: no answer is null, and he writes the hours himself.
//
// The stamp is cropped off first, as for every other reading: it carries Phoenix's own caption.
// ───────────────────────────────────────────────────────────────────────────

/** He is at a desk, not in a corridor: a whole hospital's grid gets longer than the door's 8 s. */
const TIMETABLE_HOURS_TIMEOUT_MS = 30_000;

/**
 * 🔴 NOT THE DOOR'S READER. Following one name through a tilted grid is harder than listing the names. Scored on the
 * nine photos of the first ten customers (27 Dec 2026), by the days and hours they really show: the door's Sonnet at
 * low effort, asked plainly, read 2 of 9 and gave Thursday's name to Wednesday; Sonnet asked day by day 3, at high effort on an
 * enlarged photo 8; this one, asked day by day, 9 of 9 in 2 to 5 s. The day-by-day answer is half of it: `near_text`
 * makes the reader copy the line and its neighbours before it says an hour.
 */
const TIMETABLE_HOURS_CLAUDE_MODEL = "claude-opus-5-6";

const INSTRUCTIONS =
  "You are looking at a photograph of the timetable of a clinic, polyclinic or hospital in Egypt: a grid, or one box per speciality, of names with the days and hours each one receives. " +
  "The photograph may be tilted or rotated; read it in whatever orientation its text runs. You are given ONE name exactly as it is written on it.\n\n" +
  "Work day by day. The days are السبت sat, الأحد sun, الاثنين mon, الثلاثاء tue, الأربعاء wed, الخميس thu, الجمعة fri, and a day is a row or a column heading, or the label at the start of a line; a whole sheet may be one day, named at its top. " +
  "For EACH of the seven days, find everything written under that day, follow the ruled lines carefully (the paper is often tilted, so a line does not run level), and look for the name there. The same name often stands on several days, and sometimes twice on one day: check every day to the end before you answer.\n\n" +
  "For each day give near_text: the name's own line copied exactly with its hour, together with the entry just above it and the entry just below it in the same box, or null when the name is not under that day. Then give its sittings, read from near_text and not from a neighbour. " +
  "The hour stands beside the name or on the line directly under it, or is the heading of the row or column, and an hour written by hand over a name replaces the heading. A number in brackets after an hour, like (220), is a price, never an hour. Two numbers with a dash or a colon between them, like 11 : 1 or (٨ - ١٠), are a start and an end. A half may be written 8.30, 8:30 or ٨,٣٠.\n\n" +
  "Write hours on the 24-hour clock as HH:MM. ص is morning, ظ is noon or early afternoon, ع is afternoon, م and مساء are evening. When no mark says which half of the day it is, read 1 to 10 as afternoon or evening and 11 and 12 as 11:00 and 12:00, and set half_of_day_written to false. " +
  "Give end only when the timetable writes one. When the name is under a day but no hour is written for it, report one sitting with start null. Never invent a day or an hour. A dark caption strip across the bottom is the system's own stamp: read nothing from it.";
const TEXT_OR_NULL = { type: ["string", "null"] as const };

const TEXT_FORMAT = {
  format: {
    name: "phoenix_crm_timetable_hours",
    schema: {
      additionalProperties: false,
      properties: {
        days: {
          items: {
            additionalProperties: false,
            properties: {
              day: { enum: [...SUGGESTION_DAY_KEYS], type: "string" as const },
              near_text: TEXT_OR_NULL,
              sittings: {
                items: { additionalProperties: false, properties: { start: TEXT_OR_NULL, end: TEXT_OR_NULL }, required: ["start", "end"], type: "object" as const },
                type: "array" as const,
              },
            },
            required: ["day", "near_text", "sittings"],
            type: "object" as const,
          },
          type: "array" as const,
        },
        half_of_day_written: { type: "boolean" as const },
      },
      required: ["days", "half_of_day_written"],
      strict: true as const,
      type: "object" as const,
    },
    strict: true as const,
    type: "json_schema" as const,
  },
};

export async function readTimetableHours(bytes: Uint8Array, nameOnBoard: string): Promise<SuggestionHours | null> {
  if (!hasAiApiKey()) return null;
  const cropped = await cropStampBand(bytes);
  if (!cropped) return null;
  try {
    const response = await createOpenAiResponseText({
      anthropicModel: TIMETABLE_HOURS_CLAUDE_MODEL,
      component: "phoenix_crm_schedule",
      input: [
        {
          content: [
            { text: `The name, as written on the timetable: ${nameOnBoard}`, type: "input_text" as const },
            { detail: "high" as const, image_url: `data:image/jpeg;base64,${cropped.jpeg.toString("base64")}`, type: "input_image" as const },
          ],
          role: "user" as const,
        },
      ],
      instructions: INSTRUCTIONS,
      maxOutputTokens: 8_000,
      maxRetries: 0,
      model: PHOENIX_CRM_SCHEDULE_MODEL,
      preferProvider: "anthropic",
      purpose: "phoenix-crm-timetable-hours",
      reasoning: { effort: "low" },
      text: TEXT_FORMAT,
      timeoutMs: TIMETABLE_HOURS_TIMEOUT_MS,
    });
    return hoursFromReading(parseAiJson(response.outputText));
  } catch {
    // Reported by the shared door already. The card says the hours could not be read, and he writes them.
    return null;
  }
}
