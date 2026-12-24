"use client";

// Phoenix Support — the Guides tab: the pages the bot sends when somebody asks how to do an everyday thing
// in Phoenix. Each page was written from the screen's own code, in English and in Arabic.
//
// A PAGE REACHES NOBODY UNTIL IT IS APPROVED HERE (plan: "approved by the owner in batches"). Three lists:
// waiting to be read, changed since it was approved (the screen it describes changed, so the bot stopped
// sending it), and approved. Pages are ticked and approved together, or one at a time; a page's words can
// be changed first, and saving a change approves it. Withdrawing an approval stops the bot sending the page.
//
// A page may carry {link}: the bot fills it with the page's address in Phoenix, so it has to stay.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action } from "@/components/recruitment/workstation/workstation-look";
import { phxCheckInputClassName, phxLabelClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import type { SupportGuideView, SupportGuidesView } from "@/lib/support-bot/owner-admin";
import { SUPPORT_ADMIN_API, type SupportBotLanguage } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportEmpty, SupportNotice, SupportPanel } from "./support-bot-parts";

type State = SupportGuideView["state"];

const LISTS: ReadonlyArray<{ empty: string; id: State; label: string; says: string }> = [
  { empty: "Every page has been read. Nothing is waiting for you.", id: "waiting", label: "Waiting for you", says: "The bot does not send these yet. Read each one, then approve it." },
  {
    empty: "No approved page has changed.",
    id: "changed",
    label: "Changed since approved",
    says: "The screen these pages describe was changed, so the pages were rewritten and the bot stopped sending them. Read the new words, then approve them.",
  },
  { empty: "No page is approved yet, so the bot sends none.", id: "approved", label: "Approved", says: "The bot sends these when somebody asks." },
];

const LANGUAGES: ReadonlyArray<{ id: SupportBotLanguage; label: string }> = [
  { id: "en", label: "English" },
  { id: "ar", label: "Arabic" },
];

function viewFrom(data: Record<string, unknown>): SupportGuidesView | null {
  return data.counts && typeof data.counts === "object" && Array.isArray(data.guides) ? { counts: data.counts as SupportGuidesView["counts"], guides: data.guides as SupportGuideView[] } : null;
}

