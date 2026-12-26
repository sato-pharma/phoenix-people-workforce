/**
 * The pharmacy register: the outside sources that speak about a waiting pair, read and kept (owner, 26 Dec 2026).
 *
 * Google is asked for place ids alone, the search it gives free, and each address once: an id may be kept for good. The
 * public lists are read again once a month. 🔴 Neither ever fails a run: what could not be read stays as it was.
 */

import { googleAddressIds } from "@/lib/google-maps/server";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { logWarning } from "@/lib/observability/log";
import { DIRECTORIES, DIRECTORY_DAYS, DIRECTORY_FEWEST_SHARE, DIRECTORY_SOURCES, readDirectory, type DirectoryEntry, type DirectorySource } from "@/lib/pharmacy-register/directories";
import { fetchAllRows, fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin, toQueryError } from "@/lib/supabase/server";

type Row = Record<string, unknown>;
const text = (value: unknown) => String(value ?? "").trim();

// ── Google ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The ids Google gave, by the words it was asked. */
export async function loadAddressPlaces(): Promise<Map<string, string[]>> {
  const rows = await fetchAllRows<Row>(() => getSupabaseAdmin().from("pharmacy_register_address_places").select("words, place_ids"), "words");
  return new Map(rows.map((row) => [text(row.words), (row.place_ids ?? []) as string[]]));
}

/** 500 a minute: the key's own limit is 600, and the rest of Phoenix asks with the same key. */
const ASK_EVERY_MS = 120;
const ASKED_AT_ONCE = 8;

/** Asks what is not held yet, `most` at the most, keeps the answers and adds them to `places`. */
export async function askGoogleForAddresses(words: Iterable<string>, places: Map<string, string[]>, most: number): Promise<{ asked: number; waiting: number }> {
  const all = [...new Set(words)].filter((asked) => asked && !places.has(asked));
  const now = all.slice(0, most);
  const answered: Array<{ words: string; place_ids: string[] }> = [];
  const started = Date.now();
  let [at, refused] = [0, 0];
  await Promise.all(
    Array.from({ length: ASKED_AT_ONCE }, async () => {
      // Forty refusals are a limit reached or a key that no longer answers: the rest waits for the next night.
      while (at < now.length && refused < 40) {
        const turn = at++;
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, started + turn * ASK_EVERY_MS - Date.now())));
        const found = await googleAddressIds(now[turn]);
        if (found) answered.push({ words: now[turn], place_ids: found });
        else refused += 1;
      }
    }),
  );
  for (let from = 0; from < answered.length; from += 500) {
    const { error } = await getSupabaseAdmin().from("pharmacy_register_address_places").upsert(answered.slice(from, from + 500), { onConflict: "words" });
    if (error) throw toQueryError(error);
  }
  for (const { words: asked, place_ids: ids } of answered) places.set(asked, ids);
  return { asked: answered.length, waiting: all.length - answered.length };
}

// ── The public lists ────────────────────────────────────────────────────────────────────────────────────────────────

export async function loadDirectoryEntries(): Promise<Array<DirectoryEntry & { source: DirectorySource }>> {
  const rows = await fetchAllRowsKeyset<Row>(() => getSupabaseAdmin().from("pharmacy_register_directory_entries").select("id, source, pharmacy_name, place, address").is("gone_at", null), {
    cursorColumn: "id",
    cursorOf: (row) => row.id as number,
    pageSize: 5000,
  });
  return rows.map((row) => ({ source: text(row.source) as DirectorySource, name: text(row.pharmacy_name), place: text(row.place), address: text(row.address) }));
}

const PAGE_WAIT_MS = 30_000;
/** A page in the letters it says it is written in: one of the lists is not in UTF-8 and does not tell the browser. */
async function readPage(address: string): Promise<string> {
  const response = await fetch(address, { cache: "no-store", headers: { Accept: "text/html" }, signal: AbortSignal.timeout(PAGE_WAIT_MS) });
  if (!response.ok) throw new Error(`The page answered ${response.status}`);
  const bytes = await response.arrayBuffer();
  const start = new TextDecoder("latin1").decode(bytes.slice(0, 4096));
  const said = /charset=["']?([\w-]+)/i.exec(response.headers.get("content-type") ?? "")?.[1] ?? /charset=["']?([\w-]+)/i.exec(start)?.[1] ?? "utf-8";
  return new TextDecoder(said).decode(bytes);
}

/** Keeps a list read whole. One that came back far shorter than what is held was cut or has changed its shape. */
export async function saveDirectory(source: DirectorySource, entries: ReadonlyArray<DirectoryEntry>, held: number): Promise<number> {
  if (entries.length === 0 || entries.length < held * DIRECTORY_FEWEST_SHARE) throw new Error(`${entries.length} pharmacies were read where ${held} are held`);
  const { data, error } = await getSupabaseAdmin().rpc("phx_pharmacy_register_directory_save", { p_source: source, p_entries: entries });
  if (error) throw toQueryError(error);
  return Number(data);
}

const A_DAY_MS = 24 * 60 * 60 * 1000;

/** Reads again each list whose month is over; one that failed is tried again the next night. */
export async function refreshDirectories(now = Date.now()): Promise<number> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.from("pharmacy_register_directories").select("source, entry_count, read_at");
  if (error) throw toQueryError(error);
  const held = new Map(((data ?? []) as Row[]).map((row) => [text(row.source), row]));
  const due = DIRECTORY_SOURCES.filter((source) => {
    const readAt = Date.parse(text(held.get(source)?.read_at));
    return DIRECTORIES[source].pages.length > 0 && !(now - readAt < DIRECTORY_DAYS * A_DAY_MS);
  });
  const read = await Promise.all(
    due.map(async (source) => {
      try {
        await saveDirectory(source, readDirectory(source, await Promise.all(DIRECTORIES[source].pages.map(readPage))), Number(held.get(source)?.entry_count ?? 0));
        return 1;
      } catch (problem) {
        logWarning("A public list of pharmacies was not read", { error: problem, labels: { event: "pharmacy_directory_not_read", source } });
        await admin.from("pharmacy_register_directories").update({ tried_at: new Date(now).toISOString(), problem: describeThrown(problem).slice(0, 300) }).eq("source", source);
        return 0;
      }
    }),
  );
  return read.reduce<number>((sum, one) => sum + one, 0);
}
