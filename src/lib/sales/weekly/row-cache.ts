/**
 * In-process cache of the RAW weekly fact rows `loadWeeklyDashboard` pages out of
 * `weekly_sales_rows` — the rows as stored, before live re-pricing and de-cumulation.
 *
 * WHY (2026-10-04 performance review, PERF-002): every weekly page view re-paged the whole validated
 * history — ~35k rows over ~35 round trips — although the rows only change when an upload, delete,
 * retag or alias heal writes them. The figures on screen depend on the whole history (the unfiltered
 * view sums it, the trend and week comparison span every month), so reading FEWER rows would change
 * the numbers; this stops reading the SAME rows again instead.
 *
 * What keeps it correct:
 *   • The key carries the exact batch ids and distributor narrowing of the read, plus each batch's
 *     week/month/distributor stamp — a new, deleted, retagged or re-inserted batch is a new key.
 *   • A generation counter, bumped by every app write path (upload, delete, retag, heal). A heal
 *     rewrites rows inside the SAME batches, which the key alone cannot see.
 *   • A 60 s lifetime as the backstop for writes the app never sees (the direct-order trigger, direct
 *     SQL) — the same window the vacation report rows already use.
 *   • A read of FEWER uploads than an entry already holds is cut out of that entry (25 Dec 2026): the
 *     portal's "last month" comparison read 12,661 rows again right after the whole history had them. The
 *     cut keeps the entry's own age, so nothing is ever served past its 60 s.
 *   • Re-pricing from the Product Master stays per call in the service, so a price edit still shows
 *     at once; and every read hands back COPIES, because that re-pricing mutates `salesValue` in place.
 *
 * One Railway replica, so an in-process cache is coherent. Bounded: a few entries and a total row
 * budget; a read larger than the whole budget is served but not stored.
 *
 * KEPT UNTIL THEY CHANGE (26 Dec 2026, "Make it faster"). Sixty seconds never helped a manager: on production
 * 15 of 15 opens read the whole history again, 4.5 to 27 s each, because the opens are minutes apart. The
 * database now says what changed: phx_weekly_sales_upload_stamps() gives every uploaded sheet a stamp that
 * moves with any write to its rows, whoever makes it. The rows are held sheet by sheet, each beside the stamp
 * asked for BEFORE it was read, and a sheet is read again only when its stamp has moved
 * (getOrReadWeeklyUploads). A write that lands during a read leaves the older stamp on those rows, so the next
 * open reads that sheet again. With no stamps (the question failed), everything above applies as before.
 *
 * 🔴 ONE MEMORY FOR THE WHOLE SERVER, ON globalThis. The App Router gives each page and each route its own copy
 * of this module, so while the memory was a plain variable the page and its data route each held the history, and
 * an upload, which runs in a route of its own, never cleared the page's.
 */

import { invalidateWeeklyStockCache } from "@/lib/dashboard/invalidation";
import { inWeeklyWalkOrder } from "@/lib/sales/weekly/row-read-plan";

export const WEEKLY_ROW_CACHE_TTL_MS = 60_000;
// Eight since 26 Dec 2026: one memory now serves every weekly page and route, and each month a page compares with
// is an entry of its own. The row budget below still bounds them all.
export const WEEKLY_ROW_CACHE_MAX_ENTRIES = 8;
// Measured 2026-10-04 on production data: the full validated history is 52,895 rows and holds 30.9 MB
// of heap once cached (~600 bytes a row). Most views share that ONE entry — the key never includes
// the viewer — so the budget is set across all entries, ~70 MB at most, with headroom for growth.
// 25 Dec 2026: the history is 86,244 rows and grows by about 11,000 a month. At 120,000 it would soon have
// passed the budget on its own and never been kept, so every open would read it all again. ~120 MB at most.
export const WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL = 200_000;

/** How long one answer to "what changed?" is shared: one open asks twice, and nine people can open at once. */
export const WEEKLY_STAMPS_SHARED_MS = 2_000;

type CacheEntry<Row> = { rows: Row[]; ids?: number[]; pages: number; storedAt: number; generation: number };

/** Every uploaded sheet that holds rows, and its stamp. A sheet that is not here holds none. */
export type WeeklyUploadStamps = ReadonlyMap<string, string>;

type HeldUpload<Row> = { stamp: string | undefined; rows: Row[]; ids: number[] };
type HeldUploads<Row> = Map<string, HeldUpload<Row>>;
type UploadRead = { size: number; answer: Promise<HeldUploads<unknown>> };

type WeeklyRowMemory = {
  entries: Map<string, CacheEntry<unknown>>;
  inFlight: Map<string, Promise<{ rows: unknown[]; pages: number; source: object }>>;
  /** One sheet's rows as stored, by upload id, least recently used first. */
  uploads: HeldUploads<unknown>;
  uploadsInFlight: Map<string, UploadRead>;
  sharedStamps: { askedAt: number; answer: Promise<WeeklyUploadStamps | null> } | null;
  generation: number;
};

