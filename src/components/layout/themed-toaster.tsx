"use client";

import { Toaster } from "sonner";

import { useTheme } from "@/components/layout/theme-provider";

/** The app's one Toaster, dark exactly when the portal's dark theme is on screen (src/lib/theme/portal-theme.ts). */
export function ThemedToaster() {
  const { dark } = useTheme();
  return <Toaster closeButton position="top-right" richColors theme={dark ? "dark" : "light"} />;
}
