import { NextResponse } from "next/server";

import { resolveAccessContext } from "@/lib/auth/server";
import { downloadCompanyPhoto } from "@/lib/employees/employee-photo";
import { isCompanyPhotoKey } from "@/lib/employees/profile-images";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A photo HR held before people could upload their own (src/lib/employees/profile-images.ts). Any signed-in person may
 * see it, as before; nobody else may. Until 31 December 2026 these were plain files under public/, open to the internet.
 */
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    // A missing or expired session answers a guest context, never an error, so it is refused by name.
    const access = await resolveAccessContext(request);
    if (access.source === "guest") return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
    const { key } = await params;
    const photo = isCompanyPhotoKey(key) ? await downloadCompanyPhoto(key) : null;
    if (!photo) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return new NextResponse(new Uint8Array(photo.bytes), {
      // These pictures no longer change: a new photo is an upload, with an address of its own.
      headers: { "Cache-Control": "private, max-age=604800", "Content-Type": photo.contentType },
    });
  } catch (error) {
    return NextResponse.json({ error: "staff_photo_failed", message: clientSafeErrorMessage(error, "The photo could not be read.") }, { status: 500 });
  }
}
