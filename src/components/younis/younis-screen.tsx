import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { YounisFilters } from "@/components/younis/younis-filters";
import { cairoTodayIso } from "@/lib/crm/dates";
import type { FieldActivityAccess } from "@/lib/field-activity/access";
import {
  CLOSE_REPEAT_DAYS,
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
  younisSearch,
  younisVisitNote,
  younisWhereToLook,
  type YounisCardTone,
  type YounisDay,
  type YounisDoctorRow,
  type YounisKeyCard,
  type YounisList,
  type YounisVisitKind,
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
          days, the visits against the grade and the days between them. Excel downloads the same sheet.
        </p>
      ) : null}

      {report ? <SheetBody report={report} /> : null}
    </div>
  );
}

const CARD_INK: Record<YounisCardTone, string> = {
  bad: "text-rose-700",
  good: "text-emerald-700",
  muted: "text-slate-400",
  plain: "text-slate-900",
  warn: "text-amber-700",
};

/** One key figure: what it measures, the figure, and what it is made of. Flat, square, no fill. */
function KeyCard({ card }: { card: YounisKeyCard }) {
  return (
    <div className={`min-w-0 bg-white px-4 py-3.5 ${card.list === "AM" && card.measure !== "Call rate" ? "lg:border-r lg:border-slate-300" : ""}`}>
      <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-slate-500">{card.label}</p>
      <p className={`mt-1.5 text-[1.7rem] font-black leading-none tabular-nums tracking-tight ${CARD_INK[card.tone]}`}>{card.value}</p>
      <p className="mt-2 break-words text-xs leading-snug text-slate-600">{card.caption}</p>
    </div>
  );
}

/**
 * The six key figures side by side — coverage, frequency and call rate, PM beside AM — the same cards the Excel
 * sheet carries above its grid. Two to a row on a phone so each PM keeps its AM next to it; one row on a desktop.
 */
function KeyCards({ report }: { report: YounisReport }) {
  const cards = younisKeyCards(report.summaries, report.callRate, report.month.inProgress);
  const waiting = YOUNIS_LISTS.filter((list) => report.waitingForValidation[list] > 0);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-900">Key figures</p>
        <p className="text-xs text-slate-500">{younisCallRateNote(report.callRate)}</p>
      </div>
      <div className="grid grid-cols-2 gap-px border border-t-[3px] border-slate-200 border-t-slate-900 bg-slate-200 lg:grid-cols-6">
        {cards.map((card) => (
          <KeyCard card={card} key={card.key} />
        ))}
      </div>
      <WhereToLook report={report} />
      {waiting.map((list) => {
        const count = report.waitingForValidation[list];
        return (
          <p className="text-xs text-slate-500" key={list}>
            {YOUNIS_LIST_LABEL[list]}: {count} more {count === 1 ? "is" : "are"} waiting for validation — not on this sheet, and counted in
            nothing until validated.
          </p>
        );
      })}
    </div>
  );
}

/** "Where to look": each list's counts behind the colours, worst first, the count in its own ink. */
function WhereToLook({ report }: { report: YounisReport }) {
  const lines = YOUNIS_LISTS.map((list) => ({ items: younisWhereToLook(report.rows, list, report.month.inProgress), list })).filter((line) => line.items.length > 0);
  if (lines.length === 0) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1.5 border-l-[3px] border-slate-900 bg-slate-50 px-3.5 py-2.5 text-sm">
      <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-slate-500">Where to look</span>
      {lines.map((line) => (
        <span className="min-w-0 break-words" key={line.list}>
          <span className="mr-2 font-black text-slate-900">{line.list}</span>
          {line.items.map((item, index) => (
            <span key={item.key}>
              {index ? <span className="text-slate-300"> · </span> : null}
              <span className={`font-black tabular-nums ${CARD_INK[item.tone]}`}>{item.count}</span> <span className="text-slate-700">{item.text}</span>
            </span>
          ))}
        </span>
      ))}
    </div>
  );
}

/** The signal's ink for a doctor's own text; plain is the page's ink. */
const ROW_INK: Record<YounisCardTone, string> = { ...CARD_INK, muted: "text-slate-500", plain: "text-slate-900" };
/** The highlight bar down the row's edge — only marked rows wear a colour; the rest keep the space, so nothing shifts. */
const ROW_BAR: Record<YounisCardTone, string> = {
  bad: "border-l-rose-600",
  good: "border-l-emerald-600",
  muted: "border-l-transparent",
  plain: "border-l-transparent",
  warn: "border-l-amber-500",
};
/** The "against grade" chip's ground on a marked row. */
const ROW_CHIP: Record<YounisCardTone, string> = { bad: "bg-rose-50", good: "bg-emerald-50", muted: "", plain: "", warn: "bg-amber-50" };

function gradeInk(grade: string): string {
  if (grade === "A") return "font-black text-slate-900";
  if (grade === "B") return "font-bold text-blue-700";
  return "font-semibold text-slate-500";
}

