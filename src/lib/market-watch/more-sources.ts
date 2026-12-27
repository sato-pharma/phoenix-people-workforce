// Market Watch — prices in Egypt and the regulators abroad, and the run that reads every source (owner, 2026-12-27:
// "find more sources of data"). Each source stands alone: one that is down costs no other, and says so on the screen.

import { todayInCairo } from "@/lib/date-only";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { fetchEmaReports, fetchFdaRecalls, fetchMhraAlerts } from "./abroad";
import { foldText } from "./fold";
import { priceMentions, reportMentions } from "./names";
import { fetchPriceLog, findPacks } from "./price-site";
import { addDays } from "./rules";
import { listWatchedProducts, readArticles, readStates, refreshNews, refreshNotices, saveState, type NewsResult, type NoticesResult, type Outside, type ReadSource } from "./service";
import type { PriceChange, StoredReport, WatchedProduct } from "./types";
import { writtenNamesOf } from "./written-names";

const DAY = 86_400_000;
/** One run asks the price site for this many names, the ones asked longest ago; two runs a day see them all in two. */
const NAMES_PER_RUN = 40;
const ASK_AGAIN_AFTER_MS = 5 * DAY;
/** An ingredient brings every pack made of it, so it is asked each day: a new competitor is seen the day after the site adds it. */
const ASK_INGREDIENT_AFTER_MS = 20 * 3_600_000;
/** The site loaded its old prices in the last days of September 2026: those dates are the load's, not the prices'. */
const LOG_BEGINS = "2026-10-01";
const LOG_PAGES = 4;
/** The regulators abroad are asked once a day, and what they said is kept for two years back. */
const ABROAD_EVERY_MS = 20 * 3_600_000;
const ABROAD_DAYS_BACK = 730;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type More = Outside & { pause?: (ms: number) => Promise<unknown> };

const ARABIC = /[\u0600-\u06ff]/;

/**
 * What to ask the price site: each ingredient, which brings every competitor's pack whether anybody named it or not, and
 * our own and Marketing's names, in English letters: the lists carry each Arabic name beside its English one.
 */
export function namesToPrice(products: readonly WatchedProduct[]): { name: string; daily: boolean }[] {
  const followed = products.filter((product) => product.watchId !== null);
  const written = (names: readonly string[]) => new Set(names.filter((name) => !ARABIC.test(name)).map(foldText).filter((name) => name.length >= 3));
  const daily = written(followed.flatMap((product) => [...product.ingredients, ...writtenNamesOf(product.ingredients).flatMap((item) => item.onPacks.ask)]));
  const others = written(followed.flatMap((product) => [...product.ownNames, ...product.competitorNames]));
  return [...new Set([...daily, ...others])].sort().map((name) => ({ daily: daily.has(name), name }));
}

export type PricesResult = { asked: number; packs: number; changes: number; problem: string | null };

export async function refreshPrices({ dryRun = false, fetchImpl = fetch, now = new Date(), names: limit = NAMES_PER_RUN, pause = wait }: More & { names?: number } = {}): Promise<PricesResult> {
  const supabase = getSupabaseAdmin();
  const changes: PriceChange[] = [];
  for (let page = 1; page <= LOG_PAGES; page += 1) {
    const read = await fetchPriceLog(page, fetchImpl);
    changes.push(...read.filter((change) => change.changedOn >= LOG_BEGINS));
    if (read.at(-1)!.changedOn < LOG_BEGINS) break;
    await pause(500);
  }

  const { data, error } = await supabase.from("market_price_lookups").select("name, read_at");
  if (error) throw error;
  const askedAt = new Map(((data ?? []) as { name: string; read_at: string }[]).map((row) => [row.name, Date.parse(row.read_at)]));
  const products = await listWatchedProducts();
  const due = namesToPrice(products)
    .filter(({ daily, name }) => (askedAt.get(name) ?? 0) < now.getTime() - (daily ? ASK_INGREDIENT_AFTER_MS : ASK_AGAIN_AFTER_MS))
    .sort((left, right) => Number(right.daily) - Number(left.daily) || (askedAt.get(left.name) ?? 0) - (askedAt.get(right.name) ?? 0))
    .slice(0, limit)
    .map(({ name }) => name);

  const packs = new Map<number, Record<string, unknown>>();
  const lookups: Record<string, unknown>[] = [];
  let problem: string | null = null;
  for (const name of due) {
    try {
      const found = (await findPacks(name, fetchImpl, pause)).filter((pack) => priceMentions(pack, products).length > 0);
      for (const { nameAr, ...pack } of found) packs.set(pack.id, { ...pack, name_ar: nameAr, read_at: now.toISOString() });
      lookups.push({ found: found.length, name, read_at: now.toISOString() });
    } catch (thrown) {
      // What was read is kept; the rest are the oldest at the next run.
      problem = describeThrown(thrown).slice(0, 200);
      break;
    }
    await pause(400);
  }
  const result: PricesResult = { asked: lookups.length, changes: changes.length, packs: packs.size, problem };
  if (dryRun) return result;

  const save = async (table: string, rows: Record<string, unknown>[], onConflict: string) => {
    if (rows.length === 0) return;
    const saved = await supabase.from(table).upsert(rows, { onConflict });
    if (saved.error) throw saved.error;
  };
  await save("market_price_changes", changes.map((change) => ({ changed_on: change.changedOn, item_id: change.itemId, name: change.name, new_price: change.newPrice, old_price: change.oldPrice })), "item_id,changed_on,new_price");
  await save("market_prices", [...packs.values()], "id");
  await save("market_price_lookups", lookups, "name");
  return result;
}

