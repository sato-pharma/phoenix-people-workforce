import type { AccessContext } from "@/lib/auth/permissions";
import { canAccess } from "@/lib/auth/permissions";
import { loadClinicalTrialsPage } from "@/lib/clinical-trials/service";
import { cairoDateTime } from "@/lib/format/cairo-datetime";

import { TrialsBoard } from "./trials-board";
import { WatchList } from "./watch-list";

// The body both shells share. Each page keeps its own inline permission gate; what it draws comes from here.
export async function ClinicalTrialsBody({
  access,
  params,
  basePath,
}: {
  access: AccessContext;
  params: Record<string, string | string[] | undefined>;
  basePath: string;
}) {
  const [data, canEdit] = await Promise.all([loadClinicalTrialsPage(access, params), canAccess(access, "marketing_functions", "approve")]);
  return (
    <div className="space-y-6">
      <TrialsBoard basePath={basePath} data={data} />
      <WatchList canEdit={canEdit} watches={data.watches} />
      <p className="text-xs text-slate-500">
        Source: ClinicalTrials.gov, U.S. National Library of Medicine.{data.lastCheckedAt ? ` Read ${cairoDateTime(data.lastCheckedAt)}.` : ""} Sponsors register and update their own trials.
      </p>
    </div>
  );
}
