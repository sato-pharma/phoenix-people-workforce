import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { YounisFilters } from "@/components/younis/younis-filters";
import { UPRIGHT_NAME } from "@/components/ui/upright-name";
import { YounisTeamExport } from "@/components/younis/younis-team-export";
import { YounisTeamTabsBar } from "@/components/younis/younis-team-tabs";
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
  YOUNIS_TEAM_MAX,
  younisCallRateNote,
  younisKeyCards,
  younisRowSignal,
  younisKeyText,
  younisSearch,
  younisSummaryLine,
  younisTeamTabs,
  younisRepTabLabel,
  younisVisitNote,
  younisDroppedLine,
  younisIdleDay,
  younisWhereToLook,
  type YounisCardTone,
  type YounisDay,
  type YounisDoctorRow,
} from "@/lib/younis/rules";
import { loadYounisReport, loadYounisTerritories, readsOwnYounis, type YounisReport } from "@/lib/younis/server";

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
  const territories = await loadYounisTerritories(access);
  // A rep has one month to read, his own, so it opens at once: no rep to pick, no team tabs, no team file.
  const own = readsOwnYounis(access);
  const noTerritory = own && territories.length === 0;
  const raw = { month: first(params.month) || today.slice(0, 7), seat: first(params.seat) || (own ? (territories[0]?.seatId ?? "") : "") };
  // A District Manager's tabs are his team; everyone wider walks line → region → area → rep (owner, 18 Dec 2026).
  const tabs = younisTeamTabs(territories, { area: first(params.area), line: first(params.line), region: first(params.region), seat: raw.seat }, { flatTeam: access.role === "District Manager" });
  const teamLines = new Set(tabs.team.map((entry) => entry.lineName ?? "")).size > 1;

  let report: YounisReport | null = null;
  let problem: string | null = null;
  if (raw.seat) {
    const parsed = resolveYounisQuery(raw, today);
    if (!parsed.ok) problem = parsed.reason;
    else {
      report = await loadYounisReport(access, parsed.query);
      if (!report) problem = own ? "That is not your territory." : "That rep is not in your team.";
    }
  }

  return (
    <div className="space-y-5">
      {noTerritory ? null : (
        <section className={`${adminPanelClassName} p-5 sm:p-6`}>
          <YounisFilters
            basePath={basePath}
            exportHref={report ? `${YOUNIS_EXPORT_ROUTE}?${younisSearch(report.query)}` : null}
            initial={raw}
            months={recentMonths(today)}
            pickRep={!own || territories.length > 1}
            territories={territories.map((entry) => ({ label: `${entry.repNames} — ${entry.territory}`, value: entry.seatId }))}
          />
          {own ? null : (
            <div className="mt-5 space-y-4 border-t border-slate-200 pt-4">
              <YounisTeamTabsBar basePath={basePath} month={raw.month} tabs={tabs} />
              <YounisTeamExport
                exportRoute={YOUNIS_EXPORT_ROUTE}
                maxReps={YOUNIS_TEAM_MAX}
                month={raw.month}
                reps={tabs.team.map((entry) => ({ area: entry.area, label: younisRepTabLabel(entry, teamLines), seatId: entry.seatId }))}
                teamLabel={[tabs.line, tabs.region].filter(Boolean).join(" · ") || "your team"}
              />
            </div>
          )}
        </section>
      )}

      {problem ? <p className="border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-semibold text-rose-800">{problem}</p> : null}

      {noTerritory ? (
        <p className="border border-slate-200 bg-white px-5 py-6 text-sm text-slate-600">You hold no territory on the organogram yet, so there is no month to show.</p>
      ) : null}
      {!raw.seat && !own ? (
        <p className="border border-slate-200 bg-white px-5 py-6 text-sm text-slate-600">
          Pick a rep&rsquo;s tab, or choose a rep and a month and press Show the month. Every doctor on the list appears against every day, with the visit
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

/** "Below — 1 of 2 so far" → the verdict word, then its figures — the word is read first, the figures under it. */
function resultParts(label: string): { word: string; detail: string } {
  const cut = label.indexOf(" — ");
  return cut < 0 ? { detail: "", word: label } : { detail: label.slice(cut + 3), word: label.slice(0, cut) };
}

/** A key card's bar in the card's own ink — plain is Phoenix ink, a signal its colour, muted a quiet grey. */
const METER_FILL: Record<YounisCardTone, string> = {
  bad: "bg-[#B3261E]",
  good: "bg-[#116B3A]",
  muted: "bg-[#94A3B8]",
  plain: "bg-[#0D1015]",
  warn: "bg-[#B45309]",
};

const rowAnchor = (customerId: string) => `younis-row-${customerId}`;
const cardAnchor = (customerId: string) => `younis-card-${customerId}`;

/**
 * The masthead: the rep and the month, how far the month has run, and "Where to look" — every count a link to the
 * first doctor it counts, so the eye goes from the number straight to the row.
 */
function Masthead({ report }: { report: YounisReport }) {
  const { days, month, territory } = report;
  const lines = YOUNIS_LISTS.map((list) => ({ items: younisWhereToLook(report.rows, list, month.inProgress), list })).filter((line) => line.items.length > 0);
  const lived = days.filter((day) => !day.ahead).length;
  const runPct = days.length ? Math.round((lived / days.length) * 100) : 0;
  return (
    <header className="border-b-2 border-[#F97316]">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-4 pb-3 pt-4 sm:px-5">
        <div className="min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#C2410C]">{report.repView ? "Younis · your month" : "Younis · one rep's month"}</p>
          <h2 className="mt-1 min-w-0 break-words text-xl font-bold leading-tight text-[#0D1015] sm:text-2xl">{territory.repNames}</h2>
          <p className="mt-0.5 break-words text-[12.5px] text-[#334155]">
            <span className="font-bold text-[#0D1015]">{monthLabel(month.month)}</span>
            <span className="text-[#94A3B8]"> · </span>
            {territory.territory}
          </p>
        </div>
        <div className="w-full min-w-0 sm:w-80">
          <p className="flex items-baseline justify-between gap-3 text-[11px] text-[#475569]">
            <span className="whitespace-nowrap font-bold uppercase tracking-[0.08em]">{month.inProgress ? "Month running" : "Month closed"}</span>
            <span className="tabular-nums">{month.inProgress ? `through ${dayMonthLabel(report.cairoToday)} · day ${lived} of ${days.length}` : `${days.length} days`}</span>
          </p>
          <div aria-hidden className="mt-1.5 h-1.5 bg-[#F1F5F9]">
            <div className="h-full bg-[#F97316]" style={{ width: `${month.inProgress ? runPct : 100}%` }} />
          </div>
        </div>
      </div>
      {lines.length > 0 ? (
        <div className="grid border-t border-[#F9731638] sm:grid-cols-[auto_1fr]">
          <p className="px-4 pt-2.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#475569] sm:border-r sm:border-[#F9731638] sm:px-5 sm:py-2.5">Where to look</p>
          <div className="space-y-1.5 px-4 py-2.5 sm:px-5">
            {lines.map((line) => (
              <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[12.5px]" key={line.list}>
                <span className="w-8 shrink-0 font-bold text-[#0D1015]">{line.list}</span>
                {line.items.map((item) => {
                  const inner = (
                    <>
                      <span className={`text-[15px] font-bold tabular-nums ${CARD_INK[item.tone]}`}>{item.count}</span> <span className="text-[#1A1A1A] underline decoration-[#F9731666] underline-offset-[3px] group-hover:decoration-[#F97316]">{item.text}</span>
                    </>
                  );
                  return item.first ? (
                    <span key={item.key}>
                      <a className="group hidden @min-[960px]:inline" href={`#${rowAnchor(item.first)}`}>
                        {inner}
                      </a>
                      <a className="group @min-[960px]:hidden" href={`#${cardAnchor(item.first)}`}>
                        {inner}
                      </a>
                    </span>
                  ) : (
                    <span key={item.key}>{inner}</span>
                  );
                })}
              </p>
            ))}
          </div>
        </div>
      ) : null}
    </header>
  );
}

/** The six key cards on one ruled strip, the lead block first — as on the sheet — each with a bar of its share. */
function KeyCards({ report }: { report: YounisReport }) {
  const cards = younisKeyCards(report.summaries, report.callRate, report.month.inProgress);
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-7">
      <div className="col-span-2 border-b border-[#F9731638] bg-[#FAFAF9] px-4 py-3 sm:col-span-3 xl:col-span-1 xl:border-r">
        <p className="text-[13px] font-bold text-[#0D1015]">Key figures</p>
        <p className="mt-0.5 text-[11px] leading-snug text-[#475569]">
          {monthLabel(report.month.month)}
          {report.month.inProgress ? ", so far" : ""}
        </p>
        <p className="text-[11px] leading-snug text-[#475569]">{younisCallRateNote(report.callRate)}</p>
      </div>
      {cards.map((card) => (
        <div className={`min-w-0 border-b border-r border-[#F9731638] px-4 py-3 ${card.list === "AM" ? "xl:border-r-[#0D1015]" : ""}`} key={card.key}>
          <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#475569]">{card.label}</p>
          <p className={`mt-1.5 text-[24px] font-bold leading-none tabular-nums ${CARD_INK[card.tone]}`}>{card.value}</p>
          {card.meter !== null ? (
            <div aria-hidden className="mt-2 h-1 bg-[#F1F5F9]">
              <div className={`h-full ${METER_FILL[card.tone]}`} style={{ width: `${card.meter}%` }} />
            </div>
          ) : (
            <div aria-hidden className="mt-2 h-1" />
          )}
          <p className="mt-1.5 break-words text-[11px] leading-snug text-[#1A1A1A]">{card.caption}</p>
        </div>
      ))}
    </div>
  );
}

/** The grid's colours named once, above the grid — the full key stays under the table, as on the sheet. */
function Legend({ inProgress, repView }: { inProgress: boolean; repView: boolean }) {
  const swatch = "inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[9px] font-bold leading-none";
  const items: Array<{ key: string; mark: string; look: string; text: string }> = [
    { key: "visit", look: "bg-[#0D1015] text-white", mark: "✓", text: "Visit" },
    { key: "double", look: "bg-[#4338CA] text-white", mark: "✓", text: "Double visit" },
    { key: "chain", look: "bg-[#0F766E] text-white", mark: "✓", text: "Chain visit" },
    { key: "close", look: "bg-[#FCF1DC] text-[#8A5A00]", mark: "✓", text: `Again inside ${CLOSE_REPEAT_DAYS} days` },
    { key: "rest", look: "bg-[#F1F5F9]", mark: "", text: "Thursday, Friday, holiday" },
    { key: "today", look: "bg-[#FFF7ED] shadow-[inset_0_3px_0_#F97316]", mark: "", text: "Today" },
  ].filter((item) => (inProgress || item.key !== "today") && !(repView && item.key === "close"));
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-[#F9731638] px-4 py-2 text-[11px] text-[#334155] sm:px-5">
      {items.map((item) => (
        <span className="inline-flex items-center gap-1.5" key={item.key}>
          <span aria-hidden className={`${swatch} ${item.look}`}>
            {item.mark}
          </span>
          {item.text}
        </span>
      ))}
      <span className="text-[#475569]">Click a tick for the visit.</span>
    </div>
  );
}

/**
 * The shell draws every table header black, white and at one size, with !important — so each label sits in a span
 * that carries its own size and ground. A named column may break inside a word on a narrow laptop rather than spill.
 */
const HEAD_NAMED = "border px-1 py-1 align-middle [overflow-wrap:anywhere]";

/** A named column's label: its own size, because the shell fixes the cell's. */
function HeadLabel({ children, size = "text-[11px]" }: { children: React.ReactNode; size?: string }) {
  return <span className={`block font-bold leading-tight ${size}`}>{children}</span>;
}

/**
 * A day's header ground inside the black bar: today in Phoenix orange, Thursday, Friday and a holiday a softer
 * grey, a day still ahead a little quieter — the number and the name always in full ink, never faded out.
 */
function dayHeadGround(day: YounisDay, today: string | null, name = false): string {
  if (day.iso === today) return "bg-[#F97316] text-[#0D1015]";
  if (!day.working) return `bg-[#3F3F46] ${name ? "text-[#D4D4D8]" : "text-white"}`;
  if (day.ahead) return name ? "text-[#A1A1AA]" : "text-[#D4D4D8]";
  return name ? "text-[#D4D4D8]" : "text-white";
}

/** Frequency: the verdict word on top in the signal's ink, the figures under it, then the note. */
function FrequencyCell({ row, tone }: { row: YounisDoctorRow; tone: YounisCardTone }) {
  const { detail, word } = resultParts(row.resultLabel);
  return (
    <>
      <p className={`font-bold leading-snug ${ROW_INK[tone]}`}>{word}</p>
      {detail ? <p className="text-[11px] leading-snug tabular-nums text-[#334155]">{detail}</p> : null}
      {row.note ? <p className="mt-0.5 text-[11px] font-normal italic leading-snug text-[#475569]">{row.note}</p> : null}
    </>
  );
}

/**
 * From 960px of its own box: the sheet's table, and cards under that. A tablet held sideways with the menu open has
 * 774px, where "Visits" and "Frequency" broke in two although the window was past `lg`. Every column is a share of the width, so a 31-day month fits with no sideways scroll;
 * the day's number and its name sit on two header rows; each list opens with its own band; today's column is orange.
 * The header does not stick: the shell's own sticky band changes height (a seat view, the nav rows), so it would hide under it.
 */
function SheetTable({ report }: { report: YounisReport }) {
  const { days, rows } = report;
  const dayShare = 57 / Math.max(1, days.length);
  const today = report.month.inProgress ? report.cairoToday : null;
  const span = days.length + 6;
  return (
    <div className="@container hidden @min-[960px]:block">
      <table className="w-full table-fixed border-collapse text-left text-[12.5px] text-[#1A1A1A]">
        <colgroup>
          <col style={{ width: "13.5%" }} />
          <col style={{ width: "5.5%" }} />
          {days.map((day) => (
            <col key={day.iso} style={{ width: `${dayShare}%` }} />
          ))}
          <col style={{ width: "4%" }} />
          <col style={{ width: "5.5%" }} />
          <col style={{ width: "9%" }} />
          <col style={{ width: "5.5%" }} />
        </colgroup>
        <thead>
          {/* Two header rows: the day's number, then its name on a row of its own — each readable, never squeezed into one cell. */}
          <tr>
            <th className={`${HEAD_NAMED} text-left`} rowSpan={2}>
              <HeadLabel size="text-[12px]">Doctor</HeadLabel>
            </th>
            <th className={HEAD_NAMED} rowSpan={2}>
              <HeadLabel size="text-[10.5px]">List</HeadLabel>
              <span className="block text-[10px] font-normal leading-tight text-[#A1A1AA]">Grade</span>
            </th>
            {days.map((day) => (
              <th className="border p-0" key={day.iso}>
                <span className={`block py-1 text-[11.5px] font-bold leading-none tabular-nums ${dayHeadGround(day, today)}`}>{day.day}</span>
              </th>
            ))}
            <th className={HEAD_NAMED} rowSpan={2}>
              <HeadLabel>Visits</HeadLabel>
            </th>
            <th className={HEAD_NAMED} rowSpan={2}>
              <HeadLabel size="text-[10.5px]">Planned</HeadLabel>
            </th>
            <th className={`${HEAD_NAMED} text-left`} rowSpan={2}>
              <HeadLabel size="text-[12px]">Frequency</HeadLabel>
            </th>
            <th className={HEAD_NAMED} rowSpan={2}>
              <HeadLabel size="text-[10.5px]">Days between</HeadLabel>
            </th>
          </tr>
          <tr>
            {days.map((day) => (
              <th className="border p-0" key={day.iso}>
                {/* Whole, and written up its column: 31 days share the sheet, about 18px each. */}
                <span className={`flex h-[54px] items-end justify-center pb-1 text-[9.5px] font-normal leading-none ${dayHeadGround(day, today, true)}`}>
                  <span className={UPRIGHT_NAME}>{day.weekday}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.flatMap((row, rowIndex) => {
            const signal = younisRowSignal(row, report.month.inProgress);
            const zebra = rowIndex % 2 === 1 ? "bg-[#F8FAFC]" : "bg-white";
            const opensList = rowIndex === 0 || rows[rowIndex - 1]?.list !== row.list;
            const summary = report.summaries[row.list];
            const band = opensList ? (
              <tr key={`band-${row.list}`}>
                <th className="bg-[#FFF2E8] px-2 py-1.5 text-left text-[11px] font-bold uppercase tracking-[0.1em] text-[#0D1015]" colSpan={span} scope="rowgroup">
                  {YOUNIS_LIST_LABEL[row.list]}
                  <span className="ml-3 font-normal normal-case tracking-normal text-[#334155]">
                    {summary.doctors} on the list · {summary.covered} covered · {summary.visits} visits · {summary.exact} exact
                  </span>
                </th>
              </tr>
            ) : null;
            const line = (
              <tr className={`scroll-mt-20 align-middle ${zebra} target:bg-[#FFF2E8]`} id={rowAnchor(row.customerId)} key={row.customerId}>
                <td className={`break-words border border-[#F9731638] px-2 py-1 ${signal.marked ? `border-l-4 ${ROW_BAR[signal.tone]}` : ""}`}>
                  <p className={`font-bold leading-snug ${ROW_INK[signal.tone]}`}>
                    <bdi>{row.name}</bdi>
                  </p>
                  <p className="text-[11px] leading-snug text-[#475569]">
                    {row.speciality ? <span>{row.speciality}</span> : null}
                    {row.speciality ? <span className="text-[#94A3B8]"> · </span> : null}
                    <bdi>{row.brick}</bdi>
                  </p>
                </td>
                <td className="border border-[#F9731638] text-center leading-tight">
                  <span className="block text-[11px] font-bold text-[#0D1015]">{row.list}</span>
                  <span className={`block text-[12px] font-bold ${gradeInk(row.grade)}`}>{row.grade}</span>
                </td>
                {days.map((day) => (
                  <td className={`border border-[#F9731638] p-0 ${day.iso === today ? "bg-[#FFF7ED]" : day.working ? "" : "bg-[#F1F5F9]"}`} key={day.iso}>
                    <DayTick day={day} row={row} rowIndex={rowIndex} />
                  </td>
                ))}
                <td className={`border border-[#F9731638] text-center text-[14px] font-bold tabular-nums ${ROW_INK[signal.tone]}`}>{row.visits}</td>
                <td className="border border-[#F9731638] text-center tabular-nums text-[#334155]">{row.target ?? ""}</td>
                <td className={`break-words border border-[#F9731638] px-2 py-1 ${signal.marked ? ROW_TINT[signal.tone] : ""}`}>
                  <FrequencyCell row={row} tone={signal.tone} />
                </td>
                <td className={`break-words border border-[#F9731638] px-2 py-1 tabular-nums ${row.closeRepeats > 0 ? "font-bold text-[#8A5A00]" : "text-[#334155]"}`}>{gapsText(row.gaps)}</td>
              </tr>
            );
            return band ? [band, line] : [line];
          })}
        </tbody>
        <tfoot>
          {/* A gap above the per-day rows: an empty row, so it is no hand-written panel row. */}
          <tr aria-hidden className="h-3" />
          {YOUNIS_LISTS.map((list) => {
            const perDay = visitsPerDay(rows, list);
            return (
              <tr key={list}>
                <th className="px-2 py-1 text-right text-[12px] font-bold text-[#0D1015]" colSpan={2} scope="row">
                  {YOUNIS_LIST_LABEL[list]} — visits that day
                </th>
                {days.map((day) => {
                  // A lived field day with no visit at all is the one figure on this row that must be seen: a red 0.
                  const idle = younisIdleDay(day, perDay[day.iso] ?? 0, report.dropped[list], report.repView);
                  return (
                    <td
                      className={`border-y border-[#F97316] py-1 text-center text-[11px] font-bold tabular-nums ${idle ? "bg-[#FBE4E1] text-[#B3261E]" : "text-[#0D1015]"} ${!idle && !day.working ? "bg-[#F1F5F9]" : ""}`}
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
  const today = report.month.inProgress ? report.cairoToday : null;
  return (
    <ul className="@min-[960px]:hidden">
      {rows.flatMap((row, rowIndex) => {
        const signal = younisRowSignal(row, report.month.inProgress);
        const { detail, word } = resultParts(row.resultLabel);
        const opensList = rowIndex === 0 || rows[rowIndex - 1]?.list !== row.list;
        const summary = report.summaries[row.list];
        const band = opensList ? (
          <li className="border-b border-[#F9731638] bg-[#FFF2E8] px-4 py-2 text-[11px] font-bold uppercase tracking-[0.1em] text-[#0D1015]" key={`band-${row.list}`}>
            {YOUNIS_LIST_LABEL[row.list]}
            <span className="block font-normal normal-case tracking-normal text-[#334155]">
              {summary.doctors} on the list · {summary.covered} covered · {summary.exact} exact
            </span>
          </li>
        ) : null;
        const card = (
          <li
            className={`scroll-mt-20 space-y-2 border-b border-[#F9731638] px-4 py-3 ${rowIndex % 2 === 1 ? "bg-[#F8FAFC]" : "bg-white"} ${signal.marked ? `border-l-4 ${ROW_BAR[signal.tone]}` : ""} target:bg-[#FFF2E8]`}
            id={cardAnchor(row.customerId)}
            key={row.customerId}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={`break-words font-bold leading-snug ${ROW_INK[signal.tone]}`}>
                  <bdi>{row.name}</bdi>
                </p>
                <p className="break-words text-[12px] leading-snug text-[#475569]">
                  <span className="font-bold text-[#0D1015]">{row.list}</span>
                  {row.grade ? <span className={`font-bold ${gradeInk(row.grade)}`}> · Grade {row.grade}</span> : null}
                  {row.speciality ? <span> · {row.speciality}</span> : null}
                  <span>
                    {" · "}
                    <bdi>{row.brick}</bdi>
                  </span>
                </p>
              </div>
              <p className="shrink-0 text-right leading-none">
                <span className={`text-2xl font-bold tabular-nums ${ROW_INK[signal.tone]}`}>{row.visits}</span>
                <span className="text-[12px] text-[#475569]">{row.target !== null ? ` of ${row.target}` : ""}</span>
                <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.06em] text-[#475569]">visits</span>
              </p>
            </div>
            <div className="flex gap-px border border-[#F9731638] bg-[#F9731638]">
              {days.map((day) => (
                <span className={`min-w-0 flex-1 ${day.iso === today ? "bg-[#FFF7ED]" : day.working ? "bg-white" : "bg-[#F1F5F9]"}`} key={day.iso}>
                  <DayTick compact day={day} row={row} rowIndex={rowIndex} />
                </span>
              ))}
            </div>
            <p className={`inline-flex flex-wrap items-baseline gap-x-2 text-[12px] ${signal.marked ? `px-1.5 py-0.5 ${ROW_TINT[signal.tone]}` : ""}`}>
              <span className={`font-bold ${ROW_INK[signal.tone]}`}>{word}</span>
              {detail ? <span className="tabular-nums text-[#334155]">{detail}</span> : null}
            </p>
            {row.visits > 0 ? <p className="break-words text-[12px] text-[#1A1A1A]">{visitDaysText(row)}</p> : null}
            {row.gaps.length > 0 ? (
              <p className={`text-[12px] ${row.closeRepeats > 0 ? "font-bold text-[#8A5A00]" : "text-[#1A1A1A]"}`}>Days between: {gapsText(row.gaps)}</p>
            ) : null}
            {row.note ? <p className="break-words text-[12px] italic text-[#475569]">{row.note}</p> : null}
          </li>
        );
        return band ? [band, card] : [card];
      })}
    </ul>
  );
}

/** Under the table, as on the sheet: each list's month in one line, who waits for validation, and the key. */
function Figures({ report }: { report: YounisReport }) {
  const lines = [
    ...YOUNIS_LISTS.map((list) => ({ emphasis: true, text: younisSummaryLine(list, report.summaries[list], report.repView) })),
    ...YOUNIS_LISTS.flatMap((list) => {
      const line = younisDroppedLine(list, report.dropped[list]);
      return line ? [{ emphasis: false, text: line }] : [];
    }),
    ...YOUNIS_LISTS.filter((list) => report.waitingForValidation[list] > 0).map((list) => ({
      emphasis: false,
      text: `${report.waitingForValidation[list]} ${YOUNIS_LIST_LABEL[list]} are waiting for validation — not on this sheet, and their visits count in nothing until they are validated.`,
    })),
    { emphasis: false, text: younisKeyText(report.repView) },
    ...(report.holidaysUnread ? [{ emphasis: false, text: "The holiday calendar could not be read, so a holiday may show as a working day." }] : []),
  ];
  return (
    <div className="space-y-1.5 border-t border-[#F9731638] bg-[#FAFAF9] px-4 py-4 sm:px-5">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#475569]">The month in figures</p>
      {lines.map((line) => (
        <p className={`break-words border-l-4 pl-3 text-[13px] leading-snug ${line.emphasis ? "border-[#F97316] font-bold text-[#0D1015]" : "border-[#F9731638] text-[#334155]"}`} key={line.text}>
          {line.text}
        </p>
      ))}
    </div>
  );
}

function SheetBody({ report }: { report: YounisReport }) {
  return (
    <section className="border border-[#F9731638] bg-white">
      {/* The table, the cards and the links into them all read this box. The pop-ups stay outside it. */}
      <div className="@container">
        <Masthead report={report} />
        <KeyCards report={report} />
        {report.rows.length > 0 ? (
          <>
            <Legend inProgress={report.month.inProgress} repView={report.repView} />
            <SheetTable report={report} />
            <SheetCards report={report} />
          </>
        ) : null}
      </div>
      {report.rows.length > 0 ? (
        <VisitPopovers days={report.days} rows={report.rows} />
      ) : (
        <p className="px-4 py-5 text-[13px] italic text-[#475569] sm:px-5">No validated doctor on {report.repView ? "your" : "this territory's"} list this month.</p>
      )}
      <Figures report={report} />
    </section>
  );
}
