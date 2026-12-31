import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { VisitsReportFilters } from "@/components/visits-list/visits-report-filters";
import { VisitsReportChips, VisitsReportListCards } from "@/components/visits-list/visits-report-links";
import { cairoTodayIso } from "@/lib/crm/dates";
import type { FieldActivityAccess } from "@/lib/field-activity/access";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { visitsReportHref } from "@/lib/visits-list/href";
import { readsOwnVisits, visitsReportPersonLine, visitsReportTabs } from "@/lib/visits-list/people";
import {
  countsSentence,
  dayCountsSentence,
  groupVisitsReportDays,
  NO_OBJECTION_LABEL,
  resolveVisitsReportQuery,
  shortDate,
  uncountedSentence,
  VISIT_STANDING_LABELS,
  VISITS_REPORT_LISTS,
  VISITS_REPORT_MAX_DAYS,
  visitsReportPresets,
  visitsReportSearch,
  type VisitsReportDay,
  type VisitsReportList,
  type VisitsReportRow,
  type VisitStanding,
} from "@/lib/visits-list/rules";
import { loadVisitsReport, loadVisitsReportPeople, type VisitsReport } from "@/lib/visits-list/server";

export const VISITS_REPORT_EXPORT_ROUTE = "/api/admin/visits-list/export";

type Params = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * The Visits Report, shared by the admin page and the portal page. A server component: the rows are
 * read and drawn here, and the client parts are the filter bar and the one-tap links, which build an
 * address and decide nothing.
 *
 * A REP OPENS ON HIS OWN LAST SEVEN DAYS (owner, 24 Dec 2026): nobody to choose, and a week is a quick read on a
 * phone. A manager chooses a person first; a small team stands as one-tap names.
 */
export async function VisitsReportScreen({ access, basePath, params }: { access: FieldActivityAccess; basePath: string; params: Params }) {
  const today = cairoTodayIso();
  const presets = visitsReportPresets(today);
  const own = readsOwnVisits(access);
  const opening = presets.find((preset) => preset.key === (own ? "last-7" : "month"));
  const raw = {
    brick: first(params.brick),
    from: first(params.from) || (opening?.fromIso ?? today),
    list: first(params.list),
    // His own visits whatever the address says; the loader asks the scope again for everybody.
    person: own ? (access.viewerHrId ?? "") : first(params.person),
    to: first(params.to) || today,
  };

  const people = await loadVisitsReportPeople(access);
  let report: VisitsReport | null = null;
  let problem: string | null = null;
  if (raw.person) {
    const parsed = resolveVisitsReportQuery(raw);
    if (!parsed.ok) problem = parsed.reason;
    else {
      report = await loadVisitsReport(access, parsed.query);
      if (!report) problem = own ? "Your employee record could not be found." : "That person is not in your team.";
    }
  }

  const link = (change: Partial<typeof raw>) => visitsReportHref(basePath, { ...raw, ...change });
  const activePreset = presets.find((preset) => preset.fromIso === raw.from && preset.toIso === raw.to)?.key;
  const tabs = own ? [] : visitsReportTabs(people, access.viewerHrId);
  const chosen = canonicalHrIdKey(raw.person);
  // Beside one-tap names the box holds only the people who left: everybody still working is already a tap away.
  const pickable = own ? [] : tabs.length > 0 ? people.filter((person) => person.left) : people;
  const bricks = (report?.bricks ?? []).map((option) => ({ key: option.key, label: `${option.label} — ${countsSentence(option.counts)}` }));
  // A brick with no visit in these dates is still the filter in force, so the box keeps showing it.
  if (report?.query.brick && report.brickLabel && !bricks.some((option) => option.key === report.query.brick)) {
    bricks.unshift({ key: report.query.brick, label: `${report.brickLabel} — no visits in these dates` });
  }

  return (
    <div className="space-y-5">
      <section className={`${adminPanelClassName} space-y-5 p-4 sm:p-6`}>
        <div className="space-y-3">
          {tabs.length > 0 ? (
            <VisitsReportChips
              chips={tabs.map((tab) => ({ href: link({ brick: "", person: tab.hrId }), key: tab.hrId, label: tab.label, selected: canonicalHrIdKey(tab.hrId) === chosen }))}
              label="Your team"
            />
          ) : null}
          <VisitsReportChips
            chips={presets.map((preset) => ({ href: link({ from: preset.fromIso, to: preset.toIso }), key: preset.key, label: preset.label, selected: preset.key === activePreset }))}
            label="Dates"
          />
        </div>
        <div className="border-t border-slate-200 pt-4">
          <VisitsReportFilters
            basePath={basePath}
            bricks={bricks}
            foldLabel={`${pickable.length === 0 ? "Other dates" : tabs.length > 0 ? "People who left, dates" : "Another person, dates"}, a brick or Excel`}
            exportHref={report ? `${VISITS_REPORT_EXPORT_ROUTE}?${visitsReportSearch(report.query)}` : null}
            initial={raw}
            // A one-tap link changes the address under the boxes, so they start again from the new one.
            key={[raw.person, raw.from, raw.to, raw.brick].join("|")}
            maxDays={VISITS_REPORT_MAX_DAYS}
            people={pickable.map((person) => ({
              hrId: person.hrId,
              label: [person.name, visitsReportPersonLine(person)].filter(Boolean).join(" — "),
            }))}
            personLabel={tabs.length > 0 ? "Somebody who left" : "Person"}
            startOpen={!report && tabs.length === 0}
          />
        </div>
      </section>

      {problem ? <p className="border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-semibold text-rose-800">{problem}</p> : null}

      {!raw.person && !problem ? (
        <p className="border border-slate-200 bg-white px-5 py-6 text-sm text-slate-600">
          {tabs.length > 0 ? "Press a name to read that person's visits." : "Choose a person and the dates, then press Show visits."} You can narrow it to one
          brick or one list and download it as Excel.
        </p>
      ) : null}

      {report ? <ReportBody link={link} own={own} report={report} /> : null}
    </div>
  );
}

