// Satoslim on Meta — "Meta account health" (owner, 7 Dec 2026, stage 6 of the plan he approved after Meta restricted
// one Satoslim ad account and rejected ads on the other two): Phoenix reads, once an hour, what Meta says about each
// ad account, which ads it rejected and why, and how many people follow the page and the Instagram account.
//
// This file is the PURE half: the list of what is watched, Meta's own status words, what counts as a change, the
// alert's text and what the dashboard shows. It imports nothing that touches a server, so the test loads it alone.
// The reads and the saved row are in ./health.ts.
//
// 🔴 READ ONLY, EVERYWHERE. Nothing here, and nothing in ./health.ts, changes anything on Meta: budgets and switching
// an ad on or off are the owner's, on the Ads Manager screen.
//
// 🔴 A FAILED READ IS NEVER A VALUE. A reading Meta did not answer keeps the last known value with the time it was
// read and the reason the new read failed; nothing unread is ever shown as zero, "Active" or "no rejected ads".

import { cairoDateTime } from "@/lib/format/cairo-datetime";

// ── What is watched ──────────────────────────────────────────────────────────────────────────────

export type SatoslimMetaAdAccount = {
  /** Meta's ad account number (without the "act_" prefix). */
  id: string;
  /** The account's name in Ads Manager — what a person calls it. */
  name: string;
  /** What Sato uses it for, in plain words, shown beside the name. */
  use: string;
  /** True for an account the ads run from: only such an account's trouble is raised as a red notice. */
  inUse: boolean;
  /** True for the one MAIN account: the red notice and the warnings note call it that. */
  main?: true;
};

/**
 * Satoslim's three ad accounts, read on 7 Dec 2026 in the business account "Satoslim" (1042841721095801).
 *
 * 🔒 "Satoslim" is THE MAIN account (owner, 8 Dec 2026: "the main and the most important and must be fixed"). Its
 * label says so and never "not used". Meta restricted it on 24 Nov 2026 and RESTORED it on 9 Dec 2026 (owner, 9 Dec
 * 2026: "update the Satoslim Meta health page for the restored main account"): ads run from it again, so it is
 * `inUse` beside "Satoslim new" and a new restriction of either is a red notice. Its label names the dated event and
 * never a status: the Status column beside it is what Meta says today, so the label cannot go stale again.
 */
export const SATOSLIM_META_AD_ACCOUNTS: readonly SatoslimMetaAdAccount[] = [
  { id: "1374579301100593", inUse: true, name: "Satoslim new", use: "Ads run from it" },
  { id: "2588071191546915", inUse: true, main: true, name: "Satoslim", use: "The main account, restored by Meta on 9 Dec 2026. Ads run from it" },
  { id: "2250779439208036", inUse: false, name: "Satoslim3", use: "Not used" },
];

/**
 * 🔒 THE MAIN ACCOUNT CAME BACK NEAR RESTRICTION (read on Meta's Business Support Home, 9 Dec 2026). The three
 * warnings Meta gave it on 22, 23 and 24 Nov 2026 stayed on it, and Meta's support answered in writing that they
 * cannot be removed early: they end by themselves on 20, 21 and 22 Feb 2027. Until then Meta's page says "One more
 * warning may cause your account to be restricted from advertising".
 *
 * Meta's API gives Phoenix no reading of warnings (the account reads "Active"), so this is a DATED NOTE and never a
 * reading: the page says so, and the note leaves by itself once 22 Feb 2027 has ended in Cairo (UTC+2 in February).
 */
export const SATOSLIM_META_MAIN_WARNINGS_END_MS = Date.parse("2027-02-22T22:00:00.000Z");
export const SATOSLIM_META_MAIN_WARNINGS_NOTE =
  "the three warnings Meta gave it in November 2026 end on 20, 21 and 22 Feb 2027, and Meta's support cannot remove them earlier. " +
  "Until the last one ends, one more warning may restrict the account again. " +
  "Phoenix cannot read warnings from Meta: this note is from Meta's own page on 9 Dec 2026.";

/** The Satoslim Facebook page; its linked Instagram account (satoslim.eg) is read through it. */
export const SATOSLIM_META_PAGE_ID = "566743586531810";
export const SATOSLIM_META_INSTAGRAM_HANDLE = "satoslim.eg";

