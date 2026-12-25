import type { ReactNode } from "react";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import { RepRankShare } from "@/components/employee-portal/landing-later";
import { RepKpiMonthPicker } from "@/components/employee-portal/rep-kpi-month-picker";
import {
  REP_FIELD_LABEL,
  REP_FIELD_LINE,
  REP_FIELD_OPEN_CELL,
  REP_FIELD_OPEN_LINE,
  REP_FIELD_VALUE,
} from "@/components/employee-portal/rep-identity-field";
import type { RepRankStanding } from "@/lib/employee-portal/rep-rank";
import { repRankView } from "@/lib/employee-portal/rep-rank-view";
import type { EmployeePortalShellData } from "@/lib/employee-portal/service";
import { PHOENIX_BUSINESS_TIME_ZONE } from "@/lib/i18n/format";

/**
 * A Medical Rep's own rows under his identity banner: his rank, his details and the KPI month, in ONE piece.
 *
 * 🔒 THE OWNER'S OWN DESIGN, 25 Dec 2026, chosen from nine on the real page ("only the number") and drawn
 * down with him: "don't make it noisy, make it classy" · "the one that is big, the company rank … and the
 * one after the line Anti Infective is the line rank" · "if no company rank make the line rank the big one" ·
 * "make the number smaller … always take care of the distances". It replaced the striped bar of October.
 *
 *   · NO ORNAMENT. One navy figure, "of N" in bronze, one 24px line. No frame, ring, crown, icon or tint.
 *   · THE DISTANCES ARE STEPS OF FOUR. 16px at the edges of the phone's rows, 12 above and below the thin
 *     line, 8 between two lines that belong together, five rows of one height. The figure's box is cut to
 *     its own ink (`leading-[0.73]`), so the space round it is the space he sees.
 *   · ONE LINE PER DETAIL ON A PHONE, nothing cut and nothing shrunk. A long name wraps in its own row.
 *   · THE LAPTOP'S FIRST COLUMN IS THE FIRST KEYCARD'S WIDTH, so the two edges are one edge.
 *
 * 🔴 IT IS DRAWN FROM ITS OWN WIDTH (`@container`), never the window's: with the menu open a laptop window
 * still reads wide while this panel has half of it.
 *
 * A rep outside both bands has no figure: his details keep one row at every width (owner, 2026-10-03).
 */
