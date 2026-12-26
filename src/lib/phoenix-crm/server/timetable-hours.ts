import { createOpenAiResponseText, hasAiApiKey } from "@/lib/ai/openai-client";
import { parseAiJson } from "@/lib/ai/parse-ai-json";
import { PHOENIX_CRM_SCHEDULE_CLAUDE_MODEL, PHOENIX_CRM_SCHEDULE_MODEL } from "@/lib/phoenix-crm/server/schedule-check";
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

const INSTRUCTIONS =
  "You are looking at a photograph of the timetable of a clinic, polyclinic or hospital in Egypt: a grid or list " +
  "of names with the days and hours each one receives. The photograph may be rotated sideways or upside down; " +
  "read it in whatever orientation its text runs. You are given ONE name exactly as it is written on it.\n\n" +
  "Find every place that name is written and report the day and the hour of each. The day is the row or column " +
  "heading the name stands under, and the hour is written beside the name, or is the row or column heading. The " +
  "days are السبت sat, الأحد sun, الاثنين mon, الثلاثاء tue, الأربعاء wed, الخميس thu, الجمعة fri. Follow the " +
  "ruled lines carefully when the paper is tilted: a neighbour's day or hour is worse than none.\n\n" +
  "Write hours on the 24-hour clock as HH:MM. ص is morning, ظ is noon or early afternoon, م and مساء are evening. " +
  "When no mark says which half of the day it is, read 1 to 10 as afternoon or evening and 11 and 12 as 11:00 and " +
  "12:00, and set half_of_day_written to false. Give end only when the timetable writes one. When a day is given " +
  "for the name but no hour, report the day with start null. Never invent a day or an hour: leave out what you " +
  "cannot read. If the name is not on the photograph, return no sittings. A dark caption strip across the bottom " +
  "is the system's own stamp: read nothing from it.";

const TEXT_FORMAT = {
  format: {
    name: "phoenix_crm_timetable_hours",
    schema: {
      additionalProperties: false,
      properties: {
        sittings: {
          items: {
            additionalProperties: false,
            properties: {
              day: { enum: [...SUGGESTION_DAY_KEYS], type: "string" as const },
              start: { type: ["string", "null"] as const },
              end: { type: ["string", "null"] as const },
            },
            required: ["day", "start", "end"],
            type: "object" as const,
          },
          type: "array" as const,
        },
        half_of_day_written: { type: "boolean" as const },
      },
      required: ["sittings", "half_of_day_written"],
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
      anthropicModel: PHOENIX_CRM_SCHEDULE_CLAUDE_MODEL,
      component: "phoenix_crm_schedule",
      input: [
        {
          content: [
            { text: `The name, as written on the timetable: ${nameOnBoard}\nWhich days and hours are written for it?`, type: "input_text" as const },
            { detail: "high" as const, image_url: `data:image/jpeg;base64,${cropped.jpeg.toString("base64")}`, type: "input_image" as const },
          ],
          role: "user" as const,
        },
      ],
      instructions: INSTRUCTIONS,
      maxOutputTokens: 1_600,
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
