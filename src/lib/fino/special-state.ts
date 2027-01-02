import type { SpecialEdition, SpecialScene } from "./special-types";

export const SPECIAL_TIMING = { gesture: [45, 120], action: [240, 480], dialogue: [1200, 2400], maxDialogue: 6 } as const;
export type SpecialMemory = { story: "new" | "playing" | "complete"; day: string; spoken: number; recent: string[]; muted: boolean };
export type SpecialAction = { kind: "gesture" | "action" | "dialogue"; scene: SpecialScene };

export function specialMemory(raw: unknown, day: string): SpecialMemory {
  const old = (raw && typeof raw === "object" ? raw : {}) as Partial<SpecialMemory>;
  return {
    story: old.story === "complete" || old.story === "playing" ? "complete" : "new",
    day,
    spoken: old.day === day && Number.isSafeInteger(old.spoken) ? Math.min(6, Math.max(0, old.spoken!)) : 0,
    recent: Array.isArray(old.recent) ? old.recent.filter((id) => typeof id === "string" && id.length <= 80).slice(-24) : [],
    muted: old.muted === true,
  };
}

export function specialPick<T extends { id: string }>(items: readonly T[], recent: readonly string[], random = Math.random): T | undefined {
  const fresh = items.filter((item) => !recent.includes(item.id));
  const pool = fresh.length ? fresh : items;
  return pool[Math.floor(random() * pool.length)];
}

export const friendlyFino = (value: string): boolean => /^(?:خلاص يا فينو|متزعلش|ماتزعلش|صالحني|خلاص بقى|خلاص بقي|اضحك|طب تعالى|طب تعالي|خلاص صالحنا بعض)[.!؟? ]*$/.test(value.trim());

/** The timer advances only during eligible seconds; a suspended tab never catches up. */
export function specialClock(random = Math.random) {
  const delay = ([a, b]: readonly [number, number]) => a + random() * (b - a);
  let gesture = delay(SPECIAL_TIMING.gesture), action = delay(SPECIAL_TIMING.action), dialogue = delay(SPECIAL_TIMING.dialogue);
  return (eligible: boolean, seconds = 1): "gesture" | "action" | "dialogue" | null => {
    if (!eligible) return null;
    const dt = Math.max(0, Math.min(1, seconds));
    gesture -= dt; action -= dt; dialogue -= dt;
    if (dialogue <= 0) { dialogue = delay(SPECIAL_TIMING.dialogue); return "dialogue"; }
    if (action <= 0) { action = delay(SPECIAL_TIMING.action); return "action"; }
    if (gesture <= 0) { gesture = delay(SPECIAL_TIMING.gesture); return "gesture"; }
    return null;
  };
}

export function specialDialogue(data: SpecialEdition, memory: SpecialMemory, hour: number, random = Math.random): SpecialScene | undefined {
  if (memory.spoken >= SPECIAL_TIMING.maxDialogue) return undefined;
  if (random() < 0.12) return specialPick(data.rare, memory.recent, random);
  const time = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const categories = [time, time, "workplace", "encouragement", "hide", "flying", "sleepy", "curious", "drama", "celebration"];
  const group = categories[Math.floor(random() * categories.length)];
  const animation: Record<string, string> = { morning: "stretch", afternoon: "think", evening: "wave", workplace: "notes", encouragement: "care", hide: "hide", flying: "flight", sleepy: "nap", curious: "inspect", drama: "turn-away", celebration: "celebrate" };
  return specialPick((data.dialogues[group] ?? []).map((line, index) => ({ id: `${group}:${index}`, line, animation: animation[group] })), memory.recent, random);
}

/**
 * Conservative refusal of surfaces where distracting mascot events have no place: pay, discipline and medical pages, and
 * every page about one person's file, offer, CV or leaving.
 */
export const specialSensitivePath = (pathname: string): boolean => /(?:payroll|payslip|salary|salaries|deduction|finance|financial|expense|outstation|insurance|disciplin|probation|contract|hiring|recruit|employee-360|employee-record|employee-directory|employee-profile|employees|record-gaps|offers|resignation|candidate|cv-|new-hire|personnel|approval|attendance|medical|termination|offboarding|onboarding|documents|bank|compensation|performance-review|adverse-drug|vacation|leave-request)/i.test(pathname);
