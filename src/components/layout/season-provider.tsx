"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { ChristmasCardHost } from "@/components/christmas-card/christmas-card-host";
import type { Season } from "@/lib/theme/season";

/**
 * What Phoenix is wearing (src/lib/theme/season.ts): a little snow over every page while it is in its Christmas dress,
 * and the hand that takes the dress off at the end. The colours, the gold balls and the tree need nothing from here,
 * they hang on <html data-season> in src/styles/season-christmas.css. The sign-in's phoenix asks `useSeason()` which
 * picture of him to draw.
 */

const SeasonContext = createContext<Season | null>(null);

export const useSeason = () => useContext(SeasonContext);

/** Few on purpose: people read figures through it. A phone shows the first eight, and only for a while (the stylesheet). */
const FLAKES = 20;

/** The same scatter on the server and in the browser, so the two agree: no chance, only a long number walked in steps. */
function flakeStyle(index: number): CSSProperties {
  const step = (by: number) => (index * by) % 1;
  return {
    "--x": `${(2 + step(0.618034) * 96).toFixed(1)}%`,
    "--s": `${(9 + step(0.754878) * 10).toFixed(1)}px`,
    "--t": `${(17 + step(0.569841) * 15).toFixed(1)}s`,
    "--d": `${(-step(0.324718) * 32).toFixed(1)}s`,
    "--w": `${(14 + step(0.465571) * 34).toFixed(0)}px`,
    "--o": (0.38 + step(0.682328) * 0.34).toFixed(2),
  } as CSSProperties;
}

/** The longest a browser's timer can wait. */
const LONGEST_WAIT = 2_147_000_000;

export function SeasonProvider({ children, endsAt, season }: { children: ReactNode; endsAt: number; season: Season | null }) {
  const pathname = usePathname();
  const [over, setOver] = useState(false);
  const worn = over ? null : season;

  useEffect(() => {
    if (!season) return;
    // A page left open over the last midnight. The server decides for every page opened after it.
    const timer = window.setTimeout(() => {
      delete document.documentElement.dataset.season;
      setOver(true);
    }, Math.min(LONGEST_WAIT, Math.max(0, endsAt - Date.now())));
    return () => window.clearTimeout(timer);
  }, [endsAt, season]);

  return (
    <SeasonContext.Provider value={worn}>
      {children}
      {worn ? <ChristmasCardHost /> : null}
      {/* Keyed by the page: a phone's snow falls for a while and rests, and comes again with the next page. */}
      {worn ? (
        <div aria-hidden="true" className="phx-snow" data-no-print="" data-not-in-pictures="" key={pathname}>
          {Array.from({ length: FLAKES }, (_, index) => (
            <i key={index} style={flakeStyle(index + 1)} />
          ))}
        </div>
      ) : null}
    </SeasonContext.Provider>
  );
}
