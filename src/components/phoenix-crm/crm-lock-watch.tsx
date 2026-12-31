"use client";

/**
 * Puts the lock over an open Phoenix CRM page when its 3 hours are over (owner, 26 Dec 2026).
 *
 * 🔴 WHAT WAS TYPED STAYS: the page is under the lock, not replaced by it. And it never comes down in the middle of a word,
 * a recording or a photo: it asks when the person comes BACK to the page, or when a save was refused for it.
 *
 * 🔴 AND IT NEVER STANDS BETWEEN A REP AND A VISIT WHERE THERE IS NO SIGNAL: opening needs the server, the phone keeps the
 * visit by itself, and the server still refuses one from a sign-in that was not opened that day.
 *
 * It is on every page of the module, asked or not (`openUntil` null): a page that was open when the lock was switched on
 * has to be able to show it. On a page the tablet opened from its saved copy the time is the copy's own, so an old copy asks
 * at once.
 */

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { CRM_LOCKED_EVENT, CRM_LOCK_PAGES_MS } from "@/lib/phoenix-crm/lock-rules";

// Its own chunk, fetched ahead below: an open page pays nothing for the lock, and it is there when the signal is not.
const loadLock = () => import("@/components/phoenix-crm/crm-lock").then((module) => module.CrmLock);
const CrmLock = dynamic(loadLock, { ssr: false });
const CrmLockInPlace = dynamic(loadLock);

/**
 * How far this phone's clock runs ahead of the server's, learnt each time it opens. The 3 hours are the server's: on a phone
 * set three hours fast they were over the moment they began, and the lock came back for ever.
 */
const CLOCK_KEY = "phx-crm-clock-ahead";
let clockAhead: number | null = null;
function serverNow(): number {
  if (clockAhead === null) {
    try {
      clockAhead = Number(window.localStorage.getItem(CLOCK_KEY)) || 0;
    } catch {
      clockAhead = 0;
    }
  }
  return Date.now() - clockAhead;
}
function learnClock(openedAt: number): void {
  clockAhead = Date.now() - openedAt;
  try {
    window.localStorage.setItem(CLOCK_KEY, String(clockAhead));
  } catch {
    // Kept for this page alone.
  }
}

/**
 * In place of a page: once it is open, the same address is asked for again and the page comes back in its place. It is asked
 * for again whenever they return to it too, because Phoenix opened from its icon keeps this screen for hours with nothing to
 * reload it: a rep he took off the lock met it still there, and pressed it seven times (27 Dec 2026).
 */
export function CrmLockedPage() {
  const router = useRouter();
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) router.refresh();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [router]);
  return (
    <CrmLockInPlace
      onNotAsked={() => router.refresh()}
      onOpened={(openedAt) => {
        learnClock(openedAt);
        router.refresh();
      }}
    />
  );
}

export function CrmLockWatch({ openUntil }: { openUntil: number | null }) {
  const [until, setUntil] = useState(openUntil);
  const [locked, setLocked] = useState(false);
  // The page was asked for again: the later of its time and the one this page has. Null is a person who is not asked.
  const [given, setGiven] = useState(openUntil);
  if (given !== openUntil) {
    setGiven(openUntil);
    setUntil((held) => (openUntil === null ? null : Math.max(held ?? 0, openUntil)));
  }

  const asked = until !== null;
  useEffect(() => {
    if (asked) void loadLock().catch(() => undefined);
  }, [asked]);

  useEffect(() => {
    const look = () => {
      if (until !== null && document.visibilityState === "visible" && navigator.onLine !== false && serverNow() >= until) setLocked(true);
    };
    const refused = () => setLocked(true);
    // The first look waits for the page to be on screen, like every later one.
    const first = window.setTimeout(look, 0);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pageshow", look);
    window.addEventListener(CRM_LOCKED_EVENT, refused);
    return () => {
      window.clearTimeout(first);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pageshow", look);
      window.removeEventListener(CRM_LOCKED_EVENT, refused);
    };
  }, [until]);

  const opened = useCallback((openedAt: number) => {
    learnClock(openedAt);
    setUntil(openedAt + CRM_LOCK_PAGES_MS);
    setLocked(false);
  }, []);
  const noSignal = useCallback(() => setLocked(false), []);
  // Never by asking for the page again: what was typed is under this.
  const notAsked = useCallback(() => {
    setUntil(null);
    setLocked(false);
  }, []);

  if (!locked) return null;
  return createPortal(
    <div aria-label="Open Phoenix CRM" aria-modal="true" className="fixed inset-0 z-[300] flex items-center justify-center overflow-y-auto bg-white" role="dialog">
      <CrmLock onNoSignal={noSignal} onNotAsked={notAsked} onOpened={opened} />
    </div>,
    document.body,
  );
}
