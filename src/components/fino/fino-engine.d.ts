import type { FinoAnswer, FinoRating, FinoStart } from "@/lib/fino/types";

export type FinoApi = {
  /** He reads ahead, to offer it: nobody asked, and nothing is kept. */
  answer: (id: string) => Promise<FinoAnswer>;
  /** The person asked it, in Arabic or English, with the words they typed. */
  ask: (id: string, ar: boolean, typed: string) => Promise<FinoAnswer>;
  rate: (rating: FinoRating) => Promise<void>;
  save: (ids: string[]) => Promise<void>;
  missed: (text: string) => Promise<void>;
  seen: (what: "birthday" | "news") => Promise<void>;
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
};
