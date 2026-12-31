import { redirect } from "next/navigation";
import { MessageCircleQuestionMark } from "lucide-react";

import { AdminCallout, AdminPageHero } from "@/components/admin/admin-design-system";
import { FinoQuestionsFilters, FinoQuestionsList } from "@/components/admin/fino-questions-view";
import { FinoRepSwitches } from "@/components/admin/fino-rep-switches";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { loadFinoAsked, type FinoAskedBoard } from "@/lib/fino/asked";
import { readFinoAskedFilter } from "@/lib/fino/asked-shape";
import { loadFinoReps } from "@/lib/fino/switch";
import { logError } from "@/lib/observability/log";

export const dynamic = "force-dynamic";

/**
 * Fino Questions (owner, 28 Dec 2026: "make admin page for every question a rep asked and the answer he received"),
 * for every job since the same day ("not only the reps"). Above them, Fino's switch for each rep. The Super Admin's alone. The answers are the ones the people were given, never asked again.
 */
export default async function FinoQuestionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (access.role !== "Super Admin") redirect("/admin");
  const filter = readFinoAskedFilter(await searchParams);

  const unread = (what: string) => (error: unknown) => {
    logError(`Fino Questions could not read ${what}`, { error, labels: { event: "fino_questions_page_read_failed" } });
    return null;
  };
  const [board, reps] = await Promise.all([
    loadFinoAsked(filter).catch<FinoAskedBoard | null>(unread("the questions")),
    loadFinoReps().catch(unread("who Fino is on for")),
  ]);

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="Every question asked of Fino, in any job, and the answer Fino gave, newest first. The medical reps' questions start on 28 December 2026, and the other jobs' a few hours later."
        eyebrow="Fino"
        icon={<MessageCircleQuestionMark className="h-3.5 w-3.5" />}
        title="Fino Questions"
      />
      {reps ? (
        <FinoRepSwitches reps={reps} />
      ) : (
        <AdminCallout tone="danger">
          <span>Who Fino is on for could not be read just now. Refresh the page to try again.</span>
        </AdminCallout>
      )}
      {board ? (
        <>
          <FinoQuestionsFilters filter={filter} jobs={board.jobs} people={board.people} />
          <FinoQuestionsList board={board} filter={filter} />
        </>
      ) : (
        <AdminCallout tone="danger">
          <span>The questions could not be read just now. Refresh the page to try again.</span>
        </AdminCallout>
      )}
    </div>
  );
}