const MEMORY_KEY = Symbol.for("phoenix.weeklyRows");

function weeklyRowMemory(): WeeklyRowMemory {
  const holder = globalThis as unknown as Record<symbol, WeeklyRowMemory | undefined>;
  return (holder[MEMORY_KEY] ??= {
    entries: new Map(),
    inFlight: new Map(),
    uploads: new Map(),
    uploadsInFlight: new Map(),
    sharedStamps: null,
    generation: 0,
  });
}

const memory = weeklyRowMemory();
const { entries, inFlight, uploads, uploadsInFlight } = memory;

/** Called by every app path that writes weekly rows or batches. */
export function bumpWeeklyRowsGeneration(reason: string): void {
  memory.generation += 1;
  entries.clear();
  // The held sheets stay: their stamps say which of them this write touched. Only the shared answer goes, so
  // the person who made the change sees it on his next screen.
  memory.sharedStamps = null;
  // The remembered Weekly Stock payloads (stock-dashboard-service.ts) are built from these rows, so the
  // same writes drop them (2 Nov 2026). Best-effort, as every tag bust is.
  invalidateWeeklyStockCache(reason);
}

export function weeklyRowCacheKey(input: {
  batches: ReadonlyArray<{ id: unknown; week_start?: unknown; cycle_month?: unknown; distributor_code?: unknown }>;
  batchIds: readonly string[];
  distributorCodes: readonly string[] | null;
}): string {
  const wanted = new Set(input.batchIds);
  const stamps = input.batches
    .filter((batch) => wanted.has(String(batch.id)))
    .map((batch) =>
      [String(batch.id), String(batch.week_start ?? ""), String(batch.cycle_month ?? ""), String(batch.distributor_code ?? "")].join("|"),
    )
    .sort();
  const distributors = input.distributorCodes ? [...input.distributorCodes].sort().join(",") : "*";
  return `${stamps.join(";")}#${distributors}`;
}

export type WeeklyRowCacheResult<Row> = {
  /** The caller's own copies, made the first time it asks: a viewer served from derived-rows.ts never does. */
  readonly rows: Row[];
  /** How many rows, without copying them. */
  count: number;
  pages: number;
  /** "cut" = put together from sheets already in memory, with no request. */
  cache: "hit" | "cut" | "miss";
  /**
   * Which load these rows are copies of — the same object for every read of one cache entry, a new one
   * whenever the entry is replaced. derived-rows.ts keys its once-per-load work on it. Never handed out.
   */
  source: object;
};

/**
 * Serve the rows for `key` from memory when fresh, else run `load` once — concurrent callers with the
 * same key share that one load. Rows are always returned as fresh shallow copies.
 */
export async function getOrLoadWeeklyRows<Row extends object>(
  key: string,
  load: () => Promise<{ rows: Row[]; ids?: number[]; pages: number }>,
  now: () => number = Date.now,
  /** The uploads this read asks for, in its own order. With it, a bigger entry that holds them all can answer. */
  batchIds?: readonly string[],
): Promise<WeeklyRowCacheResult<Row>> {
  const fullKey = `${memory.generation}::${key}`;
  const cached = entries.get(fullKey) as CacheEntry<Row> | undefined;
  if (cached && cached.generation === memory.generation && now() - cached.storedAt < WEEKLY_ROW_CACHE_TTL_MS) {
    // Re-insert so the Map's order stays least-recently-used first.
    entries.delete(fullKey);
    entries.set(fullKey, cached);
    return handOut(cached.rows, 0, "hit");
  }
  if (cached) entries.delete(fullKey);

  const cut = batchIds ? cutFromBiggerEntry<Row>(key, batchIds, now()) : null;
  if (cut) {
    keep(fullKey, cut as CacheEntry<unknown>);
    return handOut(cut.rows, 0, "cut");
  }

  let pending = inFlight.get(fullKey) as Promise<{ rows: Row[]; pages: number; source: object }> | undefined;
  if (!pending) {
    const startedGeneration = memory.generation;
    pending = load().then((result) => {
      // A write that landed while this load ran may not be in these rows — serve them, never keep them.
      if (startedGeneration === memory.generation && result.rows.length <= WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL) {
        const stored = copyRows(result.rows);
        keep(fullKey, { rows: stored, ids: result.ids, pages: result.pages, storedAt: now(), generation: memory.generation });
        // The stored copy is the entry later hits read, so it is the source every reader of this entry shares.
        return { ...result, source: stored };
      }
      return { ...result, source: result.rows };
    });
    inFlight.set(fullKey, pending as Promise<{ rows: unknown[]; pages: number; source: object }>);
    pending.then(
      () => inFlight.delete(fullKey),
      () => inFlight.delete(fullKey),
    );
  }
  const result = await pending;
  return handOut(result.rows, result.pages, "miss", result.source);
}

