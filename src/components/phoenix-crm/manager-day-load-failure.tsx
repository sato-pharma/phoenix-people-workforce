"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { CrmEmpty } from "@/components/phoenix-crm/ui";
import {
  isManagerDaySelfRetryDue,
  MANAGER_DAY_LOAD_FAILURE_TEXT,
  MANAGER_DAY_SELF_RETRY_DELAY_MS,
  managerDaySelfRetryKey,
  parseManagerDaySelfRetryStamp,
} from "@/lib/phoenix-crm/manager-day-self-retry";

/**
 * The manager-day page's "could not load this day" card, which tries the page once more by itself (owner, 18 Dec 2026:
 * "make the manager-day failure card reload itself once"). The rule — once per address, never a loop — is
 * `manager-day-self-retry.ts`'s.
 *
 * 🔴 THE WORDS NEVER CHANGE ON SCREEN, so the server's card and the browser's are the same bytes and no state is set in
 *    an effect: the one sentence is true before the try and after a try that failed too.
 * 🔴 THE TRY IS STAMPED INSIDE THE TIMER, just before the page is asked again — never when the timer is set, or a
 *    development double-mount would stamp it, cancel the timer and never try at all.
 */

// When the tab refuses sessionStorage (a private window, storage switched off) the stamp lives here instead: a failed
// try re-renders this card in the same tab, so the module is still loaded and still remembers it.
const stampsInThisTab = new Map<string, number>();

function readStamp(key: string): number | null {
  try {
    return parseManagerDaySelfRetryStamp(window.sessionStorage.getItem(key));
  } catch {
    return stampsInThisTab.get(key) ?? null;
  }
}

function writeStamp(key: string, at: number): void {
  stampsInThisTab.set(key, at);
  try {
    window.sessionStorage.setItem(key, String(at));
  } catch {
    // The copy in this tab above stands in.
  }
}

export function ManagerDayLoadFailure() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const key = managerDaySelfRetryKey(pathname ?? "");
    if (!isManagerDaySelfRetryDue(readStamp(key), Date.now())) return;
    const timer = window.setTimeout(() => {
      writeStamp(key, Date.now());
      router.refresh();
    }, MANAGER_DAY_SELF_RETRY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pathname, router]);

  return (
    <div aria-live="polite">
      <CrmEmpty message={MANAGER_DAY_LOAD_FAILURE_TEXT.message} title={MANAGER_DAY_LOAD_FAILURE_TEXT.title} />
    </div>
  );
}
