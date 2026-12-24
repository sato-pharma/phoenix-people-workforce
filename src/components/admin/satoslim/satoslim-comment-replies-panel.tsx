"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Eye, Loader2, RotateCcw } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { CheckTile, FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { readComment, worthReadingAgain } from "@/lib/satoslim-orders/comments/reader";
import type { CommentTrial } from "@/lib/satoslim-orders/comments/readings";
import {
  COMMENT_PLATFORM_LABELS,
  COMMENT_REPLY_MAX_BYTES,
  commentReplyBytes,
  commentReplyText,
  commentReplyViolations,
  commentStanding,
  commentTeamWords,
  SATOSLIM_DEFAULT_COMMENT_REPLY,
  SATOSLIM_PHARMACY_REPLY,
  type CommentPreview,
  type CommentPreviewRow,
  type CommentSettings,
} from "@/lib/satoslim-orders/comments/rules";

import { askConfirm } from "@/components/ui/ask";

type Patch = { enabled?: boolean; facebookOn?: boolean; instagramOn?: boolean; replyBody?: string };

/** What becomes of the comment in the box: by the rules at once, and by the two readings once they were asked. */
function tryWords(text: string, toRead: boolean, trial: CommentTrial | null): string {
  if (trial?.twice) {
    return trial.action === "reply" ? "Gets the private reply: read twice more, and both readings found a price question." : "Goes to the team's list: it was read again, and not both readings found a price question.";
  }
  if (trial?.action === "team") return "It could not be read twice just now, so it would go to the team's list.";
  if (toRead) return "Phoenix's rules do not understand it, so it is read twice more. Press Read it twice to see what comes of it.";
  const verdict = readComment(text);
  if (verdict.action === "reply") return verdict.about === "pharmacies" ? "Gets the pharmacy reply: it asks only about pharmacies." : "Gets the private reply.";
  if (verdict.action === "none") return "Left alone: Phoenix finds no question in it.";
  return `Goes to the team's list, never answered automatically: ${commentTeamWords(verdict.why)}.`;
}

const PREVIEW_WORDS: Record<CommentPreviewRow["outcome"], string> = {
  done: "Already on the list below",
  early: "Under two minutes old, so it waits",
  later: "Not answered now.",
  none: "Left alone",
  reply: "Would get the private message",
  skipped: "Not answered.",
  team: "For the team, never answered",
};

function previewWords(row: CommentPreviewRow): string {
  if (row.outcome === "team") return `${PREVIEW_WORDS.team}: ${commentTeamWords(row.reason)}`;
  if (row.outcome === "reply" && row.reason) return `${PREVIEW_WORDS.reply}. ${row.reason}`;
  return row.outcome === "skipped" || row.outcome === "later" ? `${PREVIEW_WORDS[row.outcome]} ${row.reason ?? ""}`.trim() : PREVIEW_WORDS[row.outcome];
}