function handOut<Row extends object>(
  rows: readonly Row[],
  pages: number,
  cache: WeeklyRowCacheResult<Row>["cache"],
  source: object = rows,
): WeeklyRowCacheResult<Row> {
  let copies: Row[] | null = null;
  return {
    get rows() {
      return (copies ??= copyRows(rows));
    },
    count: rows.length,
    pages,
    cache,
    source,
  };
}

/**
 * What the database says each sheet's stamp is now, or null when it could not say. `ask` is
 * phx_weekly_sales_upload_stamps(), which answers { upload id: stamp }.
 */
export async function readWeeklyUploadStamps(
  ask: () => Promise<unknown>,
  now: () => number = Date.now,
): Promise<WeeklyUploadStamps | null> {
  if (memory.sharedStamps && now() - memory.sharedStamps.askedAt < WEEKLY_STAMPS_SHARED_MS) return memory.sharedStamps.answer;
  const mine = {
    askedAt: now(),
    answer: ask().then(
      (answer) => {
        if (!answer || typeof answer !== "object" || Array.isArray(answer)) return null;
        return new Map(Object.entries(answer).map(([id, stamp]) => [id, String(stamp)]));
      },
      () => null,
    ),
  };
  memory.sharedStamps = mine;
  const stamps = await mine.answer;
  // An answer that failed is never shared: the next open asks again.
  if (!stamps && memory.sharedStamps === mine) memory.sharedStamps = null;
  return stamps;
}

/**
 * The rows of `batchIds`, in the walk's own order, from the sheets in memory; `read` is asked only for the sheets
 * that are not there or whose stamp has moved. `stamps` must have been asked for before this call.
 *
 * null when a distributor narrowing would need sheets that are not in memory: that read is small on its own, so
 * the caller makes it as it always did instead of fetching whole sheets it will not show.
 */
export async function getOrReadWeeklyUploads<Row extends { batchId: string; distributorCode: string }>(input: {
  key: string;
  batchIds: readonly string[];
  distributorCodes: readonly string[] | null;
  stamps: WeeklyUploadStamps;
  read: (batchIds: string[]) => Promise<{ rows: Row[]; ids: number[]; pages: number }>;
}): Promise<WeeklyRowCacheResult<Row> | null> {
  const { batchIds, stamps } = input;
  // An empty list narrows nothing, as in the read itself.
  const narrowing = input.distributorCodes?.length ? new Set(input.distributorCodes) : null;

  // The same sheets with the same stamps: the rows, their order and all the work done on them are still right.
  const entryKey = `held::${input.key}::${batchIds.map((id) => `${id}=${stamps.get(id) ?? ""}`).sort().join(";")}`;
  const known = entries.get(entryKey) as CacheEntry<Row> | undefined;
  if (known) {
    entries.delete(entryKey);
    entries.set(entryKey, known as CacheEntry<unknown>);
    return handOut(known.rows, 0, "hit");
  }

  const ready: HeldUploads<Row> = new Map();
  const needed: string[] = [];
  for (const id of batchIds) {
    const held = uploads.get(id) as HeldUpload<Row> | undefined;
    if (held && held.stamp === stamps.get(id)) {
      ready.set(id, held);
      // Used now, so it moves to the young end and is the last to be let go.
      uploads.delete(id);
      uploads.set(id, held as HeldUpload<unknown>);
    } else needed.push(id);
  }
  if (narrowing && needed.length > 0) return null;

  // Share a read that is already on its way, unless it is much bigger than what is wanted here: one month must
  // not wait for the whole history.
  const waits = new Set<Promise<HeldUploads<Row>>>();
  const missing = needed.filter((id) => {
    const onItsWay = uploadsInFlight.get(flightKey(id, stamps));
    if (!onItsWay || onItsWay.size > needed.length * 2) return true;
    waits.add(onItsWay.answer as Promise<HeldUploads<Row>>);
    return false;
  });
  let pages = 0;
  if (missing.length > 0) {
    const answer = input.read(missing).then((result) => {
      pages = result.pages;
      return holdUploads(missing, result, stamps);
    });
    const reading: UploadRead = { size: missing.length, answer: answer as Promise<HeldUploads<unknown>> };
    for (const id of missing) uploadsInFlight.set(flightKey(id, stamps), reading);
    const landed = () => {
      for (const id of missing) {
        if (uploadsInFlight.get(flightKey(id, stamps)) === reading) uploadsInFlight.delete(flightKey(id, stamps));
      }
    };
    answer.then(landed, landed);
    waits.add(answer);
  }
  for (const arrived of await Promise.all(waits)) for (const [id, upload] of arrived) ready.set(id, upload);

  const rows: Row[] = [];
  const ids: number[] = [];
  for (const id of batchIds) {
    const upload = ready.get(id);
    upload?.rows.forEach((row, at) => {
      if (narrowing && !narrowing.has(row.distributorCode)) return;
      rows.push(row);
      ids.push(upload.ids[at]);
    });
  }
  const ordered = inWeeklyWalkOrder(rows, ids, batchIds).rows;
  if (batchIds.every((id) => stamps.has(id))) keep(entryKey, { rows: ordered, pages: 0, storedAt: 0, generation: memory.generation });
  return handOut(ordered, pages, pages > 0 ? "miss" : "cut");
}