/** The Railway variable that holds the read-only system user's token. Never logged, never in a URL. */
export const SATOSLIM_META_TOKEN_ENV = "META_MARKETING_ACCESS_TOKEN";

/** A reading older than this is said to be old on the dashboard (the check runs every hour). */
export const META_HEALTH_STALE_MS = 3 * 60 * 60 * 1000;

/** Alerts Telegram has not taken yet wait in the saved row; only the newest few are kept. */
export const META_HEALTH_PENDING_ALERT_CAP = 20;

// ── Meta's own words (Marketing API reference, "Ad Account": account_status and disable_reason) ───────────

const ACCOUNT_STATUS_WORDS: Record<number, string> = {
  1: "Active",
  2: "Disabled",
  3: "Unsettled (a payment is due)",
  7: "Pending risk review",
  8: "Pending settlement",
  9: "In grace period",
  100: "Pending closure",
  101: "Closed",
  201: "Active",
  202: "Closed",
};

const DISABLE_REASON_WORDS: Record<number, string> = {
  1: "Advertising policy (ads integrity)",
  2: "Intellectual property review",
  3: "Payment risk",
  4: "Grey account shut down",
  5: "Advertising policy review (AFC)",
  6: "Business integrity review",
  7: "Permanently closed",
  8: "Unused reseller account",
  9: "Unused account",
  10: "Umbrella ad account",
  11: "Business Manager integrity policy",
  12: "Misrepresented ad account",
  13: "Legal entity removed from the business",
  14: "Under review (CTX thread)",
  15: "Compromised ad account",
};

/** Meta's `account_status` in words. A number Meta's list does not hold is said to be unknown, never "Active". */
export function metaAccountStatusWords(code: number | null): string {
  if (code === null) return "Not read yet";
  return ACCOUNT_STATUS_WORDS[code] ?? `A status Phoenix does not know (Meta's number ${code})`;
}

/** Meta's `disable_reason` in words; null when Meta gives none (0). */
export function metaDisableReasonWords(code: number | null): string | null {
  if (code === null || code === 0) return null;
  return DISABLE_REASON_WORDS[code] ?? `A reason Phoenix does not know (Meta's number ${code})`;
}

/** True only for the statuses under which Meta lets the account run ads. */
export function metaAccountIsRunning(code: number | null): boolean {
  return code === 1 || code === 201;
}

/** One line for a table cell or an alert: "Disabled — Advertising policy (ads integrity)". */
export function metaAccountStatusLine(statusCode: number | null, disableReasonCode: number | null): string {
  const status = metaAccountStatusWords(statusCode);
  const reason = metaDisableReasonWords(disableReasonCode);
  return reason ? `${status} — ${reason}` : status;
}

// ── What one run reads, and what is kept ─────────────────────────────────────────────────────────

/** One answer from Meta. `refused` is true only when Meta turned the TOKEN itself away (expired, revoked, wrong). */
export type MetaReading<T> = { ok: true; value: T } | { ok: false; reason: string; refused: boolean };

export type MetaRejectedAd = {
  id: string;
  name: string;
  campaign: string | null;
  /** Meta's own feedback, one entry per reason, exactly as Meta words it. */
  reasons: string[];
  updatedAt: string | null;
};

export type MetaAccountReading = {
  id: string;
  status: MetaReading<{ name: string | null; statusCode: number | null; disableReasonCode: number | null }>;
  ads: MetaReading<{ ads: MetaRejectedAd[]; more: boolean }>;
};

export type MetaAudienceReading = MetaReading<{ name: string | null; followers: number | null }>;

export type MetaHealthReadings = {
  accounts: MetaAccountReading[];
  page: MetaAudienceReading;
  instagram: MetaAudienceReading;
};

export type MetaAccountState = {
  id: string;
  name: string;
  statusCode: number | null;
  disableReasonCode: number | null;
  /** When the status was last READ; null = never. */
  statusReadAt: string | null;
  /** Why the newest status read failed; null when it answered. */
  statusFailure: string | null;
  /** The ads Meta holds as rejected; null = never read (so "none" is never assumed). */
  rejectedAds: MetaRejectedAd[] | null;
  /** True when Meta held more rejected ads than one read returns (100). */
  adsMore: boolean;
  adsReadAt: string | null;
  adsFailure: string | null;
};

