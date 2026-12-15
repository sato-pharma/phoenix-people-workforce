// Recruitment — tell the search engines a careers card changed (IndexNow).
//
// SERVER ONLY. After a person's press publishes or closes a card on satopharma.com, one POST to the shared
// IndexNow endpoint tells Bing, Yandex, Seznam, Naver and the other members to recrawl those pages within
// minutes instead of days. Google does not take part; its weekly index check is the Search Console watch.
//
// THE KEY IS PUBLIC BY DESIGN. IndexNow proves ownership by a text file holding the key at the site's root:
// https://satopharma.com/0da78807ad397acb2d72b2362eaf0f70.txt, served by the website repository
// (frontend/public). Until that file is live the endpoint answers 403 and nothing else changes.
//
// IT NEVER FAILS THE PRESS. The card is already up (or closed) when this runs; a ping that is refused, times
// out or throws is logged and forgotten. It runs only after a person's press — never a cron, never a retry.

import { logError } from "@/lib/observability/log";

export const INDEXNOW_KEY = "0da78807ad397acb2d72b2362eaf0f70";
export const INDEXNOW_HOST = "satopharma.com";
export const INDEXNOW_KEY_LOCATION = `https://${INDEXNOW_HOST}/${INDEXNOW_KEY}.txt`;
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
const PING_TIMEOUT_MS = 5_000;
const LOCALES = ["en", "ar"] as const;

/** The careers pages a card's change touches: both careers lists, and both apply forms when the slug is known. */
export function indexNowUrlsFor(slug: string | null): string[] {
  const urls: string[] = LOCALES.map((locale) => `https://${INDEXNOW_HOST}/${locale}/careers`);
  const clean = slug?.trim();
  if (clean) {
    for (const locale of LOCALES) {
      urls.push(`https://${INDEXNOW_HOST}/${locale}/careers/apply?slug=${encodeURIComponent(clean)}`);
    }
  }
  return urls;
}

export type IndexNowResult = { ok: boolean; status: number | null };

/** The request body IndexNow expects. Only satopharma.com addresses are ever sent. */
export function indexNowBody(urls: string[]) {
  const urlList = urls.filter((url) => {
    try {
      return new URL(url).host === INDEXNOW_HOST;
    } catch {
      return false;
    }
  });
  return { host: INDEXNOW_HOST, key: INDEXNOW_KEY, keyLocation: INDEXNOW_KEY_LOCATION, urlList };
}

/** One ping. Never throws: 200 and 202 are accepted, anything else is logged and returned. */
export async function pingIndexNow(urls: string[], fetchImpl: typeof fetch = fetch): Promise<IndexNowResult> {
  const body = indexNowBody(urls);
  if (body.urlList.length === 0) return { ok: false, status: null };
  try {
    const res = await fetchImpl(INDEXNOW_ENDPOINT, {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json; charset=utf-8" },
      method: "POST",
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    const ok = res.status === 200 || res.status === 202;
    if (!ok) {
      logError("IndexNow refused the careers ping", { labels: { event: "indexnow_refused", status: String(res.status) } });
    }
    return { ok, status: res.status };
  } catch (error) {
    logError("IndexNow ping failed", { error, labels: { event: "indexnow_failed" } });
    return { ok: false, status: null };
  }
}
