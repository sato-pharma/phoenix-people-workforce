"use client";

import { Moon, Sun } from "lucide-react";

import { useTheme } from "@/components/layout/theme-provider";
import { toggledThemePreference } from "@/lib/theme/portal-theme";

/**
 * The Light / Dark switch in the portal's top bar (owner, 18 Dec 2026: "Default to Light" and "add a
 * switch to change between light and dark"). One press flips the portal: a moon while it is light, a
 * sun while it is dark, so the icon always shows where the press takes you. It sits in the top bar's
 * icon group beside zoom and the inbox, at the same 36px square, so it is one tap on a phone and needs
 * no menu. The choice is remembered on the device; Light is where everyone starts.
 */
export function PortalThemeSwitch() {
  const { preference, setPreference } = useTheme();
  const dark = preference === "dark";
  const label = dark ? "Switch to the light theme" : "Switch to the dark theme";
  const Icon = dark ? Sun : Moon;
  return (
    <button
      aria-label={label}
      aria-pressed={dark}
      className="relative inline-flex h-9 w-9 items-center justify-center text-phx-ink-soft transition hover:bg-phx-paper hover:text-phx-ink"
      onClick={() => setPreference(toggledThemePreference(preference))}
      title={label}
      type="button"
    >
      <Icon aria-hidden className="h-[18px] w-[18px]" />
    </button>
  );
}
