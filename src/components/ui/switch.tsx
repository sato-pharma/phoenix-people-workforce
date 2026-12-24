"use client";

import { cn } from "@/lib/utils";

type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  /**
   * What ON means. `accent` (the default) is the house orange: something is switched on, enabled,
   * approved, shown. `danger` is for the few switches whose ON is a stop — a salary put on hold.
   *
   * Until 23 Dec 2026 every switch turned RED when on, so "Template active", "Approved" and "Track
   * direct-order sales" all read as an alarm, and the one switch that IS a stop looked like the rest.
   */
  tone?: "accent" | "danger";
};

export function Switch({ checked, onChange, label, tone = "accent" }: Props) {
  return (
    <button
      aria-checked={checked}
      aria-label={label}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-md border-2 border-transparent transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        // OFF is a grey you can see. It was the page's own paper tint, so an OFF switch on a white
        // card was a white knob on an almost-white track.
        checked ? (tone === "danger" ? "bg-danger" : "bg-orange-600") : "bg-slate-300",
      )}
      onClick={() => onChange(!checked)}
      role="switch"
      type="button"
    >
      <span
        className={cn(
          "pointer-events-none inline-block h-4 w-4 rounded-md bg-white shadow-[0_1px_2px_rgba(15,23,42,0.25)] transition-transform duration-150",
          checked ? "translate-x-4" : "translate-x-0",
        )}
      />
    </button>
  );
}