/** The switch, the two channels, the wording, a look at the real comments, and a box to try one on. */
export function SatoslimCommentRepliesPanel({
  connected,
  initialSettings,
  readAt,
  readsTwice,
}: {
  connected: boolean;
  initialSettings: CommentSettings;
  /** When the server read the settings, so the words are the same here and there. */
  readAt: string;
  /** This server can read a comment twice more. */
  readsTwice: boolean;
}) {
  const router = useRouter();
  const [settings, setSettings] = React.useState(initialSettings);
  const [draft, setDraft] = React.useState(initialSettings.replyBody);
  // Phoenix can switch itself off between two looks at this page: a refresh brings what is saved now, never the old switch.
  const [seen, setSeen] = React.useState(initialSettings);
  if (seen !== initialSettings) {
    setSeen(initialSettings);
    setSettings(initialSettings);
    if (draft.trim() === settings.replyBody.trim()) setDraft(initialSettings.replyBody);
  }
  const standing = commentStanding(settings, connected, new Date(readAt));
  const [sample, setSample] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [preview, setPreview] = React.useState<CommentPreview | null>(null);
  const [looking, setLooking] = React.useState(false);

  // The answer belongs to the words it was asked about: one more letter and it is no longer shown.
  const [tried, setTried] = React.useState<{ text: string; trial: CommentTrial } | null>(null);
  const [trying, setTrying] = React.useState(false);
  const toRead = readsTwice && worthReadingAgain(sample);
  const trial = tried?.text === sample ? tried.trial : null;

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
      setError(saveFailureMessage(caught, String(caught)));
    } finally {
      setBusy(false);
    }
  }

  async function look() {
    setLooking(true);
    setError(null);
    setNotice(null);
    setPreview(null);
    try {
      const response = await fetch("/api/admin/satoslim/comments", { body: JSON.stringify({ check: true }), headers: { "Content-Type": "application/json" }, method: "POST" });
      const json = (await response.json().catch(() => ({}))) as { preview?: CommentPreview; message?: string };
      if (!response.ok || !json.preview) throw new Error(json.message ?? `The server answered ${response.status}.`);
      setPreview(json.preview);
    } catch (caught) {
      setError(readFailureMessage(caught, String(caught)));
    } finally {
      setLooking(false);
    }
  }

  async function readTwice() {
    const text = sample;
    setTrying(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/satoslim/comments", { body: JSON.stringify({ try: text }), headers: { "Content-Type": "application/json" }, method: "POST" });
      const json = (await response.json().catch(() => ({}))) as { trial?: CommentTrial; message?: string };
      if (!response.ok || !json.trial) throw new Error(json.message ?? `The server answered ${response.status}.`);
      setTried({ text, trial: json.trial });
    } catch (caught) {
      setError(readFailureMessage(caught, String(caught)));
    } finally {
      setTrying(false);
    }
  }

  async function toggle(next: boolean) {
    if (busy) return;
    if (next && !connected) {
      setNotice(null);
      setError("The replies cannot go on yet: Meta has not given Phoenix leave to read and answer comments.");
      return;
    }
    if (next && dirty) {
      setNotice(null);
      setError("Save the message or put it back first, so the wording on this page is the one people get.");
      return;
    }
    if (next && !(await askConfirm("Turn the comment replies ON? From now on, everyone who asks the price under a Satoslim post or ad gets one private message with the wording on this page.", { title: "Comment replies", confirmLabel: "Turn on" }))) return;
    void save({ enabled: next }, next ? "The replies are ON, for comments written from now on." : "The replies are OFF. Nothing is read and nobody is messaged.");
  }

  return (
    <SatoslimPanel
      title="The switch and the reply"
      description="Every five minutes Phoenix reads the new comments under Satoslim's posts and running ads. Whoever asks the price, the details or how to order gets one private message: on Instagram one per person in seven days, on Facebook one per comment, because Facebook hides who writes. A comment its own rules do not understand is read twice more, separately, and answered only when both readings find a price question. Whoever asks only about pharmacies gets the pharmacy reply below instead of the prices."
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
            <span className="block font-bold text-slate-900">{!settings.enabled ? "OFF: nobody is messaged" : standing.working ? "ON: price questions are answered" : "ON, but nobody is answered now"}</span>
            <span className="block break-words text-slate-600">{standing.words}</span>
            {settings.enabled && settings.lastRunAt ? (
              <span className="block break-words text-slate-600">
                Last run {cairoDateTime12h(settings.lastRunAt)}.
                {settings.postsRead !== null && settings.commentsRead !== null ? ` Last full read: ${settings.postsRead} posts and ads, ${settings.commentsRead} comments in the last day.` : ""}
              </span>
            ) : null}
          </span>
          {busy ? <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin" /> : null}
        </CheckTile>
        {readsTwice ? null : <p className="break-words text-sm text-amber-800">The two extra readings are not available on this server, so every comment the rules do not understand goes to the team.</p>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <CheckTile checked={settings.facebookOn} onChange={(next) => void (busy ? undefined : save({ facebookOn: next }, next ? "Facebook comments are included, from now on." : "Facebook comments are left out."))}>
            <span className="min-w-0 text-sm font-bold text-slate-900">Facebook comments</span>
          </CheckTile>
          <CheckTile checked={settings.instagramOn} onChange={(next) => void (busy ? undefined : save({ instagramOn: next }, next ? "Instagram comments are included, from now on." : "Instagram comments are left out."))}>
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
            <p className="mt-4 border-t border-slate-200 pt-4 text-sm font-bold text-slate-900">What the person reads who asks only about pharmacies</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800" dir="rtl" lang="ar">
              {commentReplyText(SATOSLIM_PHARMACY_REPLY, "facebook")}
            </p>
          </div>
        </div>

        <div className="border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Look before you turn it on</p>
              <p className="break-words text-sm text-slate-600">Reads the comments of the last 24 hours on Meta and shows what Phoenix would do with each. Nothing is sent and nothing is saved.</p>
            </div>
            <button className={phxButtonGhostClassName} disabled={looking || !connected} onClick={() => void look()} type="button">
              {looking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
              {looking ? "Reading Meta" : "Show me"}
            </button>
          </div>
          {!connected ? <p className="border-t border-slate-200 px-4 py-3 text-sm text-slate-600">Available once the comments access is on the server.</p> : null}
          {preview?.problem ? <p className="break-words border-t border-slate-200 px-4 py-3 text-sm text-rose-700">{preview.problem}</p> : null}
          {preview?.ok ? (
            <>
              <p className="border-t border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
                {preview.postsRead} of {preview.postsAsked} posts and ads read. {preview.total} comments in 24 hours, {preview.wouldReply} would get the private message.
                {preview.total > preview.rows.length ? ` The newest ${preview.rows.length} are shown.` : ""}
                {preview.unread > 0 ? ` ${preview.unread} could not be read twice just now, so ${preview.unread === 1 ? "it is" : "they are"} shown as the team's.` : ""}
              </p>
              <ul className="divide-y divide-slate-200 border-t border-slate-200">
                {preview.rows.map((row) => (
                  <li className="grid grid-cols-1 gap-1 px-4 py-3 text-sm md:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)] md:gap-4" key={row.key}>
                    <div className="text-slate-600">
                      <p className="font-semibold text-slate-900">{COMMENT_PLATFORM_LABELS[row.platform]}</p>
                      <p>{cairoDateTime12h(row.at)}</p>
                    </div>
                    <p className="break-words text-slate-900" dir="auto">
                      {row.text || "No words, only a picture or a sticker"}
                    </p>
                    <p className={`break-words ${row.outcome === "reply" ? "font-semibold text-emerald-800" : row.outcome === "team" ? "font-semibold text-amber-800" : "text-slate-600"}`}>{previewWords(row)}</p>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        <div>
          <FormField hint={sample.trim() ? tryWords(sample, toRead, trial) : "Nothing is sent. It shows what Phoenix would do with that comment."} htmlFor="satoslim-comment-try" label="Try a comment">
            <input className={phxFieldClassName} dir="auto" id="satoslim-comment-try" onChange={(event) => setSample(event.target.value)} value={sample} />
          </FormField>
          {toRead && !trial?.twice ? (
            <button className={`mt-2 ${phxButtonGhostClassName}`} disabled={trying} onClick={() => void readTwice()} type="button">
              {trying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
              {trying ? "Reading" : "Read it twice"}
            </button>
          ) : null}
        </div>
      </div>
    </SatoslimPanel>
  );
}
