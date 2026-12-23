/** Phoenix CRM — the read behind "your reps without Telegram" (the rules: ../team-telegram.ts). */

import { telegramReachedHrIds } from "@/lib/notifications/settings";
import { logError } from "@/lib/observability/log";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { teamTelegramOf, teamTelegramOffered, teamTelegramPeople, type TeamTelegram } from "@/lib/phoenix-crm/team-telegram";

/** Null when it is not for this viewer, he has no reps, or it could not be read — it never fails the page. */
export async function loadTeamTelegramOrNull(viewer: PhoenixCrmViewer): Promise<TeamTelegram | null> {
  if (!teamTelegramOffered({ isSuperAdmin: viewer.isSuperAdmin, isTestPersona: viewer.isTestPersona, isManager: viewer.managerSeats.length > 0 })) {
    return null;
  }
  const people = teamTelegramPeople(viewer.org, viewer.scopeTerritories, viewer.hrId);
  if (people.length === 0) return null;
  try {
    const hrIds = people.map(({ hrId }) => hrId);
    const [names, reached] = await Promise.all([loadPeopleNames(hrIds), telegramReachedHrIds(hrIds)]);
    return teamTelegramOf(people, reached, (hrId) => nameOf(names, hrId));
  } catch (error) {
    logError("Phoenix CRM could not read the team's Telegram status", { error, labels: { event: "phoenix_crm_team_telegram_failed" } });
    return null;
  }
}
