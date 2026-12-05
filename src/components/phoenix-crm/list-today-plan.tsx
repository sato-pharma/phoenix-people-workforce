"use client";

/**
 * Phoenix CRM — the List's "Today plan" part (owner, 2026-12-05: "in the list add a tab that shows the
 * rep's plan for today … what is validated and what is not, to facilitate on him").
 *
 * Today's approved stops, AM and PM apart, each saying whether the customer is validated and whether he
 * was visited today — with the row's one button (Validate or Open) beside it, so a planned doctor still
 * waiting is validated from here at his door. The waiting ones lead each group (`todayPlanGroups`).
 *
 * It reads the day the rep's own day screen reads (`/api/phoenix-crm/today`, `server/today.ts`) and the
 * List's own customers, so "validated" here is exactly what files a customer under To validate. Nothing
 * on it judges him: his plan, his validations and his visits are his own work (golden rule #1).
 */

import type { CrmResource } from "@/components/phoenix-crm/api";
import { CustomerRowAction } from "@/components/phoenix-crm/customer-list-board";
import { gradeSpecialityText } from "@/components/phoenix-crm/labels";
import {
  CrmBlock,
  CrmCardsOnPhone,
  CrmEmpty,
  CrmLoadError,
  CrmLoading,
  CrmPill,
  CrmTable,
  crmTdClassName,
  crmThClassName,
} from "@/components/phoenix-crm/ui";
import type { ListRowAction } from "@/lib/phoenix-crm/list-request-rules";
import { stopWhereParts, type TodayExtra } from "@/lib/phoenix-crm/today-rules";
import { unplannedKindLabel } from "@/lib/phoenix-crm/unplanned-rules";
import {
  todayAlsoVisitedRows,
  todayAlsoVisitedTitle,
  todayPlanGroupNote,
  todayPlanGroups,
  type TodayPlanGroup,
  type TodayPlanRow,
} from "@/lib/phoenix-crm/today-plan-list-rules";
import type { ListCustomer, TerritoryListView, TodayView } from "@/lib/phoenix-crm/view-types";

export function TodayPlanSection({
  onRowAction,
  resource,
  view,
}: {
  onRowAction: (customer: ListCustomer, action: ListRowAction) => void;
  /** The day's read, held by the tab so it survives this part unmounting (see ListTab). */
  resource: CrmResource<TodayView>;
  view: TerritoryListView;
}) {
  const today = resource.data;
  if (!today) {
    return (
      <div className="border-t border-slate-100">
        {resource.error ? <CrmLoadError message={resource.error} onRetry={resource.reload} /> : <CrmLoading label="Loading today's plan" />}
      </div>
    );
  }

  const groups = todayPlanGroups(today.stops, view.customers);
  // The day's visits that were not on the plan — his own work, beside the plan and never inside it.
  const alsoVisited = <AlsoVisitedBlock extras={today.alsoVisited} />;
  if (groups.length === 0) {
    return (
      <>
        <div className="border-t border-slate-100">
          <CrmEmpty message={today.emptyReason ?? "No customer is on today's approved plan."} title="Nothing planned for today" />
        </div>
        {alsoVisited}
      </>
    );
  }

  return (
    <>
      {resource.error ? <CrmLoadError message={resource.error} onRetry={resource.reload} /> : null}
      {groups.map((group) => (
        <TodayPlanGroupBlock canValidate={view.canEdit} group={group} key={group.listType} onRowAction={onRowAction} />
      ))}
      {alsoVisited}
    </>
  );
}

/**
 * "Also visited today" (owner, 2026-12-05): each visit today to somebody who was not on the plan, with
 * its clock, whether it was out of plan or out of the list, and where its approval has got to — the
 * approval HE asked for, so his own (golden rule #1). Nothing here judges the visit.
 */
