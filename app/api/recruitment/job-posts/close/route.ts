import {
  assertSameOriginMutation,
  readJsonObject,
  recruitmentApiError,
  recruitmentProblem,
  requireRecruitmentAccess,
} from "@/app/api/recruitment/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { assertRealSessionForDecision } from "@/lib/auth/preview-session-guard";
import { canPublishJobPosts } from "@/lib/recruitment/access";
import { indexNowUrlsFor, pingIndexNow } from "@/lib/recruitment/job-posts/indexnow";
import { closeJobCardOnWebsite, WebsiteCareersError } from "@/lib/recruitment/job-posts/website";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CARD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Close one card on the careers page. A person's press, Super Admin only. Nothing closes a card by itself. */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await requireRecruitmentAccess(request, "recruitment", "update");
    if (!canPublishJobPosts(access)) {
      return recruitmentProblem("Closing a careers card is open to the Super Admin.", 403);
    }
    assertRealSessionForDecision(access, "close a careers card");

    const body = await readJsonObject(request);
    const cardId = typeof body.cardId === "string" ? body.cardId.trim() : "";
    if (!CARD_ID.test(cardId)) return recruitmentProblem("That card could not be identified.", 400);
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";

    await closeJobCardOnWebsite(cardId);

    await writeAuditLog({
      actorLoginId: access.loginId ?? null,
      entityId: cardId,
      entityType: "job_post_publish",
      newValues: { action: "close", title },
      summary: `Closed “${title}” on the careers page`,
    });

    // The careers lists changed: tell the search engines (IndexNow). The slug is not known here, so the
    // closed apply form drops out on the engines' own recrawl. Never throws, never fails the press.
    await pingIndexNow(indexNowUrlsFor(null));

    return Response.json({ success: true });
  } catch (error) {
    if (error instanceof WebsiteCareersError) return recruitmentProblem(error.message, error.status);
    return recruitmentApiError(error, "The card could not be closed.");
  }
}
