"use client";

// Phoenix Support — the Bot wording tab: every text the bot can send, in English and in Arabic, each one
// the owner's to change. The bot never writes a sentence of its own to an employee; it only sends these.
//
// A text that fills in a blank — {ticket}, {firstName} — must keep that blank: the server refuses a version
// that lost one, and says which. Saving the original text back is the same as "Back to the original".

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action } from "@/components/recruitment/workstation/workstation-look";
import { phxFieldClassName, phxLabelClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import type { SupportWordingRowView, SupportWordingView } from "@/lib/support-bot/admin";
import { SUPPORT_ADMIN_API, type SupportBotLanguage } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportNotice, SupportPanel } from "./support-bot-parts";

const LANGUAGES: ReadonlyArray<{ id: SupportBotLanguage; label: string }> = [
  { id: "en", label: "English" },
  { id: "ar", label: "Arabic" },
];

function viewFrom(data: Record<string, unknown>): SupportWordingView | null {
  return Array.isArray(data.groups) && Array.isArray(data.rows) ? { groups: data.groups as SupportWordingView["groups"], rows: data.rows as SupportWordingRowView[] } : null;
}

export function SupportBotWording() {
  const [view, setView] = useState<SupportWordingView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = viewFrom(await getJson(`${SUPPORT_ADMIN_API}/wording`));
      if (next) setView(next);
      setLoadError(next ? null : "The bot's wording could not be read just now.");
    } catch (caught) {
      setLoadError(readFailureMessage(caught, "The bot's wording could not be read just now."));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load();
  }, [load]);

  if (!view) {
    return loadError ? (
      <SupportNotice tone="warn">{loadError}</SupportNotice>
    ) : (
      <p className="flex items-center gap-2 text-[12px] text-phx-ink-soft">
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
        Reading the bot&apos;s wording
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SupportNotice>
        These are the only words the bot sends. Change any of them; your version is used from the next message. A word in curly brackets, like {"{ticket}"}, is filled in by the bot and must stay in
        the text.
      </SupportNotice>
      {loadError ? <SupportNotice tone="warn">{loadError}</SupportNotice> : null}
      {view.groups.map((group) => {
        const rows = view.rows.filter((row) => row.group === group.id);
        if (rows.length === 0) return null;
        return (
          <SupportPanel key={group.id} title={group.title}>
            <ul className="flex flex-col">
              {rows.map((row) => (
                <li className="border-b border-phx-line py-3 first:pt-0 last:border-b-0 last:pb-0" key={row.key}>
                  <WordingRow onSaved={setView} row={row} />
                </li>
              ))}
            </ul>
          </SupportPanel>
        );
      })}
    </div>
  );
}

function WordingRow({ onSaved, row }: { onSaved: (view: SupportWordingView) => void; row: SupportWordingRowView }) {
  const [editing, setEditing] = useState<SupportBotLanguage | null>(null);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <p className="break-words text-[13px] font-bold leading-snug text-phx-ink">{row.when}</p>
        {row.tokens.length > 0 ? (
          <p className="break-words text-[11px] leading-snug text-phx-ink-soft">
            Filled in by the bot, keep {row.tokens.length === 1 ? "it" : "them"} in the text: {row.tokens.map((token) => `{${token}}`).join(", ")}
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {LANGUAGES.map((language) => (
          <WordingCell
            editing={editing === language.id}
            key={language.id}
            label={language.label}
            language={language.id}
            onEdit={(open) => setEditing(open ? language.id : null)}
            onSaved={onSaved}
            row={row}
          />
        ))}
      </div>
    </div>
  );
}

function WordingCell({
  editing,
  label,
  language,
  onEdit,
  onSaved,
  row,
}: {
  editing: boolean;
  label: string;
  language: SupportBotLanguage;
  onEdit: (open: boolean) => void;
  onSaved: (view: SupportWordingView) => void;
  row: SupportWordingRowView;
}) {
  const texts = row.texts[language];
  const current = texts.saved ?? texts.original;
  const [draft, setDraft] = useState(current);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const direction = language === "ar" ? "rtl" : "ltr";

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setProblem(null);
    try {
      const next = viewFrom(await postJson(`${SUPPORT_ADMIN_API}/wording`, { key: row.key, language, ...body }));
      if (next) onSaved(next);
      onEdit(false);
    } catch (caught) {
      setProblem(saveFailureMessage(caught, "The wording was not saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5 border border-phx-line bg-white p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-black uppercase tracking-[0.14em] text-phx-ink-faint">{label}</span>
        <span className={cn("text-[11px] font-bold", texts.saved ? "text-phx-accent-press" : "text-phx-ink-soft")}>{texts.saved ? "Your version" : "Original"}</span>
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
            Change
          </Action>
        ) : null}
      </div>
      {editing ? (
        <>
          <label className="flex flex-col">
            <span className={phxLabelClassName}>
              {label} text{row.button ? " — a button, keep it short" : ""}
            </span>
            {row.button ? (
              <input className={phxFieldClassName} dir={direction} disabled={busy} onChange={(event) => setDraft(event.target.value)} value={draft} />
            ) : (
              <textarea
                className={phxTextareaClassName}
                dir={direction}
                disabled={busy}
                onChange={(event) => setDraft(event.target.value)}
                rows={Math.min(14, Math.max(3, draft.split("\n").length + 1))}
                value={draft}
              />
            )}
          </label>
          {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Action disabled={busy || !draft.trim() || draft.trim() === current} onClick={() => void send({ bodyText: draft })} tone="primary">
              {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
              Save
            </Action>
            {texts.saved ? (
              <Action disabled={busy} onClick={() => void send({ reset: true })} tone="quiet">
                Back to the original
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
