// Market Watch — the Egyptian Drug Authority's recall and fake-product notices.
//
// The Authority has no feed and no API, only one page a year with a table: class, number, type, product, and a
// link to the letter. THE ARABIC PAGE IS THE ONE TO READ: on 24 Dec 2026 it held 117 notices and the English one
// 101, a month behind. Its product names are in English letters all the same.

import { todayInCairo } from "@/lib/date-only";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";

import type { ListedNotice, NoticeKind } from "./types";

const SITE = "https://edaegypt.gov.eg";
const SECTION = "/ar/التوعية/منشورات-السحب-والغش-الدوائي-خطابات-التوعية/";
const LIST_PATH = `${SECTION}منشورات-دورية-للسحب-والغش-التجاري/`;
/** Beside its notices the Authority numbers its warning letters, from 1 each year: fake packs of one named medicine. */
const LETTERS_PATH = `${SECTION}خطابات-توعية/`;
/** It says what it is, not whose it is. */
const HEADERS = { "user-agent": "drug-notice-reader/1.0" };
const PAGE_TIMEOUT_MS = 30_000;

export function noticesPageUrl(year: number): string {
  return encodeURI(`${SITE}${LIST_PATH}${year}/`);
}

const ENTITIES: Record<string, string> = { amp: "&", gt: ">", lt: "<", nbsp: " ", quot: '"', rsquo: "’" };

function cellText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/\s+/g, " ")
    .trim();
}

function kindOf(type: string): NoticeKind {
  if (type.includes("سحب")) return "recall";
  return type.includes("غش") ? "fake" : "alert";
}

/** "DiclacAmpoule 75 mg" → "Diclac Ampoule 75 mg": the page loses the space where it changes the font. */
function unglue(product: string): string {
  return product.replace(/([a-z])([A-Z][a-z]{2})/g, "$1 $2").replace(/([A-Za-z]{4})(\d)/g, "$1 $2");
}

/** Every notice in the page's table. `broken` counts rows that link a letter but could not be understood. */
export function readNoticesPage(html: string, year: number): { notices: ListedNotice[]; broken: number } {
  const notices = new Map<string, ListedNotice>();
  let broken = 0;
  for (const [row] of html.matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi)) {
    const link = /href="(\/media\/[^"]+)"/i.exec(row)?.[1];
    if (!link) continue;
    const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) => cellText(match[1]));
    const at = cells.findIndex((cell) => /منشور/.test(cell) && /\d/.test(cell));
    const number = Number(/\(\s*(\d{1,4})\s*\)/.exec(cells[at] ?? "")?.[1]);
    const [type, product] = [cells[at + 1] ?? "", cells[at + 2] ?? ""];
    if (at < 0 || !number || !type || !product) {
      broken += 1;
      continue;
    }
    const recallClass = /^(I{1,3})$/.exec(cells[at - 1] ?? "")?.[1] as ListedNotice["recallClass"] | undefined;
    const id = `${year}-${number}`;
    notices.set(id, { id, kind: kindOf(type), letterUrl: new URL(link, SITE).href, number, product: unglue(product).slice(0, 400), recallClass: recallClass ?? null, year });
  }
  return { broken, notices: [...notices.values()] };
}

/** Every warning letter in its own yearly table: number, month, product, and the link on the number. */
export function readWarningLettersPage(html: string, year: number): ListedNotice[] {
  const letters = new Map<string, ListedNotice>();
  for (const [row] of html.matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi)) {
    const link = /href="((?:https:\/\/(?:www\.)?edaegypt\.gov\.eg)?\/media\/[^"]+)"/i.exec(row)?.[1];
    const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) => cellText(match[1]));
    const number = Number(/\(\s*(\d{1,4})\s*\)/.exec(cells.find((cell) => cell.includes("خطاب")) ?? "")?.[1]);
    const product = cells.at(-1) ?? "";
    if (!link || !number || cells.length < 3 || !product) continue;
    const id = `${year}-A${number}`;
    letters.set(id, { id, kind: "alert", letterUrl: new URL(link, SITE).href, number, product: unglue(product).slice(0, 400), recallClass: null, year });
  }
  return [...letters.values()];
}

/** The year's page. A year that has no page yet is a page with no table, not an error. */
export async function fetchNotices(year: number, fetchImpl: typeof fetch = fetch): Promise<{ notices: ListedNotice[]; broken: number }> {
  const html = await fetchYear(noticesPageUrl(year), fetchImpl);
  return html === null ? { broken: 0, notices: [] } : readNoticesPage(html, year);
}

export async function fetchWarningLetters(year: number, fetchImpl: typeof fetch = fetch): Promise<ListedNotice[]> {
  const html = await fetchYear(encodeURI(`${SITE}${LETTERS_PATH}${year}/`), fetchImpl);
  return html === null ? [] : readWarningLettersPage(html, year);
}

async function fetchYear(url: string, fetchImpl: typeof fetch): Promise<string | null> {
  const response = await fetchImpl(url, { cache: "no-store", headers: HEADERS, signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) }).catch((error: unknown) => {
    throw new Error(`The Drug Authority page did not answer (${describeThrown(error)})`);
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The Drug Authority page answered ${response.status}`);
  return response.text();
}

/** The Cairo day the letter's file was put up, or null when the site does not say. */
export async function letterDate(url: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const response = await fetchImpl(url, { headers: HEADERS, method: "HEAD", signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
    const put = Date.parse(response.headers.get("last-modified") ?? "");
    return response.ok && Number.isFinite(put) ? todayInCairo(new Date(put)) : null;
  } catch {
    return null;
  }
}

export async function fetchLetter(url: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  const response = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`The letter answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
