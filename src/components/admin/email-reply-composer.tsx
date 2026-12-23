"use client";

import { AlertTriangle, Check, ChevronDown, Copy, Eye, Layers, Loader2, Mail, Send, Sparkles, X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  AdminCallout,
  AdminInsightChip,
  AdminPageHero,
  AdminSectionHeader,
  adminPanelClassName,
  adminSoftPanelClassName,
} from "@/components/admin/admin-design-system";
import {
  EmailBodyEditor,
  htmlToPlainText,
  type EmailBodyEditorHandle,
} from "@/components/admin/email-body-editor";
import { SatoEmailListPicker } from "@/components/admin/sato-email-list-picker";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { PhoenixHrEmailTone } from "@/lib/email/phoenix-hr-reply-template";
import type { SatoListGroupItem } from "@/lib/sato-email/list-groups";
import { cn } from "@/lib/utils";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  phxFieldClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { plural } from "@/lib/format/plural";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";


type RecipientChannel = "bccSelections" | "ccSelections" | "toSelections";
type RecipientSelection =
  | { email: string; label?: string | null; type: "email" }
  | { hrId: string; label?: string | null; type: "employee" }
  | { key: "finance_team" | "hr_team" | "managers"; label?: string | null; type: "group" };

type EmployeeOption = {
  departmentName?: string | null;
  email?: string | null;
  hrId: string;
  label: string;
  lineName?: string | null;
  managerName?: string | null;
  title?: string | null;
};

type GroupOption = { description: string; key: "finance_team" | "hr_team" | "managers"; label: string };

type ComposerOptions = {
  allowedDomains: string[];
  analytics: {
    externalRecipients30d: number;
    failed30d: number;
    lastManualSendAt: string | null;
    providerEvents30d: Record<string, number>;
    recentManualSends: Array<{
      createdAt: string | null;
      externalCount: number;
      status: string;
      subject: string;
      templateKey: string | null;
      totalRecipients: number;
    }>;
    sent30d: number;
    skipped30d: number;
  };
  /** Distribution lists are offered to the Super Admin seat only; the server makes the same check on send. */
  canUseLists?: boolean;
  employeeOptions: EmployeeOption[];
  groups: GroupOption[];
  listWarning?: string | null;
  lists?: SatoListGroupItem[];
  maxRecipients: number;
  templates: Array<{ description: string; isActive: boolean; templateKey: string; templateName: string }>;
  tones: Array<{ label: string; value: PhoenixHrEmailTone }>;
  variables: Array<{ category: string; label: string; sampleValue: string; token: string }>;
};

type ComposerForm = {
  bcc: string;
  bccSelections: RecipientSelection[];
  cc: string;
  ccSelections: RecipientSelection[];
  clientRequestId: string;
  externalJustification: string;
  /** Picked distribution lists. Any pick turns the send into a bulk send in the Phoenix identity. */
  listKeys: string[];
  recipientName: string;
  replyMessage: string;
  replyMessageHtml: string;
  senderName: string;
  subject: string;
  templateKey: string;
  to: string;
  toSelections: RecipientSelection[];
  tone: PhoenixHrEmailTone;
};

type BulkSummary = {
  emailCount: number;
  listKeys: string[];
  recipientCount: number;
  skipped: Array<{ displayName: string; hrId: string; reason: string }>;
  sources: Array<{ count: number; source: string }>;
  visibleTo: string;
};

type BulkSendResult = {
  emailCount: number;
  outcomes: Array<{ batchIndex: number; reason: string | null; recipients: number; status: "sent" | "skipped" }>;
  recipientCount: number;
  sentEmails: number;
  status: "failed" | "partial" | "sent" | "skipped";
  stoppedReason: string | null;
};

type PreviewState = {
  /** Present only for a distribution-list send. */
  bulk?: BulkSummary;
  html: string;
  plainText: string;
  recipientPolicy: {
    externalRecipients: string[];
    issues: Array<{ code: string; message: string }>;
    maxRecipients: number;
    totalRecipients: number;
  };
  recipients: {
    bcc: Array<{ email: string; label: string; source: string }>;
    cc: Array<{ email: string; label: string; source: string }>;
    to: Array<{ email: string; label: string; source: string }>;
    totalRecipients: number;
  };
  signatureImageWarning?: string | null;
  subject: string;
  warnings: string[];
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const defaultBodyHtml = "<p>Thank you for your email.</p><p>We reviewed your request and will proceed according to the HR process.</p>";

function newClientRequestId() {
  return globalThis.crypto?.randomUUID?.() ?? `manual-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function defaultForm(): ComposerForm {
  return {
    bcc: "",
    bccSelections: [],
    cc: "",
    ccSelections: [],
    clientRequestId: newClientRequestId(),
    externalJustification: "",
    listKeys: [],
    recipientName: "",
    replyMessage: htmlToPlainText(defaultBodyHtml),
    replyMessageHtml: defaultBodyHtml,
    senderName: "Phoenix HR Team",
    subject: "Re: HR Request",
    templateKey: "",
    to: "",
    toSelections: [],
    tone: "professional",
  };
}

function textToParagraphHtml(text: string) {
  const escape = (value: string) => value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escape(paragraph).replace(/\n/g, "<br />")}</p>`)
    .join("");
}