export function RepIdentityPanel({
  kpiMonth,
  kpiMonthOptions,
  shell,
  standing,
}: {
  kpiMonth: string;
  kpiMonthOptions: ReadonlyArray<{ label: string; value: string }>;
  shell: EmployeePortalShellData;
  /** Null while it is still being read, and for good when he is outside both bands. */
  standing: RepRankStanding | null;
}) {
  const { employee, hrContract } = shell;
  const joined = hrContract.hireDate
    ? new Date(hrContract.hireDate).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: PHOENIX_BUSINESS_TIME_ZONE,
      })
    : null;
  const view = repRankView(standing);

  if (!standing || !view) {
    return (
      <div className="@container">
        <div className={`${PANEL} @[56rem]:flex @[56rem]:min-h-[76px] @[56rem]:items-center @[56rem]:gap-11 @[56rem]:px-8`}>
          <div className="flex divide-x divide-slate-100 border-b border-slate-100 @[56rem]:gap-11 @[56rem]:divide-x-0 @[56rem]:border-b-0">
            {employee.line ? <OpenCell className="grow" label="Line">{employee.line}</OpenCell> : null}
            {joined ? <OpenCell className="shrink-0 grow" label="Joined">{joined}</OpenCell> : null}
            {/* The name gives way first: it wraps to a second line before his line or his date does. */}
            {employee.manager ? <OpenCell className="shrink-[999] grow" label="Reports to">{employee.manager}</OpenCell> : null}
          </div>
          <RepKpiMonthPicker className={REP_FIELD_OPEN_LINE} month={kpiMonth} options={kpiMonthOptions} />
          <SatoMark className="@[56rem]:block" />
        </div>
      </div>
    );
  }

  const { lineRank, main } = view;
  return (
    <div className="@container">
      <div
        className={`${PANEL} grid min-h-[173px] grid-cols-[34.5%_minmax(0,1fr)] @[40rem]:grid-cols-[15rem_minmax(0,1fr)] @[78rem]:min-h-[106px] @[78rem]:grid-cols-[calc((100%-1.5rem)/4)_minmax(0,1fr)]`}
      >
        <div className="relative flex flex-col items-center justify-center border-r border-slate-100 @[78rem]:flex-row @[78rem]:gap-5">
          <span className="phx-rank-figure relative top-[-0.05em] text-[60px] font-bold leading-[0.73] tracking-[-0.02em] text-[#0b1f3a] @[78rem]:text-[84px]">
            {main.rank}
          </span>
          <div className="flex flex-col items-center @[78rem]:items-start">
            <span className="phx-rank-figure mt-2 whitespace-nowrap text-base font-medium leading-none text-[#94682a] @[78rem]:mt-0 @[78rem]:text-2xl @[78rem]:leading-none">
              of {main.outOf}
            </span>
            <span aria-hidden="true" className="my-3 h-px w-6 bg-[#94682a]/60 @[78rem]:hidden" />
            <span className="flex flex-col items-center gap-2 text-phx-sm font-semibold leading-none @[78rem]:mt-3 @[78rem]:flex-row @[78rem]:gap-1.5 @[78rem]:text-phx-base @[78rem]:leading-none">
              <span className="text-[#0b1f3a]">{main.label}</span>
              {/* A rank with no period on it is a fact about nothing: it covers every published month so far,
                  never the KPI month beside it. */}
              <span className="flex items-center gap-1.5 text-center text-slate-500">
                {standing.windowLabel}
                <RepRankShare standing={standing} />
              </span>
            </span>
          </div>
        </div>
        <div className="grid px-4 @[40rem]:px-6 @[78rem]:flex @[78rem]:items-center @[78rem]:gap-11 @[78rem]:px-8">
          {employee.line ? <Line label="Line">{employee.line}</Line> : null}
          {lineRank ? (
            <Line label="Line rank">
              {lineRank.rank} of {lineRank.outOf}
            </Line>
          ) : null}
          {joined ? <Line label="Joined">{joined}</Line> : null}
          {employee.manager ? <Line label="Reports to">{employee.manager}</Line> : null}
          <RepKpiMonthPicker className={REP_FIELD_LINE} month={kpiMonth} options={kpiMonthOptions} />
          <SatoMark className="@[78rem]:block" />
        </div>
      </div>
    </div>
  );
}

const PANEL = `border border-t-2 border-slate-200 border-t-orange-500 bg-white ${adminSoftDepthClassName}`;

/** One detail: a row on a phone, a cell on a laptop. */
function Line({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className={`${REP_FIELD_LINE} border-b border-slate-100 @[78rem]:border-b-0`}>
      <span className={REP_FIELD_LABEL}>{label}</span>
      <span className={REP_FIELD_VALUE}>{children}</span>
    </div>
  );
}

/** The same detail for a rep with no rank: three cells on one row, phones included. */
function OpenCell({ children, className, label }: { children: ReactNode; className: string; label: string }) {
  return (
    <div className={`${REP_FIELD_OPEN_CELL} ${className}`}>
      <span className={REP_FIELD_LABEL}>{label}</span>
      <span className={`${REP_FIELD_VALUE} mt-2 @[56rem]:mt-2.5`}>{children}</span>
    </div>
  );
}

/** The on-light file: `sato-pharma-logo.png` draws the word SATO in white. Dark mode swaps it by this exact src. */
function SatoMark({ className }: { className: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt="SATO Pharma" className={`ml-auto hidden h-7 w-auto shrink-0 ${className}`} src="/brand/sato-pharma-logo-on-light.png" />
  );
}
