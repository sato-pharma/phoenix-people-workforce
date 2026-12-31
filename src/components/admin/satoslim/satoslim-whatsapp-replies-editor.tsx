"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { saveFailureMessage } from "@/lib/http/connection-words";
import { autoReplyViolations, SATOSLIM_BODY_MAX, type SatoslimAutoReply } from "@/lib/satoslim-orders/whatsapp/rules";

import { satoslimWhatsAppCall } from "./satoslim-whatsapp-api";

export type SatoslimReplyEditorRow = SatoslimAutoReply & { savedBody: string | null };

/** What the buyer reads now: his wording, else the default. */
function live(reply: SatoslimReplyEditorRow): string {
  return reply.savedBody ?? reply.defaultBody;
}

function draftsFrom(replies: SatoslimReplyEditorRow[]): Record<string, string> {
  return Object.fromEntries(replies.map((reply) => [reply.key, live(reply)]));
}

const GROUPS: Array<{ id: SatoslimAutoReply["group"]; title: string }> = [
  { id: "chat", title: "The chat" },
  { id: "questions", title: "The two choices (العروض والأسعار, سؤال طبي)" },
  { id: "health", title: "The health answers" },
  { id: "smart", title: "What the bot knows (smart replies)" },
];

/**
 * The replies the bot sends by itself — in Arabic only (owner, 8 Dec 2026: "no English at all"). Each box saves on its
 * own; an emptied box goes back to the default.
 */
export function SatoslimWhatsAppRepliesEditor({ initialReplies }: { initialReplies: SatoslimReplyEditorRow[] }) {
  const [replies, setReplies] = React.useState(initialReplies);
  const [drafts, setDrafts] = React.useState<Record<string, string>>(() => draftsFrom(initialReplies));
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
      setDrafts(draftsFrom(json.replies));
      setNotice(success);
    } catch (caught) {
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(null);
    }
  }

  function box(reply: SatoslimReplyEditorRow) {
    const id = reply.key;
    const draft = drafts[id] ?? live(reply);
    const dirty = draft.trim() !== live(reply).trim();
    const problems = autoReplyViolations(draft);
    return (
      <div className="min-w-0">
        <FormField
          hint={reply.group === "smart" ? `${draft.trim().length} / ${SATOSLIM_BODY_MAX}. One fact per line. Empty means the bot knows only the replies above.` : `${draft.trim().length} / ${SATOSLIM_BODY_MAX}. ${reply.savedBody ? "Your wording." : "The default."} Empty means back to the default — the bot never sends an empty message.`}
          htmlFor={`satoslim-reply-${id}`}
          label={reply.group === "smart" ? "Facts the bot may use" : "What the buyer reads"}
        >
          <textarea className={phxTextareaClassName} dir="rtl" id={`satoslim-reply-${id}`} onChange={(event) => setDrafts((prev) => ({ ...prev, [id]: event.target.value }))} rows={reply.key === "faq_offers" || reply.group === "smart" ? 6 : 3} value={draft} />
        </FormField>
        {problems.map((problem) => (
          <p className="mt-1 text-sm text-rose-700" key={problem}>
            {problem}
          </p>
        ))}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button className={phxButtonPrimaryClassName} disabled={busy !== null || !dirty || problems.length > 0} onClick={() => void post(reply.key, draft.trim(), "Saved. The next buyer reads it this way.")} type="button">
            {busy === id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {reply.group === "smart" ? "Save the facts" : "Save this reply"}
          </button>
          {reply.savedBody ? (
            <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => void post(reply.key, "", "Back to the default wording.")} type="button">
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
      description="Every reply is in Arabic. {name}, {units}, {total} and {order} are replaced with the buyer's first name, the boxes, the total in EGP and the order number; in the offer-chosen reply, {offer} and {price} become the offer the buyer picked and its price. Only say what is true, and never a delivery time: the agency changes the order on Easy Orders, Phoenix only passes the buyer's choice to it."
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
                  {box(reply)}
                </section>
              ))}
          </div>
        ))}
      </div>
    </SatoslimPanel>
  );
}
