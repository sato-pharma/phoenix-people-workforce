"use client";

import { Fragment, useMemo, useState } from "react";

import { PortalDesktopTable, PortalEmptyState, PortalRecordCard, PortalRecordFields, PortalResponsiveDataList, PortalSection } from "@/components/employee-portal/portal-primitives";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { FormField } from "@/components/ui/form-kit";
import { phxFieldClassName } from "@/components/ui/form-tokens";
import { rowDetailToggleProps, TableRowDetail } from "@/components/ui/table-row-detail";
import { badgeDayLabel } from "@/lib/badges/badge-day";
import { plural } from "@/lib/format/plural";
import { MY_TRAINING_PATH, PV_COURSE } from "@/lib/training-courses/course";
import type { CourseRecord } from "@/lib/training-courses/service";
import { lengthLabel } from "@/lib/training-courses/watching";

/**
 * Who is on the training, what they really watched and how they did (owner, 27 Dec 2026). The QPPV reads it on the PV
 * Training Evidence page, the Super Admin and Human Resources on Badges. It decides nothing: Phoenix marks every row.
 */

const COURSE = PV_COURSE;

const STATUS: Record<CourseRecord["status"], { label: string; tone: BadgeTone }> = {
  late: { label: "Late", tone: "danger" },
  not_started: { label: "Not started", tone: "neutral" },
  passed: { label: "Passed", tone: "ok" },
  quiz: { label: "Assessment next", tone: "warn" },
  watching: { label: "Watching", tone: "info" },
};

const linkClassName = "text-xs font-bold text-orange-700 underline-offset-2 hover:underline";
const day = (value: string): string => badgeDayLabel(value) ?? value;

const best = (row: CourseRecord): string => {
  if (row.attempts.length === 0) return "Not taken";
  return `${Math.max(...row.attempts.map((attempt) => attempt.percent))}%, ${row.attempts.length} ${plural(row.attempts.length, "attempt")}`;
};

const skippedOf = (part: CourseRecord["parts"][number]): string => (part.skips > 0 ? `Skipped ${lengthLabel(part.skippedSeconds)}, ${part.skips} ${plural(part.skips, "time")}` : "Nothing skipped");
const fastOf = (part: CourseRecord["parts"][number]): string => (part.fastSeconds >= 1 ? `${lengthLabel(part.fastSeconds)} played fast, up to ${part.topSpeed}x` : "Normal speed");

/** How each part was watched, and every attempt. */
function HowItWent({ row }: { row: CourseRecord }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <dl className="grid content-start gap-1.5">
        {row.parts.map((part) => (
          <div className="border-l-2 border-slate-300 pl-3" key={part.no}>
            <dt className="text-xs font-bold text-slate-900">{`Part ${part.no}, ${part.percent}% watched`}</dt>
            <dd className="text-xs text-slate-600">{part.percent === 0 && part.skips === 0 && part.fastSeconds < 1 ? "Not opened yet" : `${skippedOf(part)}. ${fastOf(part)}.`}</dd>
          </div>
        ))}
      </dl>
      <dl className="grid content-start gap-1.5">
        {row.attempts.map((attempt) => (
          <div className="border-l-2 border-slate-300 pl-3" key={attempt.no}>
            <dt className="text-xs font-bold text-slate-900">{`Attempt ${attempt.no}, ${attempt.passed ? "passed" : "not passed"}`}</dt>
            <dd className="text-xs text-slate-600">{`${attempt.right} of ${attempt.asked} right, ${attempt.percent}%`}</dd>
          </div>
        ))}
        {row.attempts.length === 0 ? <p className="text-xs text-slate-600">{row.videoCompletedAt ? "The video is finished and the assessment is waiting." : "The assessment opens after the video."}</p> : null}
      </dl>
    </div>
  );
}

function Certificate({ row }: { row: CourseRecord }) {
  if (row.certificateHref) return <a className={linkClassName} href={row.certificateHref} rel="noreferrer" target="_blank">Open the certificate</a>;
  return row.passedAt ? <span className="text-xs font-semibold text-slate-600">Certificate tomorrow morning</span> : null;
}

