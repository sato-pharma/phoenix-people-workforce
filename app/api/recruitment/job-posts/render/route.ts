import {
  assertSameOriginMutation,
  readJsonObject,
  recruitmentApiError,
  recruitmentProblem,
  requireRecruitmentAccess,
} from "@/app/api/recruitment/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { ChromiumUnavailableError } from "@/lib/pdf/chromium";
import { canBuildJobPosts } from "@/lib/recruitment/access";
import { JobPostAdvertError, recordJobPostAdverts, requireAdvertPlace } from "@/lib/recruitment/job-posts/adverts";
import { jobPostPlaces } from "@/lib/recruitment/job-posts/places";
import { JobPostTooLongError, renderJobPostBundle, renderJobPostPdf, renderJobPostPng } from "@/lib/recruitment/job-posts/render";
import { JOB_POST_CAREERS, JOB_POST_TEMPLATES, jobPostAdvertFields, jobPostBundleContents, jobPostFileStem, jobPostForArea, type JobPostContent } from "@/lib/recruitment/job-posts/templates";
import { coerceAreaNoun, coerceAreas, coerceTextEdits, coerceTitleDraft, contentFromDraft, postRequestViolations } from "@/lib/recruitment/job-posts/titles";
import { NEW_CHANNEL_APPLY_WHATSAPP_NUMBER } from "@/lib/recruitment/outreach/job-post-channels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Draw a job post — a PNG, a PDF, or the whole set as a ZIP.
 *
 * THE POST ARRIVES WHOLE, NOT AS A TITLE ID: what downloads is exactly what the person sees in the
 * preview, unsaved edits included. Every field is re-checked here with the same rules the screen uses.
 *
 * THE APPLY DETAILS ARE THE SERVER'S. The WhatsApp number and the careers address are supplied here
 * and never read from the body, so a request cannot print somebody else's number on a company advert.
 *
 * `area` narrows a PNG or PDF to one area — the per-area picture, which names that area and no other.
 * `zip` returns the full set: the all-areas picture, one per area, and one PDF of every page.
 *
 * `postedIn` is the place the post is going to: the picture then carries a QR code of its own, and each
 * advert that leaves is written down BEFORE the file is handed over. A write that fails refuses the
 * download, because a printed code nobody recorded brings people Phoenix cannot place.
 *
 * A POST THE LAYOUT PASS COULD NOT FIT IS REFUSED (422), never drawn clipped — see JobPostTooLongError.
 * EVERY DOWNLOAD LEAVES AN AUDIT ROW (entity type `job_post_download`), written once the file exists:
 * who, which title, which design, which format, which area. Best-effort — a log that fails must not
 * take a finished picture away — and the only record of whether a post for an area has gone out.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await requireRecruitmentAccess(request, "recruitment", "export");
    if (!canBuildJobPosts(access)) {
      return recruitmentProblem("Job Posts is open to the Super Admin and Talent Acquisition.", 403);
    }

    const body = await readJsonObject(request);
    const format = body.format === "pdf" ? "pdf" : body.format === "zip" ? "zip" : "png";
    const draft = coerceTitleDraft(body.title && typeof body.title === "object" ? (body.title as Record<string, unknown>) : {});
    const areas = coerceAreas(body.areas);
    const areaNoun = coerceAreaNoun(body.areaNoun);
    const edits = coerceTextEdits(body.edits);
    const line = typeof body.line === "string" && body.line.trim() ? body.line.trim() : null;
    const problems = postRequestViolations({ areas, draft, line, template: body.template });
    if (problems.length) return recruitmentProblem(problems.join(" "), 400);
    const template = body.template as Parameters<typeof renderJobPostPng>[1];

    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: `export:job-post:${format}` });

    const place = typeof body.postedIn === "string" && body.postedIn.trim() ? await requireAdvertPlace(body.postedIn) : null;
    const content = contentFromDraft(draft, { areaNoun, areas, edits, line, places: jobPostPlaces(areas, areaNoun), postedIn: place?.code }, { careers: JOB_POST_CAREERS, whatsapp: NEW_CHANNEL_APPLY_WHATSAPP_NUMBER });

    const recordAdverts = (drawn: JobPostContent[]) =>
      recordJobPostAdverts(drawn.flatMap((one) => jobPostAdvertFields(one) ?? []), { design: template, hrId: access.hrId ?? null });

    const record = (area: string | null) =>
      writeAuditLog({
        actorLoginId: access.loginId ?? null,
        entityId: null,
        entityType: "job_post_download",
        newValues: { areaNoun, areas, area, department: content.department, design: template, edits: Object.keys(edits).length, format, line, postedIn: place?.name ?? null, title: content.title },
        summary: `Downloaded the “${content.title}” job post (${JOB_POST_TEMPLATES.find((t) => t.key === template)?.name ?? template} design, ${
          format === "zip" ? "the full set" : format.toUpperCase()
        }${area ? `, ${area}` : areas.length ? `, ${areas.join(", ")}` : ""})`,
      });

    if (format === "zip") {
      const zip = await renderJobPostBundle(content, template);
      await recordAdverts(jobPostBundleContents(content));
      await record(null);
      return file(zip, `${jobPostFileStem(content)}.zip`, "application/zip");
    }

    const area = typeof body.area === "string" ? body.area.trim() : "";
    if (area && !areas.some((name) => name.toLowerCase() === area.toLowerCase())) {
      return recruitmentProblem("That area is not one of this post's areas.", 400);
    }
    const one = area ? jobPostForArea(content, areas.find((name) => name.toLowerCase() === area.toLowerCase())!) : content;
    const stem = jobPostFileStem(one, area || null);
    const drawn = format === "pdf" ? await renderJobPostPdf(one, template) : await renderJobPostPng(one, template);
    await recordAdverts([one]);
    await record(area ? areas.find((name) => name.toLowerCase() === area.toLowerCase())! : null);
    return file(drawn, `${stem}.${format}`, format === "pdf" ? "application/pdf" : "image/png");
  } catch (error) {
    if (error instanceof JobPostTooLongError) return recruitmentProblem(error.message, 422);
    if (error instanceof JobPostAdvertError) return recruitmentProblem(error.message, 409);
    if (error instanceof ChromiumUnavailableError) {
      return recruitmentProblem("This server cannot draw the post right now. Try again in a minute.", 503);
    }
    return recruitmentApiError(error, "The job post could not be drawn.");
  }
}

function file(bytes: Uint8Array, filename: string, contentType: string): Response {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Type": contentType,
    },
  });
}
