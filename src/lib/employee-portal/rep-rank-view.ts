import type { RepRankStanding } from "@/lib/employee-portal/rep-rank";

/** One placing as the page prints it: "8" over "of 111". */
type RankFigure = { rank: number; outOf: number };

export type RepRankView = {
  /** The big figure beside his details, and what it is a rank of. */
  main: RankFigure & { label: "Company rank" | "Line rank" };
  /** His place in his own line, printed right after the line's name. Null when it is already the big one. */
  lineRank: RankFigure | null;
};

/**
 * Which rank is the big one (owner, 25 Dec 2026): "the one that is big, the company rank … and the one
 * after the line Anti Infective is the line rank", then "if no company rank make the line rank the big one".
 * Outside both bands there is nothing to print, and the page prints nothing.
 */
export function repRankView(standing: RepRankStanding | null): RepRankView | null {
  const company = standing?.company ?? null;
  const line = standing?.line ?? null;
  if (company) {
    return {
      main: { rank: company.rank, outOf: company.outOf, label: "Company rank" },
      lineRank: line ? { rank: line.rank, outOf: line.outOf } : null,
    };
  }
  if (line) return { main: { rank: line.rank, outOf: line.outOf, label: "Line rank" }, lineRank: null };
  return null;
}

/** "1st", "2nd", "3rd" … "11th", "21st": a rank inside a sentence. */
export function ordinal(rank: number): string {
  const n = Math.trunc(rank);
  const teen = n % 100;
  if (teen >= 11 && teen <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th"}`;
}
