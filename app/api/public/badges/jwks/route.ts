import { NextResponse } from "next/server";

import { badgeSigningKey } from "@/lib/badges/open-badges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/public/badges/jwks — Sato Pharma's PUBLIC badge key (never the private one), to verify a badge. */
export async function GET(): Promise<NextResponse> {
  const key = badgeSigningKey();
  return NextResponse.json(
    { keys: key ? [{ ...key.publicJwk, alg: "EdDSA", use: "sig" }] : [] },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
