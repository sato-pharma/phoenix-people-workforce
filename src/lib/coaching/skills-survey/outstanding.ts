import type { AccessContext } from "@/lib/auth/permissions";
import { getEmployeeDirectoryRows, isActiveLifecycleStatus } from "@/lib/employees/employee-directory";
import { resolveJobFunctionRole } from "@/lib/employees/job-function";
import { normalizeHrId } from "@/lib/auth/permissions";

import { buildSkillsSurveyChainIndex, canRateSkillsSurveyMember, canReadSkillsSurveyMember, isSkillsSurveyMember } from "./access.ts";
import { getSkillsSurveyWorkspace, type SkillsSurveyQuarter } from "./service.ts";

export type SkillsSurveyRaterStanding = { left: number; raterHrId: string; raterName: string; team: number };

/**
 * Where each District Manager stands with this quarter's survey: how many Medical Reps report to him, and how many he
 * has not rated yet. For the people who read the survey and never for the people it rates: a member the viewer may not
 * read is in no count. A rep with a saved survey counts as rated whoever saved it, as on the page's own list.
 */
export async function getSkillsSurveyRaterStanding(access: AccessContext): Promise<{ quarter: SkillsSurveyQuarter; raters: SkillsSurveyRaterStanding[] }> {
  const [workspace, directory] = await Promise.all([getSkillsSurveyWorkspace(access), getEmployeeDirectoryRows({ includeInactive: true })]);
  const working = directory.filter((person) => isActiveLifecycleStatus(person.employmentStatus));
  const chain = buildSkillsSurveyChainIndex(directory);
  const members = working.filter((person) => isSkillsSurveyMember(person) && canReadSkillsSurveyMember(access, person, chain, false));
  const rated = new Set(workspace.entries.map((entry) => normalizeHrId(entry.memberHrId)));
  const raters = working
    .filter((person) => resolveJobFunctionRole(person.jobTitle) === "District Manager" || resolveJobFunctionRole(person.positionTitle) === "District Manager")
    .flatMap((person): SkillsSurveyRaterStanding[] => {
      const team = members.filter((member) => canRateSkillsSurveyMember({ hrId: person.hrId, role: "District Manager" }, member));
      if (!team.length) return [];
      return [{ left: team.filter((member) => !rated.has(normalizeHrId(member.hrId))).length, raterHrId: person.hrId, raterName: person.displayName, team: team.length }];
    });
  return { quarter: workspace.quarter, raters };
}
