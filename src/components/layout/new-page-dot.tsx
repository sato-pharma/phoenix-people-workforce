"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { launchKey, type NewPage } from "@/lib/navigation/module-launches";
import { cn } from "@/lib/utils";

/**
 * The small dot on a sidebar row for the first 72 hours of a page's life (owner, 25 Dec 2026). The rules are
 * in src/lib/navigation/module-launches.ts; the server hands both shells the pages still new, each with the
 * moment its dot goes, and the dot goes at that moment even in a tab nobody reloads.
 *
 * A context, like the module locks beside it: the sidebar, the phone drawer, the folded rail and its
 * pop-out all draw rows and share no parent below the shell.
 */

const NONE: ReadonlySet<string> = new Set();
const NO_PAGES: readonly NewPage[] = [];

const NewPagesContext = createContext<ReadonlySet<string>>(NONE);

export function NewPagesProvider({ children, pages = NO_PAGES }: { children: ReactNode; pages?: readonly NewPage[] }) {
  // 0 until a dot has to go: the first render trusts the server's list, so both sides draw the same rows.
  const [now, setNow] = useState(0);
  const next = useMemo(() => {
    const ahead = pages.filter((page) => page.until > now).map((page) => page.until);
    return ahead.length > 0 ? Math.min(...ahead) : null;
  }, [now, pages]);

  useEffect(() => {
    if (next === null) return;
    const timer = window.setTimeout(() => setNow(Math.max(Date.now(), next)), Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [next]);

  const keys = useMemo(() => {
    const live = pages.filter((page) => page.until > now).map((page) => page.key);
    return live.length > 0 ? new Set(live) : NONE;
  }, [now, pages]);

  return <NewPagesContext.Provider value={keys}>{children}</NewPagesContext.Provider>;
}

/** The pages still wearing the dot. Ask it once per menu, then `hasNewPage` per row or heading. */
export function useNewPages(): ReadonlySet<string> {
  return useContext(NewPagesContext);
}

export function hasNewPage(pages: ReadonlySet<string>, items: ReadonlyArray<{ href: string }>): boolean {
  return pages.size > 0 && items.some((item) => pages.has(launchKey(item.href)));
}

/**
 * The dot itself (owner, the same night, turning down a green "NEW" label: "a small dot, something simple, premium
 * polished"). No word on the screen, no motion, no glow: 6px, drawn as a circle, so the square-edge rule — which is
 * about boxes — neither squares it nor is broken by it. Green, because the rails already spend orange on "you are
 * here", red on "overdue" and amber on "locked". A screen reader hears "New".
 *
 * Always out of the flow: it takes no width, so no name is cut or broken to make room for it.
 *
 * THE WRAPPER HAS A SIZE OF ITS OWN, AND IT MUST. Every <svg> is capped at 100% of its box, and a box placed after
 * the end of its parent has no room to grow into, so without one the dot is drawn 0px wide: the first version was in
 * the page on every new row and nobody could see it (found on the live sidebar, 25 Dec 2026).
 */
export function NewPageDot({ className, dark = false }: { className?: string; dark?: boolean }) {
  return (
    <span
      className={cn("pointer-events-none absolute h-1.5 w-1.5", dark ? "text-emerald-400" : "text-emerald-600", className)}
      data-new-page-dot=""
    >
      <svg aria-hidden="true" className="block h-1.5 w-1.5" viewBox="0 0 6 6">
        <circle cx="3" cy="3" fill="currentColor" r="3" />
      </svg>
      <span className="sr-only">New</span>
    </span>
  );
}

/** A row's or a heading's name with the dot just after its last letter. */
export function NameWithNewDot({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <span className="relative inline-block max-w-full align-top">
      {children}
      <NewPageDot className="left-full top-1/2 ml-2 -translate-y-1/2" dark={dark} />
    </span>
  );
}