export type MetaAudienceState = { name: string | null; followers: number | null; readAt: string | null; failure: string | null };

export type MetaHealthSnapshot = { accounts: MetaAccountState[]; page: MetaAudienceState; instagram: MetaAudienceState };

/** never = no reading has answered yet · ok = Meta answers · refused = Meta turns the token away. */
export type MetaConnection = "never" | "ok" | "refused";

export type MetaHealthAlert = { key: string; at: string; text: string };

export type MetaHealthRow = {
  snapshot: MetaHealthSnapshot | null;
  connection: MetaConnection;
  connectionDetail: string | null;
  pendingAlerts: MetaHealthAlert[];
  lastRunAt: string | null;
  lastReadAt: string | null;
  lastChangeAt: string | null;
  lastAlertAt: string | null;
};

// ── Reading the saved row back (jsonb is whatever was written: never trusted) ───────────────────────────

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function wholeNumber(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(number) ? Math.round(number) : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function rejectedAdFrom(value: unknown): MetaRejectedAd | null {
  const row = record(value);
  const id = text(row?.id);
  if (!row || !id) return null;
  return {
    campaign: text(row.campaign),
    id,
    name: text(row.name) ?? "An ad with no name",
    reasons: Array.isArray(row.reasons) ? row.reasons.map(text).filter((reason): reason is string => reason !== null) : [],
    updatedAt: text(row.updatedAt),
  };
}

function audienceFrom(value: unknown): MetaAudienceState {
  const row = record(value);
  return { failure: text(row?.failure), followers: wholeNumber(row?.followers), name: text(row?.name), readAt: text(row?.readAt) };
}

/**
 * The saved snapshot, or null when nothing readable was saved. Always returns the three watched accounts in their
 * own order, so an account added to the list later simply appears as "Not read yet".
 */
export function parseMetaHealthSnapshot(value: unknown): MetaHealthSnapshot | null {
  const root = record(value);
  if (!root || !Array.isArray(root.accounts)) return null;
  const saved = new Map<string, Record<string, unknown>>();
  for (const entry of root.accounts) {
    const row = record(entry);
    const id = text(row?.id);
    if (row && id) saved.set(id, row);
  }
  return {
    accounts: SATOSLIM_META_AD_ACCOUNTS.map((account) => {
      const row = saved.get(account.id);
      return {
        adsFailure: text(row?.adsFailure),
        adsMore: row?.adsMore === true,
        adsReadAt: text(row?.adsReadAt),
        disableReasonCode: wholeNumber(row?.disableReasonCode),
        id: account.id,
        name: text(row?.name) ?? account.name,
        rejectedAds: Array.isArray(row?.rejectedAds)
          ? row.rejectedAds.map(rejectedAdFrom).filter((ad): ad is MetaRejectedAd => ad !== null)
          : null,
        statusCode: wholeNumber(row?.statusCode),
        statusFailure: text(row?.statusFailure),
        statusReadAt: text(row?.statusReadAt),
      };
    }),
    instagram: audienceFrom(root.instagram),
    page: audienceFrom(root.page),
  };
}

export function parseMetaHealthAlerts(value: unknown): MetaHealthAlert[] {
  if (!Array.isArray(value)) return [];
  const alerts: MetaHealthAlert[] = [];
  for (const entry of value) {
    const row = record(entry);
    const key = text(row?.key);
    const words = text(row?.text);
    if (key && words) alerts.push({ at: text(row?.at) ?? "", key, text: words });
  }
  return alerts;
}

export function metaConnectionOf(value: unknown): MetaConnection {
  return value === "ok" || value === "refused" ? value : "never";
}

// ── One run's readings laid over what was known: the new snapshot and what CHANGED ───────────────────────

function emptyAccount(account: SatoslimMetaAdAccount): MetaAccountState {
  return {
    adsFailure: null,
    adsMore: false,
    adsReadAt: null,
    disableReasonCode: null,
    id: account.id,
    name: account.name,
    rejectedAds: null,
    statusCode: null,
    statusFailure: null,
    statusReadAt: null,
  };
}

const EMPTY_AUDIENCE: MetaAudienceState = { failure: null, followers: null, name: null, readAt: null };

function audienceAfter(previous: MetaAudienceState, reading: MetaAudienceReading | undefined, at: string): MetaAudienceState {
  if (!reading) return previous;
  if (!reading.ok) return { ...previous, failure: reading.reason };
  // A read that answered without a count keeps the last count: "not given" is not "zero followers".
  return {
    failure: reading.value.followers === null ? "Meta answered without a follower count." : null,
    followers: reading.value.followers ?? previous.followers,
    name: reading.value.name ?? previous.name,
    readAt: reading.value.followers === null ? previous.readAt : at,
  };
}

function quoted(name: string): string {
  return `“${name}”`;
}

function rejectedAdAlertText(accountName: string, ad: MetaRejectedAd): string {
  const where = ad.campaign ? ` (campaign ${quoted(ad.campaign)})` : "";
  const why = ad.reasons.length > 0 ? ` Meta's reason: ${ad.reasons.join(" · ")}` : " Meta gave no reason with it.";
  return `Meta rejected an ad on ${accountName}: ${quoted(ad.name)}${where}.${why}`;
}

export type MetaHealthMerge = {
  snapshot: MetaHealthSnapshot;
  connection: MetaConnection;
  /** Meta's own words when THIS run was refused; null otherwise (the run keeps an older refusal's words). */
  connectionDetail: string | null;
  alerts: MetaHealthAlert[];
  /** True when at least one read answered in this run. */
  anyRead: boolean;
};

/**
 * Lays one run's readings over what was known.
 *
 * WHAT IS A CHANGE (the only things that alert): an ad account whose status or disable reason differs from the last
 * one READ; an ad Meta holds as rejected that was not in the last list READ; Meta turning the token away, and Meta
 * taking it again; and the first reading ever (one message, so the owner knows the token he pasted works).
 * The first reading of an account or of its ads is a BASELINE: it alerts nothing, because nothing is known to have
 * changed. A failed read changes nothing and alerts nothing.
 */
export function applyMetaHealthReadings(input: {
  previous: MetaHealthSnapshot | null;
  previousConnection: MetaConnection;
  readings: MetaHealthReadings;
  at: string;
}): MetaHealthMerge {
  const { at, previous, previousConnection, readings } = input;
  const alerts: MetaHealthAlert[] = [];
  const answers: Array<{ ok: boolean; refused: boolean; reason: string | null }> = [];
  const note = (reading: MetaReading<unknown> | undefined) => {
    if (reading) answers.push({ ok: reading.ok, reason: reading.ok ? null : reading.reason, refused: !reading.ok && reading.refused });
  };

  const accounts = SATOSLIM_META_AD_ACCOUNTS.map((account) => {
    const before = previous?.accounts.find((row) => row.id === account.id) ?? emptyAccount(account);
    const reading = readings.accounts.find((row) => row.id === account.id);
    const after: MetaAccountState = { ...before };
    note(reading?.status);
    note(reading?.ads);

    if (reading?.status.ok) {
      const { disableReasonCode, name, statusCode } = reading.status.value;
      after.name = name ?? before.name;
      after.statusFailure = statusCode === null ? "Meta answered without a status." : null;
      if (statusCode !== null) {
        const known = before.statusCode !== null;
        if (known && (before.statusCode !== statusCode || (before.disableReasonCode ?? 0) !== (disableReasonCode ?? 0))) {
          alerts.push({
            at,
            key: `status:${account.id}:${before.statusCode}/${before.disableReasonCode ?? 0}>${statusCode}/${disableReasonCode ?? 0}`,
            text:
              `${after.name}: Meta changed this ad account from ${quoted(metaAccountStatusLine(before.statusCode, before.disableReasonCode))} ` +
              `to ${quoted(metaAccountStatusLine(statusCode, disableReasonCode))}.`,
          });
        }
        after.statusCode = statusCode;
        after.disableReasonCode = disableReasonCode ?? 0;
        after.statusReadAt = at;
      }
    } else if (reading && !reading.status.ok) {
      after.statusFailure = reading.status.reason;
    }

    if (reading?.ads.ok) {
      const { ads, more } = reading.ads.value;
      if (before.rejectedAds !== null) {
        const known = new Set(before.rejectedAds.map((ad) => ad.id));
        for (const ad of ads) {
          if (!known.has(ad.id)) alerts.push({ at, key: `ad:${ad.id}`, text: rejectedAdAlertText(after.name, ad) });
        }
      }
      after.rejectedAds = ads;
      after.adsMore = more;
      after.adsReadAt = at;
      after.adsFailure = null;
    } else if (reading && !reading.ads.ok) {
      after.adsFailure = reading.ads.reason;
    }
    return after;
  });

  note(readings.page);
  note(readings.instagram);
  const snapshot: MetaHealthSnapshot = {
    accounts,
    instagram: audienceAfter(previous?.instagram ?? EMPTY_AUDIENCE, readings.instagram, at),
    page: audienceAfter(previous?.page ?? EMPTY_AUDIENCE, readings.page, at),
  };

  const anyRead = answers.some((answer) => answer.ok);
  const refusal = answers.find((answer) => answer.refused);
  let connection = previousConnection;
  let connectionDetail: string | null = null;
  if (anyRead) {
    connection = "ok";
    if (previousConnection === "refused") {
      alerts.unshift({ at, key: `connection:ok:${at}`, text: "Meta is answering Phoenix again: Satoslim's accounts are being read." });
    } else if (previousConnection === "never") {
      alerts.unshift({ at, key: "connection:first", text: firstReadingText(snapshot) });
    }
  } else if (refusal) {
    connection = "refused";
    connectionDetail = refusal.reason;
    if (previousConnection !== "refused") {
      alerts.unshift({
        at,
        key: `connection:refused:${at}`,
        text:
          `Meta is refusing the Phoenix Marketing token, so Satoslim's ad accounts are not being read. Meta's words: ${refusal.reason} ` +
          `Until a new token is in Railway (${SATOSLIM_META_TOKEN_ENV}) the dashboard shows the last reading only.`,
      });
    }
  }
  // Nothing answered and nothing was a token refusal (Meta unreachable): the connection stands as it was. A network
  // failure is never called a refusal, and never ends one.

  return { alerts, anyRead, connection, connectionDetail, snapshot };
}

function firstReadingText(snapshot: MetaHealthSnapshot): string {
  const lines = snapshot.accounts.map((account) =>
    account.statusCode === null
      ? `${account.name}: could not be read`
      : `${account.name}: ${metaAccountStatusLine(account.statusCode, account.disableReasonCode)}`,
  );
  const lists = snapshot.accounts.filter((account) => account.rejectedAds !== null);
  const rejected = lists.reduce((sum, account) => sum + (account.rejectedAds?.length ?? 0), 0);
  const ads = lists.length === 0 ? "The rejected ads could not be read yet." : `Ads Meta holds as rejected: ${rejected}.`;
  return `Phoenix is now reading Satoslim's Meta accounts every hour. ${lines.join(". ")}. ${ads} From here on you hear only when something changes.`;
}

// ── The alert, as Telegram messages ──────────────────────────────────────────────────────────────

/** Telegram cuts a notification at 900 characters, so one alert is held well under it. */
const ALERT_TEXT_MAX = 620;
const MESSAGE_MAX = 800;
export const META_HEALTH_ALERT_TITLE = "Satoslim on Meta";
const CUT_NOTE = " (the full text is on the Satoslim dashboard)";

/** One alert's text, cut at a word when Meta's own feedback is very long. Never an ellipsis. */
export function metaAlertText(alert: MetaHealthAlert): string {
  const words = alert.text.replace(/\s+/g, " ").trim();
  if (words.length <= ALERT_TEXT_MAX) return words;
  const cut = words.slice(0, ALERT_TEXT_MAX - CUT_NOTE.length);
  const atWord = cut.lastIndexOf(" ");
  return `${(atWord > 200 ? cut.slice(0, atWord) : cut).replace(/[\s,;:·—-]+$/, "")}${CUT_NOTE}`;
}

/** The alerts packed into as few Telegram messages as hold them, one paragraph each, oldest first. */
export function metaHealthAlertMessages(alerts: MetaHealthAlert[]): string[] {
  const messages: string[] = [];
  let current = "";
  for (const alert of alerts) {
    const words = metaAlertText(alert);
    if (current && current.length + 2 + words.length > MESSAGE_MAX) {
      messages.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${words}` : words;
  }
  if (current) messages.push(current);
  return messages;
}

/** Waiting alerts with the new ones added: one per key, the newest kept when there are too many. */
export function mergePendingAlerts(waiting: MetaHealthAlert[], fresh: MetaHealthAlert[]): MetaHealthAlert[] {
  const byKey = new Map<string, MetaHealthAlert>();
  for (const alert of [...waiting, ...fresh]) if (!byKey.has(alert.key)) byKey.set(alert.key, alert);
  return [...byKey.values()].slice(-META_HEALTH_PENDING_ALERT_CAP);
}

// ── What the dashboard shows ─────────────────────────────────────────────────────────────────────

export type MetaHealthNotice = { tone: "danger" | "warning" | "neutral"; text: string };

export type MetaHealthView = {
  notices: MetaHealthNotice[];
  /** Ad account · What it is for · Status on Meta · Rejected ads */
  accounts: string[][];
  /** Ad · Campaign and ad account · Meta's reason */
  rejectedAds: string[][];
  /** What the rejected-ads table says when it holds no row: "none" only when every account's ads were read. */
  rejectedAdsEmpty: string;
  /** Where · Followers · Read */
  followers: string[][];
  /** True when there is nothing read to show at all (the tables are left out). */
  empty: boolean;
};

function asOf(readAt: string | null, failure: string | null): string {
  if (!failure) return "";
  return readAt ? ` (read ${cairoDateTime(readAt)}; the newest read failed: ${failure})` : "";
}

function statusCell(account: MetaAccountState): string {
  if (account.statusCode === null) return account.statusFailure ? `Could not be read: ${account.statusFailure}` : "Not read yet";
  return `${metaAccountStatusLine(account.statusCode, account.disableReasonCode)}${asOf(account.statusReadAt, account.statusFailure)}`;
}

function rejectedCell(account: MetaAccountState): string {
  if (account.rejectedAds === null) return account.adsFailure ? `Could not be read: ${account.adsFailure}` : "Not read yet";
  const count = account.rejectedAds.length;
  const words = count === 0 ? "None" : `${count}${account.adsMore ? " or more" : ""}`;
  return `${words}${asOf(account.adsReadAt, account.adsFailure)}`;
}

function followersCell(audience: MetaAudienceState): string {
  if (audience.followers === null) return audience.failure ? `Could not be read: ${audience.failure}` : "Not read yet";
  return audience.followers.toLocaleString("en-US");
}

function readCell(audience: MetaAudienceState): string {
  if (audience.followers === null || !audience.readAt) return "Never";
  return audience.failure ? `${cairoDateTime(audience.readAt)}; the newest read failed: ${audience.failure}` : cairoDateTime(audience.readAt);
}

const CONNECT_STEPS =
  `It starts by itself once the read-only system user “Phoenix Marketing” exists in Meta Business settings and its token is in Railway as ${SATOSLIM_META_TOKEN_ENV}.`;
/** The other seats cannot connect it, so they are told who does, never handed a variable's name. */
const CONNECT_OTHERS = "The Super Admin connects it.";

/** "None" is said only of ads that were READ: an account whose ads could not be read is never counted as clean. */
function rejectedAdsEmptyWords(accounts: MetaAccountState[]): string {
  const unread = accounts.filter((account) => account.rejectedAds === null).length;
  if (unread === 0) return "Meta holds no rejected ad in these accounts.";
  if (unread === accounts.length) return "The ads could not be read. The Rejected ads column above says why.";
  return "No rejected ad in the accounts that could be read. The Rejected ads column above says which could not.";
}

/**
 * What the "Meta account health" section says. `row` is null when Phoenix could not read its own saved row;
 * `tokenPresent` is whether the token variable is set on this server right now; `production` is whether this server
 * is production, the only one that reads Meta (`runSatoslimMetaHealthCheck`); `forSuperAdmin` is whether the
 * reader is the one seat that can connect it (only that seat is told how).
 *
 * 🔒 ONLY PRODUCTION'S TOKEN DECIDES "Not connected" (owner, 8 Dec 2026: "fix the spare Meta note"). A server that is
 * not production reads nothing whatever it holds, so a missing token there says nothing about Meta. The spare's dev
 * server shows production's saved reading: over that reading it says what production's own page says, and nothing more.
 */
export function metaHealthView(input: { row: MetaHealthRow | null; tokenPresent: boolean; production: boolean; forSuperAdmin: boolean; now: number }): MetaHealthView {
  const { forSuperAdmin, now, production, row, tokenPresent } = input;
  const connect = forSuperAdmin ? CONNECT_STEPS : CONNECT_OTHERS;
  if (!row) {
    return {
      accounts: [],
      empty: true,
      followers: [],
      notices: [{ text: "Phoenix could not read the last Meta reading just now. Nothing here is a zero: it is unread.", tone: "danger" }],
      rejectedAds: [],
      rejectedAdsEmpty: "",
    };
  }

  const notices: MetaHealthNotice[] = [];
  const snapshot = row.snapshot;
  // A token stands behind what is shown: this server's own, or production's when a copy shows production's reading.
  const connected = tokenPresent || (!production && snapshot !== null);
  if (!connected) {
    notices.push({
      text: snapshot
        ? `Not connected: the Meta token is no longer in place, so nothing new is being read. ${connect}`
        : `Not connected. Phoenix is not reading Meta yet. ${connect}`,
      tone: "warning",
    });
  } else if (row.connection === "refused") {
    notices.push({
      text: `Meta is refusing the Phoenix Marketing token${row.connectionDetail ? `: ${row.connectionDetail}` : "."} What is below is the last reading, not today's.`,
      tone: "danger",
    });
  } else if (row.connection === "never") {
    notices.push({
      text: snapshot
        ? "The token is in place but Meta has not answered a reading yet. The reason is beside each line below."
        : "The token is in place. The first reading arrives with the next hourly check (at 57 minutes past the hour).",
      tone: "neutral",
    });
  }

  if (!snapshot) return { accounts: [], empty: true, followers: [], notices, rejectedAds: [], rejectedAdsEmpty: "" };

  const lastRead = row.lastReadAt ? Date.parse(row.lastReadAt) : Number.NaN;
  if (connected && row.connection === "ok" && Number.isFinite(lastRead) && now - lastRead > META_HEALTH_STALE_MS) {
    notices.push({ text: `The last reading Meta answered is from ${cairoDateTime(row.lastReadAt)}. What is below may be out of date.`, tone: "warning" });
  }

  for (const account of snapshot.accounts) {
    const watched = SATOSLIM_META_AD_ACCOUNTS.find((entry) => entry.id === account.id);
    if (watched?.inUse && account.statusCode !== null && !metaAccountIsRunning(account.statusCode)) {
      notices.push({
        text: `${account.name}, ${watched.main ? "the main account" : "an account the ads run from"}, is ${quoted(metaAccountStatusLine(account.statusCode, account.disableReasonCode))} on Meta. Its ads are not running.`,
        tone: "danger",
      });
    }
  }

  // The dated note about the main account's warnings: under whatever Meta's reading says, until its last end date.
  const main = SATOSLIM_META_AD_ACCOUNTS.find((entry) => entry.main);
  if (main && now < SATOSLIM_META_MAIN_WARNINGS_END_MS) {
    const name = snapshot.accounts.find((account) => account.id === main.id)?.name ?? main.name;
    notices.push({ text: `${name}, the main account, is near restriction on Meta: ${SATOSLIM_META_MAIN_WARNINGS_NOTE}`, tone: "warning" });
  }

  return {
    accounts: snapshot.accounts.map((account) => [
      account.name,
      SATOSLIM_META_AD_ACCOUNTS.find((entry) => entry.id === account.id)?.use ?? "",
      statusCell(account),
      rejectedCell(account),
    ]),
    empty: false,
    followers: [
      [`Facebook page${snapshot.page.name ? ` (${snapshot.page.name})` : ""}`, followersCell(snapshot.page), readCell(snapshot.page)],
      [`Instagram (${snapshot.instagram.name ?? SATOSLIM_META_INSTAGRAM_HANDLE})`, followersCell(snapshot.instagram), readCell(snapshot.instagram)],
    ],
    notices,
    rejectedAds: snapshot.accounts.flatMap((account) =>
      (account.rejectedAds ?? []).map((ad) => [
        ad.name,
        `${ad.campaign ?? "Campaign not given by Meta"}, in ${account.name}`,
        ad.reasons.length > 0 ? ad.reasons.join(" · ") : "Meta gave no reason with it",
      ]),
    ),
    rejectedAdsEmpty: rejectedAdsEmptyWords(snapshot.accounts),
  };
}
