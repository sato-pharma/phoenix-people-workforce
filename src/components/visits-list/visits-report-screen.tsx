import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { VisitsReportFilters } from "@/components/visits-list/visits-report-filters";
import { cairoTodayIso } from "@/lib/crm/dates";
import type { FieldActivityAccess } from "@/lib/field-activity/access";
import {
  countsSentence,
  resolveVisitsReportQuery,
  shortDate,
  VISITS_REPORT_MAX_DAYS,
  visitsReportSearch,
  type ListCounts,
  type VisitsReportRow,
} from "@/lib/visits-list/rules";
import { loadVisitsReport, loadVisitsReportPeople, type VisitsReport } from "@/lib/visits-list/server";

export const VISITS_REPORT_EXPORT_ROUTE = "/api/admin/visits-list/export";

type Params = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * The Visits Report, shared by the admin page and the portal page. A server component: the rows are
 * read and drawn here, and the only client part is the filter bar, which builds an address and
 * decides nothing.
 */
export async function VisitsReportScreen({ access, basePath, params }: { access: FieldActivityAccess; basePath: string; params: Params }) {
  const today = cairoTodayIso();
  const monthStart = `${today.slice(0, 7)}-01`;
  const raw = { brick: first(params.brick), from: first(params.from) || monthStart, list: first(params.list), person: first(params.person), to: first(params.to) || today };

  const people = await loadVisitsReportPeople(access);
  let report: VisitsReport | null = null;
  let problem: string | null = null;
  if (raw.person) {
    const parsed = resolveVisitsReportQuery(raw);
    if (!parsed.ok) problem = parsed.reason;
    else {
      report = await loadVisitsReport(access, parsed.query);
      if (!report) problem = "That person is not in your team.";
    }
  }

  return (
    <div className="space-y-5">
      <section className={`${adminPanelClassName} p-5 sm:p-6`}>
        <VisitsReportFilters
          basePath={basePath}
          bricks={(report?.bricks ?? []).map((option) => ({ key: option.key, label: `${option.label} — ${countsSentence(option.counts)}` }))}
          exportHref={report ? `${VISITS_REPORT_EXPORT_ROUTE}?${visitsReportSearch(report.query)}` : null}
          initial={raw}
          maxDays={VISITS_REPORT_MAX_DAYS}
          people={people.map((person) => ({
            hrId: person.hrId,
            label: [person.name, [person.jobTitle, person.lineName, person.areaName].filter(Boolean).join(" · ")].filter(Boolean).join(" — "),
          }))}
        />
      </section>

      {problem ? <p className="border border-rose-200 bg-rose-50 px-5 py-4 text-sm font-semibold text-rose-800">{problem}</p> : null}

      {!raw.person ? (
        <p className="border border-slate-200 bg-white px-5 py-6 text-sm text-slate-600">
          Choose a person and the dates, then press Show visits. You can narrow it to one brick and download it as Excel.
        </p>
      ) : null}

      {report ? <ReportBody report={report} /> : null}
    </div>
  );
}

function CountTiles({ counts }: { counts: ListCounts }) {
  // Three figures side by side, never one total (AM · PM · Pharmacies golden rule).
  const tiles: Array<[string, number]> = [
    ["AM", counts.AM],
    ["PM", counts.PM],
    ["Pharmacy", counts.Pharmacy],
  ];
  return (
    <div className="grid grid-cols-3 gap-px border border-slate-200 bg-slate-200">
      {tiles.map(([label, value]) => (
        <div className="bg-white px-4 py-3" key={label}>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">{label}</p>
          <p className="mt-1 text-2xl font-black tabular-nums text-slate-900">{value}</p>
        </div>
      ))}
    </div>
  );
}

