import { handleAegisTrainingFeedRequest } from "@/lib/training-courses/aegis-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// AEGIS (Sato Pharma's separate quality system) pulls who passed a training course each night, on the staff feed's own token.
// One-way: Phoenix publishes, AEGIS only reads. What it answers is in src/lib/training-courses/aegis-feed.ts. GET only.
export async function GET(request: Request) {
  return handleAegisTrainingFeedRequest(request, { token: process.env.AEGIS_STAFF_FEED_TOKEN });
}
