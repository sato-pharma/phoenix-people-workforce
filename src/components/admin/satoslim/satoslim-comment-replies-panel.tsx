"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { CheckTile, FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import {
  COMMENT_REPLY_MAX_BYTES,
  commentConnectionWords,
  commentReplyBytes,
  commentReplyText,
  commentReplyViolations,
  readComment,
  SATOSLIM_DEFAULT_COMMENT_REPLY,
  type CommentSettings,
} from "@/lib/satoslim-orders/comments/rules";

import { errorText } from "./satoslim-whatsapp-api";

type Patch = { enabled?: boolean; facebookOn?: boolean; instagramOn?: boolean; replyBody?: string };

function tryWords(text: string): string {
  const verdict = readComment(text);
  if (verdict.action === "reply") return "Gets the private reply.";
  if (verdict.action === "none") return "Left alone: it does not ask for the price or how to order.";
  return verdict.why === "health" ? "Goes to the team's list, never answered automatically: it is about health." : "Goes to the team's list, never answered automatically: a complaint or an order already placed.";
}

/** The switch, the two channels, the wording, and a box to try a comment on. */
export function SatoslimCommentRepliesPanel({ connected, initialSettings }: { connected: boolean; initialSettings: CommentSettings }) {
  const router = useRouter();
  const [settings, setSettings] = React.useState(initialSettings);
  const [draft, setDraft] = React.useState(initialSettings.replyBody);
  const [sample, setSample] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const problems = commentReplyViolations(draft);
  const dirty = draft.trim() !== settings.replyBody.trim();

  async function save(patch: Patch, success: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/satoslim/comments", { body: JSON.stringify(patch), headers: { "Content-Type": "application/json" }, method: "POST" });
      const json = (await response.json().catch(() => ({}))) as { settings?: CommentSettings; message?: string };
      if (!response.ok || !json.settings) throw new Error(json.message ?? `The server answered ${response.status}.`);
      setSettings(json.settings);
      if (patch.replyBody !== undefined) setDraft(json.settings.replyBody);
      setNotice(success);
      router.refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  function toggle(next: boolean) {
    if (next && !window.confirm("Turn the comment replies ON? From now on, everyone who asks the price under a Satoslim post or ad gets one private message with the wording on this page.")) return;
    void save({ enabled: next }, next ? "The replies are ON, for comments written from now on." : "The replies are OFF. Nothing is read and nobody is messaged.");
  }

  return (
    <SatoslimPanel
      title="The switch and the reply"
      description="Every five minutes Phoenix reads the new comments under Satoslim's posts and running ads. Whoever asks the price, the details or how to order gets one private message, at most once in seven days."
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

        <CheckTile checked={settings.enabled} onChange={toggle}>
          <span className="min-w-0 text-sm">
            <span className="block font-bold text-slate-900">{settings.enabled ? "ON: price questions are answered" : "OFF: nobody is messaged"}</span>
            <span className="block break-words text-slate-600">{commentConnectionWords(settings, connected)}</span>
          </span>
          {busy ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <CheckTile checked={settings.facebookOn} onChange={(next) => void save({ facebookOn: next }, next ? "Facebook comments are included." : "Facebook comments are left out.")}>
            <span className="min-w-0 text-sm font-bold text-slate-900">Facebook comments</span>
          </CheckTile>
          <CheckTile checked={settings.instagramOn} onChange={(next) => void save({ instagramOn: next }, next ? "Instagram comments are included." : "Instagram comments are left out.")}>
            <span className="min-w-0 text-sm font-bold text-slate-900">Instagram comments</span>
          </CheckTile>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="min-w-0">
            <FormField
              hint={`{offers} becomes the offers and prices, {link} the link to order. ${commentReplyBytes(draft)} / ${COMMENT_REPLY_MAX_BYTES}, where an Arabic letter counts as two.`}
              htmlFor="satoslim-comment-reply"
              label="The private message"
            >
              <textarea className={phxTextareaClassName} dir="rtl" id="satoslim-comment-reply" onChange={(event) => setDraft(event.target.value)} rows={9} value={draft} />
            </FormField>
            {problems.map((problem) => (
              <p className="mt-1 break-words text-sm text-rose-700" key={problem}>
                {problem}
              </p>
            ))}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button className={phxButtonPrimaryClassName} disabled={busy || !dirty || problems.length > 0} onClick={() => void save({ replyBody: draft }, "Saved. The next person reads it this way.")} type="button">
                Save the message
              </button>
              {settings.customised ? (
                <button className={phxButtonGhostClassName} disabled={busy} onClick={() => void save({ replyBody: SATOSLIM_DEFAULT_COMMENT_REPLY }, "Back to the default wording.")} type="button">
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset to default
                </button>
              ) : null}
              {dirty ? <span className="text-xs text-amber-700">Not saved yet</span> : null}
            </div>
          </div>
          <div className="min-w-0 border border-slate-200 p-4">
            <p className="text-sm font-bold text-slate-900">What the person reads</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800" dir="rtl">
              {commentReplyText(draft, "facebook")}
            </p>
          </div>
        </div>

        <FormField hint={sample.trim() ? tryWords(sample) : "Nothing is sent. It shows what Phoenix would do with that comment."} htmlFor="satoslim-comment-try" label="Try a comment">
          <input className={phxFieldClassName} dir="auto" id="satoslim-comment-try" onChange={(event) => setSample(event.target.value)} value={sample} />
        </FormField>
      </div>
    </SatoslimPanel>
  );
}
