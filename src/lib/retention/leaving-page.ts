import { assertPermission, type AccessContext } from "@/lib/auth/permissions";
import { getEmployeeDirectoryRows } from "@/lib/employees/employee-directory";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { buildLeavingData, type LeavingData } from "@/lib/retention/leaving";

/** The figures of /retention/leaving. The names of leavers are in them, so the reader is checked here too. */
export async function getLeavingData(access: AccessContext): Promise<LeavingData> {
  await assertPermission(access, "retention", "read");
  return buildLeavingData(await getEmployeeDirectoryRows({ includeInactive: true }), currentCairoDateOnlyIso());
}
