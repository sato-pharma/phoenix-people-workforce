import type { ReactNode } from "react";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import { RepRankShare } from "@/components/employee-portal/landing-later";
import { RepKpiMonthPicker } from "@/components/employee-portal/rep-kpi-month-picker";
import {
  REP_FIELD_LABEL,
  REP_FIELD_LINE,
  REP_FIELD_LINE_LABEL,
  REP_FIELD_OPEN_CELL,
  REP_FIELD_OPEN_LINE,
  REP_FIELD_VALUE,
} from "@/components/employee-portal/rep-identity-field";
import type { RepRankStanding } from "@/lib/employee-portal/rep-rank";
import { repRankView } from "@/lib/employee-portal/rep-rank-view";
import type { EmployeePortalShellData } from "@/lib/employee-portal/service";
import { PHOENIX_BUSINESS_TIME_ZONE } from "@/lib/i18n/format";
import { cn } from "@/lib/utils";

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
 *     its own ink (`leading-[0.73]`), so the space round it is the space he sees. On the smallest phones the
 *     share glyph goes under the period, so neither touches the edge.
 *   · ONE LINE PER DETAIL ON A PHONE, nothing cut, nothing shrunk and nothing broken in two. A manager's
 *     name too long to sit beside its label goes under it, whole ("never truncated, in one sentence").
 *   · THE LAPTOP'S FIRST COLUMN IS THE FIRST KEYCARD'S WIDTH, so the two edges are one edge.
 *
 * 🔴 IT IS DRAWN FROM ITS OWN WIDTH (`@container`), never the window's: with the menu open a laptop window
 * still reads wide while this panel has half of it.
 *
 * A rep outside both bands has no figure: his details keep one row (owner, 2026-10-03), and a
 * manager's name too long to share it takes the next one whole.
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
          <div className="flex flex-wrap overflow-hidden border-b border-slate-100 @[56rem]:flex-nowrap @[56rem]:gap-11 @[56rem]:border-b-0">
            {employee.line ? <OpenCell label="Line">{employee.line}</OpenCell> : null}
            {joined ? <OpenCell label="Joined">{joined}</OpenCell> : null}
            {employee.manager ? <OpenCell label="Reports to">{employee.manager}</OpenCell> : null}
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
        className={`${PANEL} grid min-h-[173px] grid-cols-[34.5%_minmax(0,1fr)] @[40rem]:grid-cols-[15rem_minmax(0,1fr)] @[82rem]:min-h-[106px] @[82rem]:grid-cols-[calc((100%-1.5rem)/4)_minmax(0,1fr)]`}
      >
        <div className="relative flex flex-col items-center justify-center border-r border-slate-100 px-1.5 @[82rem]:flex-row @[82rem]:gap-5">
          <span className="phx-rank-figure relative top-[-0.05em] text-[60px] font-bold leading-[0.73] tracking-[-0.02em] text-[#0b1f3a] @[82rem]:text-[84px]">
            {main.rank}
          </span>
          <div className="flex flex-col items-center @[82rem]:items-start">
            <span className="phx-rank-figure mt-2 whitespace-nowrap text-base font-medium leading-none text-[#94682a] @[82rem]:mt-0 @[82rem]:text-2xl @[82rem]:leading-none">
              of {main.outOf}
            </span>
            <span aria-hidden="true" className="my-3 h-px w-6 bg-[#94682a]/60 @[82rem]:hidden" />
            <span className="flex flex-col items-center gap-2 text-phx-sm font-semibold leading-none @[82rem]:mt-3 @[82rem]:flex-row @[82rem]:gap-1.5 @[82rem]:text-phx-base @[82rem]:leading-none">
              <span className="text-[#0b1f3a]">{main.label}</span>
              {/* A rank with no period on it is a fact about nothing: it covers every published month so far,
                  never the KPI month beside it. */}
              <span className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-2 whitespace-nowrap text-center text-slate-500">
                {standing.windowLabel}
                <RepRankShare standing={standing} />
              </span>
            </span>
          </div>
        </div>
        <div className="grid px-4 @[40rem]:px-6 @[82rem]:flex @[82rem]:items-center @[82rem]:gap-11 @[82rem]:px-8">
          {employee.line ? <Line label="Line">{employee.line}</Line> : null}
          {lineRank ? (
            <Line label="Line rank">
              {lineRank.rank} of {lineRank.outOf}
            </Line>
          ) : null}
          {joined ? <Line label="Joined">{joined}</Line> : null}
          {employee.manager ? <Line className="@[82rem]:shrink" label="Reports to">{employee.manager}</Line> : null}
          <RepKpiMonthPicker className={REP_FIELD_LINE} month={kpiMonth} options={kpiMonthOptions} />
          <SatoMark className="@[82rem]:block" />
        </div>
      </div>
    </div>
  );
}

const PANEL = `border border-t-2 border-slate-200 border-t-orange-500 bg-white ${adminSoftDepthClassName}`;

/** One detail: a row on a phone, a cell on a laptop. On a laptop only a long manager's name may give way. */
function Line({ children, className, label }: { children: ReactNode; className?: string; label: string }) {
  return (
    <div className={cn(REP_FIELD_LINE, "border-b border-slate-100 @[82rem]:border-b-0", className)}>
      <span className={REP_FIELD_LINE_LABEL}>{label}</span>
      <span className={REP_FIELD_VALUE}>{children}</span>
    </div>
  );
}

/** The same detail for a rep with no rank: three cells on one row. */
function OpenCell({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className={REP_FIELD_OPEN_CELL}>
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
