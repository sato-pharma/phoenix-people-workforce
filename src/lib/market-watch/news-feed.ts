// Market Watch — headlines from GDELT's open article files.
//
// GDELT also has a search address. It refused every request on 24 Dec 2026 (429, from two networks, twelve
// seconds apart), so Phoenix reads the files that search is built from: one compressed list of the world's
// articles for a minute, put up about four times an hour with nothing for the other minutes. There is no index,
// so each minute is asked for by name. Nothing about Phoenix is sent: the filter below runs here.

import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";

import { foldText } from "./fold";
import { newsMentions } from "./names";
import { newsTopic } from "./news-topics";
import type { KeptNews, WatchedProduct } from "./types";

const unzip = promisify(gunzip);

/** This host answers directly; data.gdeltproject.org redirects or answers 404. */
const FILES = "https://storage.googleapis.com/data.gdeltproject.org/gdeltv3/gal/";
const HEADERS = { "user-agent": "market-news-reader/1.0" };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const AT_ONCE = 6;
const TRIES = 3;
/** A minute that still cannot be read a day later never will be: it is passed over, so one bad file stops nothing. */
const GIVE_UP_AFTER_MS = 24 * HOUR;

const EGYPT_SITES =
  /(?:\.eg|youm7\.com|vetogate\.com|shorouknews\.com|masrawy\.com|almasryalyoum\.com|elwatannews\.com|almalnews\.com|elbalad\.news|akhbarelyom\.com|dostor\.org|cairo24\.com|alborsaanews\.com|hapijournal\.com|amwalalghad\.com|elfagr\.org|mobtada\.com|enterprise\.press|enterprisenews\.com|egypttoday\.com|egyptindependent\.com|dailynewsegypt\.com|egyptwindow\.net|alahalygate\.com|elbadil\.com|rosaelyoussef\.com)$/i;

/** Arabic for Egypt and Egyptian, with the letters Arabic joins to the front of a word. */
const EGYPT = /(?:^| )(?:وال|فال|بال|كال|ال|لل|و|ف|ب|ك|ل)?(?:مصر|مصري|مصريه|مصريين)(?: |$)|(?:^| )egypt/u;

type Article = { date?: string; url?: string; domain?: string; outletName?: string; title?: string; desc?: string; lang?: string };

/** "… - اليوم السابع" and "… | مصراوي" name the site, not the story. */
export function headlineOnly(title: string, outlet: string | undefined): string {
  const clean = title.replace(/\s+/g, " ").trim();
  const site = foldText(outlet ?? "");
  const last = /^(.*\S)\s+[|•–-]\s+([^|«»"]{2,40})$/u.exec(clean);
  if (last && (foldText(last[2]) === site || foldText(last[2]).length * 2 < foldText(last[1]).length)) return headlineOnly(last[1], outlet);
  const first = /^([^|«»"]{2,40}?)\s+[|•–-]\s+(\S.*)$/u.exec(clean);
  return first && foldText(first[1]) === site ? first[2] : clean;
}

/** The article as Phoenix keeps it, or null when it is not about the medicine market in Egypt. */
export function toNews(article: Article, products: readonly WatchedProduct[]): KeptNews | null {
  const { date, domain, lang, title, url } = article;
  if (!title || !url || !date || !domain || (lang !== "ar" && lang !== "en") || !/^https?:\/\//.test(url) || url.length > 2_000 || !Number.isFinite(Date.parse(date))) return null;
  const headline = { about: (article.desc ?? "").replace(/\s+/g, " ").trim().slice(0, 500), language: lang, publishedAt: new Date(date).toISOString(), source: domain.replace(/^www\./, ""), title: headlineOnly(title, article.outletName).slice(0, 400), url };
  if (!EGYPT_SITES.test(headline.source) && !EGYPT.test(foldText(`${headline.title} ${headline.about}`))) return null;
  const topic = newsTopic(headline, newsMentions(headline, products).length > 0);
  return topic ? { ...headline, topic } : null;
}

/** The lines of one file that matter. Most of the world is dropped before anything is parsed. */
export function newsInFile(text: string, products: readonly WatchedProduct[]): KeptNews[] {
  const found: KeptNews[] = [];
  for (const line of text.split("\n")) {
    if (!/"lang": ?"ar"|egypt|\.eg[/"]/i.test(line)) continue;
    let article: Article;
    try {
      article = JSON.parse(line) as Article;
    } catch {
      continue;
    }
    const news = toNews(article, products);
    if (news) found.push(news);
  }
  return found;
}

function fileUrl(at: number): string {
  return `${FILES}${new Date(at).toISOString().replace(/\D/g, "").slice(0, 12)}00.gal.json.gz`;
}

/** Null when there is no file for that minute, which is so for most of them. */
async function readMinute(at: number, fetchImpl: typeof fetch, pause: (ms: number) => Promise<unknown>): Promise<string | null> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetchImpl(fileUrl(at), { cache: "no-store", headers: HEADERS, signal: AbortSignal.timeout(30_000) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`GDELT answered ${response.status}`);
      return (await unzip(Buffer.from(await response.arrayBuffer()))).toString("utf8");
    } catch (error) {
      if (attempt >= TRIES) throw error;
      await pause(attempt * 1_000);
    }
  }
}

export type NewsRead = { news: KeptNews[]; files: number; readUntil: Date; problem: string | null };

/**
 * Everything wanted between two moments, an hour at a time. It stops at the first hour it could not read whole
 * and says how far it got, so the next run goes on from there and no hour is lost quietly.
 */
export async function readNews(input: {
  from: Date;
  to: Date;
  products: readonly WatchedProduct[];
  deadline?: number;
  fetchImpl?: typeof fetch;
  pause?: (ms: number) => Promise<unknown>;
  now?: number;
}): Promise<NewsRead> {
  const { deadline = Infinity, fetchImpl = fetch, now = Date.now(), pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), products } = input;
  const news = new Map<string, KeptNews>();
  const end = Math.floor(input.to.getTime() / MINUTE) * MINUTE;
  let at = Math.floor(input.from.getTime() / MINUTE) * MINUTE;
  let files = 0;
  let problem: string | null = null;
  while (at < end && Date.now() < deadline) {
    const stop = Math.min(at + HOUR, end);
    const minutes = Array.from({ length: (stop - at) / MINUTE }, (_, index) => at + index * MINUTE);
    let failed: string | null = null;
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let minute = minutes.shift(); minute !== undefined; minute = minutes.shift()) {
          try {
            const text = await readMinute(minute, fetchImpl, pause);
            if (text === null) continue;
            files += 1;
            for (const item of newsInFile(text, products)) if (!news.has(item.url)) news.set(item.url, item);
          } catch (error) {
            failed = describeThrown(error).slice(0, 200);
          }
        }
      }),
    );
    if (failed && now - stop < GIVE_UP_AFTER_MS) {
      problem = failed;
      break;
    }
    at = stop;
  }
  return { files, news: [...news.values()], problem, readUntil: new Date(at) };
}
