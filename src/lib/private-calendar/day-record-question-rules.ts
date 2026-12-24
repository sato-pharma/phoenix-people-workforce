/**
 * The pure half of the day-record questions (`day-record-questions.ts`): which days a product manager is
 * asked about, the words of the question, and how an answer is read. No database, no AI — pinned by
 * tests/private-calendar-day-records.test.ts.
 */

import { validationError } from "@/lib/http/api-errors";
import { dayActivityLabel, isDayActivity } from "@/lib/phoenix-crm/day-activities";
import { isDayRecordActivity, isWithinDayRecordWindow, type DayRecordActivity, type LineTrainingDaySummary } from "@/lib/private-calendar/day-records";
import { privateCalendarHrIdKey } from "@/lib/private-calendar/logic";
import { isNotedManagerOf, peopleNamedInNote } from "@/lib/private-calendar/named-in-note-rules";

export type DayQuestionDay = {
  date: string;
  /** What the line's people wrote that day (line training), or the rep's note (conference). */
  notes: string[];
  people: number | null;
  /** Pending record id — conference questions only. */
  recordId: string | null;
  /** The AI's suggestion, never a decision: tick this day? null when it did not answer. */
  suggested: boolean | null;
  suggestionReason: string | null;
};

export type DayQuestion = {
  days: DayQuestionDay[];
  hrId: string;
  /** Stable id of the question, so the screen can answer it. */
  id: string;
  kind: "line_training" | "named_in_note" | "rep_named";
  lineName: string | null;
  name: string;
  /** "Rep name" for a conference question. */
  namedByName: string | null;
  /** The question in his words, built from the facts — never from the AI's text. */
  prompt: string;
};

export type DayQuestionsResult = { aiAnswered: boolean; questions: DayQuestion[] };

function dayLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC", weekday: "short" });
}

