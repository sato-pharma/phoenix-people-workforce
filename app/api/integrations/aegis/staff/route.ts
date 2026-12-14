import { handleAegisStaffRequest } from "@/lib/employees/aegis-staff-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleAegisStaffRequest(request, { token: process.env.AEGIS_STAFF_FEED_TOKEN });
}
