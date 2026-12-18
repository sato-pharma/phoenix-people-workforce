import { NextResponse } from "next/server";

import { loadPublicBadge } from "@/lib/badges/issue";
import { DOWNLOAD_NO_STORE_HEADERS } from "@/lib/http/download-headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/public/badges/[id] — the signed badge itself, as a VC-JWT (`?format=jwt`, the file an employee
 * adds to a wallet or LinkedIn) or as its credential JSON. Public by design: a badge is meant to be shown.
 * A revoked badge answers 410.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  const badge = await loadPublicBadge(id);
  if (!badge) return NextResponse.json({ message: "No such badge." }, { status: 404, headers: { "X-Robots-Tag": "noindex" } });
  if (badge.revokedAt) return NextResponse.json({ message: "This badge was withdrawn." }, { status: 410, headers: { "X-Robots-Tag": "noindex" } });
  if (new URL(request.url).searchParams.get("format") === "jwt") {
    return new NextResponse(badge.jwt, {
      headers: { ...DOWNLOAD_NO_STORE_HEADERS, "Content-Disposition": `attachment; filename="sato-badge-${badge.id}.jwt"`, "Content-Type": "application/jwt", "X-Robots-Tag": "noindex" },
    });
  }
  const payload = JSON.parse(Buffer.from(badge.jwt.split(".")[1] ?? "", "base64url").toString("utf8")) as { vc?: unknown };
  return NextResponse.json(payload.vc ?? null, { headers: { "X-Robots-Tag": "noindex" } });
}
