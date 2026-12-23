/** Phoenix CRM — the read behind "your reps without Telegram" (the rules: ../team-telegram.ts). */

import { hrIdLookupKeys } from "@/lib/hr-id";
import { isLiveTelegramConnection } from "@/lib/notifications/settings";
import { logError } from "@/lib/observability/log";
import { personKey } from "@/lib/phoenix-crm/scope";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { chunk, throwIfError } from "@/lib/phoenix-crm/server/db";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { teamTelegramOf, teamTelegramOffered, teamTelegramPeople, type TeamTelegram } from "@/lib/phoenix-crm/team-telegram";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** Null when it is not for this viewer, he has no reps, or it could not be read — it never fails the page. */
export async function loadTeamTelegramOrNull(viewer: PhoenixCrmViewer): Promise<TeamTelegram | null> {
  if (!teamTelegramOffered({ isSuperAdmin: viewer.isSuperAdmin, isTestPersona: viewer.isTestPersona, isManager: viewer.managerSeats.length > 0 })) {
    return null;
  }
  const people = teamTelegramPeople(viewer.org, viewer.scopeTerritories, viewer.hrId);
  if (people.length === 0) return null;
  try {
    const keys = [...new Set(people.flatMap(({ hrId }) => hrIdLookupKeys(hrId)))];
    const [names, ...batches] = await Promise.all([
      loadPeopleNames(people.map(({ hrId }) => hrId)),
      ...chunk(keys, 200).map(async (part) => {
        const { data, error } = await getSupabaseAdmin().from("telegram_connections").select("hr_id, status, telegram_chat_id").in("hr_id", part);
        throwIfError(error);
        return data ?? [];
      }),
    ]);
    const connected = new Set(batches.flat().filter(isLiveTelegramConnection).map((row) => personKey(row.hr_id)));
    return teamTelegramOf(people, connected, (hrId) => nameOf(names, hrId));
  } catch (error) {
    logError("Phoenix CRM could not read the team's Telegram status", { error, labels: { event: "phoenix_crm_team_telegram_failed" } });
    return null;
  }
}
