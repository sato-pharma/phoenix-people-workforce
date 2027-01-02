import type { BellNotice } from "@/lib/fino/notices";
import type { FinoAnswer, FinoRating, FinoStart } from "@/lib/fino/types";

export type FinoApi = {
  /** He reads ahead, to offer it: nobody asked, and nothing is kept. */
  answer: (id: string) => Promise<FinoAnswer>;
  /** The person asked it, in Arabic or English, with the words they typed. */
  ask: (id: string, ar: boolean, typed: string) => Promise<FinoAnswer>;
  rate: (rating: FinoRating) => Promise<void>;
  save: (ids: string[]) => Promise<void>;
  missed: (text: string) => Promise<void>;
  /** Which of his questions the words mean, asked of the free AI on the person's Enter. The names are already taken out. */
  mean: (text: string, guesses: string[]) => Promise<{ id: string | null; read: boolean }>;
  seen: (what: "birthday" | "news" | "newYear") => Promise<void>;
  /** One notice of the bell was opened from his box. */
  read: (id: string) => Promise<void>;
};

export function startFino(options: {
  root: ShadowRoot;
  start: FinoStart;
  api: FinoApi;
  /** Opens a page of Phoenix. */
  go: (href: string) => void;
  /** Where his drawings are served from. */
  art: string;
  /** True: he stands still (tests; otherwise the computer's own "reduce motion" decides). */
  calm?: boolean;
}): {
  destroy: () => void;
  /** How high the page's own bottom bar is: he stands on top of it. */
  ground: (high: number) => void;
  open: () => void;
  /** The bell's own list, each time the page reads it: he tells what was not opened yet. */
  notices: (list: BellNotice[]) => void;
  pauseSpecial: () => void;
  resumeSpecial: () => void;
  disableSpecial: () => void;
};
