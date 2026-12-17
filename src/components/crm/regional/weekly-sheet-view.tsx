import type { ReactNode } from "react";

import { KpiSection } from "@/components/crm/kpis-chrome";
import {
  WeeklySheetAccountsPanel,
  WeeklySheetAttentionPanel,
  WeeklySheetStandPanel,
  WeeklySheetTiles,
  WeeklySheetToolbar,
} from "@/components/crm/regional/weekly-sheet-panels";
import { WeeklySheetRepRow } from "@/components/crm/regional/weekly-sheet-rep-row";
import { DOCTOR_FAMILY_LABEL } from "@/lib/crm/account-doctor-notes";
import { AM_NOT_ASKED, AM_NOT_ASKED_WHY } from "@/lib/crm/pm-only-rep";
import type { WeeklySheet, WeeklySheetAccount, WeeklySheetRep } from "@/lib/crm/weekly-sheet";
import {
  WEEKLY_SHEET_ACCOUNT_STATE_LABEL,
  WEEKLY_SHEET_ADMIN_PATH,
  WEEKLY_SHEET_PATH,
  WEEKLY_SHEET_FAMILIES,
  WEEKLY_SHEET_NO_DOCTORS,
  WEEKLY_SHEET_VERDICT_TONE,
  filterWeeklySheetDistricts,
  weeklySheetAccountShortLine,
  weeklySheetAccountState,
  weeklySheetAccountsInOrder,
  weeklySheetAccountsWord,
  weeklySheetDepthMet,
  weeklySheetDistrictKey,
  weeklySheetDistrictLine,
  weeklySheetGapWords,
  weeklySheetPosition,
  weeklySheetRepAnchor,
  weeklySheetRepDaysLine,
  weeklySheetRepVerdicts,
  weeklySheetShowEmptyLine,
  weeklySheetTotals,
  weeklySheetVerdict,
  weeklySheetVisitsWord,
  weeklySheetWaitingLine,
  type WeeklySheetAccountState,
  type WeeklySheetFamily,
  type WeeklySheetPosition,
  type WeeklySheetShow,
  type WeeklySheetVerdict,
} from "@/lib/crm/weekly-sheet-summary";
import { regionGroupCaption, regionManagerTitle } from "@/lib/phoenix-crm/region-manager-groups";

/**
 * The Weekly Sheet, the Regional Sales Manager's screen (owner, 2026-11-08; the premium pass, 9 Nov 2026).
 * Server-rendered. The panels on top read the whole team; then one section per region and district manager, a row
 * per rep, and each rep's AM accounts opening under the row. Desktop shows a real table (owner, 2026-11-13: the div
 * grid that stood in for one is gone), the accounts opening as the row's own joined panel through the one client
 * piece, `WeeklySheetRepRow`; a phone shows cards, the accounts behind a plain disclosure.
 *
 * Every figure and every word of a grade comes from `weekly-sheet-summary.ts`. "Met" and "Below" are words, never a
 * colour alone; a week still running says "So far", never "Below"; a comment naming no doctor says so instead of a
 * zero; a rep with no AM account offers nothing to open.
 */

function Verdict({ verdict }: { verdict: WeeklySheetVerdict }) {
  return <span className={`border px-1.5 py-px text-phx-xs font-black uppercase tracking-wide ${WEEKLY_SHEET_VERDICT_TONE[verdict]}`}>{verdict}</span>;
}

const ACCOUNT_STATE_TONE: Record<WeeklySheetAccountState, string> = {
  met: "border-emerald-300 bg-emerald-50 text-emerald-800",
  no_doctors: "border-slate-200 bg-slate-50 text-slate-500",
  short: "border-amber-300 bg-amber-50 text-amber-800",
};

function AccountState({ account }: { account: WeeklySheetAccount }) {
  const state = weeklySheetAccountState(account.depth);
  return <span className={`border px-1.5 py-px text-phx-xs font-black uppercase tracking-wide ${ACCOUNT_STATE_TONE[state]}`}>{WEEKLY_SHEET_ACCOUNT_STATE_LABEL[state]}</span>;
}