function flightKey(id: string, stamps: WeeklyUploadStamps): string {
  return `${id}@${stamps.get(id) ?? ""}`;
}

/** Split one read into its sheets, keep each beside its stamp, and let go of what is gone or over the budget. */
function holdUploads<Row extends { batchId: string }>(
  asked: readonly string[],
  result: { rows: Row[]; ids: number[] },
  stamps: WeeklyUploadStamps,
): HeldUploads<Row> {
  const read: HeldUploads<Row> = new Map(asked.map((id) => [id, { stamp: stamps.get(id), rows: [], ids: [] }]));
  result.rows.forEach((row, at) => {
    const upload = read.get(row.batchId);
    upload?.rows.push(row);
    upload?.ids.push(result.ids[at]);
  });
  for (const [id, upload] of read) {
    uploads.delete(id);
    // A sheet the stamps do not name was added after they were asked for: served now, read again next time.
    if (upload.stamp !== undefined) uploads.set(id, upload as HeldUpload<unknown>);
  }
  let held = 0;
  for (const [id, upload] of uploads) {
    if (stamps.has(id)) held += upload.rows.length;
    else uploads.delete(id);
  }
  for (const [id, upload] of uploads) {
    if (held <= WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL) break;
    uploads.delete(id);
    held -= upload.rows.length;
  }
  return read;
}

/** Store an entry, then drop the least recently used until both the entry count and the row budget fit. */
function keep(fullKey: string, entry: CacheEntry<unknown>): void {
  entries.set(fullKey, entry);
  while (entries.size > WEEKLY_ROW_CACHE_MAX_ENTRIES || cachedRowCount() > WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/** What weeklyRowCacheKey wrote: each upload with its week, month and distributor, and the distributor narrowing. */
function readKey(key: string): { stamps: string[]; distributors: string } {
  const at = key.lastIndexOf("#");
  return { stamps: key.slice(0, at).split(";"), distributors: key.slice(at + 1) };
}

/**
 * The rows of `batchIds` out of a fresh entry that holds every one of them, under the same distributor
 * narrowing and with the same week, month and distributor on each upload; null when there is none. In the
 * order a read of these uploads alone would give, and as old as the entry they came from.
 */
function cutFromBiggerEntry<Row extends object>(key: string, batchIds: readonly string[], at: number): CacheEntry<Row> | null {
  const asked = readKey(key);
  for (const [heldKey, held] of entries as Map<string, CacheEntry<Row>>) {
    if (!held.ids || held.generation !== memory.generation || at - held.storedAt >= WEEKLY_ROW_CACHE_TTL_MS) continue;
    const has = readKey(heldKey.slice(heldKey.indexOf("::") + 2));
    if (has.distributors !== asked.distributors) continue;
    const stamps = new Set(has.stamps);
    if (!asked.stamps.every((stamp) => stamps.has(stamp))) continue;
    const wanted = new Set(batchIds);
    const rows: (Row & { batchId: string })[] = [];
    const ids: number[] = [];
    held.rows.forEach((row, index) => {
      const own = row as Row & { batchId: string };
      if (!wanted.has(own.batchId)) return;
      rows.push(own);
      ids.push(held.ids![index]);
    });
    // The entry was just used: move it to the young end, so keeping the cut never pushes it out.
    entries.delete(heldKey);
    entries.set(heldKey, held as CacheEntry<unknown>);
    return { ...inWeeklyWalkOrder(rows, ids, batchIds), pages: 0, storedAt: held.storedAt, generation: memory.generation };
  }
  return null;
}

function cachedRowCount(): number {
  let total = 0;
  for (const entry of entries.values()) total += entry.rows.length;
  return total;
}

function copyRows<Row extends object>(rows: readonly Row[]): Row[] {
  return rows.map((row) => ({ ...row }));
}

/** Test-only: empty the cache and the in-flight table. */
export function _resetWeeklyRowCache(): void {
  entries.clear();
  inFlight.clear();
  uploads.clear();
  uploadsInFlight.clear();
  memory.sharedStamps = null;
  memory.generation = 0;
}