/** Speciality in the brand blue, the grade by its weight, the brick quiet — colour that sorts, not decoration. */
function Facts({ row }: { row: YounisDoctorRow }) {
  return (
    <p className="break-words text-xs leading-snug text-slate-500">
      {row.speciality ? <span className="font-semibold text-blue-700">{row.speciality}</span> : null}
      {row.speciality && row.grade ? " · " : null}
      {row.grade ? <span className={gradeInk(row.grade)}>Grade {row.grade}</span> : null}
      {row.speciality || row.grade ? " · " : null}
      <bdi>{row.brick}</bdi>
    </p>
  );
}

function ResultChip({ row, inProgress }: { row: YounisDoctorRow; inProgress: boolean }) {
  const signal = younisRowSignal(row, inProgress);
  return (
    <span className={`inline-block text-xs font-bold ${signal.marked ? `px-1.5 py-0.5 ${ROW_CHIP[signal.tone]}` : ""} ${signal.tone === "plain" ? "text-slate-700" : ROW_INK[signal.tone]}`}>
      {row.resultLabel}
    </span>
  );
}

/** A double visit is indigo, a chain teal — the same two grounds as the Excel sheet; a visit made alone stays ink. */
const KIND_GROUND: Record<YounisVisitKind, string | null> = { chain: "bg-teal-700", double: "bg-indigo-600", product_manager: null, single: null };

/**
 * One day's square: a visit is ink, a double indigo, a chain teal, and a visit back inside a week amber (a frame on a
 * double or a chain); two on a day carry the number. Pointing at it says the time, who went and what the rep wrote.
 */
function DayMark({ row, day, compact }: { row: YounisDoctorRow; day: YounisDay; compact?: boolean }) {
  const count = row.byDay[day.iso] ?? 0;
  const ground = !day.working ? "bg-slate-100" : "bg-white";
  if (count === 0) return <span aria-hidden className={`block ${compact ? "h-3" : "h-5"} w-full ${ground}`} />;
  const close = row.closeDays.includes(day.iso);
  const kind = KIND_GROUND[row.dayKinds[day.iso] ?? "single"];
  const fill = kind ?? (close ? "bg-amber-500" : "bg-slate-900");
  const frame = kind && close ? "outline outline-2 -outline-offset-2 outline-amber-400" : "";
  const said = younisVisitNote(row.dayVisits[day.iso] ?? [])
    .map((block) => `${block.title}\n${block.body}`)
    .join("\n\n");
  return (
    <span
      className={`flex ${compact ? "h-3" : "h-5"} w-full items-center justify-center text-[10px] font-black leading-none text-white ${fill} ${frame}`}
      title={said || `${dayMonthLabel(day.iso)}${count > 1 ? ` · ${count} visits` : ""}${close ? ` · back inside ${CLOSE_REPEAT_DAYS} days` : ""}`}
    >
      {count > 1 && !compact ? count : null}
    </span>
  );
}

