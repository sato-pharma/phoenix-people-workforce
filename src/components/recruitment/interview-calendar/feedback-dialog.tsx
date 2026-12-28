"use client";

// Interview feedback for ONE candidate who was not selected (owner, 2026-12-28): choose the title, read the
// ready message for the role, and send it by WhatsApp or by e-mail.
//
// The preview is built by the same function the server sends with, so what is read here is what goes.
// E-mail is sent by Phoenix; WhatsApp opens the chat with the message written and the person presses
// Send there, which Phoenix cannot see, so the history says "opened".

import { Check, Loader2, Mail, MailCheck, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { adminRecessedDepthClassName, adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import { Action } from "@/components/recruitment/workstation/workstation-look";
import { phxWhatsAppSendButtonClassName } from "@/components/ui/brand-tokens";
import { BreakableCode } from "@/components/ui/breakable-code";
import { phxFieldGridTwoClassName, phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import type { InterviewBooking } from "@/lib/recruitment/interview-calendar-types";
import {
  buildInterviewFeedbackMessage,
  interviewFeedbackLogSentence,
  interviewFeedbackTemplates,
  interviewFeedbackTemplateWords,
  interviewFeedbackTitleLabels,
  interviewFeedbackTitles,
  lastInterviewFeedback,
  type InterviewFeedbackLogEntry,
  type InterviewFeedbackPlan,
  type InterviewFeedbackTemplate,
  type InterviewFeedbackTitle,
} from "@/lib/recruitment/interview-feedback";
import { whatsAppSendUrl } from "@/lib/recruitment/whatsapp-templates/send-link";
import { cn } from "@/lib/utils";

import { reasonText, type CalendarApi } from "./calendar-api";
import { CalendarDialog, ErrorLine, NoteLine, PanelHeading, Switch } from "./calendar-dialog";

/** The button on a rejected candidate: "Send feedback", or that it already went. */
export function FeedbackButton({ booking, className, onOpen }: { booking: InterviewBooking; className?: string; onOpen: () => void }) {
  if (!booking.feedback) return null;
  const last = booking.feedback.last;
  const words = last ? (last.channel === "email" ? "Feedback sent" : "WhatsApp opened") : "Send feedback";
  return (
    <button
      aria-label={`${words} — ${booking.candidateName}`}
      className={cn(
        "inline-flex items-start gap-1 border px-1.5 py-1 text-left text-[11px] font-bold leading-tight shadow-[0_1px_2px_rgba(15,23,42,0.08)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
        last ? "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100" : "border-slate-900 bg-slate-900 text-white hover:bg-slate-700",
        className,
      )}
      onClick={onOpen}
      type="button"
    >
      {last ? <MailCheck aria-hidden className="h-3.5 w-3.5 shrink-0" /> : <Mail aria-hidden className="h-3.5 w-3.5 shrink-0" />}
      <span className="min-w-0">{words}</span>
    </button>
  );
}

export function FeedbackDialog({
  api,
  booking,
  onChanged,
  onClose,
}: {
  api: CalendarApi;
  booking: InterviewBooking;
  onChanged: (booking: InterviewBooking) => void;
  onClose: () => void;
}) {
  const [plan, setPlan] = useState<InterviewFeedbackPlan | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The template's own title until the sender picks one, which then stays whatever the template.
  const [chosenTitle, setChosenTitle] = useState<InterviewFeedbackTitle | null>(null);
  const [withPraise, setWithPraise] = useState(true);
  const [template, setTemplate] = useState<InterviewFeedbackTemplate>("general");
  const [log, setLog] = useState<InterviewFeedbackLogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const path = `/bookings/${encodeURIComponent(booking.id)}/feedback`;

  const load = useCallback(async () => {
    try {
      const next = (await api.get(path)).plan as InterviewFeedbackPlan;
      setPlan(next);
      setTemplate(next.template);
      setLog(next.log);
      setLoadError(null);
    } catch (reason) {
      setLoadError(reasonText(reason, "The feedback could not be loaded."));
    }
  }, [api, path]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const last = lastInterviewFeedback(log);
  const title = chosenTitle ?? interviewFeedbackTemplateWords[template].title;
  const message = plan ? buildInterviewFeedbackMessage({ candidateName: plan.candidateName, template, title, withPraise }) : null;
  const chatUrl = plan?.whatsappDial && message ? whatsAppSendUrl(plan.whatsappDial, message.text) : null;

  function took(next: InterviewFeedbackLogEntry[]) {
    setLog(next);
    const latest = lastInterviewFeedback(next);
    onChanged({ ...booking, feedback: { last: latest ? { at: latest.createdAt, channel: latest.channel } : null } });
  }

  async function email() {
    setBusy(true);
    setNotice(null);
    try {
      const data = await api.post(path, { again: last !== null, channel: "email", template, title, withPraise });
      took(data.log as InterviewFeedbackLogEntry[]);
      setNotice({ text: String(data.message ?? ""), tone: data.status === "sent" ? "ok" : "bad" });
    } catch (reason) {
      setNotice({ text: reasonText(reason, "The e-mail could not be sent."), tone: "bad" });
    } finally {
      setBusy(false);
    }
  }

  // The chat opens by the link's own click, which no browser blocks; this only writes it down.
  async function noteChat() {
    setNotice({ text: "WhatsApp is open with the message written. Press Send there.", tone: "ok" });
    try {
      const data = await api.post(path, { again: last !== null, channel: "whatsapp", template, title, withPraise });
      took(data.log as InterviewFeedbackLogEntry[]);
    } catch (reason) {
      setNotice({ text: reasonText(reason, "The chat opened, but Phoenix could not note it in the history."), tone: "bad" });
    }
  }

  const sendWords = last ? "Send again by" : "Send by";

  return (
    <CalendarDialog
      eyebrow="Interview feedback"
      footer={
        plan ? (
          <div className="flex w-full flex-wrap justify-end gap-2">
            {chatUrl && !busy ? (
              <a
                className={phxWhatsAppSendButtonClassName}
                href={chatUrl}
                onClick={() => void noteChat()}
                rel="noopener noreferrer"
                target="_blank"
              >
                <MessageCircle aria-hidden className="h-4 w-4" />
                {sendWords} WhatsApp
              </a>
            ) : null}
            <Action disabled={!plan.email || busy} onClick={() => void email()} size="md" tone="primary">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              {sendWords} e-mail
            </Action>
          </div>
        ) : null
      }
      onClose={onClose}
      title={booking.candidateName}
      z={240}
    >
      {loadError ? <ErrorLine>{loadError}</ErrorLine> : null}
      {!plan && !loadError ? (
        <p className="flex items-center gap-2 text-[12px] text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Getting the message ready…
        </p>
      ) : null}
      {plan && message ? (
        <div className="flex flex-col gap-4">
          {last ? (
            <NoteLine tone="emerald">
              {interviewFeedbackLogSentence(last)} on {cairoDateTime12h(last.createdAt)}
              {last.sentByName ? ` by ${last.sentByName}` : ""}.
            </NoteLine>
          ) : null}
          {notice ? (
            <div aria-live="polite">{notice.tone === "ok" ? <NoteLine tone="emerald">{notice.text}</NoteLine> : <ErrorLine>{notice.text}</ErrorLine>}</div>
          ) : null}

          <div className={phxFieldGridTwoClassName}>
            <label className="min-w-0">
              <span className={phxLabelClassName}>Title</span>
              <select className={phxSelectClassName} onChange={(event) => setChosenTitle(event.target.value as InterviewFeedbackTitle)} value={title}>
                {interviewFeedbackTitles.map((option) => (
                  <option key={option} value={option}>
                    {interviewFeedbackTitleLabels[option]}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-0">
              <span className={phxLabelClassName}>Template</span>
              <select className={phxSelectClassName} onChange={(event) => setTemplate(event.target.value as InterviewFeedbackTemplate)} value={template}>
                {interviewFeedbackTemplates.map((option) => (
                  <option key={option} value={option}>
                    {interviewFeedbackTemplateWords[option].label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <Switch
            checked={withPraise}
            hint="Keep it only if it matches the interviewer's assessment."
            label="Keep the praise"
            onChange={setWithPraise}
          />

          <dl className={`grid grid-cols-1 gap-y-1 border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-700 ${adminRecessedDepthClassName}`}>
            <div className="break-words">
              <dt className="inline font-semibold">WhatsApp: </dt>
              <dd className="inline">
                {plan.whatsappDisplay ? (
                  <>
                    <span className="tabular-nums" dir="ltr">{plan.whatsappDisplay}</span>
                    <span className="text-slate-500"> — {plan.whatsappSource}</span>
                  </>
                ) : (
                  <span className="text-amber-800">no number on file</span>
                )}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="inline font-semibold">E-mail: </dt>
              <dd className="inline">{plan.email ? <BreakableCode value={plan.email} /> : <span className="text-amber-800">no address on file</span>}</dd>
            </div>
          </dl>

          <section aria-label="The message">
            <PanelHeading>The message</PanelHeading>
            <div className={`border border-slate-200 bg-white px-3 py-3 ${adminSoftDepthClassName}`}>
              <p className="break-words text-[12px] text-slate-500">
                E-mail subject: <span className="font-semibold text-slate-800">{message.subject}</span>
              </p>
              <p className="mt-2 whitespace-pre-wrap break-words border-t border-slate-200 pt-2 text-[13px] leading-relaxed text-slate-800">{message.text}</p>
            </div>
          </section>

          {log.length > 0 ? (
            <section aria-label="Sent so far">
              <PanelHeading>Sent so far</PanelHeading>
              <ul className={`flex flex-col divide-y divide-slate-100 border border-slate-200 bg-white ${adminSoftDepthClassName}`}>
                {log.map((entry) => (
                  <li className="flex items-start gap-1.5 px-3 py-2 text-[12px] text-slate-700" key={entry.id}>
                    <Check aria-hidden className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", entry.status === "failed" ? "text-red-600" : "text-emerald-600")} />
                    <span className="min-w-0 break-words">
                      {interviewFeedbackLogSentence(entry)}
                      <span className="tabular-nums text-slate-500">
                        {" "}
                        · {cairoDateTime12h(entry.createdAt)}
                        {entry.sentByName ? ` · ${entry.sentByName}` : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}
    </CalendarDialog>
  );
}
