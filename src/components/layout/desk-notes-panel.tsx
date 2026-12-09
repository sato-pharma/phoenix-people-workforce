"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { DeskPanelFrame, deskPanelTone } from "@/components/layout/desk-panel-frame";
import type { DeskToolPanelProps } from "@/components/layout/desk-tool";
import { phxTextareaClassName } from "@/components/ui/form-tokens";
import { cn } from "@/lib/utils";

/**
 * The admin topbar's NOTES PAD (owner, 9 Dec 2026): a scratch pad for a phone number read out on a
 * call, a figure to come back to, a list for the afternoon.
 *
 * IT IS THIS BROWSER'S, AND NOBODY ELSE'S. The text is kept in localStorage under
 * `phoenix.notes.text` — never sent to the server, never shared, never backed up, gone if the
 * browser's data is cleared — and the pad says so under the text. It is NOT the HR Reminders
 * module's shared notes, which live in the database and are seen by others.
 *
 * It saves itself: a short pause after typing, and at once when the panel closes or the page is
 * left, so nothing typed is lost to a close. Another tab's edit is picked up when this tab has
 * nothing unsaved of its own.
 */

const NOTES_STORAGE_KEY = "phoenix.notes.text";
const NOTES_MAX_LENGTH = 20_000;
const SAVE_DELAY_MS = 400;

type SaveState = "saved" | "saving" | "refused";

function readNotes(): string {
  try {
    return window.localStorage.getItem(NOTES_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function DeskNotesPanel({ isAdminMode, onClose, onTogglePin, pinned }: DeskToolPanelProps) {
  const tone = deskPanelTone(isAdminMode);
  const [text, setText] = useState(readNotes);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [confirmingClear, setConfirmingClear] = useState(false);
  const timerRef = useRef<number | null>(null);
  /** The text still waiting to be written; null when everything on screen is saved. */
  const pendingRef = useRef<string | null>(null);

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const value = pendingRef.current;
    if (value === null) return;
    pendingRef.current = null;
    try {
      if (value) window.localStorage.setItem(NOTES_STORAGE_KEY, value);
      else window.localStorage.removeItem(NOTES_STORAGE_KEY);
      setSaveState("saved");
    } catch {
      setSaveState("refused");
    }
  }, []);

  const change = useCallback(
    (value: string) => {
      setText(value);
      pendingRef.current = value;
      setSaveState("saving");
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );

  // Closing the panel or leaving the page writes what is waiting, at once.
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  // Another tab's edit, taken only when nothing typed here is still waiting to be written.
  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== NOTES_STORAGE_KEY || pendingRef.current !== null) return;
      setText(event.newValue ?? "");
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const status =
    saveState === "refused"
      ? "This browser refused to keep the notes — copy anything you need before closing."
      : saveState === "saving"
        ? "Saving…"
        : "Saved in this browser only — not shared, not backed up.";

  return (
    <DeskPanelFrame
      isAdminMode={isAdminMode}
      label="Notes"
      onClose={onClose}
      onTogglePin={onTogglePin}
      pinned={pinned}
      slot={2}
      tool="notes"
    >
      <div className="space-y-1.5 p-2">
        <textarea
          aria-label="Notes"
          className={cn(phxTextareaClassName, tone.textarea, "h-56 resize-none leading-5")}
          maxLength={NOTES_MAX_LENGTH}
          onBlur={flush}
          onChange={(event) => change(event.target.value)}
          placeholder="Type anything to keep for later."
          spellCheck
          value={text}
        />
        <p className={cn("text-[11px] leading-snug", saveState === "refused" ? tone.accentText : tone.muted)} role="status">
          {status}
        </p>
        <div className={cn("flex items-center gap-2 border-t pt-1.5", tone.border)}>
          <p className={cn("min-w-0 flex-1 text-[11px] tabular-nums leading-none", tone.muted)}>
            {confirmingClear ? "Clear every note? It cannot be brought back." : `${text.length.toLocaleString("en-US")} / ${NOTES_MAX_LENGTH.toLocaleString("en-US")} characters`}
          </p>
          {confirmingClear ? (
            <>
              <button
                className={cn("shrink-0 px-1.5 py-1 text-[11px] font-bold leading-none", tone.segmentOn)}
                onClick={() => {
                  change("");
                  flush();
                  setConfirmingClear(false);
                }}
                type="button"
              >
                Clear all
              </button>
              <button
                className={cn("shrink-0 px-1.5 py-1 text-[11px] font-bold leading-none", tone.segmentOff)}
                onClick={() => setConfirmingClear(false)}
                type="button"
              >
                Keep
              </button>
            </>
          ) : (
            <button
              className={cn("shrink-0 text-[11px] font-bold leading-none underline-offset-2 hover:underline disabled:opacity-40", tone.accentText)}
              disabled={!text}
              onClick={() => setConfirmingClear(true)}
              type="button"
            >
              Clear
            </button>
          )}
        </div>
      </div>
    </DeskPanelFrame>
  );
}
