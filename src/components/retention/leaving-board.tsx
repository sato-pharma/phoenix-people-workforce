"use client";

/**
 * When People Leave — the page beside the Retention Register, in its look (owner, 26 Dec 2026).
 *
 * Every figure arrives worked out for the company and for each line (src/lib/retention/leaving.ts), so choosing a
 * line asks the server for nothing. The tables become cards by the room they have (`@container`), never the window.
 */

import { CalendarDays, ChevronDown, Hourglass, Layers, TriangleAlert, UserRoundPlus, UsersRound, type LucideIcon } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";

import { phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { PremiumHero } from "@/components/ui/premium-hero";
import { rowDetailToggleProps, TableRowDetail } from "@/components/ui/table-row-detail";
import { employeeLeftLabel, formatLeftDay } from "@/lib/employees/left-flag";
import { monthName } from "@/lib/milestones/periods";
import {
  ALL_LINES,
  JOINING_HORIZONS,
  LEAVER_RECORDS_START,
  serviceWords,
  type JoiningMonth,
  type Leaver,
  type LeavingData,
  type LineRow,
  type ManagerRow,
} from "@/lib/retention/leaving";

const MANAGERS_FIRST_SHOWN = 10;
const HEAD_CLASS = "break-words px-4 py-3 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500";
const NAME_CLASS = "break-words px-4 py-3 text-[13px] font-black text-slate-900";
const CELL_CLASS = "break-words px-4 py-3 text-center text-[13px] font-bold tabular-nums text-slate-900";

const monthLabel = (month: string) => `${monthName(Number(month.slice(5, 7)))} ${month.slice(0, 4)}`;
const middle = (days: number | null) => (days === null ? "—" : serviceWords(days));

function Tile({ label, sub, value }: { label: string; sub: string; value: string }) {
  return (
    <div className="min-h-32 border border-slate-200 bg-white px-4 py-4 text-center">
      <div className="text-[10px] font-black uppercase leading-tight tracking-[0.14em] text-slate-500">{label}</div>
      <p className="mt-4 text-3xl font-black leading-none tabular-nums text-slate-900">{value}</p>
      <p className="mt-2 text-[11px] font-semibold leading-snug text-slate-500">{sub}</p>
    </div>
  );
}

function Panel({ children, icon: Icon, note, title }: { children: ReactNode; icon: LucideIcon; note?: string; title: string }) {
  return (
    <section className="mt-5 min-w-0 border border-slate-200 bg-white">
      <header className="flex items-start gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <Icon aria-hidden="true" className="mt-px h-4 w-4 shrink-0 text-orange-500" />
        <div className="min-w-0">
          <h2 className="text-[11px] font-black uppercase tracking-[0.14em] text-slate-700">{title}</h2>
          {note ? <p className="mt-1 text-[12px] font-semibold leading-snug text-slate-500">{note}</p> : null}
        </div>
      </header>
      <div className="@container">{children}</div>
    </section>
  );
}

/** One bar a row, its label whole on a phone. `strong` marks the ones the title is about. */
function Bars({ rows }: { rows: { count: number; key: string; label: string; strong: boolean }[] }) {
  const most = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="space-y-2.5 px-4 py-4">
      {rows.map((row) => (
        <li className="grid grid-cols-[8.75rem_minmax(0,1fr)_2rem] items-center gap-3" key={row.key}>
          <span className="text-[12px] font-bold text-slate-700">{row.label}</span>
          <span aria-hidden="true" className="h-3 bg-slate-100">
            <span className={`block h-full ${row.strong ? "bg-orange-500" : "bg-slate-400"}`} style={{ width: `${(row.count / most) * 100}%` }} />
          </span>
          <span className="text-right text-[13px] font-black tabular-nums text-slate-900">{row.count}</span>
        </li>
      ))}
    </ul>
  );
}

