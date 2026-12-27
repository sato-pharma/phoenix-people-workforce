import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Award } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { TrainingPassesWorkspace } from "@/components/admin/training-passes/training-passes-workspace";
import { CourseRecordsSection } from "@/components/training-courses/course-records-section";
import { LoadingLine } from "@/components/ui/loading-line";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canReadCourseRecords } from "@/lib/training-courses/service";

export const dynamic = "force-dynamic";

// Training passes and their Open Badges (owner, 15 Dec 2026). Reading needs employees:read; recording
// needs employees:update, and a finished project is the Super Admin's alone to award (26 Dec 2026); the route
// refuses both on its own whatever this page shows.
export default async function TrainingPassesPage() {
  const access = await resolveAccessContextFromPage();
  if (!await canAccess(access, "employees", "read")) {
    redirect("/admin");
  }
  const canRecord = await canAccess(access, "employees", "update");

  const canAwardProjects = canRecord && access.role === "Super Admin";

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-950 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1500px] space-y-6">
        <AdminPageHero
          description="Record who passed a training or completed a project. Each of them earns a signed badge that anyone can check from its link."
          eyebrow="Admin / People Management"
          icon={<Award className="h-4 w-4" />}
          title="Training and Project Badges"
        />
        {canReadCourseRecords(access) ? (
          <Suspense fallback={<LoadingLine className="text-xs font-bold text-slate-500">Loading the training record</LoadingLine>}>
            <CourseRecordsSection />
          </Suspense>
        ) : null}
        <TrainingPassesWorkspace canAwardProjects={canAwardProjects} canRecord={canRecord} />
      </div>
    </main>
  );
}