function ReportBody({ report }: { report: VisitsReport }) {
  const { person, query } = report;
  // An Arabic brick name sits in its own <bdi>: left bare, the browser's bidi rules pulled the visit count into it
  // ("Brick 52 · كوم حماده visits"), seen on the PR 966 preview.
  return (
    <section className={adminPanelClassName}>
      <header className="space-y-4 border-b border-slate-200 px-5 py-5 sm:px-6">
        <div>
          <h2 className="text-lg font-black tracking-tight text-slate-900">{person.name}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {[person.jobTitle, person.lineName, person.areaName].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {shortDate(query.fromIso)} to {shortDate(query.toIso)} ·{" "}
            {report.brickLabel ? (
              <>
                Brick <bdi>{report.brickLabel}</bdi>
              </>
            ) : (
              "Every brick"
            )}
            {query.list ? ` · ${query.list} only` : ""} · {report.rows.length} visits
          </p>
        </div>
        <CountTiles counts={report.counts} />
      </header>

      {report.rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-600 sm:px-6">No visits in this period with these filters.</p>
      ) : (
        <>
          <div className="hidden md:block">
            <table className="w-full table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[12%]" />
                <col className="w-[20%]" />
                <col className="w-[18%]" />
                <col className="w-[15%]" />
                <col className="w-[13%]" />
                <col className="w-[22%]" />
              </colgroup>
              <thead className="bg-slate-900 text-[11px] font-bold uppercase tracking-[0.12em] text-white">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Brick and place</th>
                  <th className="px-3 py-2.5">Visit</th>
                  <th className="px-3 py-2.5">Products</th>
                  <th className="px-3 py-2.5">Notes</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, index) => (
                  <tr className={`align-top ${index % 2 ? "bg-slate-50" : "bg-white"} border-t border-slate-100`} key={row.id}>
                    <td className="break-words px-3 py-2.5">
                      <p className="font-semibold text-slate-900">{shortDate(row.date)}</p>
                      <p className="text-xs text-slate-500">
                        {row.weekday}
                        {row.time ? ` · ${row.time}` : ""}
                      </p>
                    </td>
                    <td className="break-words px-3 py-2.5">
                      <p className="font-semibold text-slate-900">{row.customer}</p>
                      <p className="text-xs text-slate-500">{customerFacts(row)}</p>
                    </td>
                    <td className="break-words px-3 py-2.5">
                      <p className="font-semibold text-slate-900">{row.brick}</p>
                      {row.place ? <p className="text-xs text-slate-500">{row.place}</p> : null}
                    </td>
                    <td className="break-words px-3 py-2.5">
                      <p className="text-slate-900">{row.visit}</p>
                      {row.withWhom ? <p className="text-xs text-slate-500">With {row.withWhom}</p> : null}
                    </td>
                    <td className="break-words px-3 py-2.5 text-slate-700">{row.products}</td>
                    <td className="break-words px-3 py-2.5">
                      <Notes row={row} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-slate-100 md:hidden">
            {report.rows.map((row) => (
              <li className="space-y-1.5 px-4 py-3.5" key={row.id}>
                <p className="text-xs font-semibold text-slate-500">
                  {shortDate(row.date)} · {row.weekday}
                  {row.time ? ` · ${row.time}` : ""}
                </p>
                <p className="break-words font-semibold text-slate-900">{row.customer}</p>
                <p className="break-words text-xs text-slate-500">{customerFacts(row)}</p>
                <p className="break-words text-sm text-slate-700">
                  <bdi>{row.brick}</bdi>
                  {row.place ? ` · ${row.place}` : ""}
                </p>
                <p className="break-words text-sm text-slate-700">
                  {row.visit}
                  {row.withWhom ? ` · with ${row.withWhom}` : ""}
                </p>
                {row.products ? <p className="break-words text-sm text-slate-700">{row.products}</p> : null}
                <Notes row={row} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function customerFacts(row: VisitsReportRow): string {
  return [row.listLabel, row.speciality, row.grade ? `Grade ${row.grade}` : null].filter(Boolean).join(" · ");
}

function Notes({ row }: { row: VisitsReportRow }) {
  if (!row.comment && !row.objection && !row.nextStep) return null;
  return (
    <div className="space-y-1 break-words text-sm text-slate-700">
      {row.comment ? <p>{row.comment}</p> : null}
      {row.objection ? <p className="text-xs text-slate-500">Objection: {row.objection}</p> : null}
      {row.nextStep ? <p className="text-xs text-slate-500">Next step: {row.nextStep}</p> : null}
    </div>
  );
}
