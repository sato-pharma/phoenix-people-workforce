"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Send } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { CheckTile, FormField } from "@/components/ui/form-kit";
import {
  phxButtonAccentClassName,
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
  phxHintClassName,
  phxSelectClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { SATOSLIM_BODY_MAX, SATOSLIM_BUTTON_MAX, SATOSLIM_TEAM_PHONE, templateViolations, type SatoslimSettings } from "@/lib/satoslim-orders/whatsapp/rules";

import { askConfirm } from "@/components/ui/ask";
import { satoslimWhatsAppCall } from "./satoslim-whatsapp-api";

type MetaTemplate = { name: string; language: string; status: string; rejectedReason: string | null; bodyText: string | null };
type MetaStanding = { name: string; language: string; status: string; rejectedReason: string | null };
type MetaAnswer = { template: MetaTemplate; reminder?: MetaStanding; alert?: MetaStanding };

const STATUS_WORDS: Record<string, string> = {
  APPROVED: "Approved by Meta — the bot can send it.",
  DISABLED: "Disabled by Meta — reword it and submit it under a new name.",
  IN_APPEAL: "Under appeal with Meta.",
  MISSING: "Not submitted yet — Meta has no template by this name and language.",
  PAUSED: "Paused by Meta (buyers reported it) — the bot cannot send it.",
  PENDING: "Waiting for Meta's review (usually minutes, sometimes a day).",
  REJECTED: "Rejected by Meta.",
};

/** A template Meta does not hold yet may be submitted from the page. */
const SUBMITTABLE = new Set(["MISSING"]);

function standingWords(standing: MetaStanding | null, metaError: string | null): string {
  if (!standing) return metaError ? "Meta could not be asked." : "Asking Meta now.";
  const words = STATUS_WORDS[standing.status] ?? `Meta says ${standing.status}.`;
  return standing.rejectedReason ? `${words} Meta's reason: ${standing.rejectedReason}` : words;
}

/** The switch, the template's wording and where it stands with Meta. */
export function SatoslimWhatsAppSettingsPanel({ initialSettings }: { initialSettings: SatoslimSettings }) {
  const [settings, setSettings] = React.useState(initialSettings);
  const [draft, setDraft] = React.useState(() => ({
    body: initialSettings.templateBody,
    cancel: initialSettings.buttons.cancel,
    change: initialSettings.buttons.change,
    confirm: initialSettings.buttons.confirm,
    language: initialSettings.templateLanguage,
    name: initialSettings.templateName,
  }));
  const [busy, setBusy] = React.useState<null | "switch" | "smart" | "reminder" | "alerts" | "save" | "submit" | "submit-reminder" | "submit-alert" | "status">(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [meta, setMeta] = React.useState<MetaTemplate | null>(null);
  const [metaError, setMetaError] = React.useState<string | null>(null);
  const [more, setMore] = React.useState<{ reminder: MetaStanding | null; alert: MetaStanding | null }>({ alert: null, reminder: null });

  const dirty =
    draft.body.trim() !== settings.templateBody.trim() ||
    draft.name.trim() !== settings.templateName ||
    draft.language !== settings.templateLanguage ||
    draft.confirm.trim() !== settings.buttons.confirm ||
    draft.change.trim() !== settings.buttons.change ||
    draft.cancel.trim() !== settings.buttons.cancel;
  const problems = templateViolations({ body: draft.body, buttons: { cancel: draft.cancel, change: draft.change, confirm: draft.confirm }, language: draft.language, name: draft.name });

  const loadStatus = React.useCallback(async () => {
    setBusy("status");
    setMetaError(null);
    try {
      const json = await satoslimWhatsAppCall<MetaAnswer>("template");
      setMeta(json.template);
      setMore({ alert: json.alert ?? null, reminder: json.reminder ?? null });
    } catch (caught) {
      setMetaError(readFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }, []);

  // The first read on mount sets state only when Meta answers, never synchronously inside the effect.
  React.useEffect(() => {
    let live = true;
    satoslimWhatsAppCall<MetaAnswer>("template")
      .then((json) => {
        if (!live) return;
        setMeta(json.template);
        setMore({ alert: json.alert ?? null, reminder: json.reminder ?? null });
      })
      .catch((caught: unknown) => {
        if (live) setMetaError(readFailureMessage(caught, String(caught)));
      });
    return () => {
      live = false;
    };
  }, []);

  function adopt(next: SatoslimSettings) {
    setSettings(next);
    setDraft({ body: next.templateBody, cancel: next.buttons.cancel, change: next.buttons.change, confirm: next.buttons.confirm, language: next.templateLanguage, name: next.templateName });
  }

  async function toggle(next: boolean) {
    if (next && !(await askConfirm("Turn the Satoslim WhatsApp confirmation ON? Every new online order from now on gets one message from the Recruitment line, in production only.", { title: "WhatsApp confirmation", confirmLabel: "Turn on" }))) return;
    setBusy("switch");
    setError(null);
    setNotice(null);
    try {
      const json = await satoslimWhatsAppCall<{ settings: SatoslimSettings }>("settings", { body: { enabled: next } });
      adopt(json.settings);
      setNotice(next ? "The confirmation is ON. New orders are greeted within two minutes." : "The confirmation is OFF. Nobody new is messaged; open chats still get their replies.");
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  async function toggleSmart(next: boolean) {
    setBusy("smart");
    setError(null);
    setNotice(null);
    try {
      const json = await satoslimWhatsAppCall<{ settings: SatoslimSettings }>("settings", { body: { smartReplies: next } });
      adopt(json.settings);
      setNotice(next ? "Smart replies are ON. A message the bot cannot read is now understood and answered." : "Smart replies are OFF. The bot answers with its buttons and fixed replies only.");
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  async function toggleMore(which: "reminder" | "alerts", next: boolean) {
    if (which === "reminder" && next && !(await askConfirm("Turn the reminder ON? A buyer who has not answered the first message gets ONE more message, three hours later at the earliest, between 10:00 and 21:00 only. Meta charges for each one.", { title: "The reminder", confirmLabel: "Turn on" }))) return;
    setBusy(which);
    setError(null);
    setNotice(null);
    try {
      const json = await satoslimWhatsAppCall<{ settings: SatoslimSettings }>("settings", { body: which === "reminder" ? { reminderEnabled: next } : { teamAlerts: next } });
      adopt(json.settings);
      setNotice(
        which === "reminder"
          ? next
            ? "The reminder is ON. A silent buyer gets one reminder once Meta has approved its message."
            : "The reminder is OFF. Nobody is reminded."
          : next
            ? "The team alert is ON. The team's line is told when a buyer needs a person, once Meta has approved its message."
            : "The team alert is OFF. The chat is still marked “Needs a person” and the buyer is still given the team's number.",
      );
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  async function submitMore(which: "reminder" | "alert") {
    setBusy(which === "reminder" ? "submit-reminder" : "submit-alert");
    setError(null);
    setNotice(null);
    try {
      await satoslimWhatsAppCall("template", { body: { which } });
      setNotice("Submitted to Meta for review.");
      await loadStatus();
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const json = await satoslimWhatsAppCall<{ settings: SatoslimSettings }>("settings", {
        body: { buttons: { cancel: draft.cancel, change: draft.change, confirm: draft.confirm }, templateBody: draft.body, templateLanguage: draft.language, templateName: draft.name },
      });
      adopt(json.settings);
      setNotice("Saved. Submit it to Meta: buyers receive only the wording Meta approved.");
      void loadStatus();
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    setBusy("submit");
    setError(null);
    setNotice(null);
    try {
      await satoslimWhatsAppCall("template", { body: {} });
      setNotice("Submitted to Meta for review.");
      await loadStatus();
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  const approved = meta?.status === "APPROVED";

  return (
    <SatoslimPanel
      title="The switch and the first message"
      description="Off by default. When it is on, each new online order gets ONE WhatsApp message from the Recruitment line (+20 10 98500699) within two minutes: the buyer's first name, the boxes ordered and the total, with three buttons. Production only; an order more than two hours old is never greeted, and one number gets at most three a day."
    >
      <div className="space-y-5 p-4 sm:p-5">
        {error ? (
          <AdminCallout tone="danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{error}</span>
          </AdminCallout>
        ) : null}
        {notice ? (
          <AdminCallout tone="success">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{notice}</span>
          </AdminCallout>
        ) : null}

        <CheckTile checked={settings.enabled} onChange={(next) => void toggle(next)}>
          <span className="min-w-0 text-sm">
            <span className="block font-bold text-slate-900">{settings.enabled ? "ON — new buyers are messaged" : "OFF — nobody is messaged"}</span>
            <span className="block text-slate-600">
              Leave it off while the agency confirms orders itself through EasyConfirm, so no buyer is asked twice. It also needs Meta to have approved the message below.
            </span>
          </span>
          {busy === "switch" ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>

        <CheckTile checked={settings.smartReplies} onChange={(next) => void toggleSmart(next)}>
          <span className="min-w-0 text-sm">
            <span className="block font-bold text-slate-900">{settings.smartReplies ? "Smart replies ON — every message is understood and answered" : "Smart replies OFF — buttons and fixed replies only"}</span>
            <span className="block text-slate-600">
              When a buyer writes something the bot cannot read, it works out what they mean (Arabic, Franco-Arabic or English) and answers in Arabic with your replies below. A greeting, thanks or a complaint gets a short warm reply; a buyer who needs a person is marked “Needs a person” in the chats. It never answers a medical question itself (the doctor&rsquo;s page goes), never states a delivery time (the specialist&rsquo;s number goes), and never states a price, date or number that is not on this page.
            </span>
          </span>
          {busy === "smart" ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>

        <CheckTile checked={settings.teamAlerts} onChange={(next) => void toggleMore("alerts", next)}>
          <span className="min-w-0 text-sm">
            <span className="block font-bold text-slate-900">{settings.teamAlerts ? "Team alert ON — the team's line is told when a buyer needs a person" : "Team alert OFF — the chat is only marked on this page"}</span>
            <span className="block text-slate-600">
              {`When a buyer has a complaint, a problem or a question the bot cannot answer, the bot sends one WhatsApp to the Satoslim team's line (${SATOSLIM_TEAM_PHONE}) with the order number and the buyer's own words, at most once per chat in six hours. The buyer is always given the same number to call or WhatsApp.`}
            </span>
            <span className="mt-1 block break-words text-slate-700">{`Its message with Meta: ${standingWords(more.alert, metaError)}`}</span>
          </span>
          {busy === "alerts" ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>
        {more.alert && SUBMITTABLE.has(more.alert.status) ? (
          <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void submitMore("alert")} type="button">
            {busy === "submit-alert" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Submit the team alert to Meta
          </button>
        ) : null}

        <CheckTile checked={settings.reminderEnabled} onChange={(next) => void toggleMore("reminder", next)}>
          <span className="min-w-0 text-sm">
            <span className="block font-bold text-slate-900">{settings.reminderEnabled ? "Reminder ON — a silent buyer gets one more message" : "Reminder OFF — a buyer who does not answer is not messaged again"}</span>
            <span className="block text-slate-600">
              One reminder, with the same three buttons, to a buyer who has not answered the first message: three hours later at the earliest, never after twenty hours, between 10:00 and 21:00 Cairo only, once per order. Meta charges for each one. It needs the main switch on too.
            </span>
            <span className="mt-1 block break-words text-slate-700">{`Its message with Meta: ${standingWords(more.reminder, metaError)}`}</span>
          </span>
          {busy === "reminder" ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>
        {more.reminder && SUBMITTABLE.has(more.reminder.status) ? (
          <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void submitMore("reminder")} type="button">
            {busy === "submit-reminder" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Submit the reminder to Meta
          </button>
        ) : null}

        <div className="border border-slate-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Where the first message stands with Meta</p>
              <p className="mt-1 break-words text-sm text-slate-700">
                {metaError ? metaError : meta ? STATUS_WORDS[meta.status] ?? `Meta says ${meta.status}.` : "Asking Meta now."}
              </p>
              {meta?.rejectedReason ? <p className="mt-1 break-words text-sm text-rose-700">{`Meta's reason: ${meta.rejectedReason}`}</p> : null}
            </div>
            <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void loadStatus()} type="button">
              {busy === "status" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Ask Meta again
            </button>
          </div>
          {approved && meta?.bodyText && meta.bodyText.trim() !== settings.templateBody.trim() ? (
            <p className="mt-2 break-words text-sm text-amber-700">
              {"Meta's approved copy differs from the saved wording below. Buyers receive Meta's copy until the new wording is submitted under a new name and approved."}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Template name" hint="Small English letters, numbers and _. Meta keeps one template per name: a reworded message goes in under a new name, e.g. adding _v2." htmlFor="satoslim-template-name">
            <input className={phxFieldClassName} id="satoslim-template-name" onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))} value={draft.name} />
          </FormField>
          <FormField label="Language" hint="Arabic only: the chat has no English since 8 Dec 2026." htmlFor="satoslim-template-language">
            <select className={phxSelectClassName} id="satoslim-template-language" onChange={(event) => setDraft((prev) => ({ ...prev, language: event.target.value }))} value={draft.language}>
              <option value="ar">Arabic</option>
            </select>
          </FormField>
        </div>

        <FormField
          label="The message"
          hint={`{{1}} is the buyer's first name, {{2}} the boxes ordered, {{3}} the total in EGP with shipping. Keep all three. ${draft.body.trim().length} / ${SATOSLIM_BODY_MAX}`}
          htmlFor="satoslim-template-body"
        >
          <textarea className={phxTextareaClassName} dir="auto" id="satoslim-template-body" onChange={(event) => setDraft((prev) => ({ ...prev, body: event.target.value }))} rows={5} value={draft.body} />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {(["confirm", "change", "cancel"] as const).map((which) => (
            <FormField
              hint={`At most ${SATOSLIM_BUTTON_MAX} characters.`}
              htmlFor={`satoslim-button-${which}`}
              key={which}
              label={which === "confirm" ? "Confirm button" : which === "change" ? "Change button" : "Cancel button"}
            >
              <input className={phxFieldClassName} dir="auto" id={`satoslim-button-${which}`} onChange={(event) => setDraft((prev) => ({ ...prev, [which]: event.target.value }))} value={draft[which]} />
            </FormField>
          ))}
        </div>

        {problems.length > 0 ? (
          <ul className="space-y-1">
            {problems.map((problem) => (
              <li className="break-words text-sm text-rose-700" key={problem}>
                {problem}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button className={phxButtonPrimaryClassName} disabled={busy !== null || !dirty || problems.length > 0} onClick={() => void save()} type="button">
            {busy === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Save the wording
          </button>
          <button className={phxButtonAccentClassName} disabled={busy !== null || dirty || problems.length > 0} onClick={() => void submit()} type="button">
            {busy === "submit" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Submit to Meta for approval
          </button>
          {dirty ? <span className={phxHintClassName}>Save first — Meta is sent the saved wording.</span> : null}
        </div>
      </div>
    </SatoslimPanel>
  );
}
