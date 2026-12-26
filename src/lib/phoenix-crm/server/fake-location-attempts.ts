/**
 * Phoenix CRM — which try this is, and who is told about it.
 *
 * Owner, 26 Dec 2026: the first try with a fake location goes to HR alone; the second to HR and the direct manager; the
 * third to HR, the direct manager and the National Sales Manager. It replaces his 25 Dec rule that he alone is told.
 *
 * 🔴 THE COUNT IS THE PERSON'S AND IT NEVER STARTS AGAIN: every refused try since the day the message began to warn,
 * whatever the customer, the day or the app. A refusal from before that day has no number and is never counted, because
 * the person was never warned (`fake_attempt` is null on it).
 *
 * 🔴 A STEP UP FOLLOWS A WARNING HE COULD READ. A try pressed before the last number was given to him keeps that number:
 * the visits a phone kept without signal all arrive in one minute, and two tabs can send together. So two rows may carry
 * one number, and no unique index belongs on it.
 */

import { logError } from "@/lib/observability/log";
import { pointKey } from "@/lib/phoenix-crm/fake-location-rules";
import { seatIsInLiveTeam } from "@/lib/phoenix-crm/live-team-rules";
import { managerChain, personKey, type OrgIndex, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { numberOrNull } from "@/lib/phoenix-crm/server/db";
import { loadLiveTeamSeatIds } from "@/lib/phoenix-crm/server/live-teams";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** From this try the National Sales Manager is told too, and the refusal speaks of the Suspicious report. */
export const NATIONAL_MANAGER_ATTEMPT = 3;
const DIRECT_MANAGER_ATTEMPT = 2;

export type FakeLocationAudience = {
  /** The nearest manager above the person who sent it. Null when the whole chain is vacant. */
  direct: string | null;
  /** The National Sales Manager, when that is somebody other than the direct manager. */
  national: string | null;
};

/** The people above the sender on this territory's own line, nearest first; a manager who sent it starts above himself. */
export function audienceAbove(org: OrgIndex, seatId: string, senderHrId: string): FakeLocationAudience {
  const chain = managerChain(org, seatId).filter((member) => !member.hrId.startsWith("TEST-"));
  const own = chain.findIndex((member) => member.hrId === personKey(senderHrId));
  const above = own >= 0 ? chain.slice(own + 1) : chain;
  const direct = above[0]?.hrId ?? null;
  const national = above.find((member) => member.seat.tier === "NSM")?.hrId ?? null;
  return { direct, national: national === direct ? null : national };
}

/** The same, asking the live-team gate every Phoenix CRM notice asks. An unread gate fails open, as it does there. */
export async function loadFakeLocationAudience(org: OrgIndex, seat: OrgSeat, senderHrId: string): Promise<FakeLocationAudience> {
  const live = await loadLiveTeamSeatIds().catch(() => null);
  if (live && !seatIsInLiveTeam(seat, live)) return { direct: null, national: null };
  return audienceAbove(org, seat.seatId, senderHrId);
}

/** The managers told about this try. HR is told about every one, so HR is not in the answer. */
export function managersToldAt(attempt: number | null, audience: FakeLocationAudience): string[] {
  if (attempt === null || attempt < DIRECT_MANAGER_ATTEMPT) return [];
  const told = attempt < NATIONAL_MANAGER_ATTEMPT ? [audience.direct] : [audience.direct, audience.national];
  return told.filter((hrId): hrId is string => hrId !== null);
}

export type FakeLocationAttempt = {
  /** 1 for the first. Null when the count could not be read: HR is told and no manager is. */
  number: number | null;
  /** The same press sent again because the phone lost the reply: answered as before, filed and told once. */
  repeat: boolean;
  /** The row a repeated press was filed as. */
  refusalId: string | null;
};

/** Which try this press is. `pressedAt` is on the server's clock: now, less the time the phone kept it. Never throws. */
export async function readFakeLocationAttempt(
  senderHrId: string,
  press: { lat: number; lon: number; deviceCapturedAt: string | null },
  pressedAt: Date = new Date(),
): Promise<FakeLocationAttempt> {
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("phoenix_crm_refused_readings")
      .select("id, fake_attempt, device_captured_at, lat, lon, refused_at")
      .eq("rep_hr_id", senderHrId.toUpperCase())
      .eq("reason", "fake_location")
      .eq("is_test", false)
      .not("fake_attempt", "is", null)
      .order("fake_attempt", { ascending: false })
      // The first row of a number is the moment he was given it.
      .order("refused_at", { ascending: true })
      .limit(50);
    if (error) throw new Error(error.message);
    const tries = (data ?? []) as Row[];
    const at = press.deviceCapturedAt ? Date.parse(press.deviceCapturedAt) : Number.NaN;
    // The phone stamps the moment of the tap, so the same stamp at the same point is the same press.
    const same = Number.isFinite(at)
      ? tries.find((row) => {
          const lat = numberOrNull(row.lat);
          const lon = numberOrNull(row.lon);
          return lat !== null && lon !== null && Date.parse(String(row.device_captured_at)) === at && pointKey({ lat, lon }) === pointKey(press);
        })
      : undefined;
    if (same) return { number: Number(same.fake_attempt), repeat: true, refusalId: String(same.id) };
    const last = Number(tries[0]?.fake_attempt ?? 0);
    const pressedBeforeIt = last > 0 && Date.parse(String(tries[0]?.refused_at)) > pressedAt.getTime();
    return { number: pressedBeforeIt ? last : last + 1, repeat: false, refusalId: null };
  } catch (error) {
    logError("Phoenix CRM fake-location attempts not counted; HR alone is told", { error, labels: { event: "phoenix_crm_fake_location_attempt_unread" } });
    return { number: null, repeat: false, refusalId: null };
  }
}
