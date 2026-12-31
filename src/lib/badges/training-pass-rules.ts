// What HR may record as a training pass (owner, 15 Dec 2026: the "Training passed" badge, earned by an
// HR-recorded pass and by the signed PV training sheets — "both"). Pure: no database, so the route, the
// screen and the tests read the same rules. Since 26 Dec 2026 ("Badges for projects") the same three facts, a
// name, a day and the people, also award a finished project; only the words differ.

import { badgeDayLabel } from "./badge-day";

export const TRAINING_TITLE_MIN = 3;
export const TRAINING_TITLE_MAX = 120;
/** One save names at most this many people — a whole field force, never a runaway paste. */
export const TRAINING_PASS_MAX_PEOPLE = 300;

/** What one save awards: a training HR saw passed, or a project the Super Admin saw finished. */
export type AwardKind = "training" | "project";

const WORDS = {
  project: {
    day: "Choose the day the project was completed.",
    future: "The day the project was completed cannot be after today.",
    nobody: "Choose at least one person from the project.",
    subject: "project",
  },
  training: {
    day: "Choose the day the training was passed.",
    future: "The day the training was passed cannot be after today.",
    nobody: "Choose at least one person who passed.",
    subject: "training",
  },
} as const;

export type TrainingPassDraft = { kind: AwardKind; trainingTitle: string; passedOn: string; hrIds: string[] };

export type ParsedTrainingPass = { ok: true; value: TrainingPassDraft } | { ok: false; error: string };

/** "  Cardiology   product training " → "Cardiology product training". */
export function normalizeTrainingTitle(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

/**
 * Checks one save: the training's or the project's name, its day (a real day, never after today in Cairo) and
 * the people who earned it. A save that names no kind is a training, as it was before projects. Repeated people collapse to one; nobody named is refused.
 */
export function parseTrainingPass(raw: { kind?: unknown; trainingTitle?: unknown; passedOn?: unknown; hrIds?: unknown }, todayCairo: string): ParsedTrainingPass {
  const kind: AwardKind = raw.kind === "project" ? "project" : "training";
  const words = WORDS[kind];
  const trainingTitle = normalizeTrainingTitle(raw.trainingTitle);
  if (trainingTitle.length < TRAINING_TITLE_MIN) return { error: `Write the ${words.subject}'s name.`, ok: false };
  if (trainingTitle.length > TRAINING_TITLE_MAX) return { error: `Keep the ${words.subject}'s name under ${TRAINING_TITLE_MAX} characters.`, ok: false };

  const passedOn = typeof raw.passedOn === "string" ? raw.passedOn.trim() : "";
  if (!badgeDayLabel(passedOn)) return { error: words.day, ok: false };
  if (passedOn > todayCairo) return { error: words.future, ok: false };

  const hrIds = Array.isArray(raw.hrIds)
    ? [...new Set(raw.hrIds.filter((id): id is string => typeof id === "string").map((id) => id.trim()).filter(Boolean))]
    : [];
  if (hrIds.length === 0) return { error: words.nobody, ok: false };
  if (hrIds.length > TRAINING_PASS_MAX_PEOPLE) return { error: `Record at most ${TRAINING_PASS_MAX_PEOPLE} people at a time.`, ok: false };

  return { ok: true, value: { hrIds, kind, passedOn, trainingTitle } };
}