export type AbroadResult = { reports: number; problem: string | null };

/** Null when they were asked less than a day ago. */
export async function refreshAbroad({ dryRun = false, fetchImpl = fetch, lastReadAt, now = new Date(), pause = wait }: More & { lastReadAt: string | null }): Promise<AbroadResult | null> {
  if (lastReadAt && now.getTime() - Date.parse(lastReadAt) < ABROAD_EVERY_MS) return null;
  const products = await listWatchedProducts();
  const english = (names: readonly string[]) => [...new Set(names.filter((name) => !ARABIC.test(name)))];
  const terms = [...new Set(products.flatMap((product) => product.ingredients))];
  const reader = { fetchImpl, pause, since: addDays(todayInCairo(now), -ABROAD_DAYS_BACK) };
  const reports = new Map<string, StoredReport>();
  const problems = new Set<string>();
  const keep = async (read: () => Promise<StoredReport[]>) => {
    try {
      // The search also finds the ingredient in passing: bottled water "for infant formula". Only what is about it is kept.
      for (const report of await read()) if (reportMentions(report, products).length > 0) reports.set(report.id, report);
    } catch (thrown) {
      problems.add(describeThrown(thrown).slice(0, 160));
    }
  };
  for (const term of terms) {
    await keep(() => fetchMhraAlerts(term, reader));
    await pause(200);
  }
  for (const product of products.filter((item) => item.watchId !== null && item.ingredients.length > 0)) {
    // The ingredient's own names, never the Egyptian packs of it: nothing abroad is called that.
    await keep(() => fetchFdaRecalls(english([...product.ingredients, ...writtenNamesOf(product.ingredients).flatMap((written) => written.names)]), reader));
    await pause(200);
  }
  await keep(() => fetchEmaReports(english([...terms, ...writtenNamesOf(terms).flatMap((written) => written.names)]), reader));
  const result: AbroadResult = { problem: [...problems].slice(0, 3).join("; ") || null, reports: reports.size };
  if (dryRun || reports.size === 0) return result;
  const rows = [...reports.values()].map(({ happenedOn, ...report }) => ({ ...report, happened_on: happenedOn, updated_at: now.toISOString() }));
  const { error } = await getSupabaseAdmin().from("market_reports").upsert(rows, { onConflict: "id" });
  if (error) throw error;
  return result;
}

export type MarketRefresh = {
  notices: NoticesResult | null;
  news: NewsResult | null;
  articles: { read: number; failed: number } | null;
  prices: PricesResult | null;
  abroad: AbroadResult | null;
  problems: string[];
};

/** Every source, each on its own: one that is down never costs another. */
export async function refreshMarketWatch(outside: More = {}): Promise<MarketRefresh> {
  const now = outside.now ?? new Date();
  const problems: string[] = [];
  const attempt = async <T extends { problem: string | null }>(source: ReadSource, label: string, run: () => Promise<T | null>): Promise<T | null> => {
    try {
      const result = await run();
      if (result?.problem) problems.push(`${label}: ${result.problem}`);
      // The news keeps its own state, with how far it read.
      if (result && !outside.dryRun && source !== "news") await saveState({ last_error: result.problem, last_read_at: now.toISOString(), source });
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
  let articles: MarketRefresh["articles"] = null;
  if (!outside.dryRun) {
    try {
      articles = await readArticles({ fetchImpl: outside.fetchImpl, now });
    } catch (error) {
      problems.push(`Articles: ${describeThrown(error).slice(0, 200)}`);
    }
  }
  const prices = await attempt("prices", "Prices", () => refreshPrices({ ...outside, now }));
  const abroad = await attempt("abroad", "Abroad", async () => refreshAbroad({ ...outside, lastReadAt: (await readStates()).abroad.last_read_at, now }));
  return { abroad, articles, news, notices, prices, problems };
}