/*
 * The report wears its sibling's look (Younis): Phoenix ink on white, the orange hairline, a masthead closed by one
 * orange rule. Colour is kept for what it tells — the double and chain marks are the grounds Younis draws them in.
 */

const LIST_CHIP: Record<VisitsReportList, string> = {
  AM: "border-[#0D1015] bg-white text-[#0D1015] dark:border-[#A1A1AA]",
  PM: "border-[#0D1015] bg-[#0D1015] text-white dark:border-[#E4E4E7] dark:bg-[#E4E4E7]! dark:text-[#0D1015]!",
  Pharmacy: "border-[#F97316] bg-[#FFF7ED] text-[#9A3412]",
};

function ListChip({ row }: { row: VisitsReportRow }) {
  if (!row.listLabel) return null;
  return (
    <span className={`inline-block border px-1.5 py-[3px] text-[11px] font-bold leading-none ${row.list ? LIST_CHIP[row.list] : "border-slate-300 bg-white text-[#475569]"}`}>
      {row.listLabel}
    </span>
  );
}

const KIND_MARK: Record<string, string> = { chain: "bg-[#0F766E]", double: "bg-[#4338CA]", product_manager: "bg-[#64748B]" };

/** A visit in no figure says why, in the word and the colour the visit wears on the Visits tab. */
const STANDING_CHIP: Record<VisitStanding, string> = {
  history: "bg-[#F1F5F9] text-[#475569]",
  rejected: "bg-[#FBE4E1] text-[#B3261E]",
  waiting: "bg-[#FCF1DC] text-[#8A5A00]",
};

