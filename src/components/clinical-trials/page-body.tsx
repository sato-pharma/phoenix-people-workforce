import type { AccessContext } from "@/lib/auth/permissions";
import { canAccess } from "@/lib/auth/permissions";
import { loadClinicalTrialsPage } from "@/lib/clinical-trials/service";
import { cairoDateTime } from "@/lib/format/cairo-datetime";

import { TrialsBoard } from "./trials-board";
import { WatchList } from "./watch-list";

/** A marketer whose login names no product and no line. Market Watch says the same. */
export function NoProducts() {
  return <p className="border border-slate-200 bg-white p-6 text-sm text-slate-600">No product is on your login yet, so there is nothing to show. The system administrator adds your products in Users & Access.</p>;
}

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
  if (data.ownOnly && data.watches.length === 0) return <NoProducts />;
  const unconfirmed = canEdit ? data.watches.filter((watch) => watch.active && !watch.confirmedAt).length : 0;
  return (
    <div className="space-y-6">
      {unconfirmed > 0 ? (
        <p className="border border-slate-200 border-l-4 border-l-orange-600 bg-white p-4 text-sm text-slate-700">
          The names Phoenix looks up for {unconfirmed} {unconfirmed === 1 ? "product" : "products"} are not confirmed yet.{" "}
          <a className="font-black text-orange-700 underline underline-offset-2" href="#what-we-follow">
            Check them
          </a>
        </p>
      ) : null}
      <TrialsBoard basePath={basePath} data={data} />
      <WatchList canAdd={canEdit && !data.ownOnly} canEdit={canEdit} watches={data.watches} />
      <p className="text-xs text-slate-500">
        Source: ClinicalTrials.gov, U.S. National Library of Medicine.{data.lastCheckedAt ? ` Read ${cairoDateTime(data.lastCheckedAt)}.` : ""} Sponsors register and update their own trials.
      </p>
    </div>
  );
}
