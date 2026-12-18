import { AdminDelete } from "@/components/phoenix-crm/admin-delete";
import { cairoStamp, dayLabelLong } from "@/components/phoenix-crm/format";
import { PrivateCalendarEntriesList, privateCalendarUnreadNote } from "@/components/phoenix-crm/private-calendar-entries-list";
import { ManagerBestOrderButton } from "@/components/phoenix-crm/manager-best-order";
import { ManagerMissedRecordPanel } from "@/components/phoenix-crm/manager-missed-record-panel";
import { ManagerPlanActualTable } from "@/components/phoenix-crm/manager-plan-actual-table";
import { CrmBlock, CrmEmpty, CrmNote, CrmPanel, CrmStat, CrmStatGrid } from "@/components/phoenix-crm/ui";
import { waitingCountedAsVisitsNote } from "@/lib/crm/call-rate";
import { adminDeleteTargetOfManagerDayVisit } from "@/lib/phoenix-crm/admin-delete-rules";
import { buildPlanVsActual } from "@/lib/phoenix-crm/manager-day-plan";
import { managerDayVisitsUnreadNote } from "@/lib/phoenix-crm/manager-visit-detail";
import { MISSED_RECORD_MARK } from "@/lib/phoenix-crm/missed-records";
import { LEAVE_UNREAD_NOTE } from "@/lib/phoenix-crm/plan-leave";
import { archiveHistoryNote } from "@/lib/phoenix-crm/unplanned-rules";
// Through `view-types`, never `server/manager-day-detail`: a component may not import server code.
import type { PhoenixCrmManagerDayDetail } from "@/lib/phoenix-crm/view-types";

/**
 * Phoenix CRM — one MANAGER'S day, in full, on its own page.
 *
 * Owner, 2026-10-20: a district manager's visits appeared as a bare count on the team calendar; he asked for
 * "name, address, brick, type, AM/PM, when, single, double — every single detail, in a very premium, polished
 * way". The manager's row on the calendar now opens here, in a new tab, and this page is a leaf — the way back
 * is the tab the reader came from.
 *
 * 🔴 THE FIGURES ARE THE CALENDAR CELL'S OWN, and AM · PM · Pharmacies stay three figures apart: there is no
 *    combined number on this page. His own single visits count in his own report only — said here in words, so
 *    nobody reads a manager's "3" as three more calls on a territory.
 * 🔴 The day is the SAME table the private calendar draws (`ManagerPlanActualTable`), so the two never describe one
 *    visit two ways.
 */