/** One figure against its target: the count, the grade in words, and the gap when there is one. */
function Figure({ notAsked, position, target, vacant, value }: { notAsked?: boolean; position: WeeklySheetPosition; target: number; vacant: boolean; value: number }) {
  const verdict = notAsked ? AM_NOT_ASKED : weeklySheetVerdict(value, target, vacant, position);
  const gap = weeklySheetGapWords(value, target, verdict);
  return (
    <span className="grid gap-0.5">
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span className="text-phx-md font-black tabular-nums text-slate-900">{vacant || target <= 0 ? value : `${value} of ${target}`}</span>
        <Verdict verdict={verdict} />
      </span>
      {notAsked ? <span className="text-phx-xs font-semibold text-slate-500">{AM_NOT_ASKED_WHY}</span> : null}
      {gap ? <span className={`text-phx-xs font-semibold ${verdict === "Below" ? "text-amber-800" : "text-slate-500"}`}>{gap}</span> : null}
    </span>
  );
}

function Depth({ account, family }: { account: WeeklySheetAccount; family: WeeklySheetFamily }) {
  const value = account.depth[family];
  return <span className={`tabular-nums ${weeklySheetDepthMet(value) ? "font-black text-slate-900" : "font-semibold text-amber-800"}`}>{value}</span>;
}

