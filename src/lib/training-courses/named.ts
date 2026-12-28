/**
 * WHO IS ON THE COURSE BY NAME: somebody who joined before the rule's first day and whom the owner put on it himself
 * (28 Dec 2026: five people). Their enrolment row is the whole of it, so adding one needs no release. This answers the menu,
 * which every portal page draws, from memory for five minutes at a time. It never imports service.ts: whatever it imports is
 * compiled into every portal page.
 */
import { canonicalHrIdKey } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { PV_COURSE, takesCourse, type Course } from "./course";

const KEEP_MS = 5 * 60 * 1000;
type Memory = { at: number; keys: Promise<Set<string>> };
const held = globalThis as typeof globalThis & { __phoenixTrainingNamed?: Map<string, Memory> };
const memory = (held.__phoenixTrainingNamed ??= new Map());

async function readNamed(course: Course): Promise<Set<string>> {
  const { data, error } = await getSupabaseAdmin().from("training_enrolments").select("hr_id").eq("course_key", course.key);
  if (error) throw new Error(`Who is on the training could not be read: ${error.message}`);
  return new Set(((data ?? []) as { hr_id: string }[]).flatMap((row) => canonicalHrIdKey(row.hr_id) ?? []));
}

/** Never throws: a read that fails costs the menu row for a moment, never the page, and is asked again next time. */
export async function isNamedForCourse(hrId: string | null | undefined, now: number = Date.now(), course: Course = PV_COURSE): Promise<boolean> {
  const key = canonicalHrIdKey(hrId);
  if (!key) return false;
  let kept = memory.get(course.key);
  if (!kept || now - kept.at >= KEEP_MS) memory.set(course.key, (kept = { at: now, keys: readNamed(course) }));
  try {
    return (await kept.keys).has(key);
  } catch (error) {
    if (memory.get(course.key) === kept) memory.delete(course.key);
    logError("The training's menu row could not be decided", { error, labels: { event: "training_named_read_failed" } });
    return false;
  }
}

/** Whether My Training is in this person's menu: by the day they joined, or by name. */
export const showsMyTraining = (hireDate: string | null | undefined, named: boolean, course: Course = PV_COURSE): boolean => takesCourse(hireDate, course) || named;

export const forgetNamedForTests = (): void => memory.clear();
