import { logError } from "@/lib/observability/log";
import { callPhoenixCrm, throwIfError } from "@/lib/phoenix-crm/server/db";
import { timetableOnHisSign, type SignTimetable } from "@/lib/phoenix-crm/sign-timetable";
import { fixedDaysOf, sameTimings, signMayWriteDays, timingsFromSign, type SignTimingsMark } from "@/lib/phoenix-crm/sign-timings-rules";
import type { PhoenixCrmSignboardCheck } from "@/lib/phoenix-crm/signboard-rules";
import { sortTimings } from "@/lib/phoenix-crm/timings";
import type { PhoenixCrmTiming } from "@/lib/phoenix-crm/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// The clinic's own sign sets the clinic's days (owner, 25 Dec 2026). What the sign says is read by
// sign-timetable.ts from words already stored; what stays the rep's is sign-timings-rules.ts; the lock is
// the database's (`phoenix_crm_places_sign_days`). This file only carries one to the other.
//
// 🔴 NOBODY IS TOLD. Not the rep, not his manager: the clinic's page shows the days and that they come
// from the sign, and that is all (golden rule #1).
// ─────────────────────────────────────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;

/** The actor on the list's record, shown as "The system" (`SIGNBOARD_SYSTEM_ACTOR`, signboard-holds.ts). */
const SYSTEM_ACTOR = "SYSTEM";
const COLUMNS = "id, customer_id, status, shared_place_id, point_source, photo_path, timings, sign_timings";

export type SignDaysOutcome =
  /** Written: the days changed, or were his already and are fixed now. */
  | "set"
  /** The sign was read before and says the same. */
  | "same"
  /** No timetable on the sign that is certain, not a doctor's own clinic, or a person settled this photo. */
  | "none"
  /** The place was changed or retired while this ran. */
  | "skipped";

function storedTimings(raw: unknown): PhoenixCrmTiming[] {
  return Array.isArray(raw) ? sortTimings((raw as PhoenixCrmTiming[]).map((timing) => ({ ...timing, season: timing.season === "ramadan" ? "ramadan" : "normal" }))) : [];
}

async function writeDays(place: Row, sign: SignTimetable, how: "text" | "photo", photoPath: string | null, actorHrId: string): Promise<SignDaysOutcome> {
  const own = storedTimings(place.timings);
  const next = timingsFromSign(own, sign);
  if (!next) return "none";
  const mark: SignTimingsMark = { days: next.days, hours: next.hours, how, photo_path: photoPath };
  const before = fixedDaysOf(place.sign_timings);
  if (before && before.hours === next.hours && before.days.join() === next.days.join() && sameTimings(own, next.timings) && (place.sign_timings as Row).how === how) return "same";
  const answer = await callPhoenixCrm<Row>("phoenix_crm_set_sign_timings", {
    p: { place_id: place.id, actor_hr_id: actorHrId, timings: next.timings, expected_timings: place.timings, sign_timings: mark },
  });
  return answer.set === true ? "set" : "skipped";
}

/** The same clinic on the other lines' lists, copied from this one (line-twins.ts): one door, one sign, one week. */
async function copiesOf(placeId: string): Promise<Row[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_places")
    .select(COLUMNS)
    .eq("status", "active")
    .eq("point_source", "line_twin")
    .eq("trusted_basis->>source_place_id", placeId);
  throwIfError(error);
  return (data ?? []) as Row[];
}

async function placeRow(placeId: string): Promise<Row | null> {
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_places").select(COLUMNS).eq("id", placeId).maybeSingle();
  throwIfError(error);
  return (data as Row | null) ?? null;
}

/**
 * Puts a timetable on a clinic and on its copies, and fixes it. `how: "photo"` is a person who looked at
 * the photo; its word stands against any later reading of the same photo. A doctor's own clinic only: a
 * customer seated in a building follows the building's timetable.
 */
export async function setDaysFromSign(input: { placeId: string; sign: SignTimetable; how: "text" | "photo"; actorHrId?: string }): Promise<SignDaysOutcome> {
  const place = await placeRow(input.placeId);
  if (!place || place.status !== "active" || place.shared_place_id) return "none";
  const photoPath = typeof place.photo_path === "string" ? place.photo_path : null;
  if (input.how === "text" && !signMayWriteDays(place.sign_timings, photoPath)) return "none";
  const actor = input.actorHrId ?? SYSTEM_ACTOR;
  const outcome = await writeDays(place, input.sign, input.how, photoPath, actor);
  for (const copy of await copiesOf(input.placeId)) await writeDays(copy, input.sign, input.how, photoPath, actor);
  return outcome;
}

/** The Super Admin gives the days back to the rep: the days stay as they are and he may change them again. */
export async function releaseSignDays(input: { placeId: string; actorHrId: string }): Promise<SignDaysOutcome> {
  const place = await placeRow(input.placeId);
  if (!place || place.status !== "active" || !fixedDaysOf(place.sign_timings)) return "none";
  const mark: SignTimingsMark = { released: true, photo_path: typeof place.photo_path === "string" ? place.photo_path : null };
  for (const row of [place, ...(await copiesOf(input.placeId))]) {
    await callPhoenixCrm<Row>("phoenix_crm_set_sign_timings", {
      p: { place_id: row.id, actor_hr_id: input.actorHrId, timings: row.timings, expected_timings: row.timings, sign_timings: mark },
    });
  }
  return "set";
}

/**
 * After a clinic's sign was stored as naming its doctor: the days on it, if it gives any, become the
 * clinic's. Never throws: it runs after the rep's save, and a miss leaves the days exactly as he typed them.
 */
export async function fixDaysFromSign(placeId: string, check: PhoenixCrmSignboardCheck): Promise<SignDaysOutcome> {
  if (check.verdict !== "match") return "none";
  try {
    const place = await placeRow(placeId);
    if (!place) return "none";
    const { data, error } = await getSupabaseAdmin().from("phoenix_crm_customers").select("name, list_type").eq("id", String(place.customer_id)).maybeSingle();
    throwIfError(error);
    const customer = data as { name: string; list_type: string } | null;
    if (!customer || customer.list_type !== "PM") return "none";
    const sign = timetableOnHisSign({ check, customerName: customer.name });
    return sign ? await setDaysFromSign({ placeId, sign, how: "text" }) : "none";
  } catch (error) {
    logError("Phoenix CRM days from a clinic's sign were not set", { error, labels: { event: "phoenix_crm_sign_days_failed", placeId } });
    return "skipped";
  }
}
