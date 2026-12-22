import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { runSatoslimCommentReplies } from "@/lib/satoslim-orders/comments/run";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Satoslim: one private reply to each Facebook or Instagram comment that asks the price or how to order (owner, 22 Dec
 * 2026). Off by default, production only; with the switch off or no META_COMMENTS_ACCESS_TOKEN it reads and sends
 * nothing. See src/lib/satoslim-orders/comments/run.ts. A Meta failure is shown on /admin/satoslim/comments, not a red.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-comment-replies");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-satoslim-comment-replies", () => runSatoslimCommentReplies());
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Satoslim comment replies failed", { labels: { event: "cron_failed", job: "satoslim-comment-replies" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Satoslim comment replies failed.") }, { status: 500 });
  }
}

export const POST = GET;
