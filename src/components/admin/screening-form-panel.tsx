"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

import { AdminCallout, AdminSectionHeader } from "@/components/admin/admin-design-system";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CheckTile, FormField } from "@/components/ui/form-kit";
import { phxFieldClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import {
  SCREENING_FORM_WORDS,
  screeningFormWordProblem,
  type ScreeningFormWordRule,
  type ScreeningFormWords,
} from "@/lib/recruitment/inbound/whatsapp-form-words";
import type { RecruitmentSettingsView } from "@/lib/recruitment/recruitment-settings-shared";

/**
 * The questions on one form inside WhatsApp, instead of one message each (owner, 22 Dec 2026): the
 * switch, which starts off, and the few words around the questions. The questions themselves are the
 * ones above on this screen, in his wording and order.
 */

type Props = { initialSettings: RecruitmentSettingsView };

export function ScreeningFormPanel({ initialSettings }: Props) {
  const [enabled, setEnabled] = React.useState(initialSettings.whatsAppFormEnabled);
  const [saved, setSaved] = React.useState<ScreeningFormWords>(initialSettings.whatsAppFormWords);
  const [draft, setDraft] = React.useState<ScreeningFormWords>(initialSettings.whatsAppFormWords);
  const [busy, setBusy] = React.useState<"switch" | "words" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function post(body: Record<string, unknown>, which: "switch" | "words", successMessage: string) {
    setBusy(which);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/screening-questions/settings", {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = (await response.json().catch(() => ({}))) as {
        settings?: RecruitmentSettingsView;
        formProblems?: string[];
        error?: string;
        message?: string;
      };
      if (!response.ok || !json.settings) throw new Error(replyMessage(json, `Phoenix could not do this just now (${response.status}). Try again.`));
      setEnabled(json.settings.whatsAppFormEnabled);
      if (which === "words") {
        setSaved(json.settings.whatsAppFormWords);
        setDraft(json.settings.whatsAppFormWords);
      }
      setNotice(successMessage);
      if (json.formProblems?.length) {
        setError(`One line cannot send the form yet, so its applicants are still asked in the chat. ${json.formProblems.join(" ")}`);
      }
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  const problemWith = (rule: ScreeningFormWordRule) => screeningFormWordProblem(rule, draft[rule.key].trim());
  const anyProblem = SCREENING_FORM_WORDS.some(problemWith);
  const dirty = SCREENING_FORM_WORDS.some((rule) => draft[rule.key].trim() !== saved[rule.key]);

  return (
    <div className="space-y-4">
      <AdminSectionHeader
        description="After an applicant chooses the job, the bot can send every other question on one form that opens inside WhatsApp, instead of one message for each."
        title="All the questions on one form"
      />

      {error ? (
        <AdminCallout tone="danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </AdminCallout>
      ) : null}
      {notice ? (
        <AdminCallout tone="success">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </AdminCallout>
      ) : null}

      <Card className="p-4">
        <p className="text-sm font-semibold text-slate-800">Send the form</p>
        <p className="mt-0.5 text-phx-xs text-slate-500">
          The form uses the questions above, in your words and order. Someone who writes instead of
          opening it is asked in the chat, and so is anyone the form cannot reach.
        </p>
        <CheckTile
          checked={enabled}
          className="mt-3"
          onChange={(next) => {
            if (busy !== null) return;
            void post(
              { whatsAppFormEnabled: next },
              "switch",
              next
                ? "Switched on. The next applicant who chooses a job is sent the form."
                : "Switched off. The bot asks one question at a time again.",
            );
          }}
        >
          <span className="flex items-center gap-2 text-sm text-slate-700">
            {busy === "switch" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {enabled ? "On: the questions go out on one form" : "Off: the bot asks one question at a time"}
          </span>
        </CheckTile>
      </Card>

      <Card className="p-4">
        <p className="text-sm font-semibold text-slate-800">The words around the questions</p>
        <p className="mt-0.5 text-phx-xs text-slate-500">Leave one empty to go back to its default.</p>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {SCREENING_FORM_WORDS.map((rule) => {
            const id = `screening-form-word-${rule.key}`;
            const change = (value: string) => setDraft((current) => ({ ...current, [rule.key]: value }));
            return (
              <FormField
                className={rule.long ? "sm:col-span-2" : undefined}
                error={problemWith(rule) ?? undefined}
                htmlFor={id}
                key={rule.key}
                label={rule.label}
              >
                {rule.long ? (
                  <textarea
                    className={phxTextareaClassName}
                    dir="auto"
                    id={id}
                    onChange={(event) => change(event.target.value)}
                    placeholder={rule.fallback}
                    rows={3}
                    value={draft[rule.key]}
                  />
                ) : (
                  <input
                    className={phxFieldClassName}
                    dir="auto"
                    id={id}
                    onChange={(event) => change(event.target.value)}
                    placeholder={rule.fallback}
                    type="text"
                    value={draft[rule.key]}
                  />
                )}
              </FormField>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            disabled={busy !== null || !dirty || anyProblem}
            onClick={() => void post({ whatsAppFormWords: draft }, "words", "Saved. The next form uses these words.")}
            size="sm"
          >
            {busy === "words" ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
            Save these words
          </Button>
          {dirty ? <span className="text-phx-xs text-amber-600">Not saved yet</span> : null}
        </div>
      </Card>
    </div>
  );
}
