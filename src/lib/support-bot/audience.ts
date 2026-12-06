// Phoenix Support — who is shown the "Get help" button, read against the organogram.
//
// Server only. The rule itself is `supportHelpButtonShows` in rules.ts; this file reads the three facts it
// needs (the bot's key, the saved dial, the teams the person sits in) and gives the owner's screen its
// picker. The dial starts OFF and every failure here reads as OFF: a button that is missing costs a person
// one extra step (they can still write to the bot), a button that appears for the whole field force before
// the owner chose to show it cannot be taken back.

import { writeAuditLog } from "@/lib/admin/audit";
import type { AccessContext } from "@/lib/auth/permissions";
import { teamTitle } from "@/lib/crm/phoenix-team-starts";
import { validationError } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { heldManagerSeats, ownTerritories, seatOccupants, type OrgIndex } from "@/lib/phoenix-crm/scope";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { supportLoggable } from "@/lib/support-bot/loggable";
import {
  parseSupportHelpAudience,
  supportHelpButtonShows,
  supportLinkCaller,
  type SupportHelpAudience,
  type SupportHelpAudienceMode,
} from "@/lib/support-bot/rules";
import { loadSupportHelpAudience, saveSupportHelpAudience } from "@/lib/support-bot/store";
import { supportBotToken } from "@/lib/support-bot/telegram-api";

/**
 * The district-manager seats a person belongs to: the seat above each territory they hold, and a manager
 * seat they hold themself — so a team's own district manager is shown what the team's reps are shown.
 */
export function supportTeamSeatIdsOf(org: OrgIndex, hrId: string | null | undefined): string[] {
  const ids = new Set<string>();
  for (const territory of ownTerritories(org, hrId)) if (territory.parentSeatId) ids.add(territory.parentSeatId);
  for (const seat of heldManagerSeats(org, hrId)) ids.add(seat.seatId);
  return [...ids];
}

/** How long the rep's page may wait for this answer before it draws without the button. */
const BUTTON_ANSWER_MS = 1500;

async function answerFor(access: AccessContext): Promise<boolean> {
  // The two cheap facts first: with no key, or for a session that could not use a link, nothing is read.
  const botReady = Boolean(supportBotToken());
  const callerOk = supportLinkCaller(access).ok;
  if (!botReady || !callerOk) return false;
  const audience = await loadSupportHelpAudience();
  if (audience.mode !== "team") return supportHelpButtonShows({ audience, botReady, callerOk, teamSeatIds: [] });
  const org = await loadPhoenixCrmOrg();
  return supportHelpButtonShows({ audience, botReady, callerOk, teamSeatIds: supportTeamSeatIdsOf(org, access.hrId) });
}

/**
 * Whether this signed-in person is shown "Get help". NEVER THROWS and never holds a page: a read that fails
 * or is still running after a second and a half answers false.
 */
export async function supportHelpButtonFor(access: AccessContext): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      answerFor(access),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), BUTTON_ANSWER_MS);
      }),
    ]);
  } catch (error) {
    logError("The Phoenix Support Get help button could not be decided; it is not shown.", { error: supportLoggable(error), labels: { event: "support_bot_help_button_failed" } });
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ── The owner's picker ──

export type SupportAudienceTeam = { label: string; reps: number; seatId: string };

export type SupportAudienceView = {
  mode: SupportHelpAudienceMode;
  /** One plain sentence on who sees the button now. */
  says: string;
  /** The chosen team's seat, in `team` mode. */
  teamSeatId: string | null;
  /** Every team that has territories under it, by name. */
  teams: SupportAudienceTeam[];
};

/** Every district manager's team with territories under it, named as the CRM hub names them. */
async function loadTeams(): Promise<SupportAudienceTeam[]> {
  const org = await loadPhoenixCrmOrg();
  const reps = new Map<string, number>();
  for (const territory of org.territories) {
    if (!territory.parentSeatId) continue;
    // People, not seats: a handover seat holds two.
    reps.set(territory.parentSeatId, (reps.get(territory.parentSeatId) ?? 0) + seatOccupants(territory).length);
  }
  // The per-line "Others" bucket holds no reps and is not a team.
  const seatIds = [...reps.keys()].filter((seatId) => org.seats.get(seatId)?.isOtherPseudoDm !== true);
  const names = await loadPeopleNames(seatIds.map((seatId) => org.seats.get(seatId)?.occupantHrId ?? null));
  return seatIds
    .map((seatId) => ({ label: teamTitle(org.seats.get(seatId) ?? null, (hrId) => nameOf(names, hrId, "") || null), reps: reps.get(seatId) ?? 0, seatId }))
    .sort((left, right) => left.label.localeCompare(right.label, "en"));
}

function audienceSays(audience: SupportHelpAudience, teams: readonly SupportAudienceTeam[]): string {
  if (audience.mode === "everyone") return "Every rep sees the Get help button on the validation screen.";
  if (audience.mode === "off") return "Nobody sees the Get help button yet. People can still write to the bot in Telegram.";
  const team = teams.find((candidate) => candidate.seatId === audience.teamSeatId);
  // A team that left the organogram shows the button to nobody; say so rather than name a team that is gone.
  return team ? `Only this team sees the Get help button: ${team.label}.` : "The chosen team is no longer in the organogram, so nobody sees the Get help button. Choose again.";
}

export async function loadSupportAudienceView(): Promise<SupportAudienceView> {
  const [audience, teams] = await Promise.all([loadSupportHelpAudience(), loadTeams()]);
  return { mode: audience.mode, says: audienceSays(audience, teams), teamSeatId: audience.mode === "team" ? audience.teamSeatId : null, teams };
}

/** The owner turns the dial. A team must be one on the list he was shown. */
export async function saveSupportAudienceByOwner(input: { actor: { hrId: string | null; loginId: string | null }; mode: unknown; teamSeatId: unknown }): Promise<SupportAudienceView> {
  if (input.mode !== "off" && input.mode !== "team" && input.mode !== "everyone") throw validationError("Choose who sees the Get help button.");
  const audience = parseSupportHelpAudience({ mode: input.mode, teamSeatId: input.teamSeatId });
  const teams = await loadTeams();
  const team = audience.mode === "team" ? teams.find((candidate) => candidate.seatId === audience.teamSeatId) : null;
  if (input.mode === "team" && !team) throw validationError("Choose a team from the list.");
  const before = await loadSupportHelpAudience();
  await saveSupportHelpAudience({ actorHrId: input.actor.hrId, audience });
  await writeAuditLog({
    actorLoginId: input.actor.loginId ?? input.actor.hrId,
    entityId: "help_audience",
    entityType: "support_bot_settings",
    newValues: { mode: audience.mode, team: team?.label ?? null },
    oldValues: { mode: before.mode },
    summary:
      audience.mode === "everyone"
        ? "Showed the Phoenix Support Get help button to every rep."
        : audience.mode === "team"
          ? `Showed the Phoenix Support Get help button to one team: ${team?.label ?? ""}.`
          : "Hid the Phoenix Support Get help button from everyone.",
  });
  return loadSupportAudienceView();
}
