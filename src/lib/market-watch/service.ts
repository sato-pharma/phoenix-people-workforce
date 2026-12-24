// Market Watch — every read and write of its four tables. Service role only: each caller is a page or a route that
// has already asserted `marketing_functions`, or the job behind the cron secret.

import { writeAuditLog } from "@/lib/admin/audit";
import type { AccessContext } from "@/lib/auth/permissions";
import { assertTestAccountWriteIsDryRun } from "@/lib/auth/test-dry-run";
import { listWatches } from "@/lib/clinical-trials/service";
import { todayInCairo } from "@/lib/date-only";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { hrIdForStorage } from "@/lib/hr-id";
import { logStructured } from "@/lib/observability/log";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { fetchLetter, fetchNotices, letterDate } from "./authority-page";
import { readLetter } from "./letter";
import { readNews } from "./news-feed";
import { buildNoticeBoard, isOwnDay, readFilters, weekStories, weeksWithNews, withMentions, type MarketFilters, type NewsRow, type NoticeBoard, type NoticeRow } from "./rules";
import { MarketWatchError, type ListedNotice, type StoredNews, type StoredNotice, type WatchedProduct } from "./types";

const NOTICE_COLUMNS = "id, year, number, kind, recall_class, product, letter_url, published_on, issued_month, maker, batches, expiry, reason, letter_read_at, letter_tries";
const NEWS_COLUMNS = "url, title, about, source, language, topic, published_at";
const HOUR = 3_600_000;
/** GDELT puts a minute's file up late now and then, so the last three quarters of an hour wait for the next run. */
const NEWS_SETTLES_MS = 45 * 60_000;
/** One run reads at most this much news: a job that was down for days catches up over a few runs. */
const NEWS_PER_RUN_MS = 26 * HOUR;
const LETTERS_PER_RUN = 10;
const LETTER_TRIES = 5;
/** The screen keeps half a year of news weeks to pick from. */
const NEWS_WEEKS_SHOWN = 26;

type NoticeDb = {
  id: string;
  year: number;
  number: number;
  kind: StoredNotice["kind"];
  recall_class: StoredNotice["recallClass"];
  product: string;
  letter_url: string;
  published_on: string | null;
  issued_month: string | null;
  maker: string | null;
  batches: string | null;
  expiry: string | null;
  reason: string | null;
  letter_read_at: string | null;
  letter_tries: number;
};
type NewsDb = { url: string; title: string; about: string; source: string; language: string; topic: StoredNews["topic"]; published_at: string };

function toNotice(row: NoticeDb): StoredNotice {
  return {
    batches: row.batches,
    expiry: row.expiry,
    id: row.id,
    issuedMonth: row.issued_month,
    kind: row.kind,
    letterReadAt: row.letter_read_at,
    letterTries: row.letter_tries,
    letterUrl: row.letter_url,
    maker: row.maker,
    number: row.number,
    product: row.product,
    publishedOn: row.published_on,
    reason: row.reason,
    recallClass: row.recall_class,
    year: row.year,
  };
}

export async function listNotices(): Promise<StoredNotice[]> {
  return (await fetchAllRows<NoticeDb>(() => getSupabaseAdmin().from("drug_authority_notices").select(NOTICE_COLUMNS), "id")).map(toNotice);
}

export async function listNews(sinceIso: string): Promise<StoredNews[]> {
  const rows = await fetchAllRows<NewsDb>(() => getSupabaseAdmin().from("market_news").select(NEWS_COLUMNS).gte("published_at", sinceIso), "url");
  return rows.map(({ published_at: publishedAt, ...row }) => ({ ...row, publishedAt }));
}

export type ProductNames = { watchId: string; productName: string; line: string | null; active: boolean; ownNames: string[]; competitorNames: string[]; ingredients: string[]; updatedAt: string | null };

async function listProductNames(): Promise<{ names: ProductNames[]; leaveOut: Map<string, string[]>; codes: Map<string, string[]> }> {
  const [watches, stored] = await Promise.all([listWatches(), getSupabaseAdmin().from("market_watch_names").select("watch_id, own_names, competitor_names, updated_at")]);
  if (stored.error) throw stored.error;
  const byWatch = new Map(((stored.data ?? []) as { watch_id: string; own_names: string[]; competitor_names: string[]; updated_at: string }[]).map((row) => [row.watch_id, row]));
  return {
    codes: new Map(watches.map((watch) => [watch.id, watch.productCodes])),
    leaveOut: new Map(watches.map((watch) => [watch.id, watch.leaveOutTerms])),
    names: watches.map((watch) => {
      const row = byWatch.get(watch.id);
      return { active: watch.active, competitorNames: row?.competitor_names ?? [], ingredients: watch.ingredientTerms, line: watch.line, ownNames: row?.own_names ?? [], productName: watch.productName, updatedAt: row?.updated_at ?? null, watchId: watch.id };
    }),
  };
}

