import { Card } from "@/components/ui/card";
import type { MedicalRepPortalData } from "@/lib/employee-portal/service";

/**
 * The two semesters of January, February, July and August, kept apart (owner, 23 Dec 2026: "you separate
 * semester 1 than semester 2 … semester 1 can be closed and the first month from semester 2 is still
 * appearing"). The finished one is named with the month it is paid in; the running one has its own card.
 */
export function FinishedSemesterHeading({ data }: { data: MedicalRepPortalData }) {
  const finished = data.sales.finishedSemester;
  if (!finished) return null;
  return (
    <div className="border border-slate-200 border-l-[3px] border-l-slate-900 bg-white px-4 py-3">
      <p className="text-phx-lg font-bold tracking-tight text-slate-900">
        {data.sales.incentiveSemesterLabel} · {finished.closed ? "closed" : "ended"}, paid in {finished.paidIn}
      </p>
      {data.sales.incentiveSalaryNote ? (
        <p className="mt-1 text-phx-md leading-relaxed text-slate-600">{data.sales.incentiveSalaryNote}</p>
      ) : null}
    </div>
  );
}

/** For a rep who joined, or changed line, during the semester: which months the figure below counts. */
export function OwnMonthsNote({ data }: { data: MedicalRepPortalData }) {
  if (!data.sales.incentiveOwnMonthsNote) return null;
  return (
    <p className="border border-slate-200 border-l-[3px] border-l-orange-500 bg-white px-4 py-3 text-phx-md leading-relaxed text-slate-700">
      {data.sales.incentiveOwnMonthsNote}
    </p>
  );
}

export function RunningSemesterCard({ data }: { data: MedicalRepPortalData }) {
  const running = data.sales.runningSemester;
  if (!running) return null;
  const whole = (value: number) => Math.round(value).toLocaleString("en-US");
  const figures = [
    { label: "Achievement", value: running.target > 0 ? `${running.achievementPercent.toFixed(1)}%` : "No target yet" },
    ...(running.sato
      ? [{ label: "Sato achievement", value: running.sato.target > 0 ? `${running.sato.achievementPercent.toFixed(1)}%` : "No target yet" }]
      : []),
    { label: "Sales", value: `EGP ${whole(running.sales)}` },
    { label: "Target", value: running.target > 0 ? `EGP ${whole(running.target)}` : "No target yet" },
  ];
  return (
    <Card className="rounded border border-slate-200 bg-white p-5 shadow-[0_8px_20px_rgba(15,23,42,0.04)]">
      <p className="text-phx-lg font-bold tracking-tight text-slate-900">{running.label} · in progress</p>
      <p className="mt-1 text-phx-md leading-relaxed text-slate-600">
        {running.months.length > 0 ? `Counted so far: ${running.months.join(", ")}.` : "No month of it is published yet."}
        {" "}It is separate from the semester above.
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figures.map((figure) => (
          <div className="min-w-0 border-t border-slate-100 pt-2" key={figure.label}>
            <dt className="text-phx-sm font-bold uppercase tracking-[0.14em] text-slate-500">{figure.label}</dt>
            <dd className="mt-1 break-words text-lg font-black tabular-nums text-slate-900">{figure.value}</dd>
          </div>
        ))}
      </dl>
      {running.notice ? <p className="mt-3 text-phx-sm leading-relaxed text-slate-500">{running.notice}</p> : null}
    </Card>
  );
}
