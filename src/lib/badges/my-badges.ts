// A person's own badges, for their own profile page (owner, 26 Dec 2026, "BUILD 128"). Until then a badge had
// a public page and nobody was ever shown the way to it: 92 people here held one and did not know.

import { systemDeployment } from "@/config/system-settings";
import { todayInCairo } from "@/lib/date-only";
import { hrIdForStorage } from "@/lib/hr-id";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { splitBadgeTitle } from "./badge-day";
import { BADGE_ACHIEVEMENTS, badgeSignature, badgeUrls, isBadgeAchievementId, ISSUER_NAME, type BadgeAchievementId } from "./open-badges";

export type MyBadge = {
  /** What the badge says it is, e.g. "Pharmacovigilance training completed". */
  name: string;
  /** Opens LinkedIn's own "add a certification" form, already filled in. Nothing is sent from Phoenix. */
  linkedInHref: string;
  /** The badge's public check page. */
  pageHref: string;
  /** The day of the training or the coaching, "23 Sep 2026"; null when the badge names none. */
  day: string | null;
  /** The badge's signature, which its small seal is drawn from. Public: the badge's own page serves it to anyone. */
  seal: string;
  /** The training's or the coaching's own name, without its day. */
  title: string;
};

type BadgeRow = { achievement: string; id: string; issued_at: string; jwt: string; title: string };

/** What the line on LinkedIn is called. A training goes by its own name; a project says that it was completed. */
function linkedInName({ achievement, title }: { achievement: BadgeAchievementId; title: string }): string {
  const { name } = splitBadgeTitle(title);
  if (achievement === "training-passed") return name;
  return achievement === "project-completed" ? `${BADGE_ACHIEVEMENTS[achievement].name}: ${name}` : BADGE_ACHIEVEMENTS[achievement].name;
}

/**
 * LinkedIn's "Add to profile" address. It carries only what the badge's public page already shows, never an
 * HR ID or an email address, and the person presses Save over there themselves.
 */
export function linkedInAddHref(badge: { achievement: BadgeAchievementId; id: string; issuedAt: string; title: string }, baseUrl: string = systemDeployment.productionUrl): string {
  const [year, month] = todayInCairo(new Date(badge.issuedAt)).split("-").map(Number);
  const query = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: linkedInName(badge),
    organizationName: ISSUER_NAME,
    issueYear: String(year),
    issueMonth: String(month),
    certUrl: badgeUrls(baseUrl).credential(badge.id),
    certId: badge.id,
  });
  return `https://www.linkedin.com/profile/add?${query}`;
}

/** The badges of this one person, newest first. A withdrawn badge is not shown. */
export async function loadMyBadges(hrId: string | null | undefined): Promise<MyBadge[]> {
  const id = hrIdForStorage(hrId);
  if (!id) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("employee_open_badges")
    .select("id, achievement, title, issued_at, jwt")
    .eq("hr_id", id)
    .is("revoked_at", null)
    .order("issued_at", { ascending: false })
    .order("title");
  if (error) throw error;
  return ((data ?? []) as BadgeRow[]).flatMap((row) => {
    const { achievement } = row;
    if (!isBadgeAchievementId(achievement)) return [];
    const { day, name: title } = splitBadgeTitle(row.title);
    return [
      {
        day,
        linkedInHref: linkedInAddHref({ achievement, id: row.id, issuedAt: row.issued_at, title: row.title }),
        name: BADGE_ACHIEVEMENTS[achievement].name,
        pageHref: `/badges/${row.id}`,
        seal: badgeSignature(row.jwt),
        title,
      },
    ];
  });
}
