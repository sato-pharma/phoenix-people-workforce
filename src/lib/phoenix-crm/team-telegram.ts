/**
 * Phoenix CRM — which of a manager's own reps have not connected Telegram, with no I/O.
 *
 * Owner, 24 Dec 2026 ("Show managers"). Read that day: 38 of the 86 reps had no Telegram, so a notice
 * sent to them reached only the bell, and nobody above them could see who. Each manager now reads the
 * names at the top of Phoenix CRM's first page and asks them himself:
 *
 *   - the reps are the ones whose requests he decides (`territoryReviewer`, the nearest occupied manager
 *     seat), so a national manager is not handed every district's names, and a district with no manager
 *     falls to the manager above it;
 *   - it is a count of people, from `seatPeople`: a seat two people hold is two people, and a person on
 *     two seats is one;
 *   - connected means a row that DELIVERS (`isLiveTelegramConnection`), so a rep who pressed Connect and
 *     never pressed START is still on the list;
 *   - everybody connected, nobody under him, or a status that could not be read: nothing is drawn. An
 *     unreadable status is never "not connected".
 *
 * No rep ever receives it, and it tells nobody anything: no notice, no email.
 */

import { isTerritoryReviewer, personKey, seatPeople, type OrgIndex, type OrgSeat } from "@/lib/phoenix-crm/scope";

export type TeamTelegram = {
  /** The people under him, connected or not. */
  reps: number;
  /** The ones Telegram does not reach, by name. */
  missing: Array<{ name: string; area: string | null }>;
};

export type TeamTelegramViewer = { isSuperAdmin: boolean; isTestPersona: boolean; isManager: boolean };

/** Who reads the list: a real manager. Never the Super Admin, a rep or a test account. */
export function teamTelegramOffered(viewer: TeamTelegramViewer): boolean {
  return viewer.isManager && !viewer.isSuperAdmin && !viewer.isTestPersona;
}

/** The people on the territories this manager decides, once each, never himself. */
export function teamTelegramPeople(
  org: OrgIndex,
  territories: readonly OrgSeat[],
  managerHrId: string | null | undefined,
): Array<{ hrId: string; area: string | null }> {
  const manager = personKey(managerHrId);
  const people = new Map<string, string | null>();
  if (!manager) return [];
  for (const territory of territories) {
    if (!isTerritoryReviewer(org, territory.seatId, manager)) continue;
    for (const { occupantHrId } of seatPeople(territory)) {
      const person = personKey(occupantHrId);
      if (person && person !== manager && !people.has(person)) people.set(person, territory.areaName);
    }
  }
  return [...people].map(([hrId, area]) => ({ hrId, area }));
}

/** The list itself: everybody under him, less the ones whose connection delivers, by name. */
export function teamTelegramOf(
  people: ReadonlyArray<{ hrId: string; area: string | null }>,
  connected: ReadonlySet<string | null>,
  nameFor: (hrId: string) => string,
): TeamTelegram | null {
  if (people.length === 0) return null;
  return {
    reps: people.length,
    missing: people
      .filter(({ hrId }) => !connected.has(hrId))
      .map(({ hrId, area }) => ({ name: nameFor(hrId), area }))
      .sort((left, right) => left.name.localeCompare(right.name)),
  };
}

/** Whether the page draws the list at all: somebody is missing. */
export function showsTeamTelegram(team: TeamTelegram | null | undefined): team is TeamTelegram {
  return Boolean(team && team.missing.length > 0);
}

/** "3 of your 6 reps do not get Phoenix CRM messages on Telegram" — and the plain words for one or all. */
export function teamTelegramTitle(team: TeamTelegram): string {
  const missing = team.missing.length;
  if (team.reps === 1) return "Your rep does not get Phoenix CRM messages on Telegram";
  if (missing === team.reps) return `None of your ${team.reps} reps get Phoenix CRM messages on Telegram`;
  return `${missing} of your ${team.reps} reps ${missing === 1 ? "does" : "do"} not get Phoenix CRM messages on Telegram`;
}
