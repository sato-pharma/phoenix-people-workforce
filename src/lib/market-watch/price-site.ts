// Market Watch — public medicine prices in Egypt, from egyptdwa.com.
//
// Why this site (read 2026-12-27): it lists 29,604 packs, prints the day it recorded every price change, lets every
// reader in (robots.txt), and its terms allow a short quotation with the source named and the page linked. So Phoenix
// keeps only the packs of our own ingredients and the ones Marketing named, never the whole catalogue, and every price on the
// screen links to its page there. dwaprices.com sells its list, so it is not read. Prices are what the site says, not
// the Drug Authority: of twelve packs of ours compared on the day, nine carried the price on our own list and three an
// old one. Only a pack that names its maker is kept: the site's older copies name none, and theirs were the stale ones.

import { describeThrown } from "@/lib/error-monitor/describe-thrown";

import type { PriceChange, StoredPrice } from "./types";

const SITE = "https://egyptdwa.com";
const HEADERS = { "user-agent": "market-news-reader/1.0" };
const TIMEOUT_MS = 25_000;

export function packUrl(id: number): string {
  return `${SITE}/m/${id}`;
}

const ENTITIES: Record<string, string> = { amp: "&", gt: ">", lt: "<", nbsp: " ", quot: '"' };

function text(html: string | undefined): string {
  return (html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/\s+/g, " ")
    .trim();
}

function money(value: string | undefined): number | null {
  const amount = Number((value ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/)?.[0]);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/** "n/a" in a name is the site's own mark for a pack no longer sold. */
const OFF_THE_MARKET = /\(\s*n\s*\/\s*a\b[^)]*\)|cancelled/i;

/** The packs on a results page. */
export function readPacks(html: string): StoredPrice[] {
  const packs: StoredPrice[] = [];
  for (const [card, id] of html.matchAll(/<a href="\/m\/(\d+)" class="[^"]*\bdrug-card\b[\s\S]*?<\/a>/g)) {
    const first = text(/drug-card-name[^>]*>([\s\S]*?)<\/span>/.exec(card)?.[1]);
    const english = text(/drug-card-en[^>]*>([\s\S]*?)<\/bdi>/.exec(card)?.[1]);
    const contents = text(/<small class="text-body-secondary[^>]*>([\s\S]*?)<\/small>/.exec(card)?.[1]);
    const price = money(text(/<b class="text-nowrap">([\s\S]*?)<\/b>/.exec(card)?.[1]));
    if (!first || price === null || !contents.includes(" · ") || OFF_THE_MARKET.test(`${first} ${english}`)) continue;
    const arabic = /[\u0600-\u06ff]/.test(first);
    packs.push({ contents, id: Number(id), name: english || first, nameAr: arabic ? first : "", price });
  }
  return packs;
}

/** The site's log of price changes, the latest first. */
export function readPriceLog(html: string): PriceChange[] {
  const changes: PriceChange[] = [];
  for (const [row] of html.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)) {
    const day = /(\d{2})\/(\d{2})\/(\d{4})/.exec(row);
    const pack = /href="\/m\/(\d+)"[^>]*>([\s\S]*?)<\/a>/.exec(row);
    const prices = /<td[^>]*>([^<]*?جنيه\s*←[\s\S]*?)<\/td>/.exec(row)?.[1]?.split("←");
    const [oldPrice, newPrice] = [money(text(prices?.[0])), money(text(prices?.[1]))];
    if (!day || !pack || oldPrice === null || newPrice === null) continue;
    changes.push({ changedOn: `${day[3]}-${day[2]}-${day[1]}`, itemId: Number(pack[1]), name: text(pack[2]), newPrice, oldPrice });
  }
  return changes;
}

async function page(path: string, fetchImpl: typeof fetch): Promise<string> {
  const response = await fetchImpl(`${SITE}${path}`, { cache: "no-store", headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((error: unknown) => {
    throw new Error(`The price site did not answer (${describeThrown(error)})`);
  });
  if (!response.ok) throw new Error(`The price site answered ${response.status}`);
  return response.text();
}

const PAGES_PER_QUESTION = 8;

/**
 * Every pack the site finds for a name or an ingredient. Its search also offers the nearest names when it finds nothing
 * (a product it does not list brought back cough syrups), so the caller keeps only what concerns a product of ours.
 */
export async function findPacks(asked: string, fetchImpl: typeof fetch = fetch, pause: (ms: number) => Promise<unknown> = async () => undefined): Promise<StoredPrice[]> {
  const packs = new Map<number, StoredPrice>();
  for (let number = 1; number <= PAGES_PER_QUESTION; number += 1) {
    const html = await page(`/search?q=${encodeURIComponent(asked)}&page=${number}`, fetchImpl);
    if (!html.includes('action="/search"')) throw new Error("The price site's search page changed.");
    const before = packs.size;
    for (const pack of readPacks(html)) packs.set(pack.id, pack);
    if (packs.size === before || !html.includes(`page=${number + 1}`)) break;
    await pause(300);
  }
  return [...packs.values()];
}

/** One page of the change log. A page with no change on it is a page that changed its shape. */
export async function fetchPriceLog(number: number, fetchImpl: typeof fetch = fetch): Promise<PriceChange[]> {
  const changes = readPriceLog(await page(`/price-log?page=${number}`, fetchImpl));
  if (changes.length === 0) throw new Error("The price site's change log shows no change.");
  return changes;
}
