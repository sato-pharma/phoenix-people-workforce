import { handleScimRequest } from "@/lib/employees/scim";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The staff list in SCIM 2.0, for a sign-in system that already speaks it. READ ONLY: GET is the only method, and
// nothing a caller sends changes Phoenix. On its OWN token, SCIM_READ_TOKEN; unset, missing or wrong all answer 401.
// The rules, the fields and who is in live in src/lib/employees/scim.ts and aegis-staff-feed.ts.
export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return handleScimRequest(request, (await params).path, { token: process.env.SCIM_READ_TOKEN });
}