function Accounts({ rep }: { rep: WeeklySheetRep }) {
  const accounts = weeklySheetAccountsInOrder(rep.accounts);
  return (
    <>
      <table className="hidden w-full table-fixed text-left md:table">
        <colgroup>
          <col className="w-[30%]" />
          <col className="w-[8%]" />
          <col className="w-[12%]" />
          <col className="w-[17%]" />
          <col className="w-[8%]" />
          <col className="w-[25%]" />
        </colgroup>
        <thead>
          <tr className="border-y border-slate-200 bg-slate-50 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">
            <th className="px-4 py-2">Account</th>
            <th className="px-2 py-2">Visits</th>
            {WEEKLY_SHEET_FAMILIES.map((family) => (
              <th className="px-2 py-2" key={family}>
                {DOCTOR_FAMILY_LABEL[family]}
              </th>
            ))}
            <th className="px-4 py-2">3 of each</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((account) => (
            <tr className="border-b border-slate-100 align-top text-phx-md last:border-b-0" key={account.customerId}>
              <td className="break-words px-4 py-2 font-semibold text-slate-900" dir="auto">
                {account.name}
              </td>
              <td className="px-2 py-2 tabular-nums">{account.visits}</td>
              {account.depth.noDoctorsWritten ? (
                <td className="px-2 py-2 text-phx-sm font-semibold text-slate-500" colSpan={4}>
                  {WEEKLY_SHEET_NO_DOCTORS}
                </td>
              ) : (
                <>
                  {WEEKLY_SHEET_FAMILIES.map((family) => (
                    <td className="px-2 py-2" key={family}>
                      <Depth account={account} family={family} />
                    </td>
                  ))}
                  <td className="grid gap-1 px-4 py-2">
                    <span>
                      <AccountState account={account} />
                    </span>
                    {weeklySheetAccountShortLine(account.depth) ? <span className="break-words text-phx-sm text-slate-600">{weeklySheetAccountShortLine(account.depth)}</span> : null}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid divide-y divide-slate-100 border-t border-slate-200 md:hidden">
        {accounts.map((account) => (
          <div className="grid gap-1 px-4 py-3" key={account.customerId}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 break-words text-phx-md font-black text-slate-900" dir="auto">
                {account.name}
              </p>
              <AccountState account={account} />
            </div>
            <p className="text-phx-sm text-slate-600">{weeklySheetVisitsWord(account.visits)}</p>
            {account.depth.noDoctorsWritten ? (
              <p className="text-phx-sm font-semibold text-slate-500">{WEEKLY_SHEET_NO_DOCTORS}</p>
            ) : (
              <>
                <p className="text-phx-sm text-slate-700">
                  {WEEKLY_SHEET_FAMILIES.map((family, index) => (
                    <span key={family}>
                      {index > 0 ? " · " : ""}
                      {DOCTOR_FAMILY_LABEL[family]} <Depth account={account} family={family} />
                    </span>
                  ))}
                </p>
                {weeklySheetAccountShortLine(account.depth) ? <p className="break-words text-phx-sm text-slate-600">{weeklySheetAccountShortLine(account.depth)}</p> : null}
              </>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function MobileLabel({ children }: { children: ReactNode }) {
  return <p className="text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">{children}</p>;
}

/** Who sits on the seat and the week they had — the first fact of a rep's row and card. */
function RepPerson({ position, rep }: { position: WeeklySheetPosition; rep: WeeklySheetRep }) {
  const verdicts = weeklySheetRepVerdicts(rep, position);
  return (
    <>
      <p className={`break-words text-phx-md font-black ${rep.vacant ? "text-slate-500" : "text-slate-900"}`}>{rep.person}</p>
      <p className="break-words text-phx-sm text-slate-500">{weeklySheetRepDaysLine(rep)}</p>
      {!rep.vacant && verdicts.pm === "No working day" ? <p className="text-phx-sm font-semibold text-slate-500">No working day this week, so nothing is graded</p> : null}
    </>
  );
}

function RepPharmacies({ rep }: { rep: WeeklySheetRep }) {
  const waiting = weeklySheetWaitingLine(rep.waiting);
  return (
    <>
      <p className="text-phx-md font-black tabular-nums text-slate-900">{rep.pharmacies}</p>
      {waiting ? <p className="text-phx-xs font-semibold text-amber-700">{waiting}</p> : null}
    </>
  );
}

function RepAccountsMet({ rep }: { rep: WeeklySheetRep }) {
  return (
    <p className="text-phx-md font-black tabular-nums text-slate-900">
      {rep.accountsMet} of {rep.accounts.length}
    </p>
  );
}

const NO_ACCOUNT_LINE = "No AM account this week";
const REP_COLUMNS = 5;

/**
 * A rep's row on the desktop table. A rep with AM accounts opens them as the row's own joined panel
 * (`WeeklySheetRepRow`, the one client piece); a rep with none offers nothing to open.
 */
function RepRow({ position, rep }: { position: WeeklySheetPosition; rep: WeeklySheetRep }) {
  const anchor = weeklySheetRepAnchor(rep);
  const cells = (
    <>
      <td className="break-words px-4 py-3">
        <RepPerson position={position} rep={rep} />
      </td>
      <td className="px-4 py-3">
        <Figure position={position} target={rep.pmTarget} vacant={rep.vacant} value={rep.pm} />
      </td>
      <td className="px-4 py-3">
        <Figure notAsked={rep.amNotAsked} position={position} target={rep.amTarget} vacant={rep.vacant} value={rep.am} />
      </td>
      <td className="px-4 py-3">
        <RepPharmacies rep={rep} />
      </td>
    </>
  );
  if (rep.accounts.length === 0) {
    return (
      <tr className={`scroll-mt-4 border-b border-slate-100 align-top ${rep.vacant ? "bg-slate-50" : ""}`} id={anchor}>
        {cells}
        <td className="break-words px-4 py-3">
          <RepAccountsMet rep={rep} />
          <p className="text-phx-xs font-semibold text-slate-500">{NO_ACCOUNT_LINE}</p>
        </td>
      </tr>
    );
  }
  return (
    <WeeklySheetRepRow
      anchor={anchor}
      cells={cells}
      colSpan={REP_COLUMNS}
      lastCell={<RepAccountsMet rep={rep} />}
      showLabel={`Show ${weeklySheetAccountsWord(rep.accounts.length)}`}
    >
      <Accounts rep={rep} />
    </WeeklySheetRepRow>
  );
}

/** A rep's card below `md`: every column's fact, labelled, and the accounts behind a plain disclosure. */
function RepCard({ position, rep }: { position: WeeklySheetPosition; rep: WeeklySheetRep }) {
  const anchor = weeklySheetRepAnchor(rep, "card");
  const facts = (
    <>
      <div className="min-w-0">
        <RepPerson position={position} rep={rep} />
      </div>
      <div className="min-w-0">
        <MobileLabel>PM</MobileLabel>
        <Figure position={position} target={rep.pmTarget} vacant={rep.vacant} value={rep.pm} />
      </div>
      <div className="min-w-0">
        <MobileLabel>AM</MobileLabel>
        <Figure notAsked={rep.amNotAsked} position={position} target={rep.amTarget} vacant={rep.vacant} value={rep.am} />
      </div>
      <div className="min-w-0">
        <MobileLabel>Pharmacies</MobileLabel>
        <RepPharmacies rep={rep} />
      </div>
      <div className="min-w-0">
        <MobileLabel>Accounts with 3 of each</MobileLabel>
        <RepAccountsMet rep={rep} />
      </div>
    </>
  );
  if (rep.accounts.length === 0) {
    return (
      <div className={`grid scroll-mt-4 gap-2 px-4 py-3 ${rep.vacant ? "bg-slate-50" : ""}`} id={anchor}>
        {facts}
        <p className="text-phx-xs font-semibold text-slate-500">{NO_ACCOUNT_LINE}</p>
      </div>
    );
  }
  return (
    <details className="group scroll-mt-4" id={anchor}>
      <summary className="grid cursor-pointer list-none gap-2 px-4 py-3 hover:bg-slate-50">
        {facts}
        <p className="text-phx-xs font-black uppercase tracking-[0.1em] text-orange-700 group-open:hidden">Show {weeklySheetAccountsWord(rep.accounts.length)}</p>
        <p className="hidden text-phx-xs font-black uppercase tracking-[0.1em] text-orange-700 group-open:block">Hide accounts</p>
      </summary>
      <Accounts rep={rep} />
    </details>
  );
}

export function WeeklySheetView({
  sheet,
  show = "all",
  surface = "portal",
}: {
  sheet: WeeklySheet;
  show?: WeeklySheetShow;
  /** The shell the page is read in: the portal, or the Super Admin's admin twin over the company (2026-11-11). */
  surface?: "admin" | "portal";
}) {
  const position = weeklySheetPosition(sheet);
  const districts = filterWeeklySheetDistricts(sheet, show);
  // A heading's caption and figures are the whole district's, whatever the filter lists under it.
  const wholeDistrict = new Map(sheet.districts.map((district) => [weeklySheetDistrictKey(district), district]));
  return (
    <div className="grid gap-4">
      <WeeklySheetToolbar basePath={surface === "admin" ? WEEKLY_SHEET_ADMIN_PATH : WEEKLY_SHEET_PATH} sheet={sheet} show={show} />
      {sheet.targetsUncertain ? (
        <p className="border border-amber-300 bg-amber-50 px-4 py-2 text-phx-sm font-semibold text-amber-900">
          The holiday calendar or approved leave could not be read just now, so a target may be one day too high.
        </p>
      ) : null}
      {sheet.districts.length === 0 ? (
        <p className="border border-slate-200 bg-white p-4 text-phx-md text-slate-600">{weeklySheetShowEmptyLine("all", position)}</p>
      ) : (
        <>
          <WeeklySheetTiles sheet={sheet} />
          <WeeklySheetStandPanel sheet={sheet} />
          <WeeklySheetAttentionPanel sheet={sheet} show={show} />
          <WeeklySheetAccountsPanel sheet={sheet} />
          {districts.length === 0 ? <p className="border border-slate-200 bg-white p-4 text-phx-md text-slate-600">{weeklySheetShowEmptyLine(show, position)}</p> : null}
        </>
      )}
      {districts.map((district) => {
        const whole = wholeDistrict.get(weeklySheetDistrictKey(district)) ?? district;
        const totals = weeklySheetTotals(whole.reps, position);
        return (
          <div className="border border-slate-200" key={weeklySheetDistrictKey(district)}>
            <KpiSection
              description={`${regionGroupCaption(whole.reps.length, whole.vacantSeats)} · ${weeklySheetDistrictLine(totals, position)}`}
              title={regionManagerTitle(district.regionName, district.managerName)}
            >
              <table className="hidden w-full table-fixed text-left md:table">
                <colgroup>
                  <col className="w-[25%]" />
                  <col className="w-[18%]" />
                  <col className="w-[18%]" />
                  <col className="w-[17%]" />
                  <col className="w-[22%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">
                    <th className="px-4 py-2" scope="col">Rep</th>
                    <th className="px-4 py-2" scope="col">PM</th>
                    <th className="px-4 py-2" scope="col">AM</th>
                    <th className="px-4 py-2" scope="col">Pharmacies</th>
                    <th className="px-4 py-2" scope="col">Accounts with 3 of each</th>
                  </tr>
                </thead>
                <tbody>
                  {district.reps.map((rep) => (
                    <RepRow key={rep.seatId} position={position} rep={rep} />
                  ))}
                </tbody>
              </table>
              <div className="grid divide-y divide-slate-100 md:hidden">
                {district.reps.map((rep) => (
                  <RepCard key={rep.seatId} position={position} rep={rep} />
                ))}
              </div>
            </KpiSection>
          </div>
        );
      })}
    </div>
  );
}
