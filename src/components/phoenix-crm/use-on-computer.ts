"use client";

import { useSyncExternalStore } from "react";

import { isComputer } from "@/lib/phoenix-crm/visit-device-rules";

/**
 * Whether this device has a touch screen, sent with every visit (visit-device-rules.ts): it is what tells a phone in "Desktop
 * site" from the computer it calls itself. Null when the browser cannot say, which is never read as "no".
 */
export function hasTouchScreen(): boolean | null {
  try {
    return navigator.maxTouchPoints > 0 || window.matchMedia("(any-pointer: coarse)").matches;
  } catch {
    return null;
  }
}

const never = () => () => undefined;
const onThisDevice = () => isComputer({ touchScreen: hasTouchScreen(), userAgent: navigator.userAgent });

/** True on a computer, where no visit is logged. False until the page is alive, so a phone never sees the note flash. */
export function useOnComputer(): boolean {
  return useSyncExternalStore(never, onThisDevice, () => false);
}
