"use client";

/**
 * Puts the lock over an open Phoenix CRM page when its 3 hours are over (owner, 26 Dec 2026).
 *
 * 🔴 WHAT WAS TYPED STAYS: the page is under the lock, not replaced by it. And it never comes down in the middle of a word,
 * a recording or a photo: it asks when the person comes BACK to the page, or when a save was refused for it.
 *
 * On a page the tablet opened from its saved copy the time is the copy's own, so an old copy asks at once.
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

/** In place of a page: once it is open, the same address is asked for again and the page comes back in its place. */
export function CrmLockedPage() {
  const router = useRouter();
  return <CrmLockInPlace onOpened={() => router.refresh()} />;
}

export function CrmLockWatch({ openUntil }: { openUntil: number }) {
  const [until, setUntil] = useState(openUntil);
  const [locked, setLocked] = useState(false);
  // The page was asked for again and the server's own time is the later one.
  const [given, setGiven] = useState(openUntil);
  if (given !== openUntil) {
    setGiven(openUntil);
    setUntil((held) => Math.max(held, openUntil));
  }

  useEffect(() => {
    void loadLock().catch(() => undefined);
  }, []);

  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible" && Date.now() >= until) setLocked(true);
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
    setUntil(openedAt + CRM_LOCK_PAGES_MS);
    setLocked(false);
  }, []);

  if (!locked) return null;
  return createPortal(
    <div aria-label="Open Phoenix CRM" aria-modal="true" className="fixed inset-0 z-[300] flex items-center justify-center overflow-y-auto bg-white" role="dialog">
      <CrmLock onOpened={opened} />
    </div>,
    document.body,
  );
}
