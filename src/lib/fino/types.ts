/** What Fino's browser side is given, and what he hands back. Shared by the server and the browser: types only. */

import type { RepList } from "./team-answers.ts";

export type FinoText = { en: string; ar: string };

/** One line of a how-to page: its number, "•", "h" for a small heading or nothing, and the words. */
export type FinoStep = [string, string];

/** One cell: plain words, or words that open a page. */
export type FinoCell = string | [string, string];

/** The answer in one language: the headline, one line under it, a small table, and at most one piece of advice. */
export type FinoSheet = {
  h: string;
  s: string;
  cols: string[];
  rows: FinoCell[][];
  d?: [string, string];
  steps?: FinoStep[];
};

export type FinoFeeling = "care" | "cheer" | "curious" | "grin" | "proud" | "smile" | "yum";

export type FinoAnswer = {
  en: FinoSheet;
  ar: FinoSheet;
  /** Which columns are numbers. */
  num: number[];
  actions: Array<FinoText & { href: string }>;
  source: FinoText;
  /** The questions offered under the answer. */
  next: string[];
  /** What he holds up while he says it (one of his own drawings). */
  show?: string;
  /** What he adds beside the box: a line, and a smaller one under it. */
  after?: { feel: FinoFeeling; en: [string, string]; ar: [string, string] };
};

export type FinoQuestion = {
  id: string;
  /** Icon name in src/components/fino/fino-look.ts. */
  i: string;
  /** The page it is answered from, as the menu names it. */
  p: string;
  href: string;
  t: string;
  ar: string;
  /** More words that find it, English and Arabic. */
  k: string;
  /**
   * `more`: a question of another seat, which only the owner is offered; it stands behind one press. `how`: a how-to
   * page, found by its words and listed behind one press. `typed`: he knows it when it is asked, and offers it nowhere.
   */
  section: "how" | "job" | "mine" | "more" | "typed";
  /** The heading it stands under, for a seat whose list is long. */
  topic?: string;
};

export type FinoPerson = {
  /** A rep's own customer; without it, somebody of the company. */
  group?: "customers";
  id: string;
  name: string;
  nameAr: string;
  note: string;
  href: string;
  page: string;
  /** A medical rep of the viewer's own people: a plan or a list of customers stands behind the name. */
  rep?: true;
};

/** One line of the morning news: what changed, and the figure before and now. A press opens the question `id`. */
export type FinoNewsLine = { id: string; show?: string; en: [string, string]; ar: [string, string] };

export type FinoNews = {
  /** True on the person's first opening of the day only. */
  show: boolean;
  title: FinoText;
  count: FinoText;
  lines: FinoNewsLine[];
};

export type FinoStart = {
  /** Absent for all ordinary accounts. Server-authorized, private startup data only. */
  special?: import("./special-types").SpecialEdition;
  /** Cairo's day, YYYY-MM-DD. */
  today: string;
  person: { key: string; call: FinoText; female: boolean };
  /** Who a medical rep is sent to when he has no answer. */
  contact?: FinoText;
  questions: FinoQuestion[];
  /** The how-to pages of this seat. */
  guides: FinoQuestion[];
  /** What stands behind a colleague's name for this viewer. Empty: the name opens the person's card. */
  about: RepList[];
  /** The products whose sales this person may ask for by name. */
  products: Array<{ code: string; name: string }>;
  /** May ask on whose list a customer is. */
  finds: boolean;
  saved: string[];
  people: FinoPerson[];
  pages: Array<{ label: string; href: string }>;
  news: FinoNews;
  birthday: boolean;
  /** The year he wishes this person a happy one for, once; null on every other day and once it was shown. */
  newYear: number | null;
  /** False while the owner looks at a seat (View as Seat): he answers, and nothing is kept. */
  keeps: boolean;
  /** The free AI may be asked what a question means (`ai-reader.ts`): its key is set, and nobody is only looking. */
  reads: boolean;
};

export type FinoRating = { question: string; stars: number; reasons?: number[]; comment?: string };
