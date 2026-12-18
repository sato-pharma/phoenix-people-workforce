import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { YounisFilters } from "@/components/younis/younis-filters";
import { cairoTodayIso } from "@/lib/crm/dates";
import type { FieldActivityAccess } from "@/lib/field-activity/access";
import {
  dayMonthLabel,
  gapsText,
  monthLabel,
  resolveYounisQuery,
  visitDaysText,
  visitsPerDay,
  YOUNIS_LIST_LABEL,
  YOUNIS_LISTS,
  younisCallRateNote,
  younisKeyCards,
  younisRowSignal,
  younisKeyText,
  younisSearch,
  younisSummaryLine,
  younisVisitNote,
  younisWhereToLook,
  type YounisCardTone,
  type YounisDay,
  type YounisDoctorRow,
} from "@/lib/younis/rules";
import { loadYounisReport, loadYounisTerritories, type YounisReport } from "@/lib/younis/server";

export const YOUNIS_EXPORT_ROUTE = "/api/admin/younis/export";

type Params = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** This month and the eleven before it — the picker's months, newest first. */
function recentMonths(cairoToday: string): Array<{ value: string; label: string }> {
  const year = Number(cairoToday.slice(0, 4));
  const month = Number(cairoToday.slice(5, 7));
  const out: Array<{ value: string; label: string }> = [];
  for (let back = 0; back < 12; back += 1) {
    const index = year * 12 + (month - 1) - back;
    const value = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
    out.push({ label: monthLabel(value), value });
  }
  return out;
}

/**
 * Younis, shared by the admin page and the portal page. A server component: the sheet is read and drawn here, and
 * the only client part is the filter bar, which builds an address and decides nothing.
 */
export async function YounisScreen({ access, basePath, params }: { access: FieldActivityAccess; basePath: string; params: Params }) {
  const today = cairoTodayIso();
  const raw = { month: first(params.month) || today.slice(0, 7), seat: first(params.seat) };
  const territories = await loadYounisTerritories(access);

  let report: YounisReport | null = null;
  let problem: string | null = null;
  if (raw.seat) {
    const parsed = resolveYounisQuery(raw, today);
    if (!parsed.ok) problem = parsed.reason;
    else {
      report = await loadYounisReport(access, parsed.query);
      if (!report) problem = "That rep is not in your team.";
    }
  }

  return (
    <div className="space-y-5">
      <section className={`${adminPanelClassName} p-5 sm:p-6`}>
        <YounisFilters
          basePath={basePath}
          exportHref={report ? `${YOUNIS_EXPORT_ROUTE}?${younisSearch(report.query)}` : null}
          initial={raw}
          months={recentMonths(today)}
          territories={territories.map((entry) => ({ label: `${entry.repNames} — ${entry.territory}`, value: entry.seatId }))}
        />
      </section>

      {problem ? <p className="border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-semibold text-rose-800">{problem}</p> : null}

      {!raw.seat ? (
        <p className="border border-slate-200 bg-white px-5 py-6 text-sm text-slate-600">
          Choose a rep and a month, then press Show the month. Every doctor on the list appears against every day, with the visit
          days, the frequency (Exact, Below, Above) and the days between them. Excel downloads the same sheet.
        </p>
      ) : null}

      {report ? <SheetBody report={report} /> : null}
    </div>
  );
}

/*
 * The screen lays out like the Excel sheet (owner, 18 Dec 2026: "I want the front UI in the system to look exactly
 * as the sheet"), in Phoenix's own identity (his answer the same day: "it will follow the Phoenix identity, but the
 * colors used to illustrating highlights ... to be the red and green"): the masthead with "Where to look", the six key
 * cards on one strip, ONE table holding PM and AM with the List and Grade columns, the ticks, the zebra, each list's
 * visits per day under the table, then the month's figures and the key. The frame is the shell's black header and
 * orange hairline with Phoenix ink; colour is kept for what it signals — red, green and amber on a doctor and a figure,
 * and the double and chain visits' own grounds. Two things differ from the sheet, both forced by the fits-the-screen
 * golden rule: Doctor, Speciality and Brick share one cell, and the visit days and the note sit inside the cells
 * beside them, so a 31-day month fits with no sideways scroll; a phone gets one card per doctor in the same colours.
 */