/** Every product of ours, followed or not: a recall that names one we no longer sell still concerns us. */
export async function listWatchedProducts(): Promise<WatchedProduct[]> {
  const [{ codes, leaveOut, names }, products] = await Promise.all([listProductNames(), getSupabaseAdmin().from("source_of_sales_products").select("product_code, family, line")]);
  if (products.error) throw products.error;
  const rows = ((products.data ?? []) as { product_code: string; family: string; line: string }[]).filter((row) => row.line !== "IGNORE" && row.family.trim().length >= 4);
  const taken = new Set([...codes.values()].flat());
  const followed = names.map((item): WatchedProduct => {
    const own = codes.get(item.watchId) ?? [];
    return {
      // Not followed: it is still ours, but nothing is looked for around it.
      competitorNames: item.active ? item.competitorNames : [],
      ingredients: item.active ? item.ingredients : [],
      leaveOut: leaveOut.get(item.watchId) ?? [],
      ownNames: [...new Set([item.productName, ...rows.filter((row) => own.includes(row.product_code)).map((row) => row.family), ...item.ownNames])],
      productName: item.productName,
      watchId: item.watchId,
    };
  });
  const others = [...new Set(rows.filter((row) => !taken.has(row.product_code)).map((row) => row.family))];
  return [...followed, ...others.map((family): WatchedProduct => ({ competitorNames: [], ingredients: [], leaveOut: [], ownNames: [family], productName: family, watchId: null }))];
}

type ReadState = { source: "notices" | "news"; read_until: string | null; last_read_at: string | null; last_error: string | null };

export async function readStates(): Promise<Record<ReadState["source"], ReadState>> {
  const { data, error } = await getSupabaseAdmin().from("market_watch_reads").select("source, read_until, last_read_at, last_error");
  if (error) throw error;
  const blank = (source: ReadState["source"]): ReadState => ({ last_error: null, last_read_at: null, read_until: null, source });
  const rows = (data ?? []) as ReadState[];
  return { news: rows.find((row) => row.source === "news") ?? blank("news"), notices: rows.find((row) => row.source === "notices") ?? blank("notices") };
}

async function saveState(state: Partial<ReadState> & Pick<ReadState, "source">): Promise<void> {
  const { error } = await getSupabaseAdmin().from("market_watch_reads").upsert(state, { onConflict: "source" });
  if (error) throw error;
}

export type MarketWatchPage = {
  filters: MarketFilters;
  years: number[];
  weeks: string[];
  board: NoticeBoard;
  /** Notices of the last two weeks that name our product or a competitor's. */
  fresh: NoticeRow[];
  stories: NewsRow[];
  names: ProductNames[];
  notices: ReadState;
  news: ReadState;
};

export async function loadMarketWatchPage(params: Record<string, string | string[] | undefined>, now: Date = new Date()): Promise<MarketWatchPage> {
  const today = todayInCairo(now);
  const [stored, news, products, { names }, states] = await Promise.all([
    listNotices(),
    listNews(new Date(now.getTime() - NEWS_WEEKS_SHOWN * 7 * 24 * HOUR).toISOString()),
    listWatchedProducts(),
    listProductNames(),
    readStates(),
  ]);
  const years = [...new Set(stored.map((notice) => notice.year))].sort((left, right) => right - left);
  const weeks = weeksWithNews(news);
  const filters = readFilters(params, years, weeks, today);
  const notices = withMentions(stored, products, today);
  return {
    board: buildNoticeBoard(notices, filters),
    filters,
    fresh: notices.filter((notice) => notice.fresh && notice.mentions.length > 0).sort((left, right) => right.number - left.number),
    names,
    news: states.news,
    notices: states.notices,
    stories: weekStories(news, filters.week, products),
    weeks,
    years,
  };
}

export type NoticesResult = { listed: number; added: number; changed: number; lettersRead: number; lettersLeft: number; problem: string | null };

