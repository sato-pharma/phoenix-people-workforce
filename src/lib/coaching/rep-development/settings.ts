// REP DEVELOPMENT — THE RULES THE SETTINGS TAB HOLDS (owner, 9 Dec 2026, asked how many days make a
// coaching visit overdue: "make a settings tab to control such rules"; asked about the KPIs nobody
// had a measure for: "setting page for administrator and [the Training Manager]").
//
// Four rules, one row in the database, changed only by the Training Manager and the Super Admin
// (access.ts, canChangeRepDevelopmentSettings):
//
//   coachingOverdueDays   a Medical Rep with no field coaching visit for this many days is overdue.
//                         Empty switches the flag off.
//   reminders             which of the three channels a reminder travels on (bell, Telegram, email),
//                         and whether the weekly list goes out.
//   focusProducts         per line: the focus products and the share of the rep's sales value they
//                         should reach. Scores the appraisal's "focus products share".
//   pharmacyCallsPerDay   the pharmacy visits a working day asks for. Scores the appraisal's
//                         "pharmacy coverage".
//
// A measure that is empty leaves its KPI "Not scored yet": nothing here invents a number.
//
// PURE: no database, no session. Pinned by tests/rep-development-settings.test.ts.

export const repDevelopmentLines = [
  { code: "cns", name: "CNS" },
  { code: "anti_infective", name: "Anti Infective" },
  { code: "pedia", name: "Pedia" },
] as const;

export type RepDevelopmentLineCode = (typeof repDevelopmentLines)[number]["code"];

const lineCodes: ReadonlySet<string> = new Set(repDevelopmentLines.map((line) => line.code));

/** "Anti Infective", "Anti-infective", "anti_infective" → `anti_infective`. Null for any other line (Head Office). */
export function repDevelopmentLineCode(value: string | null | undefined): RepDevelopmentLineCode | null {
  const key = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return lineCodes.has(key) ? (key as RepDevelopmentLineCode) : null;
}

export type RepDevelopmentFocusMeasure = {
  /** Upper-case product codes of the line's focus products. */
  productCodes: string[];
  /** The share of the rep's sales value the focus products should reach, 1 to 100. Null = not set. */
  targetSharePct: number | null;
};

export type RepDevelopmentReminderChannels = { bell: boolean; telegram: boolean; email: boolean };

export type RepDevelopmentSettings = {
  coachingOverdueDays: number | null;
  reminders: RepDevelopmentReminderChannels & {
    /** The weekly list each District Manager and the Training Manager receive of what waits on them. */
    weeklyDigest: boolean;
  };
  focusProducts: Record<RepDevelopmentLineCode, RepDevelopmentFocusMeasure>;
  pharmacyCallsPerDay: number | null;
};

export const COACHING_OVERDUE_DAYS_MIN = 7;
export const COACHING_OVERDUE_DAYS_MAX = 365;
export const PHARMACY_CALLS_PER_DAY_MAX = 20;
export const FOCUS_PRODUCTS_MAX = 40;

/**
 * What applies until somebody saves the tab. Overdue starts at 30 days — one coaching visit a month,
 * the figure put to the owner on 9 Dec 2026 — and the reminders travel on all three channels (his
 * answer the same day). The two KPI measures start empty: nobody has given them.
 */
export const repDevelopmentSettingsDefaults: RepDevelopmentSettings = {
  coachingOverdueDays: 30,
  focusProducts: {
    anti_infective: { productCodes: [], targetSharePct: null },
    cns: { productCodes: [], targetSharePct: null },
    pedia: { productCodes: [], targetSharePct: null },
  },
  pharmacyCallsPerDay: null,
  reminders: { bell: true, email: true, telegram: true, weeklyDigest: true },
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function numberIn(value: unknown, min: number, max: number, digits: number): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  const factor = 10 ** digits;
  return Math.round(parsed * factor) / factor;
}

function switchOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Upper-case, trimmed, each once, in the order given; anything that is not a product code is dropped. */
export function normalizeProductCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const codes: string[] = [];
  for (const raw of value) {
    const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
    if (!/^[A-Z0-9][A-Z0-9._-]{0,29}$/.test(code) || codes.includes(code)) continue;
    codes.push(code);
    if (codes.length >= FOCUS_PRODUCTS_MAX) break;
  }
  return codes;
}

/**
 * Read a stored or a submitted settings object. A key that is ABSENT takes its default; a key that is
 * present and empty (null, "") is empty — so "no overdue flag" can be saved and stays saved.
 */