function ListSection({ report, list }: { report: YounisReport; list: YounisList }) {
  const rows = report.rows.filter((row) => row.list === list);
  const { days } = report;
  const perDay = visitsPerDay(rows, list);
  const dayShare = 56 / Math.max(1, days.length);
  if (rows.length === 0) {
    return (
      <section className={adminPanelClassName}>
        <h3 className="border-b border-slate-200 px-5 py-4 text-base font-black text-slate-900 sm:px-6">{YOUNIS_LIST_LABEL[list]}</h3>
        <p className="px-5 py-5 text-sm text-slate-600 sm:px-6">No validated {list === "PM" ? "doctor" : "account"} on this list this month.</p>
      </section>
    );
  }
  return (
    <section className={adminPanelClassName}>
      <h3 className="border-b border-slate-200 px-5 py-4 text-base font-black text-slate-900 sm:px-6">
        {YOUNIS_LIST_LABEL[list]} <span className="font-semibold text-slate-500">· {rows.length}</span>
      </h3>

      {/* Desktop: the grid. Every column is a share of the width, so a 31-day month fits with no sideways scroll. */}
      <div className="hidden lg:block">
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <colgroup>
            <col style={{ width: "19%" }} />
            {days.map((day) => (
              <col key={day.iso} style={{ width: `${dayShare}%` }} />
            ))}
            <col style={{ width: "4%" }} />
            <col style={{ width: "12%" }} />
            <col style={{ width: "9%" }} />
          </colgroup>
          <thead className="bg-slate-900 text-white">
            <tr>
              <th className="px-3 py-2 text-[11px] font-bold uppercase tracking-[0.12em]">Doctor · brick</th>
              {days.map((day) => (
                <th className={`px-0 py-1.5 text-center leading-tight ${day.working ? "" : "bg-slate-700"} ${day.ahead ? "text-slate-400" : ""}`} key={day.iso}>
                  <span className="block text-[11px] font-black tabular-nums">{day.day}</span>
                  <span className="block text-[9px] font-semibold uppercase">{day.weekday.slice(0, 2)}</span>
                </th>
              ))}
              <th className="px-1 py-2 text-center text-[11px] font-bold uppercase tracking-[0.08em]">Visits</th>
              <th className="px-2 py-2 text-[11px] font-bold uppercase tracking-[0.12em]">Against grade</th>
              <th className="px-2 py-2 text-[11px] font-bold uppercase tracking-[0.12em]">Days between</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const signal = younisRowSignal(row, report.month.inProgress);
              return (
              <tr className={`border-t border-slate-100 align-middle ${index % 2 ? "bg-slate-50" : "bg-white"}`} key={row.customerId}>
                <td className={`break-words border-l-[3px] px-3 py-2 ${ROW_BAR[signal.tone]}`}>
                  <p className={`font-bold leading-snug ${ROW_INK[signal.tone]}`}>
                    <bdi>{row.name}</bdi>
                  </p>
                  <Facts row={row} />
                </td>
                {days.map((day) => (
                  <td className="border-l border-slate-100 p-0.5" key={day.iso}>
                    <DayMark day={day} row={row} />
                  </td>
                ))}
                <td className={`border-l border-slate-100 px-1 py-2 text-center font-black tabular-nums ${ROW_INK[signal.tone]}`}>{row.visits}</td>
                <td className="break-words px-2 py-2">
                  <ResultChip inProgress={report.month.inProgress} row={row} />
                  {row.note ? <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{row.note}</p> : null}
                </td>
                <td className={`break-words px-2 py-2 text-xs ${row.closeRepeats > 0 ? "font-bold text-amber-700" : "text-slate-700"}`}>{gapsText(row.gaps)}</td>
              </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-900 bg-white">
              <td className="px-3 py-2 text-right text-xs font-bold text-slate-700">Visits that day</td>
              {days.map((day) => {
                // A lived field day with no visit at all reads a red 0 — the one figure on this row that must be seen.
                const idle = day.working && !day.ahead && !perDay[day.iso];
                return (
                  <td className={`px-0 py-2 text-center text-[11px] font-black tabular-nums ${idle ? "text-rose-600" : "text-slate-900"} ${day.working ? "" : "bg-slate-100"}`} key={day.iso}>
                    {idle ? 0 : (perDay[day.iso] ?? "")}
                  </td>
                );
              })}
              <td className="px-1 py-2 text-center font-black tabular-nums text-slate-900">{report.summaries[list].visits}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Phone and tablet: one card per doctor, the month as a strip of days. */}
      <ul className="divide-y divide-slate-100 lg:hidden">
        {rows.map((row) => {
          const signal = younisRowSignal(row, report.month.inProgress);
          return (
          <li className={`space-y-2 border-l-4 px-4 py-3.5 ${ROW_BAR[signal.tone]}`} key={row.customerId}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={`break-words font-bold ${ROW_INK[signal.tone]}`}>
                  <bdi>{row.name}</bdi>
                </p>
                <Facts row={row} />
              </div>
              <p className="shrink-0 text-right">
                <span className={`block text-xl font-black tabular-nums ${ROW_INK[signal.tone]}`}>{row.visits}</span>
                <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">visits</span>
              </p>
            </div>
            <div aria-label={`Visit days: ${visitDaysText(row) || "none"}`} className="flex gap-px" role="img">
              {days.map((day) => (
                <span className="min-w-0 flex-1" key={day.iso}>
                  <DayMark compact day={day} row={row} />
                </span>
              ))}
            </div>
            <ResultChip inProgress={report.month.inProgress} row={row} />
            {row.visits > 0 ? <p className="break-words text-xs text-slate-700">{visitDaysText(row)}</p> : null}
            {row.gaps.length > 0 ? (
              <p className={`text-xs ${row.closeRepeats > 0 ? "font-bold text-amber-700" : "text-slate-600"}`}>Days between: {gapsText(row.gaps)}</p>
            ) : null}
            {row.note ? <p className="break-words text-xs text-slate-500">{row.note}</p> : null}
          </li>
          );
        })}
      </ul>
    </section>
  );
}

function SheetBody({ report }: { report: YounisReport }) {
  const { month, territory } = report;
  const through = month.inProgress ? `running, through ${dayMonthLabel(report.cairoToday)}` : "closed";
  return (
    <div className="space-y-5">
      <section className={adminPanelClassName}>
        <header className="space-y-5 px-5 py-5 sm:px-6">
          <div>
            <h2 className="text-lg font-black tracking-tight text-slate-900">{territory.repNames}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {territory.territory} · {monthLabel(month.month)} · {through}
            </p>
          </div>
          <KeyCards report={report} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-3 bg-slate-900" /> A counted visit (a number: two or more that day)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-3 bg-indigo-600" /> Double visit
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-3 bg-teal-700" /> Chain visit
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-3 bg-amber-500" /> Back inside {CLOSE_REPEAT_DAYS} days
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-3 border border-slate-200 bg-slate-100" /> Thursday, Friday or a national holiday
            </span>
            <span>Pharmacies are not on this sheet.</span>
            {report.holidaysUnread ? <span className="font-semibold text-amber-700">The holiday calendar could not be read.</span> : null}
          </div>
        </header>
      </section>

      {YOUNIS_LISTS.map((list) => (
        <ListSection key={list} list={list} report={report} />
      ))}
    </div>
  );
}
