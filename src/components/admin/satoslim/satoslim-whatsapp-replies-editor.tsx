"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { autoReplyViolations, SATOSLIM_BODY_MAX, type SatoslimAutoReply, type SatoslimLanguage } from "@/lib/satoslim-orders/whatsapp/rules";

import { errorText, satoslimWhatsAppCall } from "./satoslim-whatsapp-api";

export type SatoslimReplyEditorRow = SatoslimAutoReply & { savedBody: string | null; savedBodyEn: string | null };

function saved(reply: SatoslimReplyEditorRow, language: SatoslimLanguage): string | null {
  return language === "en" ? reply.savedBodyEn : reply.savedBody;
}

/** What the buyer reads now in that language: his wording, else the default (English with no default reads the Arabic). */
function live(reply: SatoslimReplyEditorRow, language: SatoslimLanguage): string {
  if (language === "ar") return reply.savedBody ?? reply.defaultBody;
  return reply.savedBodyEn ?? (reply.defaultBodyEn || reply.savedBody || reply.defaultBody);
}

function draftKey(key: string, language: SatoslimLanguage): string {
  return language === "en" ? `${key}.en` : key;
}

function draftsFrom(replies: SatoslimReplyEditorRow[]): Record<string, string> {
  const drafts: Record<string, string> = {};
  for (const reply of replies) {
    drafts[draftKey(reply.key, "ar")] = live(reply, "ar");
    if (!reply.shared) drafts[draftKey(reply.key, "en")] = live(reply, "en");
  }
  return drafts;
}

const GROUPS: Array<{ id: SatoslimAutoReply["group"]; title: string }> = [
  { id: "chat", title: "The chat" },
  { id: "questions", title: "The questions menu (after the chat)" },
  { id: "smart", title: "What the bot knows (smart replies)" },
];

const LANGUAGE_LABEL: Record<SatoslimLanguage, string> = { ar: "Arabic — what an Arabic buyer reads", en: "English — what an English buyer reads" };

/**
 * The replies the bot sends by itself, each in Arabic and in English (the buyer picks the language after their first tap).
 * Each box saves on its own; an emptied box goes back to the default.
 */
export function SatoslimWhatsAppRepliesEditor({ initialReplies }: { initialReplies: SatoslimReplyEditorRow[] }) {
  const [replies, setReplies] = React.useState(initialReplies);
  const [drafts, setDrafts] = React.useState<Record<string, string>>(() => draftsFrom(initialReplies));
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function post(key: string, language: SatoslimLanguage, body: string, success: string) {
    setBusy(draftKey(key, language));
    setError(null);
    setNotice(null);
    try {
      const json = await satoslimWhatsAppCall<{ replies: SatoslimReplyEditorRow[] }>("replies", { body: { body, key, language } });
      setReplies(json.replies);
      setDrafts(draftsFrom(json.replies));
      setNotice(success);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  }

  function box(reply: SatoslimReplyEditorRow, language: SatoslimLanguage) {
    const id = draftKey(reply.key, language);
    const draft = drafts[id] ?? live(reply, language);
    const dirty = draft.trim() !== live(reply, language).trim();
    const problems = autoReplyViolations(draft);
    const own = saved(reply, language);
    return (
      <div className="min-w-0" key={id}>
        <FormField
          hint={reply.group === "smart" ? `${draft.trim().length} / ${SATOSLIM_BODY_MAX}. One fact per line. Empty means the bot knows only the replies above.` : `${draft.trim().length} / ${SATOSLIM_BODY_MAX}. ${own ? "Your wording." : "The default."} Empty means back to the default — the bot never sends an empty message.`}
          htmlFor={`satoslim-reply-${id}`}
          label={reply.group === "smart" ? "Facts the bot may use, in Arabic or English" : reply.shared ? "What every buyer reads (before they choose a language)" : LANGUAGE_LABEL[language]}
        >
          <textarea className={phxTextareaClassName} dir={language === "ar" ? "rtl" : "ltr"} id={`satoslim-reply-${id}`} onChange={(event) => setDrafts((prev) => ({ ...prev, [id]: event.target.value }))} rows={reply.key === "faq_offers" || reply.group === "smart" ? 6 : 3} value={draft} />
        </FormField>
        {problems.map((problem) => (
          <p className="mt-1 text-sm text-rose-700" key={problem}>
            {problem}
          </p>
        ))}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button className={phxButtonPrimaryClassName} disabled={busy !== null || !dirty || problems.length > 0} onClick={() => void post(reply.key, language, draft.trim(), "Saved. The next buyer reads it this way.")} type="button">
            {busy === id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {language === "en" ? "Save the English" : reply.group === "smart" ? "Save the facts" : reply.shared ? "Save this reply" : "Save the Arabic"}
          </button>
          {own ? (
            <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void post(reply.key, language, "", "Back to the default wording.")} type="button">
              <RotateCcw className="h-3.5 w-3.5" />
              Reset to default
            </button>
          ) : null}
          {dirty ? <span className="text-xs text-amber-700">Not saved yet</span> : null}
        </div>
      </div>
    );
  }

  return (
    <SatoslimPanel
      title="The replies the bot sends by itself"
      description="After the buyer's first tap the bot asks عربي or English, and every reply after that goes in the language they pick. {name}, {units}, {total} and {order} are replaced with the buyer's first name, the boxes, the total in EGP and the order number; in the offer-chosen reply, {offer} and {price} become the offer the buyer picked and its price. Only say what is true: the bot cannot change or cancel anything on Easy Orders — the agency acts on what this page shows."
    >
      <div className="space-y-6 p-4 sm:p-5">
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
        {GROUPS.map((group) => (
          <div className="space-y-4" key={group.id}>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">{group.title}</h3>
            {replies
              .filter((reply) => reply.group === group.id)
              .map((reply) => (
                <section className="border border-slate-200 p-4" key={reply.key}>
                  <div className="mb-3 min-w-0">
                    <p className="text-sm font-bold text-slate-900">{reply.label}</p>
                    <p className="text-xs text-slate-500">{reply.note}</p>
                  </div>
                  <div className={reply.shared ? "grid grid-cols-1 gap-4" : "grid grid-cols-1 gap-4 lg:grid-cols-2"}>
                    {box(reply, "ar")}
                    {reply.shared ? null : box(reply, "en")}
                  </div>
                </section>
              ))}
          </div>
        ))}
      </div>
    </SatoslimPanel>
  );
}