export function CourseRecords({ records }: { records: readonly CourseRecord[] }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(() => {
    const word = search.trim().toLowerCase();
    return records.filter((row) => !word || `${row.name} ${row.jobTitle ?? ""} ${STATUS[row.status].label}`.toLowerCase().includes(word));
  }, [records, search]);
  const passed = records.filter((row) => row.status === "passed").length;
  const late = records.filter((row) => row.status === "late").length;

  return (
    <PortalSection
      actions={
        records.length > 0 ? (
          <>
            <Badge className="whitespace-nowrap" tone="neutral">{`${passed} of ${records.length} passed`}</Badge>
            {late > 0 ? <Badge className="whitespace-nowrap" tone="danger">{`${late} late`}</Badge> : null}
          </>
        ) : null
      }
      description={
        <>
          Everybody who joins from 1 January 2027 watches the video and takes the assessment within the first month.{" "}
          <a className="font-bold text-orange-700 underline-offset-2 hover:underline" href={MY_TRAINING_PATH}>See it as a new joiner does</a>
        </>
      }
      eyebrow="Training record"
      title={COURSE.title}
    >
      <div className="grid gap-4 p-4 sm:p-5">
        {records.length > 5 ? (
          <FormField htmlFor="course-record-search" label="Find">
            <input className={phxFieldClassName} id="course-record-search" onChange={(event) => setSearch(event.target.value)} placeholder="Name, job title or status" value={search} />
          </FormField>
        ) : null}
        <PortalResponsiveDataList
          empty={
            records.length === 0 ? (
              <PortalEmptyState message="Phoenix adds each new joiner on the day they start." title="Nobody is on this training yet" />
            ) : (
              <PortalEmptyState message="Change the search." title="Nothing matches" />
            )
          }
          getKey={(row) => row.hrId}
          items={shown}
          renderCard={(row) => (
            <PortalRecordCard
              actions={
                <>
                  <button className={linkClassName} onClick={() => setOpen(open === row.hrId ? null : row.hrId)} type="button" {...rowDetailToggleProps(`course-card-${row.hrId}`, open === row.hrId)}>
                    {open === row.hrId ? "Close" : "How it was watched"}
                  </button>
                  <Certificate row={row} />
                </>
              }
              meta={row.jobTitle}
              status={<Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>}
              title={row.name}
            >
              <PortalRecordFields
                fields={[
                  { label: "Joined", value: day(row.joinedOn) },
                  { label: "Last day", value: day(row.dueOn) },
                  { label: "Video", value: `${row.percent}%` },
                  { label: "Assessment", value: best(row) },
                ]}
              />
              {open === row.hrId ? (
                <div className="mt-3" id={`course-card-${row.hrId}`}>
                  <HowItWent row={row} />
                </div>
              ) : null}
            </PortalRecordCard>
          )}
          renderTable={() => (
            <PortalDesktopTable
              cols={(
                <colgroup>
                  <col className="w-[27%]" />
                  <col className="w-[13%]" />
                  <col className="w-[13%]" />
                  <col className="w-[10%]" />
                  <col className="w-[17%]" />
                  <col className="w-[20%]" />
                </colgroup>
              )}
            >
              <thead className="bg-slate-50 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">
                <tr>
                  <th className="px-3 py-3">Person</th>
                  <th className="px-3 py-3">Joined</th>
                  <th className="px-3 py-3">Last day</th>
                  <th className="px-3 py-3">Video</th>
                  <th className="px-3 py-3">Assessment</th>
                  <th className="px-3 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {shown.map((row) => (
                  <Fragment key={row.hrId}>
                    <tr className="align-top">
                      <td className="break-words px-3 py-2">
                        <span className="block font-semibold text-slate-950">{row.name}</span>
                        {row.jobTitle ? <span className="block text-xs text-slate-500">{row.jobTitle}</span> : null}
                        <button className={linkClassName} onClick={() => setOpen(open === row.hrId ? null : row.hrId)} type="button" {...rowDetailToggleProps(`course-row-${row.hrId}`, open === row.hrId)}>
                          {open === row.hrId ? "Close" : "How it was watched"}
                        </button>
                      </td>
                      <td className="break-words px-3 py-2">{day(row.joinedOn)}</td>
                      <td className="break-words px-3 py-2">{day(row.dueOn)}</td>
                      <td className="px-3 py-2 font-semibold tabular-nums">{`${row.percent}%`}</td>
                      <td className="break-words px-3 py-2">{best(row)}</td>
                      <td className="px-3 py-2">
                        <span className="flex flex-col items-start gap-1.5">
                          <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>
                          <Certificate row={row} />
                        </span>
                      </td>
                    </tr>
                    {open === row.hrId ? (
                      <TableRowDetail colSpan={6} id={`course-row-${row.hrId}`}>
                        <HowItWent row={row} />
                      </TableRowDetail>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </PortalDesktopTable>
          )}
        />
      </div>
    </PortalSection>
  );
}
