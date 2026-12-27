import { answerAegisFeed, type AegisStaffFeedDeps } from "@/lib/employees/aegis-staff-feed";

import { loadCoursePasses, type CoursePass } from "./service";

export type AegisTrainingFeedBody = { generatedAt: string; passes: CoursePass[] };

export const AEGIS_TRAINING_FEED_FAILED = "The training feed could not be read. Please try again later.";

/** Who passed a training course, for the quality system's own training record (docs/training-courses.md, "AEGIS"). */
export async function handleAegisTrainingFeedRequest(request: Request, deps: Pick<AegisStaffFeedDeps, "meter" | "now" | "token">): Promise<Response> {
  return answerAegisFeed(request, deps, {
    event: "aegis_training_feed",
    failed: AEGIS_TRAINING_FEED_FAILED,
    job: "integrations/aegis/training",
    name: "AEGIS training feed",
    read: async (now): Promise<AegisTrainingFeedBody> => ({ generatedAt: now.toISOString(), passes: await loadCoursePasses() }),
  });
}
