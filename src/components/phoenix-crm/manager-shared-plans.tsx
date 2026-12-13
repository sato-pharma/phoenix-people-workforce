"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Users } from "lucide-react";

import { KpiSection } from "@/components/crm/kpis-chrome";
import { DailyPlanSection } from "@/components/phoenix-crm/daily-plan-report";
import { FormActions, FormError, FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxSelectClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { managerSlotKindLabel, type ManagerSlotKind } from "@/lib/phoenix-crm/manager-plan-rules";
import {
  CONFLICT_MESSAGE_MAX,
  halfWords,
  sharedDayHeading,
  planBrowseHref,
  type ConflictAnswer,
  type PlanBrowseChoice,
  type PlanBrowseFocus,
  type PlanBrowseOption,
  type SharedConflictView,
  type SharedHalfView,
  type SharedPlanPerson,
  type SharedPlansView,
} from "@/lib/phoenix-crm/manager-plan-sharing-rules";

/**
 * Managers' plans (owner, 2026-12-13, Hossam Reda's "Plan alignment"): the sales, product and training managers' approved weeks side by
 * side, one section a person, each day's morning and afternoon under it. Two managers with the same person the same
 * day is a sky line with the people icon — never red, never a warning (owner, 2026-10-24). A Conflict Request is
 * sent from a half-day, and answered in the requests panel on top.
 */

const LABEL = "text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500";
const LINK = "border border-slate-300 bg-white px-3 py-1.5 text-phx-sm font-black uppercase tracking-[0.1em] text-slate-700 hover:bg-slate-50";
const LINK_ON = "border border-slate-900 bg-slate-900 px-3 py-1.5 text-phx-sm font-black uppercase tracking-[0.1em] text-white";

/** The edge colour of each half-day kind — the same as District Managers' Plans. */
const KIND_EDGE: Record<string, string> = {
  admin: "border-l-slate-400",
  single_visit: "border-l-violet-700",
  with_area: "border-l-teal-700",
  with_dm: "border-l-indigo-700",
  with_rep: "border-l-sky-700",
  with_senior: "border-l-indigo-700",
};

async function post(url: string, body: unknown): Promise<string | null> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const answer = (await response.json().catch(() => null)) as { success?: boolean; error?: { message?: string } | string } | null;
    if (response.ok && answer?.success) return null;
    const error = answer?.error;
    return (typeof error === "string" ? error : error?.message) || "That did not go through. Try again.";
  } catch {
    return "No connection. Try again.";
  }
}

function RequestForm({ half, ownerName, onDone }: { half: SharedHalfView; ownerName: string; onDone: () => void }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `conflict-${half.slotId}`;
  async function send() {
    setBusy(true);
    setError(null);
    const failed = await post("/api/phoenix-crm/manager-plans/conflicts", { slot: half.slotId, message });
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    onDone();
    router.refresh();
  }
  return (
    <div className="grid gap-2 border border-slate-200 bg-slate-50 p-3">
      <p className="break-words text-phx-sm text-slate-700">
        {ownerName} is told you also have a plan on {sharedDayHeading(half.date)} with the same person, in-app, by Telegram and on the phone.
      </p>
      <FormField htmlFor={id} label="Message (optional)" hint={`Up to ${CONFLICT_MESSAGE_MAX} characters.`}>
        <textarea className={phxTextareaClassName} id={id} maxLength={CONFLICT_MESSAGE_MAX} onChange={(event) => setMessage(event.target.value)} rows={2} value={message} />
      </FormField>
      <FormError>{error}</FormError>
      <FormActions
        left={
          <button className={phxButtonGhostClassName} disabled={busy} onClick={onDone} type="button">
            Cancel
          </button>
        }
        right={
          <button className={phxButtonPrimaryClassName} disabled={busy} onClick={send} type="button">
            {busy ? "Sending" : "Send Conflict Request"}
          </button>
        }
      />
    </div>
  );
}