function AlsoVisitedBlock({ extras: dayExtras }: { extras: readonly TodayExtra[] }) {
  const extras = todayAlsoVisitedRows(dayExtras);
  const title = todayAlsoVisitedTitle(extras);
  if (!title) return null;
  return (
    <CrmBlock className="border-t border-slate-100" title={title}>
      <CrmCardsOnPhone>
        {extras.map((extra) => (
          <article className="min-w-0 border-l-[3px] border-l-sky-500 bg-white px-3 py-3" key={`${extra.customerId}-${extra.doneAt}`}>
            <span className="block break-words text-sm font-black text-slate-950" dir="auto">
              {extra.name}
            </span>
            <span className="block break-words text-xs font-semibold text-slate-500">{alsoVisitedWhat(extra)}</span>
            <div className="mt-2 flex flex-wrap gap-1">
              <CrmPill tone="good">{`Visited ${extra.doneAt}`}</CrmPill>
            </div>
          </article>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["36%", "44%", "20%"]}>
        <thead>
          <tr>
            <th className={crmThClassName} scope="col">
              Customer
            </th>
            <th className={crmThClassName} scope="col">
              Visit
            </th>
            <th className={crmThClassName} scope="col">
              Visited
            </th>
          </tr>
        </thead>
        <tbody>
          {extras.map((extra) => (
            <tr key={`${extra.customerId}-${extra.doneAt}`}>
              <td className={crmTdClassName}>
                <span className="block break-words text-sm font-black text-slate-950" dir="auto">
                  {extra.name}
                </span>
              </td>
              <td className={crmTdClassName}>{alsoVisitedWhat(extra)}</td>
              <td className={crmTdClassName}>
                <CrmPill tone="good">{`Visited ${extra.doneAt}`}</CrmPill>
              </td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </CrmBlock>
  );
}

/** "AM · Out of list · Waiting for the district manager" — the list, the kind, and where it stands. */
function alsoVisitedWhat(extra: TodayExtra): string {
  return [extra.listType, extra.offKind ? unplannedKindLabel(extra.offKind) : null, extra.statusLabel].filter(Boolean).join(" · ");
}

function TodayPlanGroupBlock({
  canValidate,
  group,
  onRowAction,
}: {
  canValidate: boolean;
  group: TodayPlanGroup<ListCustomer>;
  onRowAction: (customer: ListCustomer, action: ListRowAction) => void;
}) {
  const title = `${group.listType} · ${todayPlanGroupNote(group)}`;
  return (
    <CrmBlock className="border-t border-slate-100" title={title}>
      <CrmCardsOnPhone>
        {group.rows.map((row) => (
          <article
            className={`min-w-0 border-l-[3px] bg-white px-3 py-3 ${row.validated ? "border-l-emerald-500" : "border-l-amber-500"}`}
            key={row.stop.customerId}
          >
            <CustomerName row={row} />
            <div className="mt-1">
              <WhereParts row={row} />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              <ValidatedPill validated={row.validated} />
              <VisitedPill row={row} />
            </div>
            {row.customer ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <CustomerRowAction canValidate={canValidate} customer={row.customer} onAction={onRowAction} />
              </div>
            ) : null}
          </article>
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["30%", "32%", "14%", "12%", "12%"]}>
        <thead>
          <tr>
            <th className={crmThClassName} scope="col">
              Customer
            </th>
            <th className={crmThClassName} scope="col">
              Where and when
            </th>
            <th className={crmThClassName} scope="col">
              Validated
            </th>
            <th className={crmThClassName} scope="col">
              Visited
            </th>
            <th className={crmThClassName} scope="col">
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {group.rows.map((row) => (
            <tr key={row.stop.customerId}>
              <td className={crmTdClassName}>
                <CustomerName row={row} />
              </td>
              <td className={crmTdClassName}>
                <WhereParts row={row} />
              </td>
              <td className={crmTdClassName}>
                <ValidatedPill validated={row.validated} />
              </td>
              <td className={crmTdClassName}>
                <VisitedPill row={row} />
              </td>
              <td className={crmTdClassName}>
                {row.customer ? <CustomerRowAction canValidate={canValidate} customer={row.customer} onAction={onRowAction} /> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
    </CrmBlock>
  );
}

function CustomerName({ row }: { row: TodayPlanRow<ListCustomer> }) {
  const meta = gradeSpecialityText({ grade: row.stop.grade ?? null, speciality: row.stop.speciality, customerType: row.customer?.customerType ?? null });
  return (
    <>
      <span className="block break-words text-sm font-black text-slate-950" dir="auto">
        {row.stop.name}
      </span>
      {meta ? <span className="block break-words text-xs font-semibold text-slate-500">{meta}</span> : null}
    </>
  );
}

/** Each part in its own isolate, so an Arabic place never scrambles the clock beside it (`stopWhereParts`). */
function WhereParts({ row }: { row: TodayPlanRow<ListCustomer> }) {
  const parts = stopWhereParts(row.stop, row.stop.brick);
  return (
    <span className="block break-words text-xs font-semibold leading-5 text-slate-600">
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 ? " · " : null}
          <bdi>{part}</bdi>
        </span>
      ))}
    </span>
  );
}

function ValidatedPill({ validated }: { validated: boolean }) {
  return validated ? <CrmPill tone="good">Validated</CrmPill> : <CrmPill tone="warn">Not validated yet</CrmPill>;
}

function VisitedPill({ row }: { row: TodayPlanRow<ListCustomer> }) {
  if (!row.visited) return <CrmPill tone="neutral">Not visited yet</CrmPill>;
  return <CrmPill tone="good">{row.visitedAt ? `Visited ${row.visitedAt}` : "Visited"}</CrmPill>;
}