/** The key cards' ink — the sheet's cardInk. */
const CARD_INK: Record<YounisCardTone, string> = {
  bad: "text-[#B3261E]",
  good: "text-[#116B3A]",
  muted: "text-[#475569]",
  plain: "text-[#0D1015]",
  warn: "text-[#8A5A00]",
};
/** A doctor's own ink — the sheet's signalInk: plain is the house ink, never a colour. */
const ROW_INK: Record<YounisCardTone, string> = { ...CARD_INK, plain: "text-black" };
/** The bar down a marked row's name — the sheet's thick left border in the signal's ink. */
const ROW_BAR: Record<YounisCardTone, string> = {
  bad: "border-l-[#B3261E]",
  good: "border-l-[#116B3A]",
  muted: "border-l-transparent",
  plain: "border-l-transparent",
  warn: "border-l-[#8A5A00]",
};
/** "Frequency" on a marked row wears the house status tint. */
const ROW_TINT: Record<YounisCardTone, string> = { bad: "bg-[#FBE4E1]", good: "bg-[#E3F2E8]", muted: "", plain: "", warn: "bg-[#FCF1DC]" };

function gradeInk(grade: string): string {
  if (grade === "A") return "text-[#0D1015]";
  if (grade === "B") return "text-[#334155]";
  return "text-[#475569]";
}

/** A tick's ground and ink — Phoenix ink for a visit, the sheet's YOUNIS_KIND_FILL for double and chain, amber for "back inside a week". */
function tickLook(row: YounisDoctorRow, iso: string): string {
  const close = row.closeDays.includes(iso);
  const kind = row.dayKinds[iso] ?? "single";
  if (kind === "double" || kind === "chain") {
    const ground = kind === "double" ? "bg-[#4338CA]" : "bg-[#0F766E]";
    return `${ground} text-white ${close ? "outline outline-2 -outline-offset-2 outline-[#F59E0B]" : ""}`;
  }
  return close ? "bg-[#FCF1DC] text-[#8A5A00]" : "bg-[#0D1015] text-white";
}

function visitPopoverId(rowIndex: number, iso: string): string {
  return `younis-visit-${rowIndex}-${iso}`;
}

/**
 * One day's square. A visit is a button: pressing it (or a tap on a phone) opens the visit — the same words as the
 * sheet's pop-up; a day with no visit is the zebra or the grey rest ground.
 */
function DayTick({ row, rowIndex, day, compact }: { row: YounisDoctorRow; rowIndex: number; day: YounisDay; compact?: boolean }) {
  const count = row.byDay[day.iso] ?? 0;
  const height = compact ? "h-6" : "h-[22px]";
  if (count === 0) return <span aria-hidden className={`block ${height} w-full ${day.working ? "" : "bg-[#F1F5F9]"}`} />;
  const label = `${dayMonthLabel(day.iso)}${count > 1 ? ` · ${count} visits` : ""} — open the visit`;
  const hasNote = (row.dayVisits[day.iso] ?? []).length > 0;
  const look = `flex ${height} w-full items-center justify-center text-[11px] font-bold leading-none ${tickLook(row, day.iso)}`;
  const mark = count > 1 ? count : "✓";
  if (!hasNote) {
    return (
      <span aria-label={label} className={look} role="img">
        {mark}
      </span>
    );
  }
  return (
    <button aria-label={label} className={`${look} cursor-pointer hover:brightness-110 focus-visible:outline-2 focus-visible:outline-[#F97316]`} popoverTarget={visitPopoverId(rowIndex, day.iso)} type="button">
      {mark}
    </button>
  );
}