function Half({ half, ownerName }: { half: SharedHalfView; ownerName: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className={`grid min-w-0 gap-1 border-l-2 pl-3 ${KIND_EDGE[half.kind] ?? "border-l-slate-400"}`}>
      <p className="break-words text-phx-md font-black text-slate-900">
        <span className="mr-1.5 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">{half.half}</span>
        {half.text}
      </p>
      <p className="break-words text-phx-xs font-semibold uppercase tracking-[0.1em] text-slate-400">
        {managerSlotKindLabel(half.kind as ManagerSlotKind)}
        {half.line ? ` · ${half.line}` : ""}
      </p>
      {half.note ? <p className="break-words text-phx-sm text-slate-600">{half.note}</p> : null}
      {half.alsoThere.map((other) => (
        <p className="flex items-start gap-1.5 break-words text-phx-sm font-semibold text-sky-800" key={`${other.name}|${other.text}`}>
          <Users aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Same person that day: {other.name} ({other.halves}) — {other.text}
          </span>
        </p>
      ))}
      {half.requested ? (
        <p className="text-phx-sm font-semibold text-slate-500">You sent a Conflict Request about this half-day</p>
      ) : half.canRequest && !asking ? (
        <div>
          <button className={phxButtonGhostClassName} onClick={() => setAsking(true)} type="button">
            Conflict Request
          </button>
        </div>
      ) : null}
      {asking ? <RequestForm half={half} onDone={() => setAsking(false)} ownerName={ownerName} /> : null}
    </div>
  );
}

function PersonWeek({ person, days }: { person: SharedPlanPerson; days: string[] }) {
  return (
    <KpiSection description={`${person.title} · ${person.isViewer ? `Your week · ${person.statusLabel}` : person.statusLabel}`} title={person.isViewer ? `${person.name} (you)` : person.name}>
      <div className="grid gap-px bg-slate-100 sm:grid-cols-2 xl:grid-cols-3">
        {days.map((date) => {
          const halves = person.halves.filter((half) => half.date === date);
          return (
            <div className="grid content-start gap-2 bg-white p-4" key={date}>
              <p className={LABEL}>{sharedDayHeading(date)}</p>
              {halves.length === 0 ? <p className="text-phx-sm text-slate-400">Nothing planned</p> : null}
              {halves.map((half) => (
                <Half half={half} key={half.slotId} ownerName={person.name} />
              ))}
            </div>
          );
        })}
      </div>
    </KpiSection>
  );
}

const STATUS_WORDS: Record<SharedConflictView["status"], string> = { open: "Waiting for an answer", answered: "Answered", withdrawn: "Withdrawn" };

