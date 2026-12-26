"use client";

import { IdCard } from "lucide-react";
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
 * The admin topbar's EMPLOYEE QUICK CARD button (owner, 9 Dec 2026). It opens and pins exactly
 * like the calendar (desk-tool.tsx); the search and the cards are employee-quick-card-panel.tsx,
 * loaded on first use and never with the page. Hidden on a phone, for the notes pad's reason.
 */

const loadQuickCardPanel = () => import("@/components/layout/employee-quick-card-panel");

const quickCardPin = createDeskPin("employee-card");

function QuickCardLoadFailed({ isAdminMode }: DeskToolPanelProps) {
  return <DeskToolLoadFailed isAdminMode={isAdminMode} label="Employee card" />;
}

const EmployeeQuickCardPanel = dynamic<DeskToolPanelProps>(
  () =>
    loadQuickCardPanel()
      .then((mod) => mod.EmployeeQuickCardPanel)
      .catch(() => QuickCardLoadFailed),
  { loading: () => null, ssr: false },
);

export function EmployeeQuickCardWidget({ isAdminMode }: { isAdminMode: boolean }) {
  const { close, open, openByHand, pinned, togglePin } = useDeskTool(quickCardPin);

  useEffect(() => preloadWhenIdle(loadQuickCardPanel), []);

  return (
    <>
      <button
        aria-expanded={open}
        aria-label="Employee card"
        className={cn("hidden @min-[40rem]/strip:inline-flex", deskToolButtonClassName(isAdminMode, open))}
        data-desk-tool-trigger="employee-card"
        onClick={() => {
          if (open) close();
          else openByHand();
        }}
        onFocus={() => preloadPanel(loadQuickCardPanel)}
        onPointerEnter={() => preloadPanel(loadQuickCardPanel)}
        title={pinned ? "Employee card (pinned open)" : "Employee card"}
        type="button"
      >
        <IdCard className="h-[18px] w-[18px]" />
      </button>
      {open ? <EmployeeQuickCardPanel isAdminMode={isAdminMode} onClose={close} onTogglePin={togglePin} pinned={pinned} /> : null}
    </>
  );
}
