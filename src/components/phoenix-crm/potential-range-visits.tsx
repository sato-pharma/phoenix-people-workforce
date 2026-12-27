"use client";

/**
 * Phoenix CRM — every visit to one customer, the newest first (the CEO, 27 Dec 2026: "the history of these visits, with
 * their comments, their dates, everything"): the day and the time, who went and with whom, the products, the objection,
 * the comment, the samples and the next step.
 *
 * A VISIT A MANAGER MADE HIMSELF is in blue, under his own name, and is counted apart from the rep's.
 *
 * 🔴 A VISIT LEFT OUT OF THE KPIs FOR A FAKE LOCATION STANDS IN ITS PLACE, IN RED, WITH HOW SURE THAT IS, AND IN NO COUNT
 * (owner, 27 Dec 2026). Who is told what is `leftOutSight`: one a manager was on says only "Not counted" to most readers,
 * and what a reader is not told is not in his copy at all. No position, distance or accuracy is on this page for anybody.
 */

import { useState } from "react";
import { usePathname } from "next/navigation";

import { cairoClock, countText, dayLabel, dayLabelWithYear, monthLabel, plural } from "@/components/phoenix-crm/format";
import { PotentialPanel } from "@/components/phoenix-crm/potential-parts";
import { CrmChoice, CrmEmpty, CrmPanel, CrmPill, CrmShowMore } from "@/components/phoenix-crm/ui";
import { MISSED_RECORD_MARK } from "@/lib/phoenix-crm/missed-records";
import { agoText, countedVisits, leftOutText, managersVisits, RANGE_VISIT_KINDS, visitsListed, visitsMarked, VISITS_ON_RECORD_FROM, type RangeVisit, type RangeVisitsPage } from "@/lib/phoenix-crm/potential-ranges-rules";
import { cn } from "@/lib/utils";

const PAGE = 30;

function Fact({ children, label }: { children: string; label: string }) {
  return (
    <p className="min-w-0 break-words text-sm font-semibold leading-6 text-slate-700">
      <span className="font-black text-slate-900">{`${label}: `}</span>
      <span dir="auto">{children}</span>
    </p>
  );
}

function VisitItem({ visit }: { visit: RangeVisit }) {
  const fake = visit.leftOut?.mark === "fake" ? visit.leftOut : null;
  return (
    <li className={cn("grid min-w-0 gap-3 border-l-4 px-4 py-4 sm:px-5 md:grid-cols-[13rem_minmax(0,1fr)] md:gap-6", fake ? "border-l-rose-600 bg-rose-50" : visit.kind === "manager" ? "border-l-sky-600" : visit.kind === "single" ? "border-l-slate-200" : "border-l-orange-500")}>
      <div className="min-w-0">
        <p className="text-base font-black leading-6 text-slate-950">{dayLabelWithYear(visit.day)}</p>
        <p className="text-xs font-semibold leading-5 text-slate-500">{visit.at ? `Saved at ${cairoClock(visit.at)}` : "No time recorded"}</p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          <CrmPill tone={visit.kind === "single" ? "neutral" : visit.kind === "manager" ? "info" : "orange"}>{RANGE_VISIT_KINDS[visit.kind]}</CrmPill>
          {visit.leftOut?.mark === "not_counted" ? <CrmPill>Not counted</CrmPill> : null}
          {visit.offPlan ? <CrmPill>{visit.offPlan}</CrmPill> : null}
        </div>
      </div>
      <div className="grid min-w-0 content-start gap-1">
        {fake ? <p className="mb-1 break-words text-sm font-black leading-6 text-rose-700">{leftOutText(fake.percent)}</p> : null}
        <p className="break-words text-sm font-black leading-6 text-slate-950">{visit.withPeople.length > 0 ? `${visit.by}, with ${visit.withPeople.join(" and ")}` : visit.by}</p>
        <Fact label="Products">{visit.products.length > 0 ? visit.products.join(" · ") : "None recorded"}</Fact>
        <Fact label="Comment">{visit.comment ?? "None written"}</Fact>
        {visit.detail ? <Fact label="The visit in full">{visit.detail}</Fact> : null}
        {visit.objection ? <Fact label="Objection">{visit.objection}</Fact> : null}
        {visit.samples.length > 0 ? <Fact label="Samples">{visit.samples.join(" · ")}</Fact> : null}
        {visit.nextStep ? <Fact label="Next step">{visit.nextStepOn ? `${visit.nextStep}, by ${dayLabel(visit.nextStepOn)}` : visit.nextStep}</Fact> : null}
        {visit.enteredByAdmin ? <p className="text-xs font-semibold text-slate-500">{MISSED_RECORD_MARK}</p> : null}
      </div>
    </li>
  );
}