/** Every tick's pop-up, drawn once and opened by the tick on either layout. */
function VisitPopovers({ rows, days }: { rows: readonly YounisDoctorRow[]; days: readonly YounisDay[] }) {
  return (
    <>
      {rows.flatMap((row, rowIndex) =>
        days.flatMap((day) => {
          const blocks = younisVisitNote(row.dayVisits[day.iso] ?? []);
          if (blocks.length === 0) return [];
          const id = visitPopoverId(rowIndex, day.iso);
          return [
            <div
              className="m-auto max-h-[80vh] w-[min(92vw,26rem)] overflow-y-auto border border-[#F9731638] border-t-[3px] border-t-[#F97316] bg-white p-0 text-left text-[13px] text-[#1A1A1A] backdrop:bg-black/30"
              id={id}
              key={id}
              popover="auto"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[#F9731638] px-4 py-2.5">
                <p className="min-w-0 break-words font-bold text-black">
                  <bdi>{row.name}</bdi>
                </p>
                <button className="shrink-0 text-xs font-bold text-[#C2410C] hover:underline" popoverTarget={id} popoverTargetAction="hide" type="button">
                  Close
                </button>
              </div>
              <div className="space-y-3 px-4 py-3">
                {blocks.map((block) => (
                  <div key={block.title}>
                    <p className="font-bold text-[#0D1015]">{block.title}</p>
                    <p className="mt-1 whitespace-pre-line break-words leading-snug" dir="auto">
                      {block.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>,
          ];
        }),
      )}
    </>
  );
}

/** The masthead: the title, "Where to look" on the line under it, and the provenance at the right. */
function Masthead({ report }: { report: YounisReport }) {
  const { month, territory } = report;
  const lines = YOUNIS_LISTS.map((list) => ({ items: younisWhereToLook(report.rows, list, month.inProgress), list })).filter((line) => line.items.length > 0);
  return (
    <header className="border-b-2 border-[#F97316] px-4 pb-3 pt-4 sm:px-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 items-end gap-5">
          <h2 className="min-w-0 break-words text-lg font-bold leading-tight text-[#0D1015] sm:text-xl">
            {territory.repNames} — {monthLabel(month.month)}
          </h2>
        </div>
        <p className="text-[11px] leading-snug text-[#475569] sm:text-right">
          {territory.territory}
          <br />
          {month.inProgress ? `Month still running, through ${dayMonthLabel(report.cairoToday)}` : "Month closed"}
        </p>
      </div>
      {lines.length > 0 ? (
        <p className="mt-2 break-words text-[12px] leading-relaxed">
          <span className="mr-2 font-bold uppercase tracking-[0.08em] text-[#475569]">Where to look</span>
          {lines.map((line, lineIndex) => (
            <span className={lineIndex ? "ml-5" : ""} key={line.list}>
              <span className="mr-1.5 font-bold text-[#0D1015]">{line.list}</span>
              {line.items.map((item, index) => (
                <span key={item.key}>
                  {index ? <span className="text-[#475569]"> · </span> : null}
                  <span className={`font-bold tabular-nums ${CARD_INK[item.tone]}`}>{item.count}</span> <span className="text-[#1A1A1A]">{item.text}</span>
                </span>
              ))}
            </span>
          ))}
          <span className="ml-5 text-[#475569]">figures and key under the table</span>
        </p>
      ) : null}
    </header>
  );
}

/** The six key cards on one ruled strip, the lead block first — as on the sheet. */
function KeyCards({ report }: { report: YounisReport }) {
  const cards = younisKeyCards(report.summaries, report.callRate, report.month.inProgress);
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7">
      <div className="col-span-2 border-b border-[#F9731638] px-4 py-2.5 sm:col-span-3 lg:col-span-1 lg:border-r">
        <p className="text-[13px] font-bold text-[#0D1015]">Key figures</p>
        <p className="mt-0.5 text-[11px] leading-snug text-[#475569]">
          {monthLabel(report.month.month)}
          {report.month.inProgress ? ", so far" : ""}
        </p>
        <p className="text-[11px] leading-snug text-[#475569]">{younisCallRateNote(report.callRate)}</p>
      </div>
      {cards.map((card) => (
        <div className={`min-w-0 border-b border-r border-[#F9731638] px-4 py-2.5 ${card.list === "AM" ? "lg:border-r-[#0D1015]" : ""}`} key={card.key}>
          <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#475569]">{card.label}</p>
          <p className={`mt-1 text-[22px] font-bold leading-none tabular-nums ${CARD_INK[card.tone]}`}>{card.value}</p>
          <p className="mt-1.5 break-words text-[11px] leading-snug text-[#1A1A1A]">{card.caption}</p>
        </div>
      ))}
    </div>
  );
}

/** The shell draws the header black and the grid orange on every table; the cells add only their weight. */
const HEAD_CELL = "border font-bold";
/** A named column breaks inside a word rather than spill when the screen is narrow; a day's two letters never break. */
const HEAD_NAMED = `${HEAD_CELL} [overflow-wrap:anywhere]`;

/** Desktop: the sheet's table. Every column is a share of the width, so a 31-day month fits with no sideways scroll. */
function SheetTable({ report }: { report: YounisReport }) {
  const { days, rows } = report;
  const dayShare = 50 / Math.max(1, days.length);
  return (
    <div className="hidden lg:block">
      <table className="w-full table-fixed border-collapse text-left text-[12.5px] text-[#1A1A1A]">
        <colgroup>
          <col style={{ width: "14%" }} />
          <col style={{ width: "4%" }} />
          <col style={{ width: "4%" }} />
          {days.map((day) => (
            <col key={day.iso} style={{ width: `${dayShare}%` }} />
          ))}
          <col style={{ width: "4%" }} />
          <col style={{ width: "5%" }} />
          <col style={{ width: "11.5%" }} />
          <col style={{ width: "7.5%" }} />
        </colgroup>
        <thead>
          <tr>
            <th className={`${HEAD_NAMED} px-2 py-1.5 text-[12px]`}>Doctor</th>
            <th className={`${HEAD_NAMED} px-0 py-1.5 text-center text-[10.5px]`}>List</th>
            <th className={`${HEAD_NAMED} px-0 py-1.5 text-center text-[10.5px]`}>Grade</th>
            {days.map((day) => (
              <th className={`${HEAD_CELL} px-0 py-1 text-center leading-tight ${day.working ? "" : "opacity-55"}`} key={day.iso}>
                <span className="block text-[10.5px] tabular-nums">{day.day}</span>
                <span className="block text-[9.5px]">{day.weekday.slice(0, 2)}</span>
              </th>
            ))}
            <th className={`${HEAD_NAMED} px-0 py-1.5 text-center text-[10.5px]`}>Visits</th>
            <th className={`${HEAD_NAMED} px-0 py-1.5 text-center text-[10.5px]`}>Planned</th>
            <th className={`${HEAD_NAMED} px-2 py-1.5 text-[12px]`}>Frequency</th>
            <th className={`${HEAD_NAMED} px-2 py-1.5 text-[11px] leading-tight`}>Days between</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => {
            const signal = younisRowSignal(row, report.month.inProgress);
            const zebra = rowIndex % 2 === 1 ? "bg-[#F8FAFC]" : "bg-white";
            return (
              <tr className={`align-middle ${zebra}`} key={row.customerId}>
                <td className={`break-words border border-[#F9731638] px-2 py-1 ${signal.marked ? `border-l-4 ${ROW_BAR[signal.tone]}` : ""}`}>
                  <p className={`font-bold leading-snug ${ROW_INK[signal.tone]}`}>
                    <bdi>{row.name}</bdi>
                  </p>
                  <p className="text-[11px] leading-snug">
                    {row.speciality ? <span className="text-[#475569]">{row.speciality}</span> : null}
                    {row.speciality ? <span className="text-[#475569]"> · </span> : null}
                    <bdi className="text-[#475569]">{row.brick}</bdi>
                  </p>
                </td>
                <td className="border border-[#F9731638] text-center font-bold text-[#0D1015]">{row.list}</td>
                <td className={`border border-[#F9731638] text-center font-bold ${gradeInk(row.grade)}`}>{row.grade}</td>
                {days.map((day) => (
                  <td className={`border border-[#F9731638] p-0 ${day.working ? "" : "bg-[#F1F5F9]"}`} key={day.iso}>
                    <DayTick day={day} row={row} rowIndex={rowIndex} />
                  </td>
                ))}
                <td className={`border border-[#F9731638] text-center font-bold tabular-nums ${ROW_INK[signal.tone]}`}>{row.visits}</td>
                <td className="border border-[#F9731638] text-center tabular-nums">{row.target ?? ""}</td>
                <td className={`break-words border border-[#F9731638] px-2 py-1 ${signal.marked ? ROW_TINT[signal.tone] : ""}`}>
                  <p className={`font-bold leading-snug ${ROW_INK[signal.tone]}`}>{row.resultLabel}</p>
                  {row.note ? <p className="mt-0.5 text-[11px] font-normal leading-snug text-[#1A1A1A]">{row.note}</p> : null}
                </td>
                <td className={`break-words border border-[#F9731638] px-2 py-1 ${row.closeRepeats > 0 ? "font-bold text-[#8A5A00]" : ""}`}>{gapsText(row.gaps)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          {/* A gap above the per-day rows: an empty row, so it is no hand-written panel row. */}
          <tr aria-hidden className="h-3" />
          {YOUNIS_LISTS.map((list) => {
            const perDay = visitsPerDay(rows, list);
            return (
              <tr key={list}>
                <th className="px-2 py-1 text-right text-[12px] font-bold text-[#0D1015]" colSpan={3} scope="row">
                  {YOUNIS_LIST_LABEL[list]} — visits that day
                </th>
                {days.map((day) => {
                  // A lived field day with no visit at all is the one figure on this row that must be seen: a red 0.
                  const idle = day.working && !day.ahead && !perDay[day.iso];
                  return (
                    <td
                      className={`border-y border-[#F97316] py-1 text-center text-[11px] font-bold tabular-nums ${idle ? "text-[#B3261E]" : "text-[#0D1015]"} ${day.working ? "" : "bg-[#F1F5F9]"}`}
                      key={day.iso}
                    >
                      {idle ? 0 : (perDay[day.iso] ?? "")}
                    </td>
                  );
                })}
                <td className="border-b-4 border-t border-double border-[#F97316] py-1 text-center text-[13px] font-bold tabular-nums text-[#0D1015]">
                  {report.summaries[list].visits}
                </td>
                <td colSpan={3} />
              </tr>
            );
          })}
        </tfoot>
      </table>
    </div>
  );
}

/** Phone and tablet: one card per doctor in the sheet's order and colours, the month as a strip of tappable days. */
function SheetCards({ report }: { report: YounisReport }) {
  const { days, rows } = report;
  return (
    <ul className="lg:hidden">
      {rows.map((row, rowIndex) => {
        const signal = younisRowSignal(row, report.month.inProgress);
        return (
          <li
            className={`space-y-2 border-b border-[#F9731638] px-4 py-3 ${rowIndex % 2 === 1 ? "bg-[#F8FAFC]" : "bg-white"} ${signal.marked ? `border-l-4 ${ROW_BAR[signal.tone]}` : ""}`}
            key={row.customerId}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={`break-words font-bold leading-snug ${ROW_INK[signal.tone]}`}>
                  <bdi>{row.name}</bdi>
                </p>
                <p className="break-words text-[12px] leading-snug">
                  <span className="font-bold text-[#0D1015]">{row.list}</span>
                  {row.grade ? <span className={`font-bold ${gradeInk(row.grade)}`}> · Grade {row.grade}</span> : null}
                  {row.speciality ? <span className="text-[#475569]"> · {row.speciality}</span> : null}
                  <span className="text-[#475569]">
                    {" · "}
                    <bdi>{row.brick}</bdi>
                  </span>
                </p>
              </div>
              <p className="shrink-0 text-right leading-none">
                <span className={`text-xl font-bold tabular-nums ${ROW_INK[signal.tone]}`}>{row.visits}</span>
                <span className="text-[12px] text-[#475569]">{row.target !== null ? ` of ${row.target}` : ""}</span>
                <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.06em] text-[#475569]">visits</span>
              </p>
            </div>
            <div className="flex gap-px border border-[#F9731638] bg-[#F9731638]">
              {days.map((day) => (
                <span className={`min-w-0 flex-1 ${day.working ? "bg-white" : "bg-[#F1F5F9]"}`} key={day.iso}>
                  <DayTick compact day={day} row={row} rowIndex={rowIndex} />
                </span>
              ))}
            </div>
            <p className={`inline-block text-[12px] font-bold ${signal.marked ? `px-1.5 py-0.5 ${ROW_TINT[signal.tone]}` : ""} ${ROW_INK[signal.tone]}`}>{row.resultLabel}</p>
            {row.visits > 0 ? <p className="break-words text-[12px] text-[#1A1A1A]">{visitDaysText(row)}</p> : null}
            {row.gaps.length > 0 ? (
              <p className={`text-[12px] ${row.closeRepeats > 0 ? "font-bold text-[#8A5A00]" : "text-[#1A1A1A]"}`}>Days between: {gapsText(row.gaps)}</p>
            ) : null}
            {row.note ? <p className="break-words text-[12px] text-[#475569]">{row.note}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Under the table, as on the sheet: each list's month in one line, who waits for validation, and the key. */
function Figures({ report }: { report: YounisReport }) {
  const lines = [
    ...YOUNIS_LISTS.map((list) => ({ emphasis: true, text: younisSummaryLine(list, report.summaries[list]) })),
    ...YOUNIS_LISTS.filter((list) => report.waitingForValidation[list] > 0).map((list) => ({
      emphasis: false,
      text: `${report.waitingForValidation[list]} ${YOUNIS_LIST_LABEL[list]} are waiting for validation — not on this sheet, and their visits count in nothing until they are validated.`,
    })),
    { emphasis: false, text: younisKeyText() },
    ...(report.holidaysUnread ? [{ emphasis: false, text: "The holiday calendar could not be read, so a holiday may show as a working day." }] : []),
  ];
  return (
    <div className="space-y-1.5 px-4 py-4 sm:px-5">
      {lines.map((line) => (
        <p className={`break-words border-l-4 border-[#F97316] pl-3 text-[13px] leading-snug ${line.emphasis ? "font-bold text-[#0D1015]" : "text-[#1A1A1A]"}`} key={line.text}>
          {line.text}
        </p>
      ))}
    </div>
  );
}

function SheetBody({ report }: { report: YounisReport }) {
  return (
    <section className="border border-[#F9731638] bg-white">
      <Masthead report={report} />
      <KeyCards report={report} />
      {report.rows.length > 0 ? (
        <>
          <SheetTable report={report} />
          <SheetCards report={report} />
          <VisitPopovers days={report.days} rows={report.rows} />
        </>
      ) : (
        <p className="px-4 py-5 text-[13px] italic text-[#475569] sm:px-5">No validated doctor on this territory&apos;s list this month.</p>
      )}
      <Figures report={report} />
    </section>
  );
}
