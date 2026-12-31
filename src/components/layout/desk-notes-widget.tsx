"use client";

import { NotebookPen } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect } from "react";

import {
  createDeskPin,
  DeskToolLoadFailed,
  deskToolButtonClassName,
  type DeskToolPanelProps,
  useDeskTool,
} from "@/components/layout/desk-tool";
import { preloadPanel, preloadWhenIdle } from "@/components/layout/lazy-topbar-panel";
import { cn } from "@/lib/utils";

/**
 * The admin topbar's NOTES PAD button (owner, 9 Dec 2026). It opens and pins exactly like the
 * calendar (desk-tool.tsx); the pad itself — the text, kept in this browser — is
 * desk-notes-panel.tsx, loaded on first use and never with the page.
 *
 * Hidden on a phone: the admin topbar's right side already fills a 375px screen, and a button that
 * pushed the menu off the edge would break the no-sideways-scroll rule for every admin page.
 */

const loadNotesPanel = () => import("@/components/layout/desk-notes-panel");

const notesPin = createDeskPin("notes");

function NotesLoadFailed({ isAdminMode }: DeskToolPanelProps) {
  return <DeskToolLoadFailed isAdminMode={isAdminMode} label="Notes" />;
}

const DeskNotesPanel = dynamic<DeskToolPanelProps>(
  () =>
    loadNotesPanel()
      .then((mod) => mod.DeskNotesPanel)
      .catch(() => NotesLoadFailed),
  { loading: () => null, ssr: false },
);

export function DeskNotesWidget({ isAdminMode }: { isAdminMode: boolean }) {
  const { close, open, openByHand, pinned, togglePin } = useDeskTool(notesPin);

  useEffect(() => preloadWhenIdle(loadNotesPanel), []);

  return (
    <>
      <button
        aria-expanded={open}
        aria-label="Notes"
        className={cn("hidden @min-[40rem]/strip:inline-flex", deskToolButtonClassName(isAdminMode, open))}
        data-desk-tool-trigger="notes"
        onClick={() => {
          if (open) close();
          else openByHand();
        }}
        onFocus={() => preloadPanel(loadNotesPanel)}
        onPointerEnter={() => preloadPanel(loadNotesPanel)}
        title={pinned ? "Notes (pinned open)" : "Notes"}
        type="button"
      >
        <NotebookPen className="h-[18px] w-[18px]" />
      </button>
      {open ? <DeskNotesPanel isAdminMode={isAdminMode} onClose={close} onTogglePin={togglePin} pinned={pinned} /> : null}
    </>
  );
}