export function SupportBotGuides({ onWaitingChange }: { onWaitingChange?: (waiting: number) => void }) {
  const [view, setView] = useState<SupportGuidesView | null>(null);
  const [state, setState] = useState<State>("waiting");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = viewFrom(await getJson(`${SUPPORT_ADMIN_API}/guides`));
      if (next) setView(next);
      setProblem(next ? null : "The guide pages could not be read just now.");
    } catch (caught) {
      setProblem(readFailureMessage(caught, "The guide pages could not be read just now."));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load();
  }, [load]);

  // The tab's own count: the pages the bot is not sending because nobody has read them yet.
  const unread = view ? view.counts.waiting + view.counts.changed : null;
  useEffect(() => {
    if (unread !== null) onWaitingChange?.(unread);
  }, [onWaitingChange, unread]);

  if (!view) {
    return problem ? (
      <SupportNotice tone="warn">{problem}</SupportNotice>
    ) : (
      <p className="flex items-center gap-2 text-[12px] text-phx-ink-soft">
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
        Reading the guide pages
      </p>
    );
  }

  const list = LISTS.find((item) => item.id === state) ?? LISTS[0]!;
  const shown = view.guides.filter((guide) => guide.state === state);
  const tickedHere = shown.filter((guide) => ticked.has(guide.key));
  const canApprove = state !== "approved";

  function show(next: State) {
    setState(next);
    setTicked(new Set());
    setProblem(null);
  }

  function tick(key: string, on: boolean) {
    setTicked((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  async function approve(keys: string[]) {
    if (busy || keys.length === 0) return;
    setBusy(true);
    setProblem(null);
    try {
      const next = viewFrom(await postJson(`${SUPPORT_ADMIN_API}/guides`, { action: "approve", keys }));
      if (next) setView(next);
      setTicked(new Set());
    } catch (caught) {
      setProblem(saveFailureMessage(caught, "The pages were not approved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <SupportNotice>
        These pages are how the bot answers &ldquo;how do I&rdquo; questions. Each was written from the screen it describes. The bot sends a page only after you approve it here, and stops sending it
        if that screen changes later, until you have read the new words.
      </SupportNotice>
      <div className="flex flex-wrap items-center gap-1.5">
        {LISTS.map((item) => (
          <Action key={item.id} onClick={() => show(item.id)} tone={state === item.id ? "quiet" : "ghost"}>
            {item.label}
            <span className="tabular-nums">{view.counts[item.id]}</span>
          </Action>
        ))}
      </div>
      {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
      <SupportPanel
        aside={
          canApprove && shown.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Action disabled={busy} onClick={() => setTicked(tickedHere.length === shown.length ? new Set() : new Set(shown.map((guide) => guide.key)))} tone="ghost">
                {tickedHere.length === shown.length ? "Untick all" : "Tick all"}
              </Action>
              <Action disabled={busy || tickedHere.length === 0} onClick={() => void approve(tickedHere.map((guide) => guide.key))} tone="primary">
                {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
                Approve the ticked pages ({tickedHere.length})
              </Action>
            </div>
          ) : null
        }
        title={list.label}
      >
        <p className="mb-3 break-words text-[12px] leading-snug text-phx-ink-soft">{list.says}</p>
        {shown.length === 0 ? (
          <SupportEmpty body={list.empty} compact title="No pages here" />
        ) : (
          <ul className="flex flex-col">
            {shown.map((guide) => (
              <li className="border-b border-phx-line py-3 first:pt-0 last:border-b-0 last:pb-0" key={guide.key}>
                <GuideRow busy={busy} guide={guide} onApprove={() => void approve([guide.key])} onChanged={setView} onTick={canApprove ? (on) => tick(guide.key, on) : null} ticked={ticked.has(guide.key)} />
              </li>
            ))}
          </ul>
        )}
      </SupportPanel>
    </div>
  );
}

function GuideRow({
  busy,
  guide,
  onApprove,
  onChanged,
  onTick,
  ticked,
}: {
  busy: boolean;
  guide: SupportGuideView;
  onApprove: () => void;
  onChanged: (view: SupportGuidesView) => void;
  onTick: ((on: boolean) => void) | null;
  ticked: boolean;
}) {
  const [open, setOpen] = useState(guide.state !== "approved");
  const [editing, setEditing] = useState<SupportBotLanguage | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function withdraw() {
    if (working) return;
    setWorking(true);
    setProblem(null);
    try {
      const next = viewFrom(await postJson(`${SUPPORT_ADMIN_API}/guides`, { action: "withdraw", key: guide.key }));
      if (next) onChanged(next);
    } catch (caught) {
      setProblem(saveFailureMessage(caught, "The approval was not withdrawn."));
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        {onTick ? (
          <label className="flex items-center gap-2 pt-0.5">
            <input checked={ticked} className={phxCheckInputClassName} disabled={busy} onChange={(event) => onTick(event.target.checked)} type="checkbox" />
            <span className="sr-only">Tick {guide.title.en} to approve it with the others</span>
          </label>
        ) : null}
        {/* The 12rem floor sends the buttons to their own row on a phone, so the title is never squeezed into a sliver beside them. */}
        <div className="flex min-w-[12rem] flex-1 flex-col gap-0.5">
          <p className="break-words text-[13px] font-black leading-snug text-phx-ink">{guide.title.en}</p>
          <p className="break-words text-[12px] leading-snug text-phx-ink-soft">
            For: {guide.audience}
            {guide.path ? ` · Opens ${guide.path}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Action onClick={() => setOpen((current) => !current)} tone="ghost">
            {open ? "Hide the page" : "Read the page"}
          </Action>
          {guide.state === "approved" ? (
            <Action disabled={working} onClick={() => void withdraw()} tone="ghost">
              {working ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
              Stop sending it
            </Action>
          ) : (
            <Action disabled={busy} onClick={onApprove} tone="quiet">
              Approve this page
            </Action>
          )}
        </div>
      </div>
      {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
      {open ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {LANGUAGES.map((language) => (
            <GuideCell editing={editing === language.id} guide={guide} key={language.id} label={language.label} language={language.id} onChanged={onChanged} onEdit={(on) => setEditing(on ? language.id : null)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function GuideCell({
  editing,
  guide,
  label,
  language,
  onChanged,
  onEdit,
}: {
  editing: boolean;
  guide: SupportGuideView;
  label: string;
  language: SupportBotLanguage;
  onChanged: (view: SupportGuidesView) => void;
  onEdit: (open: boolean) => void;
}) {
  const texts = guide.texts[language];
  const current = texts.saved ?? texts.original;
  const [draft, setDraft] = useState(current);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const direction = language === "ar" ? "rtl" : "ltr";

  async function save(bodyText: string) {
    setBusy(true);
    setProblem(null);
    try {
      const next = viewFrom(await postJson(`${SUPPORT_ADMIN_API}/guides`, { action: "save", bodyText, key: guide.key, language }));
      if (next) onChanged(next);
      onEdit(false);
    } catch (caught) {
      setProblem(saveFailureMessage(caught, "The page was not saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5 border border-phx-line bg-white p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-black uppercase tracking-[0.14em] text-phx-ink-faint">{label}</span>
        <span className={cn("text-[11px] font-bold", texts.saved ? "text-phx-accent-press" : "text-phx-ink-soft")}>{texts.saved ? "Your version" : "As written from the screen"}</span>
        {!editing ? (
          <Action
            className="ml-auto"
            onClick={() => {
              setDraft(current);
              setProblem(null);
              onEdit(true);
            }}
            tone="ghost"
          >
            Change the words
          </Action>
        ) : null}
      </div>
      <p className="break-words text-[13px] font-bold leading-snug text-phx-ink" dir={direction}>
        {guide.title[language]}
      </p>
      {editing ? (
        <>
          <label className="flex flex-col">
            <span className={phxLabelClassName}>{label} page — saving your version approves the page</span>
            <textarea className={phxTextareaClassName} dir={direction} disabled={busy} onChange={(event) => setDraft(event.target.value)} rows={Math.min(22, Math.max(6, draft.split("\n").length + 1))} value={draft} />
          </label>
          {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Action disabled={busy || !draft.trim() || draft.trim() === current.trim()} onClick={() => void save(draft)} tone="primary">
              {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
              Save and approve
            </Action>
            {texts.saved ? (
              <Action disabled={busy} onClick={() => void save(texts.original)} tone="quiet">
                Back to the page as written
              </Action>
            ) : null}
            <Action disabled={busy} onClick={() => onEdit(false)} tone="ghost">
              Cancel
            </Action>
          </div>
        </>
      ) : (
        <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-phx-ink-2" dir={direction}>
          {current}
        </p>
      )}
    </div>
  );
}