export function ManagerDayView({ view }: { view: PhoenixCrmManagerDayDetail }) {
  const { figures, manager, visits } = view;
  // Counted above as visits, in no KPI yet (owner, 2026-11-27) — the sentence the calendar and the rep's day print.
  const waiting = waitingCountedAsVisitsNote(figures.awaitingValidation);
  const history = archiveHistoryNote(figures.archiveHistory);
  const { rows, summary } = buildPlanVsActual(view.plan, visits);
  // 🔴 A kind of visit that could not be read (owner, 18 Dec 2026): the figures would be short, so they are withheld
  // and the page says which kind is missing — never a smaller day drawn as if it were the whole one.
  const visitsUnread = managerDayVisitsUnreadNote(view.visitsUnread);
  // 🔴 THE "BEST ORDER" BUTTON (owner, 15 Dec 2026: "Both plans") — the key is set and a half holds two planned
  // customers or more (one has no order to suggest). A suggestion only; the route opens this day through the page's
  // own gate and answers the plan's keys, never a point.
  const plannedHalves = (view.plan?.halves ?? []).map((half) => ({
    customers: half.customers.map((customer) => ({ key: customer.key, name: customer.name })),
    half: half.half,
  }));
  const keysIn = (half: "AM" | "PM") =>
    new Set(plannedHalves.filter((entry) => entry.half === half).flatMap((entry) => entry.customers.flatMap((customer) => (customer.key ? [customer.key] : []))));
  const offerBestOrder = view.bestOrderAvailable && (keysIn("AM").size > 1 || keysIn("PM").size > 1);

  return (
    <div className="grid min-w-0 gap-3">
      <CrmPanel
        description={`${manager.title}${manager.reportsTo ? ` · under ${manager.reportsTo}` : ""}`}
        eyebrow="Phoenix CRM · the manager's day in full"
        title={`${manager.name} · ${dayLabelLong(view.date)}`}
      >
        <CrmBlock title="The day">
          {visitsUnread ? (
            <CrmNote title="Some of this day's visits could not be read" tone="warn">
              <p>{visitsUnread}</p>
            </CrmNote>
          ) : (
            <CrmStatGrid>
              <CrmStat label="AM" note="Counted in the calendar cell" value={figures.am} />
              <CrmStat label="PM" note="Counted in the calendar cell" value={figures.pm} />
              <CrmStat label="Pharmacies" note="Counted apart, never inside AM or PM" value={figures.pharmacies} />
              <CrmStat label="Visits listed below" note="Every visit logged for this manager on this day" value={visits.length} />
            </CrmStatGrid>
          )}
          {!visitsUnread && visits.length > 0 ? (
            <CrmStatGrid className="mt-2 md:grid-cols-3">
              <CrmStat label="Own single visits" note="Made alone, counted in the manager's own report only" value={figures.ownSingle} />
              {figures.ownWithSenior > 0 ? (
                <CrmStat label="Visits with a manager" note="On a With my manager half-day, counted in the manager's own report only" value={figures.ownWithSenior} />
              ) : null}
              <CrmStat label="Double visits" note="With a rep, logged by the rep" value={figures.doubles} />
              <CrmStat label="Chain visits" note="With a rep and two or more others" value={figures.chains} />
            </CrmStatGrid>
          ) : null}
          {waiting ? (
            <CrmNote title="Visits waiting for validation" tone="info">
              <p>{waiting}.</p>
            </CrmNote>
          ) : null}
          {history ? (
            <CrmNote title="History from the old system" tone="info">
              <p>{history}</p>
            </CrmNote>
          ) : null}
          {view.onLeave ? (
            <CrmNote title="HR has approved leave covering this day" tone="info">
              <p>Anything below was still logged on the day.</p>
            </CrmNote>
          ) : null}
          {view.leaveUnread ? (
            <p className="mt-2 break-words text-sm font-semibold leading-6 text-amber-800">{LEAVE_UNREAD_NOTE}</p>
          ) : null}
          {/* 🔴 How he recorded the day — the meeting, training or travel the calendar square drew (owner,
              2026-11-27: "when I press, for example, meetings doesn't appear"). */}
          {view.dayActivity ? (
            <p className="mt-2 break-words text-sm font-semibold leading-6 text-slate-700">
              <span className="font-black text-slate-900">Recorded as: </span>
              {view.dayActivity.activityLabel}
              {view.dayActivity.halfDay ? " (half day)" : ""}
              {view.dayActivity.note ? (
                <>
                  {" — "}
                  <span dir="auto">{view.dayActivity.note}</span>
                </>
              ) : null}
              {view.dayActivity.enteredByAdmin ? ` · ${MISSED_RECORD_MARK}` : ""}
            </p>
          ) : null}
          {view.dayActivityUnread ? (
            <p className="mt-2 break-words text-sm font-semibold leading-6 text-amber-800">
              How this day was recorded could not be read just now, so a meeting, training or travel day is not shown here.
            </p>
          ) : null}
          <PrivateCalendarEntriesList entries={view.privateCalendarEntries} />
          {view.privateCalendarUnread.length > 0 ? (
            <p className="mt-2 break-words text-sm font-semibold leading-6 text-amber-800">{privateCalendarUnreadNote(view.privateCalendarUnread)}</p>
          ) : null}
        </CrmBlock>

        <CrmBlock title="Plan against actual, with the detail of every visit">
          {offerBestOrder ? <ManagerBestOrderButton date={view.date} halves={plannedHalves} seatId={manager.seatId} /> : null}
          {rows.length === 0 && visitsUnread ? (
            <CrmEmpty message="Reload the page in a minute." title="The visits could not be read just now" />
          ) : rows.length === 0 ? (
            <CrmEmpty
              message="Nothing was planned for this day and no single visit of their own or ride-along with a rep was recorded."
              title="Nothing planned, nothing logged"
            />
          ) : (
            <ManagerPlanActualTable plan={view.plan} planUnread={view.planUnread} rows={rows} summary={summary} />
          )}
        </CrmBlock>

        {/* The Super Admin enters what the manager missed (owner, 2026-10-24: "Visits and days"); the server
            decided it — `missedRecords` is null for everyone else and for a day still to come. */}
        {view.missedRecords ? (
          <ManagerMissedRecordPanel date={view.date} managerKey={view.missedRecords.managerKey} managerName={manager.name} />
        ) : null}

        {view.adminDeletes && visits.length > 0 ? (
          <CrmBlock title="Delete a visit">
            <p className="mb-2 break-words text-xs font-semibold leading-5 text-slate-500">
              Only you see this. A deleted visit leaves the day and every figure as if it never happened; a copy is kept.
            </p>
            <ul className="grid min-w-0 gap-3">
              {visits.map((visit) => {
                const target = adminDeleteTargetOfManagerDayVisit(visit.id);
                if (!target) return null;
                return (
                  <li className="grid min-w-0 gap-2 border-t border-slate-100 pt-3 first:border-t-0 first:pt-0" key={visit.id}>
                    <p className="break-words text-sm font-semibold leading-6 text-slate-800">
                      <bdi>{visit.customerName}</bdi> · {visit.kindLabel}
                      {visit.loggedAt ? ` · ${cairoStamp(visit.loggedAt)}` : ""}
                    </p>
                    <AdminDelete id={target.id} isTest={view.isTest} kind={target.kind} subject={`The visit to ${visit.customerName}`} />
                  </li>
                );
              })}
            </ul>
          </CrmBlock>
        ) : null}
      </CrmPanel>
    </div>
  );
}
