// Market Watch — the shapes the readers, the database and the screen share. Pure.

/** recall: a batch is withdrawn. fake: fake packs of a product are on the market. */
export type NoticeKind = "recall" | "fake" | "alert";

/** One row of the Drug Authority's yearly table, as it stands there today. */
export type ListedNotice = {
  id: string;
  year: number;
  number: number;
  kind: NoticeKind;
  recallClass: "I" | "II" | "III" | null;
  product: string;
  letterUrl: string;
};

/** What the notice's own letter says. */
export type LetterFacts = {
  maker: string | null;
  batches: string | null;
  expiry: string | null;
  /** One plain English sentence. */
  reason: string | null;
  /** The month printed on the letter, "2026-12". */
  issuedMonth: string | null;
};

export type StoredNotice = ListedNotice &
  LetterFacts & {
    /** The day the Authority put the letter up. Null when the file gives no day, or one that is not the notice's own. */
    publishedOn: string | null;
    letterReadAt: string | null;
    letterTries: number;
  };

export const NEWS_TOPICS = ["price", "shortage", "recall", "competitor"] as const;
export type NewsTopic = (typeof NEWS_TOPICS)[number];

/** One headline from the open news files. */
export type NewsHeadline = {
  url: string;
  title: string;
  /** The page's own summary. It tells the country and the product, and is never shown. */
  about: string;
  source: string;
  language: string;
  publishedAt: string;
};

export type StoredNews = NewsHeadline & { topic: NewsTopic };

/** One of our products and every name that means it, its ingredient or a competitor. */
export type WatchedProduct = {
  /** Null for a product of ours that is not followed: a notice about it still concerns us. */
  watchId: string | null;
  productName: string;
  ownNames: string[];
  ingredients: string[];
  competitorNames: string[];
  leaveOut: string[];
};

export type Mention = { watchId: string | null; productName: string; kind: "ours" | "competitor"; why: string };

export class MarketWatchError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "MarketWatchError";
    this.status = status;
  }
}