function htmlDocumentToCopyFragment(html: string) {
  const bodyMatch = html.match(/<body([^>]*)>([\s\S]*?)<\/body>/i);
  const bodyAttributes = bodyMatch?.[1] ?? "";
  const bodyHtml = bodyMatch?.[2] ?? html;
  const bodyStyle = bodyAttributes.match(/style="([^"]*)"/i)?.[1] ?? "";
  const wrapperStyle = bodyStyle || "margin:0;background:#eef2f7;padding:28px 14px;font-family:Arial,Helvetica,sans-serif;color:#0f172a";

  return `<div style="${wrapperStyle}">${bodyHtml}</div>`;
}

function selectionDisplayLabel(selection: RecipientSelection) {
  return selection.label ?? ("hrId" in selection ? selection.hrId : "key" in selection ? selection.key : selection.email);
}

export function EmailReplyComposer() {
  const [form, setForm] = useState<ComposerForm>(() => defaultForm());
  const [options, setOptions] = useState<ComposerOptions | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [aiInstruction, setAiInstruction] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [showLists, setShowLists] = useState(false);
  // A list send asks twice: the first press shows how many people and emails, the second sends.
  const [confirmBulk, setConfirmBulk] = useState(false);
  const richCopyRef = useRef<HTMLDivElement>(null);
  const bodyEditorRef = useRef<EmailBodyEditorHandle | null>(null);
  // The editor pulls external values only when they did not originate from typing; bump
  // this key when a template or AI draft replaces the whole body so the canvas rebuilds.
  const [bodyVersion, setBodyVersion] = useState(0);

  const externalRecipients = preview?.recipientPolicy.externalRecipients ?? [];
  const policyIssues = preview?.recipientPolicy.issues ?? [];
  const busy = loading || aiBusy;
  const bulkMode = form.listKeys.length > 0;
  const listLabels = useMemo(
    () => new Map((options?.lists ?? []).map((list) => [list.listKey, list.label])),
    [options?.lists],
  );
  // Variables only resolve when the backend can find an employee context (matches the
  // server's firstSelectedEmployee lookup across all channels + raw TO).
  const variablesAvailable =
    !bulkMode && ([...form.toSelections, ...form.ccSelections, ...form.bccSelections].some((selection) => selection.type === "employee") ||
    form.to.trim().length > 0);

  const editorVariables = useMemo(
    () => (options?.variables ?? []).map((variable) => ({
      label: variable.label,
      sampleValue: variable.sampleValue,
      token: variable.token,
    })),
    [options?.variables],
  );

  useEffect(() => {
    void loadOptions();
  }, []);

  function invalidatePreview() {
    setPreview(null);
    setConfirmBulk(false);
  }

  function updateListKeys(next: string[]) {
    setForm((current) => ({ ...current, listKeys: next }));
    invalidatePreview();
  }

  function updateField<Key extends keyof ComposerForm>(key: Key, value: ComposerForm[Key]) {
    setForm((current) => ({ ...current, [key]: value }));
    invalidatePreview();
  }

  function updateBody(html: string) {
    setForm((current) => ({ ...current, replyMessage: htmlToPlainText(html), replyMessageHtml: html }));
    invalidatePreview();
  }

  async function loadOptions(query = "") {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/email-composer/options${query ? `?q=${encodeURIComponent(query)}` : ""}`);
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message ?? "Composer options failed to load.");
      setOptions((previous) => {
        const next = payload.options as ComposerOptions;
        if (!previous) return next;
        // Union the employee pools across searches: each row's typeahead filters locally,
        // so a Cc search must not shrink the To row's choices, and clearing the input
        // must still find the originally loaded page.
        const seen = new Set(next.employeeOptions.map((employee) => employee.hrId));
        return {
          ...next,
          employeeOptions: [...next.employeeOptions, ...previous.employeeOptions.filter((employee) => !seen.has(employee.hrId))],
        };
      });
    } catch (loadError) {
      setError(readFailureMessage(loadError, "Composer options failed to load."));
    } finally {
      setLoading(false);
    }
  }

  function addSelection(channel: RecipientChannel, selection: RecipientSelection) {
    setForm((current) => {
      const exists = current[channel].some((item) => JSON.stringify(item) === JSON.stringify(selection));
      return exists ? current : { ...current, [channel]: [...current[channel], selection] };
    });
    invalidatePreview();
  }

  function removeSelection(channel: RecipientChannel, index: number) {
    setForm((current) => ({ ...current, [channel]: current[channel].filter((_item, itemIndex) => itemIndex !== index) }));
    invalidatePreview();
  }

  function insertVariable(token: string) {
    bodyEditorRef.current?.insertToken(token);
  }

  async function applyTemplate(templateKey: string) {
    updateField("templateKey", templateKey);
    if (!templateKey) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/email-templates/${encodeURIComponent(templateKey)}`);
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message ?? "Template failed to load.");
      const template = payload.template;
      const html = String(template.bodyHtml ?? "").trim() || textToParagraphHtml(String(template.bodyText ?? ""));
      // The text/html pair must be replaced or kept TOGETHER - a template whose body
      // text-extracts to empty counts as "no body change" for both representations, so
      // the multipart parts never desynchronize.
      const plain = htmlToPlainText(html);
      setForm((current) => ({
        ...current,
        replyMessage: plain || current.replyMessage,
        replyMessageHtml: plain ? html : current.replyMessageHtml,
        subject: template.subject || current.subject,
        templateKey,
      }));
      setBodyVersion((current) => current + 1);
      invalidatePreview();
    } catch (templateError) {
      setError(readFailureMessage(templateError, "Template failed to load."));
    } finally {
      setLoading(false);
    }
  }

  async function runAiAssist(quickAction?: string) {
    if (aiBusy || loading) return;
    const instruction = [aiInstruction.trim(), quickAction].filter(Boolean).join(" - ");
    if (!instruction) {
      setError("Tell the AI what you want first (English or Arabic).");
      return;
    }
    setError(null);
    setMessage(null);
    setAiBusy(true);
    try {
      const response = await fetch("/api/admin/email-ai/draft", {
        body: JSON.stringify({
          current: {
            bodyHtml: form.replyMessageHtml,
            closingText: "",
            greeting: form.recipientName ? `Dear ${form.recipientName},` : "",
            previewText: "",
            subject: form.subject,
          },
          instruction,
          mode: "composer",
          templateKey: "",
          templateName: "Manual HR email",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        setError(payload?.message ?? "AI draft failed.");
        return;
      }
      const aiDraft = payload?.result?.draft as { bodyHtml: string; subject: string } | undefined;
      if (!aiDraft?.bodyHtml) {
        setError("The AI returned an empty draft. Try again.");
        return;
      }
      const warnings: string[] = payload?.result?.warnings ?? [];
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      setForm((current) => ({
        ...current,
        replyMessage: htmlToPlainText(aiDraft.bodyHtml),
        replyMessageHtml: aiDraft.bodyHtml,
        subject: aiDraft.subject?.trim() ? aiDraft.subject : current.subject,
      }));
      setBodyVersion((current) => current + 1);
      invalidatePreview();
      setMessage(
        warnings.length > 0
          ? `AI draft applied. ${warnings.join(" ")}`
          : "AI draft applied - review the email, then run Preview & Check before sending.",
      );
    } catch {
      setError("Could not reach the AI assistant. Check your connection and try again.");
    } finally {
      setAiBusy(false);
    }
  }

  async function backendPreview() {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/email-composer/preview", {
        body: JSON.stringify(form),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message ?? "Email preview failed.");
      setPreview(payload.preview as PreviewState);
      setMessage("Backend preview and recipient checks are ready.");
    } catch (previewError) {
      setError(readFailureMessage(previewError, "Email preview failed."));
    } finally {
      setLoading(false);
    }
  }

  async function sendEmail() {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/email-reply/send", {
        body: JSON.stringify(form),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message ?? "Email send failed.");
      if (payload.result?.skipped) {
        setError(payload.result.reason ?? "Email sending is not configured.");
        return;
      }
      const bulk = payload.result?.bulk as BulkSendResult | undefined;
      if (bulk) {
        const notSent = bulk.outcomes.filter((outcome) => outcome.status !== "sent");
        const summary = `Sent ${bulk.sentEmails} of ${bulk.emailCount} ${plural(bulk.emailCount, "email")} to ${bulk.recipientCount} people.`;
        if (notSent.length > 0) {
          setError(`${summary} Not sent: ${notSent.map((outcome) => `email ${outcome.batchIndex + 1} (${outcome.recipients} people) - ${outcome.reason ?? "refused"}`).join("; ")}`);
        } else {
          setMessage(summary);
        }
      } else {
        setMessage(payload.result?.id ? `Email accepted by provider. Resend ID: ${payload.result.id}` : "Email accepted by provider.");
      }
      setForm((current) => ({ ...current, clientRequestId: newClientRequestId() }));
      setConfirmBulk(false);
    } catch (sendError) {
      setError(saveFailureMessage(sendError, "Email send failed."));
    } finally {
      setLoading(false);
    }
  }

  async function copyRichEmail() {
    if (!preview?.html) return;
    const html = preview.html;
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([preview.plainText], { type: "text/plain" }),
        }),
      ]);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
      return;
    }
    const node = richCopyRef.current;
    if (!node) return;
    node.innerHTML = htmlDocumentToCopyFragment(html);
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(node);
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.execCommand("copy");
    selection?.removeAllRanges();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  function pressSend() {
    if (bulkMode && !confirmBulk) {
      setConfirmBulk(true);
      return;
    }
    void sendEmail();
  }

  const bulkCount = preview?.bulk ? `${preview.bulk.recipientCount} people in ${preview.bulk.emailCount} ${plural(preview.bulk.emailCount, "email")}` : null;
  const sendLabel = !bulkMode
    ? null
    : confirmBulk && bulkCount
      ? `Confirm: send to ${bulkCount}`
      : preview?.bulk
        ? `Send to ${preview.bulk.recipientCount} people`
        : "Send to lists";

  const needsJustification = externalRecipients.length > 0 || policyIssues.some((issue) => issue.code === "external_justification_required");

  return (
    <main className="min-h-screen bg-[#F3F6FA] px-4 py-5 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1500px] space-y-5">
        <AdminPageHero
          actions={
            <>
              <Button className="h-11 rounded-xl border border-phx-line bg-white px-4 text-phx-ink" disabled={busy} onClick={backendPreview} type="button" variant="secondary">
                <Eye className="mr-2 h-4 w-4" />
                Preview and check
              </Button>
              <Button className="h-11 rounded-xl bg-phx-accent px-4 text-white" disabled={busy || policyIssues.length > 0 || !preview} onClick={pressSend} type="button">
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                {sendLabel ?? "Send Email"}
              </Button>
            </>
          }
          badges={
            <div className="flex flex-wrap gap-2">
              <AdminInsightChip tone="orange">Gmail-style composer</AdminInsightChip>
              <AdminInsightChip>Backend recipient checks</AdminInsightChip>
              <AdminInsightChip tone="slate">{options?.maxRecipients ?? 25} recipient limit</AdminInsightChip>
            </div>
          }
          description="Write the email exactly as it will look. Recipients, external justification, preview, signature validation, idempotency, and audit stay enforced by the backend."
          eyebrow="HR Communications"
          icon={<Mail className="h-3.5 w-3.5" />}
          title="Email Composer"
        />

        <div aria-hidden="true" className="pointer-events-none fixed left-[-10000px] top-0 z-[-1] w-[720px] overflow-hidden opacity-0" ref={richCopyRef} />
        {message ? <AdminCallout tone="success"><Check className="mt-0.5 h-4 w-4" />{message}</AdminCallout> : null}
        {error ? <AdminCallout tone="danger">{error}</AdminCallout> : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
          <Card className={cn(adminPanelClassName, "overflow-hidden p-0")}>
            <div className="flex items-center justify-between bg-[#070b12] px-5 py-3.5">
              <p className="text-sm font-black text-white">New HR Email</p>
              <p className="text-xs font-bold text-phx-ink-faint">From: {form.senderName}</p>
            </div>

            <div className="border-b border-[#E8EDF3] px-5">
              <RecipientRow
                chips={form.toSelections}
                employees={options?.employeeOptions ?? []}
                extras={
                  <div className="flex shrink-0 gap-2 text-xs font-black text-phx-ink-soft">
                    {!showCc ? <button className="hover:text-phx-ink" onClick={() => setShowCc(true)} type="button">Cc</button> : null}
                    {!showBcc ? <button className="hover:text-phx-ink" onClick={() => setShowBcc(true)} type="button">Bcc</button> : null}
                  </div>
                }
                groups={options?.groups ?? []}
                label="To"
                onAdd={(selection) => addSelection("toSelections", selection)}
                onRemove={(index) => removeSelection("toSelections", index)}
                onSearch={(query) => void loadOptions(query)}
              />
              {showCc || form.ccSelections.length > 0 ? (
                <RecipientRow
                  chips={form.ccSelections}
                  employees={options?.employeeOptions ?? []}
                  groups={options?.groups ?? []}
                  label="Cc"
                  onAdd={(selection) => addSelection("ccSelections", selection)}
                  onRemove={(index) => removeSelection("ccSelections", index)}
                  onSearch={(query) => void loadOptions(query)}
                />
              ) : null}
              {showBcc || form.bccSelections.length > 0 ? (
                <RecipientRow
                  chips={form.bccSelections}
                  employees={options?.employeeOptions ?? []}
                  groups={options?.groups ?? []}
                  label="Bcc"
                  onAdd={(selection) => addSelection("bccSelections", selection)}
                  onRemove={(index) => removeSelection("bccSelections", index)}
                  onSearch={(query) => void loadOptions(query)}
                />
              ) : null}
              {options?.canUseLists ? (
                <div className="flex min-h-[46px] flex-wrap items-center gap-1.5 border-t border-phx-paper-2 py-2">
                  <span className="w-12 shrink-0 text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Lists</span>
                  {form.listKeys.map((listKey) => (
                    <span className="inline-flex items-center gap-1 border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-1 text-xs font-black text-[#3730A3]" key={listKey}>
                      {listLabels.get(listKey) ?? listKey}
                      <button
                        aria-label={`Remove ${listLabels.get(listKey) ?? listKey}`}
                        className="text-phx-ink-faint hover:text-[#DC2626]"
                        onClick={() => updateListKeys(form.listKeys.filter((key) => key !== listKey))}
                        type="button"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  <button
                    className="inline-flex items-center gap-1.5 border border-phx-line bg-white px-2.5 py-1 text-xs font-black text-phx-ink-2 hover:border-phx-accent-line"
                    onClick={() => setShowLists((current) => !current)}
                    type="button"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    {showLists ? "Hide distribution lists" : form.listKeys.length > 0 ? "Change lists" : "Add distribution lists"}
                  </button>
                </div>
              ) : null}
            </div>

            {options?.canUseLists && showLists ? (
              <div className="border-b border-[#E8EDF3] bg-phx-paper px-5 py-4">
                {options.listWarning ? <p className="mb-3 text-sm font-semibold text-[#9A3412]">{options.listWarning}</p> : null}
                <SatoEmailListPicker lists={options.lists ?? []} onChange={updateListKeys} selected={form.listKeys} />
              </div>
            ) : null}

            {bulkMode ? (
              <div className="flex items-start gap-2 border-b border-[#C7D2FE] bg-[#EEF2FF] px-5 py-3 text-sm font-semibold text-[#3730A3]">
                <Layers className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Bulk send in the Phoenix HR identity. Everyone on the lists and every name in To, Cc and Bcc gets
                  their own copy, in emails of {options?.maxRecipients ?? 25}, hidden from each other. Variables are off, and
                  the greeting reads &quot;Dear {form.recipientName.trim() || "colleagues"},&quot;.
                </p>
              </div>
            ) : null}

            <div className="flex items-center gap-3 border-b border-[#E8EDF3] px-5 py-1.5">
              <input
                className="h-10 w-full border-0 bg-transparent text-phx-lg font-black text-phx-ink outline-none placeholder:font-semibold placeholder:text-phx-ink-faint"
                onChange={(event) => updateField("subject", event.target.value)}
                placeholder="Subject"
                value={form.subject}
              />
              <SearchableSelect
                className="h-9 shrink-0 px-2 text-xs"
                onChange={(event) => void applyTemplate(event.target.value)}
                value={form.templateKey}
              >
                <option value="">No template</option>
                {(options?.templates ?? []).map((template) => (
                  <option key={template.templateKey} value={template.templateKey}>{template.templateName}</option>
                ))}
              </SearchableSelect>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-b border-[#E8EDF3] px-5 py-2 text-sm">
              <span className="text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Greeting</span>
              <span className="font-semibold text-phx-ink-2">Dear</span>
              <input
                className={cn(phxFieldClassName, "w-48")}
                onChange={(event) => updateField("recipientName", event.target.value)}
                placeholder={bulkMode ? "colleagues" : "auto from recipient"}
                value={form.recipientName}
              />
              <span className="font-semibold text-phx-ink-2">,</span>
            </div>

            <div className="border-b border-[#E8EDF3] bg-[#FFFBF7] px-5 py-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-phx-accent-press" />
                <p className="text-xs font-black uppercase tracking-[0.18em] text-phx-accent-press">AI Assist</p>
              </div>
              <div className="mt-2 flex flex-col gap-2 md:flex-row">
                <Input
                  onChange={(event) => setAiInstruction(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void runAiAssist();
                  }}
                  placeholder='e.g. "Reply that the vacation request is approved starting Sunday" or any Arabic instruction'
                  value={aiInstruction}
                />
                <Button className="shrink-0 bg-phx-ink text-white" disabled={busy} onClick={() => void runAiAssist()} type="button">
                  <Sparkles className="mr-2 h-4 w-4" />
                  {aiBusy ? "Thinking…" : "Draft with AI"}
                </Button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {["Translate to Arabic", "Make it shorter", "More formal", "More friendly"].map((quickAction) => (
                  <button
                    className="border border-phx-line bg-white px-2.5 py-1 text-xs font-bold text-phx-ink-2 hover:border-[#FED7AA] hover:bg-phx-accent-soft disabled:opacity-50"
                    disabled={busy}
                    key={quickAction}
                    onClick={() => void runAiAssist(quickAction)}
                    type="button"
                  >
                    {quickAction}
                  </button>
                ))}
              </div>
            </div>

            <EmailBodyEditor
              hiddenActions={["Action button"]}
              key={bodyVersion}
              onChange={updateBody}
              ref={bodyEditorRef}
              value={form.replyMessageHtml}
              variables={editorVariables}
            />

            {needsJustification ? (
              <div className="border-t border-[#E8EDF3] px-5 py-3">
                <Field label="External recipient justification">
                  <textarea
                    className={cn(phxTextareaClassName, "min-h-[80px]")}
                    onChange={(event) => updateField("externalJustification", event.target.value)}
                    placeholder="Example: Candidate offer communication approved by HR."
                    value={form.externalJustification}
                  />
                </Field>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E8EDF3] bg-phx-paper px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button className="h-10 rounded-xl bg-phx-accent px-4 text-white" disabled={busy || policyIssues.length > 0 || !preview} onClick={pressSend} type="button">
                  {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                  {sendLabel ?? "Send"}
                </Button>
                {confirmBulk ? (
                  <Button className="h-10 border border-phx-line bg-white px-3 text-phx-ink" disabled={busy} onClick={() => setConfirmBulk(false)} type="button" variant="secondary">
                    Cancel
                  </Button>
                ) : null}
                <Button className="h-10 rounded-xl border border-phx-line bg-white px-3 text-phx-ink" disabled={busy} onClick={backendPreview} type="button" variant="secondary">
                  <Eye className="mr-2 h-4 w-4" />
                  Preview and check
                </Button>
                {!preview ? <span className="text-xs font-bold text-phx-ink-faint">Preview is required before sending.</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Tone</span>
                {(options?.tones ?? [
                  { label: "Formal", value: "professional" as PhoenixHrEmailTone },
                  { label: "Friendly", value: "warm" as PhoenixHrEmailTone },
                  { label: "Short", value: "concise" as PhoenixHrEmailTone },
                  { label: "Detailed", value: "firm" as PhoenixHrEmailTone },
                ]).map((tone) => (
                  <button
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-xs font-black",
                      form.tone === tone.value ? "border-phx-accent-line bg-phx-accent-soft text-[#9A3412]" : "border-phx-line bg-white text-phx-ink-2",
                    )}
                    key={tone.value}
                    onClick={() => updateField("tone", tone.value)}
                    type="button"
                  >
                    {tone.label}
                  </button>
                ))}
              </div>
            </div>

            <details className="border-t border-[#E8EDF3] px-5 py-3">
              <summary className="cursor-pointer text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">
                More options - sender name &amp; raw email lists
              </summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <Field label="Sender name">
                  <input
                    className={phxFieldClassName}
                    onChange={(event) => updateField("senderName", event.target.value)}
                    value={form.senderName}
                  />
                </Field>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <RawEmailField label="Raw TO" onChange={(value) => updateField("to", value)} value={form.to} />
                <RawEmailField label="Raw CC" onChange={(value) => updateField("cc", value)} value={form.cc} />
                <RawEmailField label="Raw BCC" onChange={(value) => updateField("bcc", value)} value={form.bcc} />
              </div>
            </details>
          </Card>

          <div className="space-y-5">
            <Card className={cn(adminPanelClassName, "space-y-3 p-5")}>
              <p className="text-xs font-black uppercase tracking-[0.18em] text-phx-accent-press">Variables</p>
              {variablesAvailable ? (
                <>
                  <p className="text-xs leading-5 text-phx-ink-soft">Click to insert at the cursor. The backend fills values from the first selected employee.</p>
                  <div className="flex max-h-[260px] flex-wrap gap-2 overflow-auto">
                    {(options?.variables ?? []).map((variable) => (
                      <button
                        className="rounded-full border border-[#FED7AA] bg-phx-accent-soft px-3 py-1.5 text-xs font-black text-phx-accent-press"
                        key={variable.token}
                        onClick={() => insertVariable(variable.token)}
                        title={`Stores {{${variable.token}}}. Example: ${variable.sampleValue}`}
                        type="button"
                      >
                        {variable.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : bulkMode ? (
                <p className="text-sm leading-6 text-phx-ink-soft">Variables are off for a distribution-list email: it goes to many people at once, so one person&apos;s details cannot be filled in.</p>
              ) : (
                <p className="text-sm leading-6 text-phx-ink-soft">Choose an employee recipient first so the backend can fill variable values.</p>
              )}
            </Card>
            <PreviewChecklist preview={preview} />
          </div>
        </div>

        {preview?.html ? (
          <Card className={cn(adminPanelClassName, "overflow-hidden p-0")}>
            <AdminSectionHeader
              action={
                <Button className="rounded-xl border border-phx-line bg-white text-phx-ink" onClick={() => void copyRichEmail()} type="button" variant="secondary">
                  {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                  Copy
                </Button>
              }
              description="This is the backend-rendered email, exactly as recipients will see it."
              title="Final preview"
            />
            <div className="bg-[#EEF2F7] p-4">
              <iframe className="h-[680px] w-full rounded-xl border border-phx-line-strong bg-white" sandbox="" srcDoc={preview.html} title="Backend email preview" />
            </div>
          </Card>
        ) : null}

        <DeliveryAnalyticsPanel analytics={options?.analytics} />
      </div>
    </main>
  );
}

type RecipientSuggestion =
  | { description: string; kind: "email"; selection: RecipientSelection; title: string }
  | { description: string; kind: "employee"; selection: RecipientSelection; title: string }
  | { description: string; kind: "group"; selection: RecipientSelection; title: string };

function RecipientRow({
  chips,
  employees,
  extras,
  groups,
  label,
  onAdd,
  onRemove,
  onSearch,
}: {
  chips: RecipientSelection[];
  employees: EmployeeOption[];
  extras?: ReactNode;
  groups: GroupOption[];
  label: string;
  onAdd: (selection: RecipientSelection) => void;
  onRemove: (index: number) => void;
  onSearch: (query: string) => void;
}) {
  const [input, setInput] = useState("");
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const searchTimerRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const listId = useId();

  const query = input.trim().toLowerCase();
  const suggestions = useMemo<RecipientSuggestion[]>(() => {
    if (!query) return [];
    const employeeItems = employees
      .filter((employee) => `${employee.label} ${employee.hrId} ${employee.email ?? ""} ${employee.departmentName ?? ""} ${employee.title ?? ""}`.toLowerCase().includes(query))
      .slice(0, 7)
      .map<RecipientSuggestion>((employee) => ({
        description: `${employee.email ?? "no email"} - ${employee.title ?? "No title"}`,
        kind: "employee",
        selection: { hrId: employee.hrId, label: employee.label, type: "employee" },
        title: employee.label,
      }));
    const groupItems = groups
      .filter((group) => `${group.label} ${group.description}`.toLowerCase().includes(query))
      .slice(0, 3)
      .map<RecipientSuggestion>((group) => ({
        description: group.description,
        kind: "group",
        selection: { key: group.key, label: group.label, type: "group" },
        title: `${group.label} (group)`,
      }));
    const emailCandidate = emailPattern.test(input.trim()) ? input.trim().toLowerCase() : null;
    const emailItems: RecipientSuggestion[] = emailCandidate
      ? [{
          description: "Send to this exact address",
          kind: "email",
          selection: { email: emailCandidate, label: emailCandidate, type: "email" },
          title: `Add email: ${emailCandidate}`,
        }]
      : [];
    return [...employeeItems, ...groupItems, ...emailItems];
  }, [employees, groups, input, query]);
  const showDropdown = focused && query.length > 0;
  const clampedActiveIndex = Math.min(activeIndex, Math.max(0, suggestions.length - 1));

  function add(selection: RecipientSelection) {
    onAdd(selection);
    setInput("");
    setActiveIndex(0);
  }

  function handleInput(value: string) {
    setInput(value);
    setActiveIndex(0);
    // Local filtering is instant; a debounced server search widens the employee pool
    // beyond the initially loaded page when the admin keeps typing.
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
    const trimmed = value.trim();
    if (trimmed.length >= 2) {
      searchTimerRef.current = window.setTimeout(() => onSearch(trimmed), 350);
    }
  }

  return (
    <div className="relative flex min-h-[46px] flex-wrap items-center gap-1.5 border-b border-phx-paper-2 py-2 last:border-b-0">
      <span className="w-8 shrink-0 text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft" id={`${listId}-label`}>{label}</span>
      {chips.map((selection, index) => (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-black",
            selection.type === "group" ? "border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3]" : "border-phx-line-strong bg-white text-phx-ink",
          )}
          key={`${label}-${index}`}
        >
          {selectionDisplayLabel(selection)}
          <button aria-label={`Remove ${selectionDisplayLabel(selection)}`} className="text-phx-ink-faint hover:text-[#DC2626]" onClick={() => onRemove(index)} type="button">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        aria-activedescendant={showDropdown && suggestions.length > 0 ? `${listId}-option-${clampedActiveIndex}` : undefined}
        aria-controls={listId}
        aria-expanded={showDropdown}
        aria-labelledby={`${listId}-label`}
        className="h-8 min-w-[180px] flex-1 border-0 bg-transparent text-sm font-semibold text-phx-ink outline-none placeholder:text-phx-ink-faint"
        onBlur={() => {
          blurTimerRef.current = window.setTimeout(() => setFocused(false), 150);
        }}
        onChange={(event) => handleInput(event.target.value)}
        onFocus={() => {
          // A pending close from a just-blurred state must not hide the dropdown the
          // admin re-focused into.
          if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
          setFocused(true);
        }}
        onKeyDown={(event) => {
          // Mid-IME-composition Enter/arrow keys commit the composition, not the chip.
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" && suggestions.length > 0) {
            event.preventDefault();
            setActiveIndex((current) => Math.min(current + 1, suggestions.length - 1));
            return;
          }
          if (event.key === "ArrowUp" && suggestions.length > 0) {
            event.preventDefault();
            setActiveIndex((current) => Math.max(current - 1, 0));
            return;
          }
          if (event.key === "Escape") {
            setFocused(false);
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            const target = suggestions[clampedActiveIndex];
            if (target) add(target.selection);
            return;
          }
          if (event.key === "Backspace" && input.length === 0 && chips.length > 0) onRemove(chips.length - 1);
        }}
        placeholder={chips.length === 0 ? "Type a name, HR ID, group, or email address" : ""}
        role="combobox"
        value={input}
      />
      {extras}
      {showDropdown ? (
        <div className="absolute left-8 top-full z-20 mt-1 w-[min(420px,90%)] overflow-hidden rounded-xl border border-phx-line bg-white shadow-lg" id={listId} role="listbox">
          {suggestions.map((suggestion, index) => (
            <button
              aria-selected={index === clampedActiveIndex}
              className={cn(
                "block w-full px-3 py-2 text-left",
                suggestion.kind === "group" ? "hover:bg-[#EEF2FF]" : suggestion.kind === "email" ? "hover:bg-[#F0FDF4]" : "hover:bg-phx-accent-soft",
                index === clampedActiveIndex ? "bg-phx-paper" : "",
              )}
              id={`${listId}-option-${index}`}
              key={`${suggestion.kind}-${suggestion.title}`}
              onClick={() => add(suggestion.selection)}
              onMouseDown={(event) => event.preventDefault()}
              role="option"
              type="button"
            >
              <span className={cn(
                "block text-sm font-black",
                suggestion.kind === "group" ? "text-[#3730A3]" : suggestion.kind === "email" ? "text-[#166534]" : "text-phx-ink",
              )}>
                {suggestion.title}
              </span>
              <span className="block text-xs text-phx-ink-soft">{suggestion.description}</span>
            </button>
          ))}
          {suggestions.length === 0 ? (
            <p className="px-3 py-2 text-sm text-phx-ink-faint">No matches. Type a full email address to add it directly.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">{label}</span>
      {children}
    </label>
  );
}

function RawEmailField({ label, onChange, value }: { label: string; onChange: (value: string) => void; value: string }) {
  return (
    <Field label={label}>
      <textarea
        className={cn(phxTextareaClassName, "min-h-[72px]")}
        onChange={(event) => onChange(event.target.value)}
        placeholder="email@satopharma.com"
        value={value}
      />
    </Field>
  );
}

function PreviewChecklist({ preview }: { preview: PreviewState | null }) {
  return (
    <Card className={cn(adminPanelClassName, "space-y-4 p-5")}>
      <p className="text-xs font-black uppercase tracking-[0.18em] text-phx-accent-press">Backend checks</p>
      {preview ? (
        <>
          <div className={cn(adminSoftPanelClassName, "grid gap-3 p-3 md:grid-cols-2")}>
            <Metric label={preview.bulk ? "People" : "Recipients"} value={String(preview.recipientPolicy.totalRecipients)} />
            {preview.bulk ? (
              <Metric label="Emails" value={String(preview.bulk.emailCount)} />
            ) : (
              <Metric label="External" value={String(preview.recipientPolicy.externalRecipients.length)} />
            )}
          </div>
          {preview.bulk ? <BulkBreakdown bulk={preview.bulk} /> : null}
          {preview.warnings.length > 0 ? preview.warnings.map((warning) => (
            <div className="rounded-xl border border-[#FED7AA] bg-phx-accent-soft px-3 py-2 text-sm font-semibold text-[#9A3412]" key={warning}>
              <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
              {warning}
            </div>
          )) : <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-sm font-semibold text-[#166534]">All backend checks passed. Ready to send.</div>}
          <RecipientBucket label="TO" recipients={preview.recipients.to} />
          <RecipientBucket label="CC" recipients={preview.recipients.cc} />
          <RecipientBucket label="BCC" recipients={preview.recipients.bcc} />
        </>
      ) : (
        <p className="text-sm leading-6 text-phx-ink-soft">
          Run <strong>Preview &amp; Check</strong> to resolve recipients, validate the policy, and render the final email exactly as it will be sent.
        </p>
      )}
    </Card>
  );
}

function BulkBreakdown({ bulk }: { bulk: BulkSummary }) {
  return (
    <div className="space-y-3">
      <div className="border border-phx-line bg-white p-3">
        <p className="text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Who it reaches</p>
        <div className="mt-2 space-y-1.5">
          {bulk.sources.map((entry) => (
            <div className="flex items-start justify-between gap-3 text-sm" key={entry.source}>
              <span className="min-w-0 break-words font-semibold text-phx-ink">{entry.source}</span>
              <span className="shrink-0 font-black text-phx-ink">{entry.count}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 break-words text-xs font-semibold text-phx-ink-soft">
          Every copy shows {bulk.visibleTo} in its To line; each person is in Bcc.
        </p>
      </div>
      {bulk.skipped.length > 0 ? (
        <div className="border border-[#FED7AA] bg-phx-accent-soft p-3">
          <p className="text-xs font-black uppercase tracking-[0.14em] text-[#9A3412]">Left out ({bulk.skipped.length})</p>
          <div className="mt-2 space-y-1">
            {bulk.skipped.map((entry) => (
              <p className="break-words text-sm font-semibold text-[#9A3412]" key={`${entry.hrId}-${entry.reason}`}>
                {entry.displayName} - {entry.reason}
              </p>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-phx-line bg-white p-3">
      <p className="text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">{label}</p>
      <p className="mt-1 text-lg font-black text-phx-ink">{value}</p>
    </div>
  );
}

function DeliveryAnalyticsPanel({ analytics }: { analytics: ComposerOptions["analytics"] | undefined }) {
  if (!analytics) return null;
  return (
    <details className="group">
      <summary className="flex cursor-pointer items-center gap-2 text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">
        <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
        Delivery analytics - last 30 days
      </summary>
      <Card className={cn(adminPanelClassName, "mt-3 p-4")}>
        <div className="grid gap-3 md:grid-cols-4">
          <Metric label="Sent 30d" value={String(analytics.sent30d)} />
          <Metric label="Skipped 30d" value={String(analytics.skipped30d)} />
          <Metric label="Failed 30d" value={String(analytics.failed30d)} />
          <Metric label="External 30d" value={String(analytics.externalRecipients30d)} />
        </div>
        <div className="mt-4 grid gap-2 lg:grid-cols-4">
          {analytics.recentManualSends.length > 0 ? analytics.recentManualSends.slice(0, 4).map((send, index) => (
            <div className="rounded-xl border border-phx-line bg-phx-paper p-3" key={`${send.createdAt ?? index}-${send.subject}`}>
              <p className="min-w-0 break-words text-sm font-black text-phx-ink">{send.subject}</p>
              <p className="mt-1 text-xs font-bold text-phx-ink-soft">{send.status} - {send.totalRecipients} {plural(send.totalRecipients, "recipient")}</p>
            </div>
          )) : <p className="text-sm font-semibold text-phx-ink-soft">No manual sends recorded in the last 30 days.</p>}
        </div>
      </Card>
    </details>
  );
}

function RecipientBucket({ label, recipients }: { label: string; recipients: Array<{ email: string; label: string; source: string }> }) {
  if (recipients.length === 0) return null;
  return (
    <div className="rounded-xl border border-phx-line bg-white p-3">
      <p className="text-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">{label} ({recipients.length})</p>
      <div className="mt-2 space-y-2">
        {recipients.map((recipient) => (
          <div className="rounded-lg bg-phx-paper px-2.5 py-2" key={`${label}-${recipient.email}`}>
            <p className="min-w-0 break-words text-sm font-bold text-phx-ink">{recipient.email}</p>
            <p className="min-w-0 break-words text-xs font-semibold text-phx-ink-soft">{recipient.source}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
