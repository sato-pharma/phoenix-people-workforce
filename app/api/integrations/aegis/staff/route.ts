import { handleAegisStaffFeedRequest } from "@/lib/employees/aegis-staff-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// AEGIS (Sato Pharma's separate quality system) pulls the staff list here each night to learn
// joiners, movers and leavers. One-way: Phoenix publishes, AEGIS only reads, nothing comes back.
// On its OWN token, AEGIS_STAFF_FEED_TOKEN; unset, missing or wrong all answer a bare 401. The rules,
// the nine fields and who is in live in src/lib/employees/aegis-staff-feed.ts. GET only.
export async function GET(request: Request) {
  return handleAegisStaffFeedRequest(request, { token: process.env.AEGIS_STAFF_FEED_TOKEN });
}