export function PotentialRangeVisits({ page }: { page: RangeVisitsPage }) {
  const { customer } = page;
  const pathname = usePathname();
  const [since, setSince] = useState(page.since);
  const [limit, setLimit] = useState(PAGE);
  const visits = visitsListed(page, since);
  const shown = visits.slice(0, limit);
  const counted = countedVisits(visits);
  const managers = managersVisits(visits);
  const fake = visitsMarked(visits, "fake");
  const notCounted = visitsMarked(visits, "not_counted");
  const months = [...new Set(shown.map((visit) => visit.day.slice(0, 7)))];
  const olderThanRecord = customer.joinedOn !== null && customer.joinedOn < VISITS_ON_RECORD_FROM;

  const pick = (next: RangeVisitsPage["since"]) => {
    setSince(next);
    setLimit(PAGE);
    window.history.replaceState(null, "", `${pathname}?customer=${customer.customerId}${next === "all" ? "&since=all" : ""}`);
  };

  return (
    <div className="grid min-w-0 gap-4">
      <CrmPanel>
        <div className="grid min-w-0 gap-5 px-4 py-5 sm:px-5">
          <div className="min-w-0">
            <h2 className="break-words text-2xl font-black leading-8 tracking-tight text-slate-950">
              <bdi>{customer.name}</bdi>
            </h2>
            <p className="mt-0.5 break-words text-sm font-semibold text-slate-500">
              {[customer.speciality ?? "No speciality", customer.grade ? `Grade ${customer.grade}` : "No grade"].join(" · ")}
              {customer.brick ? (
                <>
                  {" · "}
                  <bdi>{customer.brick}</bdi>
                </>
              ) : null}
            </p>
            <p className="break-words text-sm font-semibold text-slate-500">
              {[customer.repName, customer.areaName, customer.joinedOn ? `joined ${dayLabelWithYear(customer.joinedOn)}` : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          <dl className="grid min-w-0 grid-cols-2 gap-x-5 gap-y-4 border-t border-slate-200 pt-4 sm:grid-cols-4">
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-slate-500">Last visit</dt>
              <dd className="mt-1 text-lg font-black leading-6 text-slate-950">{customer.lastVisit ? dayLabelWithYear(customer.lastVisit) : "Not visited yet"}</dd>
              {customer.lastVisit ? <dd className="text-xs font-semibold text-slate-500">{agoText(customer.lastVisit, page.today)}</dd> : null}
              {customer.lastVisitByManager ? <dd className="text-xs font-bold text-sky-700">By a manager</dd> : null}
            </div>
            {page.potential.map((entry) => (
              <div className="min-w-0" key={entry.family}>
                <dt className="break-words text-xs font-semibold text-slate-500">{entry.family}</dt>
                <dd className="mt-1 text-lg font-black leading-6 text-slate-950 tabular-nums">{countText(entry.rx)}</dd>
                <dd className="text-xs font-semibold text-slate-500">Rx a month</dd>
              </div>
            ))}
          </dl>
          <CrmChoice
            columns={2}
            label="Which visits"
            onChange={pick}
            options={[
              { value: "joined" as const, label: "Since the rep joined", note: plural(customer.visitsSinceJoined, "visit", "visits") },
              { value: "all" as const, label: "Every visit on record", note: plural(customer.visits, "visit", "visits") },
            ]}
            value={since}
          />
        </div>
      </CrmPanel>
      <PotentialPanel note={olderThanRecord || since === "all" ? "Visits are on record from January 2026." : undefined} title={plural(counted, "visit", "visits")}>
        {managers > 0 ? (
          <p className="break-words border-b border-sky-200 bg-sky-50 px-4 py-3 text-sm font-black text-sky-800 sm:px-5">{`${plural(managers, "more visit was", "more visits were")} made by a manager and counted apart from the rep's.`}</p>
        ) : null}
        {fake > 0 ? (
          <p className="break-words border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm font-black text-rose-700 sm:px-5">{`${plural(fake, "more visit is", "more visits are")} shown in red and counted nowhere, because the location is likely fake.`}</p>
        ) : null}
        {notCounted > 0 ? (
          <p className="break-words border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-600 sm:px-5">{`${plural(notCounted, "more visit is", "more visits are")} shown and not counted.`}</p>
        ) : null}
        {page.waiting > 0 ? (
          <p className="break-words border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-600 sm:px-5">{`${plural(page.waiting, "more visit is", "more visits are")} waiting for approval and not counted yet.`}</p>
        ) : null}
        {visits.length === 0 ? (
          <CrmEmpty title={since === "joined" ? "No visit since the rep joined" : "No visit on record"} />
        ) : (
          months.map((month) => {
            const inMonth = visits.filter((visit) => visit.day.startsWith(month));
            return (
              <section aria-label={monthLabel(month)} key={month}>
                <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-black text-slate-900 sm:px-5">
                  {monthLabel(month)}
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">{plural(countedVisits(inMonth), "visit", "visits")}</span>
                </h3>
                <ol className="divide-y divide-slate-100 border-b border-slate-200">
                  {shown
                    .filter((visit) => visit.day.startsWith(month))
                    .map((visit) => (
                      <VisitItem key={visit.visitId} visit={visit} />
                    ))}
                </ol>
              </section>
            );
          })
        )}
        <CrmShowMore left={visits.length - shown.length} onMore={() => setLimit((held) => held + PAGE)} page={PAGE} />
      </PotentialPanel>
    </div>
  );
}
