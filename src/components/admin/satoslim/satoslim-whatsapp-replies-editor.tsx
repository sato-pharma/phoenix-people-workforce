"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { autoReplyViolations, SATOSLIM_BODY_MAX, type SatoslimAutoReply } from "@/lib/satoslim-orders/whatsapp/rules";

import { errorText, satoslimWhatsAppCall } from "./satoslim-whatsapp-api";

export type SatoslimReplyEditorRow = SatoslimAutoReply & { savedBody: string | null };

function live(reply: SatoslimReplyEditorRow): string {
  return reply.savedBody ?? reply.defaultBody;
}

/** The replies the bot sends by itself. Each saves on its own; an emptied box goes back to the default. */
export function SatoslimWhatsAppRepliesEditor({ initialReplies }: { initialReplies: SatoslimReplyEditorRow[] }) {
  const [replies, setReplies] = React.useState(initialReplies);
  const [drafts, setDrafts] = React.useState<Record<string, string>>(() => Object.fromEntries(initialReplies.map((reply) => [reply.key, live(reply)])));
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function post(key: string, body: string, success: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const json = await satoslimWhatsAppCall<{ replies: SatoslimReplyEditorRow[] }>("replies", { body: { body, key } });
      setReplies(json.replies);
      setDrafts(Object.fromEntries(json.replies.map((reply) => [reply.key, live(reply)])));
      setNotice(success);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  }

  return (
    <SatoslimPanel
      title="The replies the bot sends by itself"
      description="{name}, {units}, {total} and {order} are replaced with the buyer's first name, the boxes, the total in EGP and the order number. Only say what is true: the bot cannot change or cancel anything on Easy Orders — the agency acts on what this page shows."
    >
      <div className="space-y-4 p-4 sm:p-5">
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
        {replies.map((reply) => {
          const draft = drafts[reply.key] ?? live(reply);
          const dirty = draft.trim() !== live(reply).trim();
          const problems = autoReplyViolations(draft);
          return (
            <section className="border border-slate-200 p-4" key={reply.key}>
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{reply.label}</p>
                  <p className="text-xs text-slate-500">{reply.note}</p>
                </div>
                <span className={reply.savedBody ? "bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-700" : "bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500"}>
                  {reply.savedBody ? "Your wording" : "Default"}
                </span>
              </div>
              <FormField hint={`${draft.trim().length} / ${SATOSLIM_BODY_MAX}. Empty means back to the default — the bot never sends an empty message.`} htmlFor={`satoslim-reply-${reply.key}`} label="What the buyer reads">
                <textarea className={phxTextareaClassName} dir="auto" id={`satoslim-reply-${reply.key}`} onChange={(event) => setDrafts((prev) => ({ ...prev, [reply.key]: event.target.value }))} rows={3} value={draft} />
              </FormField>
              {problems.map((problem) => (
                <p className="mt-1 text-sm text-rose-700" key={problem}>
                  {problem}
                </p>
              ))}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button className={phxButtonPrimaryClassName} disabled={busy !== null || !dirty || problems.length > 0} onClick={() => void post(reply.key, draft.trim(), "Saved. The next buyer reads it this way.")} type="button">
                  {busy === reply.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Save this reply
                </button>
                {reply.savedBody ? (
                  <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void post(reply.key, "", "Back to the default wording.")} type="button">
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset to default
                  </button>
                ) : null}
                {dirty ? <span className="text-xs text-amber-700">Not saved yet</span> : null}
              </div>
            </section>
          );
        })}
      </div>
    </SatoslimPanel>
  );
}
