import { NextResponse } from "next/server";

import {
  assertSameOriginMutation,
  readJsonObject,
  recruitmentApiError,
  recruitmentProblem,
  requireRecruitmentAccess,
} from "@/app/api/recruitment/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { canBuildJobPosts } from "@/lib/recruitment/access";
import { JobPostAdvertError, listJobPostAdvertResults, recordJobPostAdverts, requireAdvertPlace } from "@/lib/recruitment/job-posts/adverts";
import { JOB_POST_CAREERS, jobPostAdvertFields, jobPostAdvertOf, jobPostForArea } from "@/lib/recruitment/job-posts/templates";
import { JOB_POST_TITLE_MAX, coerceAreaNoun, coerceAreas, coerceTitleDraft, contentFromDraft, postAreaViolations } from "@/lib/recruitment/job-posts/titles";
import { NEW_CHANNEL_APPLY_WHATSAPP_NUMBER } from "@/lib/recruitment/outreach/job-post-channels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_YOURS = "Job Posts is open to the Super Admin and Talent Acquisition.";

/** Every post that carries a QR code, with the chats and CVs each one brought. */
export async function GET(request: Request) {
  try {
    const access = await requireRecruitmentAccess(request, "recruitment", "read");
    if (!canBuildJobPosts(access)) return recruitmentProblem(NOT_YOURS, 403);
    return NextResponse.json({ adverts: await listJobPostAdvertResults(), success: true });
  } catch (error) {
    return recruitmentApiError(error, "The posts with a QR code could not be read.");
  }
}

/**
 * The QR code or the link of one advert, taken without its picture: for a caption, or for a poster made
 * elsewhere. The advert is written down first, so the code always leads back to it.
 *
 * THE LINK IS THE SERVER'S. The WhatsApp number is supplied here and never read from the body, as in the
 * picture's own route.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await requireRecruitmentAccess(request, "recruitment", "create");
    if (!canBuildJobPosts(access)) return recruitmentProblem(NOT_YOURS, 403);

    const body = await readJsonObject(request);
    const draft = coerceTitleDraft({ title: body.title });
    if (!draft.title || draft.title.length > JOB_POST_TITLE_MAX) return recruitmentProblem("Give the job title a name first.", 400);
    const areas = coerceAreas(body.areas);
    const problems = postAreaViolations(areas);
    if (problems.length) return recruitmentProblem(problems.join(" "), 400);
    const line = typeof body.line === "string" && body.line.trim() ? body.line.trim().slice(0, 80) : null;
    const picked = typeof body.area === "string" ? body.area.trim().toLowerCase() : "";
    const area = picked ? areas.find((name) => name.toLowerCase() === picked) : undefined;
    if (picked && !area) return recruitmentProblem("That area is not one of this post's areas.", 400);

    const place = await requireAdvertPlace(typeof body.postedIn === "string" ? body.postedIn : null);
    const whole = contentFromDraft(draft, { areaNoun: coerceAreaNoun(body.areaNoun), areas, line, postedIn: place.code }, { careers: JOB_POST_CAREERS, whatsapp: NEW_CHANNEL_APPLY_WHATSAPP_NUMBER });
    const content = area ? jobPostForArea(whole, area) : whole;
    const advert = jobPostAdvertOf(content);
    const fields = jobPostAdvertFields(content);
    if (!advert || !fields) return recruitmentProblem("The WhatsApp link could not be made for this post.", 400);

    await recordJobPostAdverts([fields], { design: null, hrId: access.hrId ?? null });
    await writeAuditLog({
      actorLoginId: access.loginId ?? null,
      entityId: null,
      entityType: "job_post_advert",
      newValues: { area: area ?? null, areas, code: advert.code, line, postedIn: place.name, title: draft.title },
      summary: `Took the WhatsApp code of the “${draft.title}” job post for ${place.name}`,
    });
    return NextResponse.json({ code: advert.code, link: advert.link, success: true });
  } catch (error) {
    if (error instanceof JobPostAdvertError) return recruitmentProblem(error.message, 409);
    return recruitmentApiError(error, "The WhatsApp code could not be made.");
  }
}