type Outside = { dryRun?: boolean; fetchImpl?: typeof fetch; now?: Date };

/**
 * Reads the Authority's page, stores what is new or corrected, then reads the letters of the newest notices.
 * Last year's page is read too while Phoenix holds none of it, and in January, when the new page may not exist yet.
 */
export async function refreshNotices({ dryRun = false, fetchImpl = fetch, letters = LETTERS_PER_RUN, now = new Date() }: Outside & { letters?: number } = {}): Promise<NoticesResult> {
  const today = todayInCairo(now);
  const year = Number(today.slice(0, 4));
  const known = new Map((await listNotices()).map((notice) => [notice.id, notice]));
  const holds = (wanted: number) => [...known.values()].some((notice) => notice.year === wanted);
  const january = today.slice(5, 7) === "01";
  const listed: ListedNotice[] = [];
  const broken: string[] = [];
  for (const wanted of january || !holds(year - 1) ? [year, year - 1] : [year]) {
    const page = await fetchNotices(wanted, fetchImpl);
    // A page with nothing on it is a page that changed, except in January before the year's first notice.
    if (page.notices.length === 0 && !(january && wanted === year && !holds(year))) throw new Error(`The Drug Authority's ${wanted} page shows no notice.`);
    if (page.broken > 0) broken.push(`${page.broken} rows of the ${wanted} page could not be understood`);
    listed.push(...page.notices);
  }

  const fresh = listed.filter((notice) => !known.has(notice.id));
  const corrected = listed.filter((notice) => {
    const old = known.get(notice.id);
    return old && (old.product !== notice.product || old.kind !== notice.kind || old.recallClass !== notice.recallClass || old.letterUrl !== notice.letterUrl);
  });
  const result: NoticesResult = { added: fresh.length, changed: corrected.length, lettersLeft: 0, lettersRead: 0, listed: listed.length, problem: broken.join("; ") || null };
  if (dryRun) return result;

  const supabase = getSupabaseAdmin();
  const base = (notice: ListedNotice) => ({ id: notice.id, kind: notice.kind, letter_url: notice.letterUrl, number: notice.number, product: notice.product, recall_class: notice.recallClass, updated_at: now.toISOString(), year: notice.year });
  for (let at = 0; at < fresh.length; at += 6) {
    const rows = await Promise.all(
      fresh.slice(at, at + 6).map(async (notice) => {
        // With no date on the file, a notice that joined a year already held is today's. On the first read it stays unknown.
        const day = (await letterDate(notice.letterUrl, fetchImpl)) ?? (holds(notice.year) ? today : null);
        return { ...base(notice), published_on: day };
      }),
    );
    const { error } = await supabase.from("drug_authority_notices").upsert(rows, { onConflict: "id" });
    if (error) throw error;
  }
  for (const notice of corrected) {
    const again = known.get(notice.id)!.letterUrl === notice.letterUrl ? {} : { letter_read_at: null, letter_tries: 0 };
    const { error } = await supabase.from("drug_authority_notices").update({ ...base(notice), ...again }).eq("id", notice.id);
    if (error) throw error;
  }
  return { ...result, ...(await readLetters(letters, fetchImpl, now)) };
}

/** The newest letters first. A file that cannot be read is tried at a few more runs, then left to its link. */
async function readLetters(limit: number, fetchImpl: typeof fetch, now: Date): Promise<Pick<NoticesResult, "lettersRead" | "lettersLeft">> {
  const supabase = getSupabaseAdmin();
  const waiting = (await listNotices()).filter((notice) => !notice.letterReadAt && notice.letterTries < LETTER_TRIES).sort((left, right) => right.year - left.year || right.number - left.number);
  let read = 0;
  for (const notice of waiting.slice(0, limit)) {
    let change: Record<string, unknown>;
    try {
      const { issuedMonth, ...facts } = await readLetter(await fetchLetter(notice.letterUrl, fetchImpl));
      change = { ...facts, issued_month: issuedMonth, letter_read_at: now.toISOString(), ...(isOwnDay(notice.publishedOn, issuedMonth) ? {} : { published_on: null }) };
      read += 1;
    } catch (error) {
      logStructured("WARNING", "A Drug Authority letter could not be read", { error, labels: { event: "market_watch_letter", notice: notice.id } });
      change = { letter_tries: notice.letterTries + 1 };
    }
    const { error } = await supabase.from("drug_authority_notices").update(change).eq("id", notice.id);
    if (error) throw error;
  }
  return { lettersLeft: waiting.length - read, lettersRead: read };
}