/** "Double visit", with whom, and the mark that lets a double or a chain be found by eye. */
function VisitFacts({ row }: { row: VisitsReportRow }) {
  const mark = row.kind ? KIND_MARK[row.kind] : undefined;
  return (
    <>
      <p className="break-words text-[13px] leading-snug text-[#1A1A1A]">
        {mark ? <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 ${mark}`} /> : null}
        {row.visit}
      </p>
      {row.withWhom ? (
        <p className="break-words text-[12px] leading-snug text-[#475569]">
          With <bdi>{row.withWhom}</bdi>
        </p>
      ) : null}
      {row.standing ? (
        <p className={`mt-1 inline-block px-1.5 py-1 text-[11px] font-bold leading-none ${STANDING_CHIP[row.standing]}`}>{VISIT_STANDING_LABELS[row.standing]}</p>
      ) : null}
    </>
  );
}

function CustomerFacts({ row }: { row: VisitsReportRow }) {
  const facts = [row.speciality, row.grade ? `Grade ${row.grade}` : ""].filter(Boolean).join(" · ");
  return (
    <>
      <p className="break-words text-[14px] font-bold leading-snug text-[#0D1015]">
        <bdi>{row.customer}</bdi>
      </p>
      {facts ? <p className="break-words text-[12px] leading-snug text-[#475569]">{facts}</p> : null}
    </>
  );
}

/** The brick, then the address part by part, then the area only when it is not the person's own, said at the top. */
function PlaceFacts({ homeArea, row }: { homeArea: string | null; row: VisitsReportRow }) {
  const area = row.area.toLowerCase();
  const said = row.area === homeArea || row.addressParts.some((part) => part.toLowerCase() === area);
  const parts = row.area && !said ? [...row.addressParts, row.area] : row.addressParts;
  return (
    <>
      <p className="break-words text-[13px] font-semibold leading-snug text-[#1A1A1A]">
        <bdi>{row.brick}</bdi>
      </p>
      {parts.length > 0 ? (
        <p className="break-words text-[12px] leading-snug text-[#475569]">
          {parts.map((part, index) => (
            <span key={part}>
              {index > 0 ? ", " : null}
              <bdi>{part}</bdi>
            </span>
          ))}
        </p>
      ) : null}
    </>
  );
}

/** The comment first, in its own direction, then the doctor's objection and what comes next. */
function Notes({ row }: { row: VisitsReportRow }) {
  if (!row.comment && !row.objection && !row.nextStep) return null;
  return (
    <div className="space-y-1.5">
      {row.comment ? (
        <p className="whitespace-pre-line break-words text-[13px] leading-snug text-[#1A1A1A]" dir="auto">
          {row.comment}
        </p>
      ) : null}
      {row.objection ? (
        <p className="break-words text-[12px] leading-snug text-[#475569]">
          {row.objection.startsWith(NO_OBJECTION_LABEL) ? null : <span className="font-bold text-[#0D1015]">Objection: </span>}
          <bdi>{row.objection}</bdi>
        </p>
      ) : null}
      {row.nextStep ? (
        <p className="break-words text-[12px] leading-snug text-[#475569]">
          <span className="font-bold text-[#C2410C]">Next: </span>
          {row.nextStep}
        </p>
      ) : null}
    </div>
  );
}

function Masthead({ link, own, report }: { link: (change: { list: string }) => string; own: boolean; report: VisitsReport }) {
  const { person, query } = report;
  const days = new Set(report.rows.map((row) => row.date)).size;
  const uncounted = uncountedSentence(report.rows);
  const range = query.fromIso === query.toIso ? shortDate(query.fromIso) : `${shortDate(query.fromIso)} to ${shortDate(query.toIso)}`;
  return (
    <header className="border-b-2 border-[#F97316]">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-4 pb-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#C2410C]">{own ? "Your visits" : "One person's visits"}</p>
          <h2 className="mt-1 min-w-0 break-words text-xl font-bold leading-tight text-[#0D1015] sm:text-2xl">
            <bdi>{person.name}</bdi>
          </h2>
          <p className="mt-0.5 break-words text-[13px] text-[#334155]">{visitsReportPersonLine(person)}</p>
        </div>
        <div className="min-w-0 sm:text-right">
          <p className="text-[14px] font-bold text-[#0D1015]">{range}</p>
          {/* An Arabic brick name sits in its own <bdi>: left bare, the browser's bidi rules pulled the words beside it
              into it, seen on the PR 966 preview. */}
          <p className="mt-0.5 break-words text-[13px] text-[#334155]">
            {report.brickLabel ? (
              <>
                Brick <bdi>{report.brickLabel}</bdi>
              </>
            ) : (
              "Every brick"
            )}
            {query.list ? ` · ${query.list} only` : ""}
            {days > 0 ? ` · visits on ${days} ${days === 1 ? "day" : "days"}` : ""}
          </p>
        </div>
      </div>
      <div className="border-t border-[#F9731638]">
        <VisitsReportListCards
          cards={VISITS_REPORT_LISTS.map((list) => {
            const selected = query.list === list;
            const figure = report.lists[list];
            const href = selected || figure.listed > 0 ? link({ list: selected ? "" : list }) : null;
            return { ...figure, href, key: list, label: list, selected };
          })}
        />
      </div>
      {uncounted ? <p className="border-t border-[#F9731638] bg-[#FAFAF9] px-4 py-2 text-[12px] leading-snug text-[#334155] sm:px-5">{uncounted}</p> : null}
    </header>
  );
}

function ReportBody({ link, own, report }: { link: (change: { list: string }) => string; own: boolean; report: VisitsReport }) {
  const days = groupVisitsReportDays(report.rows);
  return (
    <section className="@container border border-[#F9731638] bg-white">
      <Masthead link={link} own={own} report={report} />
      {days.length === 0 ? (
        <div className="px-4 py-8 text-center sm:px-5">
          <p className="text-[15px] font-bold text-[#0D1015]">No visits in these dates</p>
          <p className="mt-1 text-[13px] text-[#475569]">
            {report.query.brick || report.query.list ? "Try every brick and every list, or a wider range." : "Try a wider range above."}
          </p>
        </div>
      ) : (
        <>
          <DayTable days={days} homeArea={report.person.areaName} />
          <DayCards days={days} homeArea={report.person.areaName} />
        </>
      )}
    </section>
  );
}

const CELL = "min-w-0 px-3 py-2.5 align-top";

/** Wide: one table, a band for each day, so the date is said once and the day's three figures stand beside it. */
function DayTable({ days, homeArea }: { days: readonly VisitsReportDay[]; homeArea: string | null }) {
  return (
    <table className="hidden w-full table-fixed text-left @[54rem]:table">
      <colgroup>
        <col className="w-[9%]" />
        <col className="w-[21%]" />
        <col className="w-[19%]" />
        <col className="w-[15%]" />
        <col className="w-[13%]" />
        <col className="w-[23%]" />
      </colgroup>
      <thead>
        <tr>
          <th className="px-3 py-2">Time</th>
          <th className="px-3 py-2">Customer</th>
          <th className="px-3 py-2">Brick and place</th>
          <th className="px-3 py-2">Visit</th>
          <th className="px-3 py-2">Products</th>
          <th className="px-3 py-2">Comment</th>
        </tr>
      </thead>
      {days.map((day) => (
        <tbody key={day.date}>
          <tr>
            <th className="bg-[#FFF2E8] px-3 py-2 text-left" colSpan={6} scope="rowgroup">
              <DayHeading day={day} />
            </th>
          </tr>
          {day.rows.map((row, index) => (
            <tr className={index % 2 ? "bg-[#F8FAFC]" : "bg-white"} key={row.id}>
              <td className={CELL}>
                <p className={`mb-1.5 leading-none tabular-nums ${row.time ? "text-[14px] font-bold text-[#0D1015]" : "text-[12px] text-[#64748B]"}`}>{row.time || "No time"}</p>
                <ListChip row={row} />
              </td>
              <td className={CELL}>
                <CustomerFacts row={row} />
              </td>
              <td className={CELL}>
                <PlaceFacts homeArea={homeArea} row={row} />
              </td>
              <td className={CELL}>
                <VisitFacts row={row} />
              </td>
              <td className={`${CELL} break-words text-[13px] leading-snug text-[#1A1A1A]`}>{row.products}</td>
              <td className={CELL}>
                <Notes row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function DayHeading({ day }: { day: VisitsReportDay }) {
  return (
    <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
      <span className="text-[13px] font-bold text-[#0D1015]">
        {day.weekday}, {shortDate(day.date)}
      </span>
      <span className="text-[12px] font-semibold tabular-nums text-[#334155]">{dayCountsSentence(day.counts)}</span>
    </span>
  );
}

/** Narrow: the same days, one card a visit. */
function DayCards({ days, homeArea }: { days: readonly VisitsReportDay[]; homeArea: string | null }) {
  return (
    <div className="@[54rem]:hidden">
      {days.map((day) => (
        <section key={day.date}>
          <h3 className="border-y border-[#F9731638] bg-[#FFF2E8] px-4 py-2">
            <DayHeading day={day} />
          </h3>
          <ul className="divide-y divide-[#F9731638]">
            {day.rows.map((row) => (
              <li className="space-y-2 px-4 py-3.5" key={row.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CustomerFacts row={row} />
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`mb-1.5 leading-none tabular-nums ${row.time ? "text-[14px] font-bold text-[#0D1015]" : "text-[12px] text-[#64748B]"}`}>{row.time || "No time"}</p>
                    <ListChip row={row} />
                  </div>
                </div>
                <div>
                  <PlaceFacts homeArea={homeArea} row={row} />
                </div>
                <div>
                  <VisitFacts row={row} />
                  {row.products ? <p className="mt-0.5 break-words text-[13px] font-semibold leading-snug text-[#334155]">{row.products}</p> : null}
                </div>
                {row.comment || row.objection || row.nextStep ? (
                  <div className="border-l-2 border-[#F9731666] pl-3">
                    <Notes row={row} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
