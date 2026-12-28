/** What Fino's browser side is given, and what he hands back. Shared by the server and the browser: types only. */

export type FinoText = { en: string; ar: string };

/** One cell: plain words, or words that open a page. */
export type FinoCell = string | [string, string];

/** The answer in one language: the headline, one line under it, a small table, and at most one piece of advice. */
export type FinoSheet = {
  h: string;
  s: string;
  cols: string[];
  rows: FinoCell[][];
  d?: [string, string];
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
  /** `more`: a question of another seat, which only the owner is offered; it stands behind one press. */
  section: "job" | "mine" | "more";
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
  /** Cairo's day, YYYY-MM-DD. */
  today: string;
  person: { key: string; call: FinoText; female: boolean };
  /** Who a medical rep is sent to when he has no answer. */
  contact?: FinoText;
  questions: FinoQuestion[];
  saved: string[];
  people: FinoPerson[];
  pages: Array<{ label: string; href: string }>;
  news: FinoNews;
  birthday: boolean;
  /** False while the owner looks at a seat (View as Seat): he answers, and nothing is kept. */
  keeps: boolean;
};

export type FinoRating = { question: string; stars: number; reasons?: number[]; comment?: string };