/** The figures of one card on a phone: a word, then its number. */
function CardFigures({ figures }: { figures: [string, string][] }) {
  return (
    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
      {figures.map(([label, value]) => (
        <div key={label}>
          <dt className="text-[11px] font-semibold text-slate-500">{label}</dt>
          <dd className="text-[14px] font-black tabular-nums text-slate-900">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function LinesTable({ lines }: { lines: LineRow[] }) {
  return (
    <>
      <table className="hidden w-full table-fixed border-collapse text-left @xl:table">
        <colgroup>
          <col className="w-[26%]" />
          <col className="w-[14%]" />
          <col className="w-[18%]" />
          <col className="w-[20%]" />
          <col className="w-[22%]" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50">
            {["Line", "Left", "Here today", "Left within 3 months", "Half had gone by"].map((heading) => (
              <th className={HEAD_CLASS} key={heading} scope="col">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((row) => (
            <tr className="border-b border-slate-100" key={row.line}>
              <td className={NAME_CLASS}>{row.line}</td>
              <td className={CELL_CLASS}>{row.left}</td>
              <td className={CELL_CLASS}>{row.here}</td>
              <td className={CELL_CLASS}>{row.withinThreeMonths}</td>
              <td className={CELL_CLASS}>{middle(row.medianDays)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-slate-200 @xl:hidden">
        {lines.map((row) => (
          <li className="px-4 py-3" key={row.line}>
            <p className="text-[14px] font-black text-slate-900">{row.line}</p>
            <CardFigures
              figures={[
                ["Left", String(row.left)],
                ["Here today", String(row.here)],
                ["Left within 3 months", String(row.withinThreeMonths)],
                ["Half had gone by", middle(row.medianDays)],
              ]}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

const gone = (value: number | null) => (value === null ? "Too early" : String(value));

function JoiningTable({ months }: { months: JoiningMonth[] }) {
  return (
    <>
      <table className="hidden w-full table-fixed border-collapse text-left @xl:table">
        <colgroup>
          <col className="w-[24%]" />
          <col className="w-[14%]" />
          <col className="w-[15%]" />
          <col className="w-[15%]" />
          <col className="w-[16%]" />
          <col className="w-[16%]" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50">
            {["Joined in", "Joined", "Left so far", "In the first month", "Within 3 months", "Within 6 months"].map((heading) => (
              <th className={HEAD_CLASS} key={heading} scope="col">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {months.map((row) => (
            <tr className="border-b border-slate-100" key={row.month}>
              <td className={NAME_CLASS}>{monthLabel(row.month)}</td>
              <td className={CELL_CLASS}>{row.joined}</td>
              <td className={CELL_CLASS}>{row.left}</td>
              {JOINING_HORIZONS.map((horizon) => (
                <td className={`${CELL_CLASS} ${row.within[horizon] === null ? "font-semibold text-slate-500" : ""}`} key={horizon}>
                  {gone(row.within[horizon])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-slate-200 @xl:hidden">
        {months.map((row) => (
          <li className="px-4 py-3" key={row.month}>
            <p className="text-[14px] font-black text-slate-900">{monthLabel(row.month)}</p>
            <CardFigures
              figures={[
                ["Joined", String(row.joined)],
                ["Left so far", String(row.left)],
                ["In the first month", gone(row.within[1])],
                ["Within 3 months", gone(row.within[3])],
                ["Within 6 months", gone(row.within[6])],
              ]}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function LeaverList({ leavers }: { leavers: Leaver[] }) {
  return (
    <ul className="divide-y divide-slate-200 border-l-2 border-orange-500 pl-3">
      {leavers.map((leaver) => (
        <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5" key={leaver.hrId}>
          <span className="min-w-0 flex-1 basis-40">
            <span className="block text-[13px] font-bold text-slate-900">{leaver.name}</span>
            {leaver.jobTitle ? <span className="block text-[11px] font-semibold text-slate-500">{leaver.jobTitle}</span> : null}
          </span>
          <span className="text-[12px] font-semibold tabular-nums text-slate-600">
            {leaver.joinedOn ? `${formatLeftDay(leaver.joinedOn)} to ${formatLeftDay(leaver.leftOn)}` : `Left ${formatLeftDay(leaver.leftOn)}, first day not on record`}
            {leaver.served ? <span className="font-black text-slate-900">{` · ${leaver.served}`}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ManagersTable({ managers }: { managers: ManagerRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const shown = all ? managers : managers.slice(0, MANAGERS_FIRST_SHOWN);
  const toggle = (key: string) => setOpen((current) => (current === key ? null : key));

  const nameButton = (row: ManagerRow, panelId: string) => (
    <button
      className="flex w-full items-start gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
      onClick={() => toggle(row.key)}
      type="button"
      {...rowDetailToggleProps(panelId, open === row.key)}
    >
      <ChevronDown aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 text-orange-500 transition-transform ${open === row.key ? "rotate-180" : ""}`} />
      <span className="min-w-0">
        <span className="block text-[13px] font-black text-slate-900">{row.name}</span>
        {row.managerLeftOn ? <span className="block text-[11px] font-semibold text-slate-500">{employeeLeftLabel({ date: row.managerLeftOn, kind: "left" })}</span> : null}
      </span>
    </button>
  );

  return (
    <>
      <table className="hidden w-full table-fixed border-collapse text-left @xl:table">
        <colgroup>
          <col className="w-[32%]" />
          <col className="w-[12%]" />
          <col className="w-[16%]" />
          <col className="w-[19%]" />
          <col className="w-[21%]" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50">
            {["Manager", "Left", "Team today", "Left within 3 months", "Half had gone by"].map((heading) => (
              <th className={HEAD_CLASS} key={heading} scope="col">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <Fragment key={row.key}>
              <tr className="border-b border-slate-100">
                <td className="px-4 py-3">{nameButton(row, `leavers-${row.key}`)}</td>
                <td className={CELL_CLASS}>{row.left}</td>
                <td className={CELL_CLASS}>{row.here}</td>
                <td className={CELL_CLASS}>{row.withinThreeMonths}</td>
                <td className={CELL_CLASS}>{middle(row.medianDays)}</td>
              </tr>
              {open === row.key ? (
                <TableRowDetail className="px-4" colSpan={5} id={`leavers-${row.key}`}>
                  <LeaverList leavers={row.leavers} />
                </TableRowDetail>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-slate-200 @xl:hidden">
        {shown.map((row) => (
          <li className="px-4 py-3" key={row.key}>
            {nameButton(row, `leavers-card-${row.key}`)}
            <CardFigures
              figures={[
                ["Left", String(row.left)],
                ["Team today", String(row.here)],
                ["Left within 3 months", String(row.withinThreeMonths)],
                ["Half had gone by", middle(row.medianDays)],
              ]}
            />
            {open === row.key ? (
              <div className="mt-3" id={`leavers-card-${row.key}`}>
                <LeaverList leavers={row.leavers} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {managers.length > MANAGERS_FIRST_SHOWN ? (
        <div className="border-t border-slate-200 px-4 py-3">
          <button className={phxButtonGhostClassName} onClick={() => setAll((value) => !value)} type="button">
            {all ? `Show the first ${MANAGERS_FIRST_SHOWN}` : `Show all ${managers.length} managers`}
          </button>
        </div>
      ) : null}
    </>
  );
}

export function LeavingBoard({ data }: { data: LeavingData }) {
  const [line, setLine] = useState(ALL_LINES);
  const view = data.views[line] ?? data.views[ALL_LINES];
  // A tile holds the number alone; its unit goes to the line beneath.
  const [half, halfUnit] = middle(view.medianDays).split(" ");
  const since = formatLeftDay(data.from);
  const joinedSince = view.joiningMonths[0] ? monthLabel(view.joiningMonths[0].month) : since;

  return (
    <div className="min-w-0 max-w-full overflow-x-hidden">
      <PremiumHero
        kicker="Retention & Employee Experience"
        subtitle="How long people stay before they go, by line and by manager."
        title="When People Leave"
      />

      <div aria-label="Line" className="mt-5 flex flex-wrap gap-2" role="group">
        {[ALL_LINES, ...data.lines.map((row) => row.line)].map((option) => (
          <button
            aria-pressed={line === option}
            className={`whitespace-nowrap border px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.1em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
              line === option ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
            }`}
            key={option}
            onClick={() => setLine(option)}
            type="button"
          >
            {option === ALL_LINES ? "All lines" : option}
          </button>
        ))}
      </div>

      {data.withoutLastDay > 0 ? (
        <div className="mt-5 flex items-start gap-3 border border-amber-200 bg-amber-50 px-4 py-3">
          <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p className="text-[12px] font-semibold leading-relaxed text-amber-900">
            {data.withoutLastDay === 1 ? "One person is" : `${data.withoutLastDay} people are`} marked as gone with no last working day, so no figure here counts them.
          </p>
        </div>
      ) : null}

      <div className="mt-5 phx-tiles-5 gap-px bg-slate-200 [--tile-min:9rem]">
        <Tile label="Left" sub={`since ${since}; ${view.here} are here today`} value={String(view.left)} />
        <Tile label="Half had gone by" sub={halfUnit ? `${halfUnit} of service` : "nobody has left"} value={half} />
        <Tile
          label="In the first month"
          sub={view.onFirstDay === 0 ? "nobody on the first day" : `${view.onFirstDay} of them on the first day`}
          value={String(view.withinOneMonth)}
        />
        <Tile
          label="Within 3 months"
          sub={view.withStart > 0 ? `${Math.round((view.withinThreeMonths / view.withStart) * 100)}% of those who left` : "nobody has left"}
          value={String(view.withinThreeMonths)}
        />
        <Tile label="Joined and gone" sub={`of ${view.joined} who joined since ${joinedSince}`} value={String(view.joinedLeft)} />
      </div>

      <Panel icon={Hourglass} note="The first three months are in orange." title="How long they had been here">
        <Bars rows={view.service.map((bar, index) => ({ ...bar, key: bar.label, strong: index < 3 }))} />
      </Panel>

      {line === ALL_LINES ? (
        <Panel icon={Layers} title="By line">
          <LinesTable lines={data.lines} />
        </Panel>
      ) : null}

      <Panel icon={UsersRound} note="The manager on the record when the person left. Press a name to see who left." title="By manager">
        {view.managers.length > 0 ? (
          <ManagersTable key={line} managers={view.managers} />
        ) : (
          <p className="px-4 py-8 text-center text-[13px] font-semibold text-slate-500">Nobody has left this line since {since}.</p>
        )}
      </Panel>

      <Panel icon={UserRoundPlus} note="Of the people who joined each month, how many have gone." title="Who joined, and who stayed">
        <JoiningTable months={view.joiningMonths} />
      </Panel>

      <Panel icon={CalendarDays} title="The month they left in">
        <Bars rows={view.calendar.map((bar) => ({ count: bar.count, key: bar.month, label: monthLabel(bar.month), strong: bar.count > 0 && bar.count === Math.max(...view.calendar.map((other) => other.count)) }))} />
      </Panel>

      <p className="mt-4 text-[12px] font-semibold leading-relaxed text-slate-500">
        Phoenix holds nobody who left before {formatLeftDay(LEAVER_RECORDS_START)}. An offer declined before the first day, and a move from one line to another, are not counted as leaving.
      </p>
    </div>
  );
}