export type NewsResult = { files: number; kept: number; readUntil: string; problem: string | null };

/** Goes on from where the last run stopped, stores what matters, and remembers how far it got. */
export async function refreshNews({ deadlineMs = 150_000, dryRun = false, fetchImpl = fetch, now = new Date() }: Outside & { deadlineMs?: number } = {}): Promise<NewsResult> {
  const [states, products] = await Promise.all([readStates(), listWatchedProducts()]);
  const upTo = now.getTime() - NEWS_SETTLES_MS;
  const from = states.news.read_until ? Date.parse(states.news.read_until) : upTo - 24 * HOUR;
  const to = Math.min(upTo, from + NEWS_PER_RUN_MS);
  const read = await readNews({ deadline: Date.now() + deadlineMs, fetchImpl, from: new Date(from), now: now.getTime(), products, to: new Date(to) });
  let problem = read.problem;
  let readUntil = read.readUntil;
  // Hours with no file at all are not a quiet world. They are read again, unless the gap is already older than one run.
  if (!problem && read.files === 0 && to - from >= 3 * HOUR) {
    problem = "GDELT published no file for these hours.";
    if (to === upTo) readUntil = new Date(from);
  }
  const result: NewsResult = { files: read.files, kept: read.news.length, problem, readUntil: readUntil.toISOString() };
  if (dryRun) return result;
  await saveNews(read.news);
  await saveState({ last_error: problem, last_read_at: now.toISOString(), read_until: result.readUntil, source: "news" });
  return result;
}

export async function saveNews(news: readonly StoredNews[]): Promise<void> {
  for (let at = 0; at < news.length; at += 200) {
    const rows = news.slice(at, at + 200).map(({ publishedAt, ...item }) => ({ ...item, published_at: publishedAt }));
    const { error } = await getSupabaseAdmin().from("market_news").upsert(rows, { onConflict: "url" });
    if (error) throw error;
  }
}

export type MarketRefresh = { notices: NoticesResult | null; news: NewsResult | null; problems: string[] };

/** Both sources, each on its own: one that is down never costs the other. */
export async function refreshMarketWatch(outside: Outside = {}): Promise<MarketRefresh> {
  const now = outside.now ?? new Date();
  const problems: string[] = [];
  const attempt = async <T extends { problem: string | null }>(source: ReadState["source"], label: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      const result = await run();
      if (result.problem) problems.push(`${label}: ${result.problem}`);
      if (!outside.dryRun && source === "notices") await saveState({ last_error: result.problem, last_read_at: now.toISOString(), source });
      return result;
    } catch (error) {
      const reason = describeThrown(error).slice(0, 300);
      problems.push(`${label}: ${reason}`);
      if (!outside.dryRun) await saveState({ last_error: reason, source });
      return null;
    }
  };
  const notices = await attempt("notices", "Drug Authority", () => refreshNotices({ ...outside, now }));
  const news = await attempt("news", "News", () => refreshNews({ ...outside, now }));
  return { news, notices, problems };
}

/** The names one product is known by. They take effect at once, on old notices and old news too. */
export async function saveProductNames(access: AccessContext, input: { watchId: string; ownNames: string[]; competitorNames: string[] }): Promise<void> {
  await assertTestAccountWriteIsDryRun(access);
  const existing = (await listProductNames()).names.find((item) => item.watchId === input.watchId);
  if (!existing) throw new MarketWatchError("That product is no longer on the list. Refresh the page.", 404);
  const { error } = await getSupabaseAdmin()
    .from("market_watch_names")
    .upsert({ competitor_names: input.competitorNames, own_names: input.ownNames, updated_at: new Date().toISOString(), updated_by_hr_id: hrIdForStorage(access.hrId), watch_id: input.watchId }, { onConflict: "watch_id" });
  if (error) throw error;
  await writeAuditLog({
    actorLoginId: access.loginId,
    entityId: input.watchId,
    entityType: "market_watch_names",
    newValues: { competitorNames: input.competitorNames, ownNames: input.ownNames },
    oldValues: { competitorNames: existing.competitorNames, ownNames: existing.ownNames },
    summary: `Changed the names Market Watch looks for around ${existing.productName}`,
  });
}
