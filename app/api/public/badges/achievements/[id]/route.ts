import { NextResponse } from "next/server";

import { systemDeployment } from "@/config/system-settings";
import { BADGE_ACHIEVEMENTS, badgeUrls, type BadgeAchievementId } from "@/lib/badges/open-badges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/public/badges/achievements/[id] — what an achievement is and what earns it. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  if (!Object.hasOwn(BADGE_ACHIEVEMENTS, id)) return NextResponse.json({ message: "No such achievement." }, { status: 404 });
  const achievement = BADGE_ACHIEVEMENTS[id as BadgeAchievementId];
  const urls = badgeUrls(systemDeployment.productionUrl);
  return NextResponse.json(
    {
      achievementType: achievement.achievementType,
      creator: { id: urls.issuer, name: "Sato Pharma", type: ["Profile"] },
      criteria: { narrative: achievement.criteria },
      description: achievement.description,
      id: urls.achievement(id as BadgeAchievementId),
      name: achievement.name,
      type: ["Achievement"],
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
