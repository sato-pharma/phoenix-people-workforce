// Market Watch — the shapes the readers, the database and the screen share. Pure.

/** recall: a batch is withdrawn. fake: fake packs of a product are on the market. alert: one of the Authority's warning letters. */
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
  /** The page's own summary. */
  about: string;
  source: string;
  language: string;
  publishedAt: string;
};

/** A headline worth keeping, before its article is opened. */
export type KeptNews = NewsHeadline & { topic: NewsTopic };
/** `named`: the sentences of the article that carry a medicine's name. */
export type StoredNews = KeptNews & { named: string[] };

/** A regulator abroad on a medicine with our active ingredient. */
export type StoredReport = {
  id: string;
  source: "fda" | "mhra" | "ema";
  kind: "recall" | "shortage" | "safety";
  title: string;
  detail: string;
  maker: string | null;
  ongoing: boolean;
  url: string;
  happenedOn: string;
};

/** One pack on egyptdwa.com. Its page is /m/<id>. */
export type StoredPrice = {
  id: number;
  name: string;
  nameAr: string;
  contents: string;
  price: number;
  /** The day Phoenix first saw it, in Cairo. */
  firstSeenOn?: string;
};
/** A price the site recorded as changed, and the day it recorded it. */
export type PriceChange = { itemId: number; name: string; changedOn: string; oldPrice: number; newPrice: number };

/** One of our products and every name that means it, its ingredient or a competitor. */
export type WatchedProduct = {
  /** Null for a product of ours that is not followed: a notice about it still concerns us. */
  watchId: string | null;
  productName: string;
  ownNames: string[];
  ingredients: string[];
  competitorNames: string[];
  /** Other medicines of the same ingredient: foreign names, and the Egyptian packs the price site files under it. */
  sameIngredient: { name: string; ingredient: string }[];
  leaveOut: string[];
  /** Sold for children: an ingredient alone (omega-3 is in eggs and heart capsules) is not its competitor. */
  childrenOnly: boolean;
};

/** `name`: the medicine that was found, ours or theirs. `ingredient`: the one it shares with ours, where that is the reason. */
export type Mention = { watchId: string | null; productName: string; kind: "ours" | "competitor"; name: string; ingredient: string | null; why: string };

export class MarketWatchError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "MarketWatchError";
    this.status = status;
  }
}
