"use client";

import { Moon, Sun, SunMoon } from "lucide-react";

import { useTheme } from "@/components/layout/theme-provider";
import { THEME_PREFERENCES, THEME_PREFERENCE_LABELS, type ThemePreference } from "@/lib/theme/portal-theme";

const ICONS: Record<ThemePreference, typeof Sun> = { system: SunMoon, light: Sun, dark: Moon };

/**
 * Auto · Light · Dark, in the portal's account menu (owner, 18 Dec 2026: "follows phone + a switch").
 * Auto follows the phone's or computer's own dark mode and is where everyone starts. One row of
 * three equal square buttons, so it stays one tap on a phone and never adds a page of its own.
 */
export function PortalThemeSwitch() {
  const { preference, setPreference } = useTheme();
  return (
    <div className="px-3.5 py-2.5" role="group" aria-label="Theme">
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">Theme</p>
      <div className="grid grid-cols-3 border border-slate-200">
        {THEME_PREFERENCES.map((option, index) => {
          const Icon = ICONS[option];
          const active = preference === option;
          return (
            <button
              aria-checked={active}
              className={`flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-semibold transition ${
                index > 0 ? "border-l border-slate-200" : ""
              } ${active ? "bg-orange-600 text-white" : "bg-white text-slate-700 hover:bg-orange-50 hover:text-orange-700"}`}
              key={option}
              onClick={() => setPreference(option)}
              role="menuitemradio"
              title={option === "system" ? "Follows your phone's or computer's own setting" : undefined}
              type="button"
            >
              <Icon aria-hidden className="h-3.5 w-3.5" />
              {THEME_PREFERENCE_LABELS[option]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