/** "Sun 8 Nov, Mon 9 Nov and Tue 10 Nov". Pure. */
export function listDayLabels(dates: readonly string[]): string {
  const labels = dates.map(dayLabel);
  if (labels.length <= 1) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/** The line-training questions, one per person, from facts alone. Pure, so the rule is pinned by a test. */
export function buildLineTrainingQuestions(input: {
  /** Person-days the No Activity engine names (`${hrIdKey}|${date}`). */
  emptyDays: ReadonlySet<string>;
  /** Person-days already holding a day record of any status (`${hrIdKey}|${date}`): asked once, never again. */
  answered: ReadonlySet<string>;
  lineDays: readonly LineTrainingDaySummary[];
  managers: ReadonlyArray<{ hireDate: string | null; hrId: string; lastWorkingDate: string | null; lineCode: string; name: string }>;
}): DayQuestion[] {
  const out: DayQuestion[] = [];
  for (const manager of input.managers) {
    const key = privateCalendarHrIdKey(manager.hrId);
    const days = input.lineDays.filter(
      (day) =>
        day.lineCode === manager.lineCode &&
        isWithinDayRecordWindow(day.date, manager) &&
        input.emptyDays.has(`${key}|${day.date}`) &&
        !input.answered.has(`${key}|${day.date}`),
    );
    if (days.length === 0) continue;
    const lineName = days[0].lineName;
    out.push({
      days: days.map((day) => ({ date: day.date, notes: day.notes, people: day.people, recordId: null, suggested: null, suggestionReason: null })),
      hrId: manager.hrId,
      id: `line_training|${manager.hrId}|${days[0].date}`,
      kind: "line_training",
      lineName,
      name: manager.name,
      namedByName: null,
      prompt: `${lineName} was in training on ${listDayLabels(days.map((day) => day.date))}, and ${manager.name} has no record on ${days.length === 1 ? "that day" : "those days"}. Was ${manager.name} with them? Tick each day ${manager.name} was there.`,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** One colleague's own day note that names somebody on that day. */
export type NoteMention = {
  /** What the day record is filed as, when he confirms it. */
  activityType: DayRecordActivity;
  /** What the colleague recorded his day as, in Phoenix CRM's own words. */
  activityLabel: string;
  byHrId: string;
  date: string;
  /** The colleague recorded half a day of it. A day record covers a whole day, so the question says so. */
  halfDay: boolean;
  hrId: string;
  note: string;
};

export type NotedActivityRow = {
  activity_date: string | null;
  activity_type: string | null;
  half_day?: boolean | null;
  note: string | null;
  rep_hr_id: string | null;
};
export type NotedPerson = {
  fullName: string | null;
  hireDate: string | null;
  hrId: string;
  jobTitle: string | null;
  lastWorkingDate: string | null;
  lineId: string | null;
  nickname: string | null;
};

/**
 * Every manager a colleague's note names, one entry per (person, day, colleague). Pure. Who may be named, and what
 * counts as his name, is `named-in-note-rules.ts`; a day outside his employment is dropped as every day record's is.
 */
export function selectNoteMentions(activities: readonly NotedActivityRow[], people: readonly NotedPerson[]): NoteMention[] {
  const byKey = new Map(people.map((person) => [privateCalendarHrIdKey(person.hrId), person]));
  const out = new Map<string, NoteMention>();
  for (const row of activities) {
    const date = String(row.activity_date ?? "").slice(0, 10);
    const note = String(row.note ?? "").replace(/\s+/g, " ").trim();
    const writer = byKey.get(privateCalendarHrIdKey(String(row.rep_hr_id ?? "")));
    if (!writer || !note || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isDayActivity(row.activity_type)) continue;
    const managers = people.filter((person) => isNotedManagerOf(writer, person) && isWithinDayRecordWindow(date, person));
    for (const hrId of peopleNamedInNote(note, managers)) {
      const key = `${privateCalendarHrIdKey(hrId)}|${date}|${privateCalendarHrIdKey(writer.hrId)}`;
      if (out.has(key)) continue;
      out.set(key, {
        activityLabel: dayActivityLabel(row.activity_type),
        activityType: isDayRecordActivity(row.activity_type) ? row.activity_type : "other",
        byHrId: writer.hrId,
        date,
        halfDay: row.half_day === true,
        hrId,
        note: note.slice(0, 400),
      });
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.hrId.localeCompare(b.hrId) || a.byHrId.localeCompare(b.byHrId));
}

/** The questions those notes raise, one per person: only an empty day nobody asked about or answered yet. Pure. */
export function buildNamedInNoteQuestions(input: {
  /** Person-days already holding a day record of any status, or asked about by another question here. */
  answered: ReadonlySet<string>;
  /** Person-days the No Activity engine names (`${hrIdKey}|${date}`). */
  emptyDays: ReadonlySet<string>;
  mentions: readonly NoteMention[];
  nameOf: (hrId: string) => string;
}): DayQuestion[] {
  const byPerson = new Map<string, Map<string, NoteMention[]>>();
  for (const mention of input.mentions) {
    const key = privateCalendarHrIdKey(mention.hrId);
    if (!input.emptyDays.has(`${key}|${mention.date}`) || input.answered.has(`${key}|${mention.date}`)) continue;
    const days = byPerson.get(key) ?? new Map<string, NoteMention[]>();
    days.set(mention.date, [...(days.get(mention.date) ?? []), mention]);
    byPerson.set(key, days);
  }
  return [...byPerson.values()]
    .map((days): DayQuestion => {
      const dates = [...days.keys()].sort();
      const hrId = days.get(dates[0])![0].hrId;
      const name = input.nameOf(hrId);
      const those = dates.length === 1 ? "that day" : "those days";
      return {
        days: dates.map((date) => ({
          date,
          notes: days.get(date)!.map((mention) => `${input.nameOf(mention.byHrId)} recorded ${mention.activityLabel}${mention.halfDay ? ", half the day" : ""}: “${mention.note}”`),
          people: null,
          recordId: null,
          suggested: null,
          suggestionReason: null,
        })),
        hrId,
        id: `named_in_note|${hrId}|${dates[0]}`,
        kind: "named_in_note",
        lineName: null,
        name,
        namedByName: null,
        // "Seem to": a first name after "Dr" can be a customer who shares it, and only he can tell.
        prompt: `${name} has no record on ${listDayLabels(dates)}. Colleagues' own notes for ${those} seem to name ${name}. Tick each day ${name} was there; a ticked day counts as a whole day.`,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type DayQuestionAnswer =
  | { dates: string[]; hrId: string; kind: "line_training"; ticked: string[]; trainingNote: string | null }
  | { dates: string[]; hrId: string; kind: "named_in_note"; ticked: string[] }
  | { confirm: string[]; decline: string[]; kind: "rep_named" };

/** Parse one answer. Pure. */
export function parseDayQuestionAnswer(raw: unknown): DayQuestionAnswer {
  const body = (raw ?? {}) as Record<string, unknown>;
  const list = (value: unknown) => [...new Set((Array.isArray(value) ? value : []).map((item) => String(item ?? "").trim()).filter(Boolean))];
  if (body.kind === "line_training" || body.kind === "named_in_note") {
    const dates = list(body.dates).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date));
    const ticked = list(body.ticked).filter((date) => dates.includes(date));
    const hrId = String(body.hrId ?? "").trim();
    if (!hrId || dates.length === 0) throw validationError("This question has no days to answer.");
    if (body.kind === "named_in_note") return { dates, hrId, kind: "named_in_note", ticked };
    const note = String(body.trainingNote ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    return { dates, hrId, kind: "line_training", ticked, trainingNote: note || null };
  }
  if (body.kind === "rep_named") {
    const confirm = list(body.confirm);
    const decline = list(body.decline).filter((id) => !confirm.includes(id));
    if (confirm.length + decline.length === 0) throw validationError("This question has no days to answer.");
    return { confirm, decline, kind: "rep_named" };
  }
  throw validationError("Unknown question.");
}