export function normalizeRepDevelopmentSettings(input: unknown): RepDevelopmentSettings {
  const source = record(input);
  const defaults = repDevelopmentSettingsDefaults;
  const reminders = record(source.reminders);
  const focus = record(source.focusProducts);
  const focusProducts = {} as Record<RepDevelopmentLineCode, RepDevelopmentFocusMeasure>;
  for (const line of repDevelopmentLines) {
    const entry = record(focus[line.code]);
    focusProducts[line.code] = {
      productCodes: normalizeProductCodes(entry.productCodes),
      targetSharePct: numberIn(entry.targetSharePct, 1, 100, 1),
    };
  }
  return {
    coachingOverdueDays:
      "coachingOverdueDays" in source
        ? numberIn(source.coachingOverdueDays, COACHING_OVERDUE_DAYS_MIN, COACHING_OVERDUE_DAYS_MAX, 0)
        : defaults.coachingOverdueDays,
    focusProducts,
    pharmacyCallsPerDay: numberIn(source.pharmacyCallsPerDay, 0.1, PHARMACY_CALLS_PER_DAY_MAX, 1),
    reminders: {
      bell: switchOr(reminders.bell, defaults.reminders.bell),
      email: switchOr(reminders.email, defaults.reminders.email),
      telegram: switchOr(reminders.telegram, defaults.reminders.telegram),
      weeklyDigest: switchOr(reminders.weeklyDigest, defaults.reminders.weeklyDigest),
    },
  };
}

/**
 * What a save is refused for, in the words the tab shows. Empty when the settings can be saved.
 * A number that was typed but fell outside its range arrives here as null beside a non-empty
 * original, so the caller passes what was typed.
 */
export function repDevelopmentSettingsProblems(typed: unknown): string[] {
  const source = record(typed);
  const problems: string[] = [];
  const filled = (value: unknown) => value !== null && value !== undefined && String(value).trim() !== "";
  if (
    filled(source.coachingOverdueDays) &&
    (numberIn(source.coachingOverdueDays, COACHING_OVERDUE_DAYS_MIN, COACHING_OVERDUE_DAYS_MAX, 0) === null ||
      !Number.isInteger(Number(source.coachingOverdueDays)))
  ) {
    problems.push(`Overdue days must be a whole number from ${COACHING_OVERDUE_DAYS_MIN} to ${COACHING_OVERDUE_DAYS_MAX}, or empty for no flag.`);
  }
  if (filled(source.pharmacyCallsPerDay) && numberIn(source.pharmacyCallsPerDay, 0.1, PHARMACY_CALLS_PER_DAY_MAX, 1) === null) {
    problems.push(`Pharmacy visits a day must be a number up to ${PHARMACY_CALLS_PER_DAY_MAX}, or empty to leave the KPI unscored.`);
  }
  const focus = record(source.focusProducts);
  for (const line of repDevelopmentLines) {
    const entry = record(focus[line.code]);
    const codes = normalizeProductCodes(entry.productCodes);
    const share = numberIn(entry.targetSharePct, 1, 100, 1);
    const chosen = Array.isArray(entry.productCodes)
      ? new Set(entry.productCodes.filter((code): code is string => typeof code === "string" && code.trim() !== "").map((code) => code.trim().toUpperCase())).size
      : 0;
    if (chosen > FOCUS_PRODUCTS_MAX) problems.push(`${line.name}: choose at most ${FOCUS_PRODUCTS_MAX} focus products.`);
    if (filled(entry.targetSharePct) && share === null) problems.push(`${line.name}: the target share must be from 1 to 100.`);
    else if (codes.length > 0 && share === null) problems.push(`${line.name}: give the target share for its focus products.`);
    else if (codes.length === 0 && share !== null) problems.push(`${line.name}: choose the focus products for its target share.`);
  }
  return problems;
}

/** Whether a line's focus measure is complete enough to score the KPI. */
export function focusMeasureIsSet(measure: RepDevelopmentFocusMeasure | null | undefined): boolean {
  return Boolean(measure && measure.productCodes.length > 0 && measure.targetSharePct !== null);
}

// ─── Overdue coaching ─────────────────────────────────────────────────────────

function dayNumber(iso: string | null | undefined): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const time = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Number.isNaN(time) ? null : Math.round(time / 86_400_000);
}

export type CoachingOverdue = {
  overdue: boolean;
  /** Days since the last field coaching visit; null when he has never had one. */
  daysSinceVisit: number | null;
};

/**
 * Overdue = more than `overdueDays` days since his last field coaching visit. A rep never coached is
 * overdue once he has been in the company that long: a rep hired last week is not late for a visit
 * he could not have had. With no hire date on file he is overdue from the first day. Off (never
 * overdue) while the setting is empty.
 */
export function coachingOverdue(input: {
  lastVisitDate: string | null;
  hireDate: string | null;
  todayIso: string;
  overdueDays: number | null;
}): CoachingOverdue {
  const today = dayNumber(input.todayIso);
  const last = dayNumber(input.lastVisitDate);
  const daysSinceVisit = today !== null && last !== null ? Math.max(0, today - last) : null;
  if (input.overdueDays === null || today === null) return { daysSinceVisit, overdue: false };
  if (daysSinceVisit !== null) return { daysSinceVisit, overdue: daysSinceVisit > input.overdueDays };
  const hired = dayNumber(input.hireDate);
  return { daysSinceVisit: null, overdue: hired === null ? true : today - hired > input.overdueDays };
}

/** The first day a visit must fall on or after to count as "not overdue" today. */
export function coachingOverdueCutoff(todayIso: string, overdueDays: number): string {
  const today = dayNumber(todayIso) ?? 0;
  return new Date((today - overdueDays) * 86_400_000).toISOString().slice(0, 10);
}
