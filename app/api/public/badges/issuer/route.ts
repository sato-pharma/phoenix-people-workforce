import { NextResponse } from "next/server";

import { systemDeployment } from "@/config/system-settings";
import { badgeSigningKey, badgeUrls, issuerProfile } from "@/lib/badges/open-badges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/public/badges/issuer — the Open Badges issuer profile every badge's `issuer.id` points to. */
export async function GET(): Promise<NextResponse> {
  const key = badgeSigningKey();
  const profile = issuerProfile(systemDeployment.productionUrl);
  return NextResponse.json(
    key ? { ...profile, publicKey: { ...key.publicJwk, url: badgeUrls(systemDeployment.productionUrl).jwks } } : profile,
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
