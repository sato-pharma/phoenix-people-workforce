// Market Watch — what regulators abroad say about medicines with our active ingredients.
//
// Three public services with no key: the U.S. Food and Drug Administration (openFDA: recalls), the UK's MHRA (GOV.UK:
// alerts and safety updates) and the European Medicines Agency (its daily files: shortages, safety letters, safety
// reviews). Only an ingredient's public name is sent. Google News and Bing News were read the same day and left out:
// their feeds are for personal use only. World news on our ingredients was measured too: six headlines in two days, all
// thefts of baby milk and aid parcels.

import { describeThrown } from "@/lib/error-monitor/describe-thrown";

import { plainLines, sentences } from "./article";
import { carriesName } from "./names";
import type { StoredReport } from "./types";

const HEADERS = { "user-agent": "drug-notice-reader/1.0" };
const TIMEOUT_MS = 40_000;
const LONGEST_DETAIL = 400;

type Reader = { fetchImpl?: typeof fetch; since: string; pause?: (ms: number) => Promise<unknown> };

async function json<T>(url: string, who: string, { fetchImpl = fetch, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: Pick<Reader, "fetchImpl" | "pause">): Promise<T | null> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetchImpl(url, { cache: "no-store", headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
      // openFDA answers 404 for "nothing found".
      if (response.status === 404) return null;
      // The European agency hands out a few files at a time, then asks for a short rest.
      if (response.status === 429 && attempt < 4) {
        await pause(attempt * 10_000);
        continue;
      }
      if (!response.ok) throw new Error(`${who} answered ${response.status}`);
      return (await response.json()) as T;
    } catch (error) {
      if (attempt >= 3) throw new Error(`${who}: ${describeThrown(error)}`);
      await pause(attempt * 2_000);
    }
  }
}

/** Whole words only: what is over the length ends at its last full word. */
function short(value: string | null | undefined, longest = LONGEST_DETAIL): string {
  // openFDA prints some marks as a stray A-circumflex, with an upside-down question mark after it.
  const clean = (value ?? "").replace(/\u00c2\u00bf?/g, "").replace(/\s+/g, " ").trim();
  if (clean.length <= longest) return clean;
  const room = clean.slice(0, longest);
  const sentence = room.lastIndexOf(". ");
  return sentence > longest / 2 ? room.slice(0, sentence + 1) : room.slice(0, room.lastIndexOf(" ")).replace(/[,;:(]+$/, "");
}

/** "a.) Trokendi XR, 50 mg, 30 Capsules, Rx only, Manufactured by: …" → the product and its pack, before the small print. */
function recalledProduct(description: string): string {
  const name = short(description, 400).replace(/^(?:\(?[a-z0-9]{1,2}[.)]+|o|•)\s+/i, "");
  const end = name.search(/[,;:.\s(]+(?:rx only|manufactured|mfd|made in|distributed|packaged|net wt|ndc|upc|sku|item|lot|intended use|cans sold)\b/i);
  return short(end > 15 ? name.slice(0, end) : name, 160).replace(/[,;:.\s]+$/, "");
}

type FdaRecall = { event_id: string; report_date: string; product_description: string; reason_for_recall: string; recalling_firm: string };

function dashed(day: string): string {
  return `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
}

/** Recalls in the United States of one ingredient, by all its names. A recall lists every strength as its own row, so the rows are joined. */
export async function fetchFdaRecalls(names: readonly string[], reader: Reader): Promise<StoredReport[]> {
  const events = new Map<string, FdaRecall[]>();
  // Written as one field with a list: a field for each name answers "nothing found" once one of them is unknown there.
  const anyName = `product_description:(${names.map((name) => `%22${encodeURIComponent(name)}%22`).join("+OR+")})`;
  for (const kind of ["drug", "food"]) {
    const answer = await json<{ results?: FdaRecall[] }>(`https://api.fda.gov/${kind}/enforcement.json?search=${anyName}&sort=report_date:desc&limit=100`, "The U.S. FDA", reader);
    for (const row of answer?.results ?? []) {
      if (!row.event_id || !/^\d{8}$/.test(row.report_date ?? "") || dashed(row.report_date) < reader.since) continue;
      events.set(row.event_id, [...(events.get(row.event_id) ?? []), row]);
    }
  }
  return [...events].map(([eventId, rows]): StoredReport => {
    const [first] = rows;
    const more = rows.length > 1 ? ` This recall covers ${rows.length} packs.` : "";
    return {
      detail: `${short(first!.reason_for_recall, 300).replace(/[.\s]*$/, ".")}${more}`,
      happenedOn: rows.map((row) => dashed(row.report_date)).sort().at(-1)!,
      id: `fda:${eventId}`,
      kind: "recall",
      maker: short(first!.recalling_firm, 120) || null,
      ongoing: false,
      source: "fda",
      title: recalledProduct(first!.product_description),
      url: `https://www.accessdata.fda.gov/scripts/ires/?Event=${encodeURIComponent(eventId)}`,
    };
  });
}

/** A line of the recalled product, not a sentence that only speaks of the ingredient: a recall of paliperidone names risperidone too. */
const STRENGTH = /\d\s?(?:mg|mcg|micrograms?|g|ml)\b/i;

type GovUkResult = { link: string; title: string; description?: string; public_timestamp: string; format: string };

/** The UK's medicine alerts and safety updates. Its search reads inside the page, so the page must name the ingredient. */
export async function fetchMhraAlerts(term: string, reader: Reader): Promise<StoredReport[]> {
  const query = `filter_format[]=medical_safety_alert&filter_format[]=drug_safety_update&q=${encodeURIComponent(`"${term}"`)}&count=10&order=-public_timestamp&fields=title,description,public_timestamp,link,format`;
  const answer = await json<{ results?: GovUkResult[] }>(`https://www.gov.uk/api/search.json?${query}`, "The UK MHRA", reader);
  const reports: StoredReport[] = [];
  for (const result of answer?.results ?? []) {
    const happenedOn = result.public_timestamp?.slice(0, 10) ?? "";
    // The monthly roundup repeats alerts that are each here on their own.
    if (happenedOn < reader.since || !result.link?.startsWith("/") || /safety roundup/i.test(result.title)) continue;
    let detail = short(result.description);
    if (!carriesName(`${result.title} ${detail}`, [term])) {
      const content = await json<{ details?: { body?: string } }>(`https://www.gov.uk/api/content${result.link}`, "The UK MHRA", reader);
      const line = plainLines(content?.details?.body ?? "").flatMap(sentences).find((item) => STRENGTH.test(item) && carriesName(item, [term]));
      if (!line) continue;
      detail = short(line);
    }
    reports.push({ detail, happenedOn, id: `mhra:${result.link}`, kind: /recall|defect/i.test(result.title) ? "recall" : "safety", maker: null, ongoing: false, source: "mhra", title: short(result.title.replace(/,?\s*EL\s?\(\d+\)A?\/\d+$/, ""), 220), url: `https://www.gov.uk${result.link}` });
  }
  return reports;
}

const EMA_FILES = "https://www.ema.europa.eu/en/documents/report/";
type EmaRow = Record<string, string | undefined>;

/** "10/12/2026" → "2026-12-10" */
function emaDay(value: string | undefined): string | null {
  const day = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value ?? "");
  return day ? `${day[3]}-${day[2]}-${day[1]}` : null;
}