function RequestRow({ request }: { request: SharedConflictView }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `answer-${request.id}`;
  async function send(body: { answer?: ConflictAnswer; withdraw?: boolean }) {
    setBusy(true);
    setError(null);
    const failed = await post("/api/phoenix-crm/manager-plans/conflicts/answer", { id: request.id, note, ...body });
    setBusy(false);
    if (failed) setError(failed);
    else router.refresh();
  }
  const incoming = request.direction === "incoming";
  return (
    <li className="grid gap-2 px-4 py-3">
      <p className="break-words text-phx-md font-black text-slate-900">
        {incoming ? `From ${request.otherName}` : `To ${request.otherName}`}
        <span className="ml-1.5 text-phx-sm font-semibold text-slate-500">{request.otherTitle}</span>
      </p>
      <p className="break-words text-phx-sm text-slate-700">
        {sharedDayHeading(request.date)} {halfWords(request.half)} · {request.subject}
      </p>
      {request.message ? <p className="break-words text-phx-sm text-slate-600">&ldquo;{request.message}&rdquo;</p> : null}
      {request.priorityLine ? <p className="break-words text-phx-sm font-semibold text-slate-700">{request.priorityLine}</p> : null}
      <p className={LABEL}>
        {STATUS_WORDS[request.status]}
        {request.answerLabel ? ` · ${request.answerLabel}` : ""}
      </p>
      {request.answerNote ? <p className="break-words text-phx-sm text-slate-600">&ldquo;{request.answerNote}&rdquo;</p> : null}
      {request.choices.length > 0 ? (
        <div className="grid gap-2">
          <FormField htmlFor={id} label="Note with your answer (optional)">
            <textarea className={phxTextareaClassName} id={id} maxLength={CONFLICT_MESSAGE_MAX} onChange={(event) => setNote(event.target.value)} rows={2} value={note} />
          </FormField>
          <div className="flex flex-wrap gap-2">
            {request.choices.map((choice) => (
              <button className={phxButtonGhostClassName} disabled={busy} key={choice.key} onClick={() => send({ answer: choice.key })} type="button">
                {choice.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {request.canWithdraw ? (
        <div>
          <button className={phxButtonGhostClassName} disabled={busy} onClick={() => send({ withdraw: true })} type="button">
            Withdraw
          </button>
        </div>
      ) : null}
      <FormError>{error}</FormError>
    </li>
  );
}

/** The empty card names the week picked: "the coming week", "this week" or "the week of Saturday 5 Dec". */
function emptyWeekText(view: SharedPlansView): string {
  const label = view.weeks.find((week) => week.weekStart === view.weekStart)?.label ?? "";
  const week =
    label === "This week" ? "this week" : label === "Coming week" ? "the coming week" : `the week of ${sharedDayHeading(view.weekStart)}`;
  return `No approved week for ${week} yet.`;
}

/** The week label in the drop list: "This week", "Coming week" or "Week of Saturday 14 Nov". */
function weekOptionLabel(week: { weekStart: string; label: string }): string {
  return week.label === `Week of ${week.weekStart}` ? `Week of ${sharedDayHeading(week.weekStart)}` : week.label;
}

function BrowseSelect({
  id,
  label,
  empty,
  options,
  value,
  onPick,
}: {
  id: string;
  label: string;
  empty: string;
  options: PlanBrowseOption[];
  value: string | null;
  onPick: (value: string | null) => void;
}) {
  return (
    <FormField htmlFor={id} label={label}>
      <select className={phxSelectClassName} id={id} onChange={(event) => onPick(event.target.value || null)} value={value ?? ""}>
        <option value="">{empty}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FormField>
  );
}

/**
 * The company browser (owner, 13 Dec 2026, on Hossam Reda's email): any week from a drop list, then line → regional
 * manager → district manager → medical rep, each list cascading from the one before. Stopping at any level shows that
 * person's week; a higher pick clears every pick below it.
 */
function PlanBrowser({ view }: { view: SharedPlansView }) {
  const router = useRouter();
  const { browse } = view;
  const choice = browse.choice;
  const go = (week: string, next: PlanBrowseChoice) => router.push(planBrowseHref(week, next), { scroll: false });
  return (
    <div className="grid gap-3 border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-5">
      <FormField htmlFor="plan-browse-week" label="Week">
        <select className={phxSelectClassName} id="plan-browse-week" onChange={(event) => go(event.target.value, choice)} value={view.weekStart}>
          {browse.allWeeks.map((week) => (
            <option key={week.weekStart} value={week.weekStart}>
              {weekOptionLabel(week)}
            </option>
          ))}
        </select>
      </FormField>
      <BrowseSelect
        empty={browse.lines.length > 0 ? "All lines" : "No line in your reach"}
        id="plan-browse-line"
        label="Line"
        onPick={(line) => go(view.weekStart, { line, rsm: null, dm: null, rep: null })}
        options={browse.lines}
        value={choice.line}
      />
      {choice.line ? (
        <>
          <BrowseSelect
            empty={browse.rsms.length > 0 ? "Every regional manager" : "No regional manager on this line"}
            id="plan-browse-rsm"
            label="Regional manager"
            onPick={(rsm) => go(view.weekStart, { line: choice.line, rsm, dm: null, rep: null })}
            options={browse.rsms}
            value={choice.rsm}
          />
          <BrowseSelect
            empty={browse.dms.length > 0 ? "Choose a district manager" : "No district manager here"}
            id="plan-browse-dm"
            label="District manager"
            onPick={(dm) => go(view.weekStart, { line: choice.line, rsm: choice.rsm, dm, rep: null })}
            options={browse.dms}
            value={choice.dm}
          />
          {choice.dm ? (
            <BrowseSelect
              empty={browse.reps.length > 0 ? "Choose a medical rep" : "No rep under this district manager"}
              id="plan-browse-rep"
              label="Medical rep"
              onPick={(rep) => go(view.weekStart, { ...choice, rep })}
              options={browse.reps}
              value={choice.rep}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** The person picked in the browser: a manager's week as the circle shows it, or a rep's week with every doctor in it. */
function BrowseFocus({ focus, days }: { focus: PlanBrowseFocus; days: string[] }) {
  if (focus.kind === "manager") {
    if (focus.person) return <PersonWeek days={days} person={focus.person} />;
    return (
      <KpiSection description={focus.title} title={focus.name}>
        <p className="break-words px-4 py-3 text-phx-md font-semibold text-slate-500">{focus.emptyText}</p>
      </KpiSection>
    );
  }
  const report = focus.report;
  return (
    <KpiSection description={`Medical rep · ${focus.territory}`} title={focus.name}>
      {report ? (
        <DailyPlanSection
          idPrefix="plan-browse"
          needsTerritory={false}
          problem={null}
          resource={{ data: report, error: null, loading: false, reload: () => undefined, replace: () => undefined }}
          showIntro={false}
        />
      ) : (
        <p className="break-words px-4 py-3 text-phx-md font-semibold text-slate-500">{focus.emptyText ?? "This week could not be read."}</p>
      )}
    </KpiSection>
  );
}

export function ManagerSharedPlans({ view }: { view: SharedPlansView }) {
  const open = view.requests.filter((request) => request.status === "open" && request.direction === "incoming").length;
  return (
    <div className="grid gap-5">
      <nav aria-label="Week" className="flex flex-wrap gap-2">
        {view.weeks.map((week) => (
          <Link className={week.weekStart === view.weekStart ? LINK_ON : LINK} href={planBrowseHref(week.weekStart, view.browse.choice)} key={week.weekStart} scroll={false}>
            {week.label === `Week of ${week.weekStart}` ? (
              <>
                {/* A phone gets "14 Nov": six full labels filled its first screen (preview of PR 1090, 2026-12-13). */}
                <span className="sm:hidden">{sharedDayHeading(week.weekStart).replace(/^\S+ /, "")}</span>
                <span className="hidden sm:inline">Week of {sharedDayHeading(week.weekStart)}</span>
              </>
            ) : (
              week.label
            )}
          </Link>
        ))}
      </nav>

      <PlanBrowser view={view} />

      {view.focus ? <BrowseFocus days={view.days} focus={view.focus} /> : null}

      {view.browse.choice.line ? (
        <p className={LABEL}>The managers who plan weeks on this line</p>
      ) : null}

      <div className="border border-slate-200 bg-white">
        <p className="break-words px-4 py-3 text-phx-sm text-slate-700">
          {view.access === "planner"
            ? "Every sales, product and training manager's week shows here once it is approved, and yours whatever its state. Where another manager has a plan the same day with the same person, send a Conflict Request from that half-day. The sales manager's plan comes first."
            : "Every sales, product and training manager's week shows here once it is approved. Conflict Requests are sent and answered by the managers who plan the weeks."}
        </p>
        {view.notApproved.length > 0 ? (
          <p className="break-words border-t border-slate-100 bg-slate-50 px-4 py-2 text-phx-sm text-slate-500">No approved week yet: {view.notApproved.join(", ")}</p>
        ) : null}
      </div>

      {view.requests.length > 0 ? (
        <KpiSection description={open > 0 ? `${open} waiting for your answer` : "Sent and received this week"} title="Conflict Requests">
          <ul className="grid divide-y divide-slate-100">
            {view.requests.map((request) => (
              <RequestRow key={request.id} request={request} />
            ))}
          </ul>
        </KpiSection>
      ) : null}

      {view.people.length === 0 ? (
        <p className="border border-slate-200 bg-white px-4 py-3 text-phx-md font-semibold text-slate-500">{emptyWeekText(view)}</p>
      ) : (
        <div className="grid gap-5">
          {view.people.map((person) => (
            <PersonWeek days={view.days} key={person.hrId} person={person} />
          ))}
        </div>
      )}
    </div>
  );
}
