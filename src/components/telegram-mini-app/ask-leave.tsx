"use client";

/**
 * Asking for leave inside Telegram. The four types, the half days and the documents are the website form's
 * own; the leave service decides everything (telegram-mini-app/ask.ts). What is said here before sending is
 * worked out by the same functions the website's form uses, so the two never tell a person two things.
 */
import { useEffect, useMemo, useState } from "react";
import { FileText, X } from "lucide-react";

import { BackRow, Choices, Notice, Panel, Receipt, SendRow } from "@/components/telegram-mini-app/ask-kit";
import { DayPicker } from "@/components/telegram-mini-app/day-picker";
import { weekdayOf, type DayRun } from "@/components/telegram-mini-app/day-run";
import { createUploadSlots, giveBackUploads, messageOf, postJson, uploadPickedFile } from "@/components/telegram-mini-app/mini-app-client";
import { phxFieldClassName, phxLabelClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { addDaysToDateOnly } from "@/lib/date-only";
import { utcDate } from "@/lib/format/cairo-datetime";
import { isConnectionFailure, readFailureMessage } from "@/lib/http/connection-words";
import type { AskLeaveDetails, AskLeaveReceipt } from "@/lib/notifications/telegram-mini-app/ask";
import { ASK_UNCONFIRMED } from "@/lib/notifications/telegram-mini-app/ask-words";
import {
  calculateVacationDurationDays,
  EMERGENCY_CUTOFF_HOUR,
  emergencySentLate,
  getVacationPolicyToday,
  LATE_TODAY_WITH_LATER_DAYS,
  lateTodayWithLaterDays,
} from "@/lib/vacation/calculations";
import { VACATION_DAY_PARTS, VACATION_REQUEST_TYPES, type VacationDayPart } from "@/lib/vacation/types";
import { BreakableCode } from "@/components/ui/breakable-code";

type LeaveType = (typeof VACATION_REQUEST_TYPES)[number]["value"];
type EventDetails = { date: string; location: string; manager1: string; manager2: string; name: string };

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_DOCUMENTS = 10;
const UPLOAD_DROPPED = "The connection dropped while the file was uploading, so nothing was sent. Press Send request again.";
const NO_EVENT: EventDetails = { date: "", location: "", manager1: "", manager2: "", name: "" };

export function dayCount(days: number): string {
  if (days === 0.5) return "Half a day";
  return `${Number(days.toFixed(2))} day${days === 1 ? "" : "s"}`;
}

export function daysText(run: DayRun): string {
  return run.start === run.end ? utcDate(run.start) : `${utcDate(run.start)} to ${utcDate(run.end)}`;
}

function goesTo(leave: AskLeaveDetails, sick: boolean): string {
  if (leave.hrOnly) return "Goes to the HR Manager, the only approval it needs.";
  if (leave.approvers.length === 0) return "HR will choose who approves it.";
  // Sick leave goes to everyone at once; every other type goes one step at a time.
  return sick ? `Goes to ${leave.approvers.join(", ")} and HR.` : `Goes to ${[...leave.approvers, "HR"].join(", then ")}.`;
}

function tooLarge(file: File): string {
  return `${file.name} is too large (${(file.size / (1024 * 1024)).toFixed(1)}MB). The limit is 20MB a file.`;
}

function FileRow({ file, onRemove }: { file: File; onRemove: () => void }) {
  return (
    <li className="flex items-center justify-between gap-2 border border-slate-200 bg-white pl-3">
      <span className="flex min-w-0 items-start gap-2 py-2 text-sm font-semibold text-slate-800">
        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
        <span className="min-w-0 [overflow-wrap:anywhere]"><BreakableCode value={file.name} /></span>
      </span>
      <button aria-label={`Remove ${file.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center text-slate-500" onClick={onRemove} type="button">
        <X className="h-4 w-4" />
      </button>
    </li>
  );
}

const PICK_FILE = "flex min-h-12 cursor-pointer items-center justify-center border border-dashed border-slate-400 bg-white px-4 py-3 text-center text-sm font-bold text-slate-800";

export function AskLeave({ initData, leave, onBack, onSent }: { initData: string; leave: AskLeaveDetails; onBack: () => void; onSent: () => void }) {
  const today = getVacationPolicyToday();
  const [type, setType] = useState<LeaveType>("annual");
  const [dayPart, setDayPart] = useState<VacationDayPart>("full_day");
  const [run, setRun] = useState<DayRun | null>(null);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [documents, setDocuments] = useState<File[]>([]);
  const [event, setEvent] = useState<EventDetails>(NO_EVENT);
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<AskLeaveReceipt | null>(null);
  // Once a request has been on its way without a receipt, Back reads the last requests again.
  const [tried, setTried] = useState(false);
  const [slots] = useState(() => createUploadSlots((paths) => giveBackUploads(initData, paths)));

  useEffect(() => {
    const leaving = () => void slots.discard();
    window.addEventListener("pagehide", leaving);
    return () => {
      window.removeEventListener("pagehide", leaving);
      leaving();
    };
  }, [slots]);

  const isOff = (day: string) => {
    const weekday = weekdayOf(day);
    if (weekday === 5) return true;
    if (weekday === 6) return leave.weeklyOff.saturday === "full_day";
    return weekday === 4 && leave.weeklyOff.thursday === "full_day";
  };

  const duration = useMemo(() => {
    if (!run) return null;
    try {
      return { days: calculateVacationDurationDays({ dayPart, endDate: run.end, startDate: run.start, weeklyOffPolicy: leave.weeklyOff }), error: null };
    } catch (failure) {
      return { days: 0, error: readFailureMessage(failure, "These days cannot be asked for.") };
    }
  }, [dayPart, leave.weeklyOff, run]);

  // The service files a one-day annual request for today as Emergency; the person is told before, not after.
  const sameDay = type === "annual" && run !== null && run.start === today && run.end === today;
  const tooLateToday = sameDay && emergencySentLate({ dayPart, startDate: today, vacationType: "emergency" });
  const todayGoesAlone = run !== null && lateTodayWithLaterDays({ dayPart, endDate: run.end, startDate: run.start, vacationType: type });
  const overBalance = type === "annual" && !leave.note && duration !== null && !duration.error && duration.days > leave.availableDays;

  // A compensatory day is used from the event's own day up to 14 days after it.
  const eventExpiry = type === "compensatory" && event.date ? addDaysToDateOnly(event.date, 14) : null;

  const missing =
    !run ||
    !duration ||
    Boolean(duration.error) ||
    todayGoesAlone ||
    (type === "sick" && documents.length === 0) ||
    (type === "other" && !reason.trim()) ||
    (type === "compensatory" && (!event.name.trim() || !event.date || !event.location.trim() || !event.manager1.trim() || !photo));

  const chooseType = (next: LeaveType) => {
    setType(next);
    setRun(null);
    setError(null);
  };

  const choosePart = (next: VacationDayPart) => {
    setDayPart(next);
    if (next !== "full_day" && run) setRun({ end: run.start, start: run.start });
  };

  const addDocuments = (picked: File[]) => {
    const big = picked.find((file) => file.size > MAX_FILE_BYTES);
    if (big) {
      setError(tooLarge(big));
      return;
    }
    const fresh = picked.filter((file) => !documents.some((kept) => kept.name === file.name && kept.size === file.size));
    const together = [...documents, ...fresh];
    setDocuments(together.slice(0, MAX_DOCUMENTS));
    setError(together.length > MAX_DOCUMENTS ? `Up to ${MAX_DOCUMENTS} documents can go with one request. Add the rest in Phoenix afterwards.` : null);
  };

  const choosePhoto = (picked: File | null) => {
    if (picked && picked.size > MAX_FILE_BYTES) {
      setError(tooLarge(picked));
      return;
    }
    setError(null);
    setPhoto(picked);
  };

  const send = async () => {
    if (!run) return;
    setError(null);
    setBusy("Sending…");
    void slots.discard();
    let sending = false;
    try {
      const sickFiles = [];
      if (type === "sick") {
        for (const [index, file] of documents.entries()) {
          setBusy(documents.length > 1 ? `Uploading ${index + 1} of ${documents.length}…` : "Uploading…");
          sickFiles.push(await uploadPickedFile(initData, file, "sick", slots.minted));
        }
      }
      let eventPhoto = null;
      if (type === "compensatory" && photo) {
        setBusy("Uploading…");
        eventPhoto = await uploadPickedFile(initData, photo, "compensatory", slots.minted);
      }
      setBusy("Sending…");
      sending = true;
      setTried(true);
      slots.asking();
      const answer = await postJson("/api/telegram/mini-app/ask", {
        dayPart,
        employeeNote: note,
        endDate: run.end,
        event: type === "compensatory" ? event : null,
        eventPhoto,
        initData,
        kind: "leave",
        otherReason: reason,
        sickFiles,
        startDate: run.start,
        vacationType: type,
      });
      if (!answer.ok) {
        // A page with no sentence of ours is a gateway's: the request may have been saved behind it.
        setError(messageOf(answer.data, ASK_UNCONFIRMED));
        return;
      }
      slots.filed();
      setReceipt(answer.data.receipt as AskLeaveReceipt);
    } catch (failure) {
      if (sending) setError(ASK_UNCONFIRMED);
      else setError(isConnectionFailure(failure) ? UPLOAD_DROPPED : readFailureMessage(failure, UPLOAD_DROPPED));
    } finally {
      slots.answered();
      setBusy(null);
    }
  };

  if (receipt) {
    const pay =
      receipt.unpaidDays === 0
        ? "Paid"
        : receipt.paidDays === 0
          ? "Unpaid"
          : `${dayCount(receipt.paidDays)} paid, ${dayCount(receipt.unpaidDays).toLowerCase()} unpaid`;
    return (
      <Receipt
        onMore={onSent}
        rows={[
          { label: "Leave", value: `${receipt.typeLabel} · ${dayCount(receipt.durationDays)}` },
          { label: "When", value: daysText({ end: receipt.endDate, start: receipt.startDate }) },
          { label: "Pay", value: pay },
          { label: "Reference", value: receipt.code },
        ]}
        title="Your request is sent"
      />
    );
  }

  return (
    <>
      <BackRow disabled={Boolean(busy)} onBack={tried ? onSent : onBack} title="Ask for leave" />
      <Panel>
        <Choices columns={2} label="Type" onChange={chooseType} options={VACATION_REQUEST_TYPES} value={type} />

        {type === "compensatory" ? (
          <div className="grid gap-4">
            <Notice>A day off for an event you worked on your day off. It is used within 14 days of the event.</Notice>
            <label className="block">
              <span className={phxLabelClassName}>Event name</span>
              <input className={phxFieldClassName} dir="auto" maxLength={200} onChange={(change) => setEvent({ ...event, name: change.target.value })} value={event.name} />
            </label>
            <div>
              <p className={phxLabelClassName}>Event day</p>
              <DayPicker
                label="Event day"
                max={today}
                min={addDaysToDateOnly(today, -14) ?? today}
                onChange={(next) => {
                  setEvent({ ...event, date: next.start });
                  setRun(null);
                }}
                run={event.date ? { end: event.date, start: event.date } : null}
                single
                today={today}
              />
            </div>
            <label className="block">
              <span className={phxLabelClassName}>Where it was</span>
              <input className={phxFieldClassName} dir="auto" maxLength={200} onChange={(change) => setEvent({ ...event, location: change.target.value })} value={event.location} />
            </label>
            <label className="block">
              <span className={phxLabelClassName}>Manager with you</span>
              <input className={phxFieldClassName} dir="auto" maxLength={200} onChange={(change) => setEvent({ ...event, manager1: change.target.value })} value={event.manager1} />
            </label>
            <label className="block">
              <span className={phxLabelClassName}>Second manager (if any)</span>
              <input className={phxFieldClassName} dir="auto" maxLength={200} onChange={(change) => setEvent({ ...event, manager2: change.target.value })} value={event.manager2} />
            </label>
            <div>
              <p className={phxLabelClassName}>Event photo</p>
              {photo ? (
                <ul>
                  <FileRow file={photo} onRemove={() => setPhoto(null)} />
                </ul>
              ) : (
                <label className={PICK_FILE}>
                  <input
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(change) => {
                      choosePhoto(change.target.files?.[0] ?? null);
                      change.target.value = "";
                    }}
                    type="file"
                  />
                  Choose the photo
                </label>
              )}
            </div>
          </div>
        ) : null}

        <Choices columns={3} label="Part of the day" onChange={choosePart} options={VACATION_DAY_PARTS} value={dayPart} />

        <div>
          <p className={phxLabelClassName}>Leave days</p>
          <p className="mb-2 text-sm text-slate-600">
            {dayPart === "full_day" ? "Tap your day. For more than one, then tap the last day." : "Tap your day."}
          </p>
          {type === "compensatory" && !event.date ? (
            <Notice>Choose the event day first.</Notice>
          ) : (
            <DayPicker
              isOff={isOff}
              key={`${type}-${event.date}`}
              label="Leave days"
              max={eventExpiry}
              min={today}
              onChange={(next) => {
                setRun(next);
                setError(null);
              }}
              run={run}
              single={dayPart !== "full_day"}
              today={today}
            />
          )}
        </div>

        {run && duration ? (
          <div className="grid gap-2">
            {duration.error ? (
              <Notice tone="warn">{duration.error}</Notice>
            ) : (
              <p className="border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-900">
                <span className="block text-base font-black">{dayCount(duration.days)}</span>
                <span className="block text-sm">{daysText(run)}</span>
              </p>
            )}
            {sameDay ? <Notice>Leave for today is filed as Emergency Vacation.</Notice> : null}
            {tooLateToday ? <Notice tone="warn">It is past {EMERGENCY_CUTOFF_HOUR}:00, so a full day or a morning off today is unpaid.</Notice> : null}
            {todayGoesAlone ? <Notice tone="warn">{LATE_TODAY_WITH_LATER_DAYS}</Notice> : null}
            {overBalance ? (
              <Notice tone="warn">This is more than the {dayCount(leave.availableDays).toLowerCase()} you have left. The extra may be unpaid.</Notice>
            ) : null}
          </div>
        ) : null}

        {type === "sick" ? (
          <div>
            <p className={phxLabelClassName}>Medical documents</p>
            <p className="mb-2 text-sm text-slate-600">A certificate stamped by a government hospital. Photos, PDF or Word.</p>
            {documents.length > 0 ? (
              <ul className="mb-2 grid gap-2">
                {documents.map((file) => (
                  <FileRow file={file} key={`${file.name}-${file.size}`} onRemove={() => setDocuments(documents.filter((kept) => kept !== file))} />
                ))}
              </ul>
            ) : null}
            <label className={PICK_FILE}>
              <input
                accept=".pdf,.doc,.docx,image/jpeg,image/png,image/webp"
                className="sr-only"
                multiple
                onChange={(change) => {
                  addDocuments(Array.from(change.target.files ?? []));
                  change.target.value = "";
                }}
                type="file"
              />
              {documents.length > 0 ? "Add another" : "Choose a photo or file"}
            </label>
          </div>
        ) : null}

        {type === "other" ? (
          <label className="block">
            <span className={phxLabelClassName}>What it is for</span>
            <textarea className={phxTextareaClassName} dir="auto" maxLength={1000} onChange={(change) => setReason(change.target.value)} rows={3} value={reason} />
          </label>
        ) : null}

        <label className="block">
          <span className={phxLabelClassName}>Note to your manager (optional)</span>
          <textarea className={phxTextareaClassName} dir="auto" maxLength={500} onChange={(change) => setNote(change.target.value)} rows={2} value={note} />
        </label>

        <p className="text-sm text-slate-600">{goesTo(leave, type === "sick")}</p>
        <SendRow busy={busy} disabled={missing} error={error} label="Send request" onSend={() => void send()} />
      </Panel>
    </>
  );
}