/** Shortages, safety letters and safety reviews in Europe. Each file is the whole list, so it is asked for once. */
export async function fetchEmaReports(terms: readonly string[], reader: Reader): Promise<StoredReport[]> {
  const read = async (file: string) => {
    const answer = await json<EmaRow[] | { data?: EmaRow[] }>(`${EMA_FILES}${file}-output-json-report_en.json`, "The European Medicines Agency", reader);
    const rows = Array.isArray(answer) ? answer : answer?.data;
    if (!rows || rows.length === 0) throw new Error(`The European Medicines Agency's list of ${file} is empty`);
    return rows.filter((row) => (row.category ?? "Human") === "Human");
  };
  const reports: StoredReport[] = [];
  const add = (row: EmaRow, url: string | undefined, days: (string | undefined)[], report: Pick<StoredReport, "kind" | "title" | "detail"> & { ongoing?: boolean }) => {
    const happenedOn = days.map(emaDay).filter((day): day is string => day !== null).sort().at(-1);
    if (!url || !happenedOn || (happenedOn < reader.since && !report.ongoing)) return;
    reports.push({ maker: null, ongoing: false, source: "ema", url, happenedOn, id: `ema:${url.split("/").slice(-2).join("/")}`, ...report });
  };
  for (const row of await read("shortages")) {
    const substance = row.international_non_proprietary_name_inn_or_common_name ?? "";
    if (!carriesName(`${substance} ${row.medicine_affected}`, terms)) continue;
    const ongoing = /ongoing/i.test(row.supply_shortage_status ?? "");
    const forms = [row.pharmaceutical_forms_affected, row.strengths_affected].filter(Boolean).join(", ");
    const until = row.expected_resolution ? ` ${ongoing ? "Expected to end" : "Was expected to end"}: ${row.expected_resolution}.` : "";
    add(row, row.shortage_url, [row.first_published_date, row.last_updated_date], { detail: short(`${substance}${forms ? `, ${forms}` : ""}.${until}`), kind: "shortage", ongoing, title: `The shortage of ${row.medicine_affected} ${ongoing ? "goes on" : "is over"}` });
  }
  await (reader.pause ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))))(4_000);
  for (const row of await read("dhpc")) {
    if (!carriesName(`${row.active_substances} ${row.name_of_medicine}`, terms)) continue;
    add(row, row.dhpc_url, [row.dissemination_date, row.first_published_date], { detail: short([row.dhpc_type, row.regulatory_outcome].filter(Boolean).join(". ")), kind: "safety", title: `Safety letter to doctors: ${row.name_of_medicine}` });
  }
  await (reader.pause ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))))(4_000);
  for (const row of await read("referrals")) {
    if (!carriesName(`${row.international_non_proprietary_name_inn_common_name} ${row.referral_name}`, terms)) continue;
    add(row, row.referral_url, [row.first_published_date, row.last_updated_date], { detail: short(row.current_status ? `Now: ${row.current_status}.` : ""), kind: "safety", title: `European review: ${row.referral_name}` });
  }
  return reports;
}
