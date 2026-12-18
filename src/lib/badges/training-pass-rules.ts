// What HR may record as a training pass (owner, 15 Dec 2026: the "Training passed" badge, earned by an
// HR-recorded pass and by the signed PV training sheets — "both"). Pure: no database, so the route, the
// screen and the tests read the same rules.

import { badgeDayLabel } from "./badge-day";

export const TRAINING_TITLE_MIN = 3;
export const TRAINING_TITLE_MAX = 120;
/** One save names at most this many people — a whole field force, never a runaway paste. */
export const TRAINING_PASS_MAX_PEOPLE = 300;

export type TrainingPassDraft = { trainingTitle: string; passedOn: string; hrIds: string[] };

export type ParsedTrainingPass = { ok: true; value: TrainingPassDraft } | { ok: false; error: string };

/** "  Cardiology   product training " → "Cardiology product training". */
export function normalizeTrainingTitle(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

/**
 * Checks one save: a training name, the day it was passed (a real day, never after today in Cairo) and
 * the people who passed it. Repeated people collapse to one; nobody named is refused.
 */
export function parseTrainingPass(raw: { trainingTitle?: unknown; passedOn?: unknown; hrIds?: unknown }, todayCairo: string): ParsedTrainingPass {
  const trainingTitle = normalizeTrainingTitle(raw.trainingTitle);
  if (trainingTitle.length < TRAINING_TITLE_MIN) return { error: "Write the training's name.", ok: false };
  if (trainingTitle.length > TRAINING_TITLE_MAX) return { error: `Keep the training's name under ${TRAINING_TITLE_MAX} characters.`, ok: false };

  const passedOn = typeof raw.passedOn === "string" ? raw.passedOn.trim() : "";
  if (!badgeDayLabel(passedOn)) return { error: "Choose the day the training was passed.", ok: false };
  if (passedOn > todayCairo) return { error: "The day the training was passed cannot be after today.", ok: false };

  const hrIds = Array.isArray(raw.hrIds)
    ? [...new Set(raw.hrIds.filter((id): id is string => typeof id === "string").map((id) => id.trim()).filter(Boolean))]
    : [];
  if (hrIds.length === 0) return { error: "Choose at least one person who passed.", ok: false };
  if (hrIds.length > TRAINING_PASS_MAX_PEOPLE) return { error: `Record at most ${TRAINING_PASS_MAX_PEOPLE} people at a time.`, ok: false };

  return { ok: true, value: { hrIds, passedOn, trainingTitle } };
}
