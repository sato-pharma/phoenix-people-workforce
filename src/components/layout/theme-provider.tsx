"use client";

import * as React from "react";

import {
  SYSTEM_DARK_QUERY,
  THEME_STORAGE_KEY,
  colorSchemeFor,
  isDarkApplied,
  parseThemePreference,
  type ThemePreference,
} from "@/lib/theme/portal-theme";

/**
 * The theme: Auto, Light or Dark, chosen in the employee portal's account menu, and applied ONLY
 * while a portal screen is showing (the rule is src/lib/theme/portal-theme.ts).
 *
 * Three stores outside React — the saved choice, the device's dark mode, and how many portal shells
 * are mounted — and ONE function, applyTheme(), that reads all three live and writes <html>. Every
 * change in any of them calls it. It reads the stores rather than a rendered value on purpose:
 * React runs a child's effect before its parent's, so the portal shell registers before this
 * provider mounts, and a value captured at render time would still say "no portal" and undo the
 * dark class the boot script put on <html> before first paint.
 *
 * No setState in an effect (the repo's lint rule is an error): the menu reads the stores through
 * useSyncExternalStore.
 */

type ThemeContextValue = {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  /** Whether the dark theme is on screen right now. */
  dark: boolean;
};

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

const listeners = new Set<() => void>();
function notify() {
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Browser storage can throw on access (a private window, blocked site data); the choice then falls
// back to Auto and is simply not remembered (2026-10-26 cache audit, P3).
function readPreference(): ThemePreference {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

function readSystemDark(): boolean {
  try {
    return window.matchMedia(SYSTEM_DARK_QUERY).matches;
  } catch {
    return false;
  }
}

let portalShells = 0;

function darkNow(): boolean {
  return isDarkApplied({ preference: readPreference(), systemDark: readSystemDark(), portalShowing: portalShells > 0 });
}

function applyTheme() {
  const dark = darkNow();
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = colorSchemeFor(dark);
  notify();
}

let systemWatch: MediaQueryList | null = null;
function watchSystem() {
  if (systemWatch) return;
  try {
    systemWatch = window.matchMedia(SYSTEM_DARK_QUERY);
    systemWatch.addEventListener("change", applyTheme);
  } catch {
    systemWatch = null;
  }
}

/** The portal shell calls this: dark may apply while at least one is mounted. */
export function usePortalThemeScope() {
  React.useEffect(() => {
    portalShells += 1;
    watchSystem();
    applyTheme();
    return () => {
      portalShells -= 1;
      applyTheme();
    };
  }, []);
}

function setPreference(preference: ThemePreference) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Not remembered — the choice still applies to this page.
  }
  applyTheme();
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  React.useEffect(() => {
    // Another tab changed the choice.
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY) applyTheme();
    };
    window.addEventListener("storage", onStorage);
    applyTheme();
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const preference = React.useSyncExternalStore(subscribe, readPreference, () => "system" as const);
  const dark = React.useSyncExternalStore(subscribe, darkNow, () => false);

  const value = React.useMemo(() => ({ preference, setPreference, dark }), [preference, dark]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

const fallbackTheme: ThemeContextValue = { preference: "system", setPreference: () => undefined, dark: false };

export function useTheme(): ThemeContextValue {
  return React.useContext(ThemeContext) ?? fallbackTheme;
}
