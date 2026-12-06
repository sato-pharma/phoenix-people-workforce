/**
 * Production Planner — what a stock report actually stores.
 *
 * ── The owner's ruling, 2026-10-06 ──────────────────────────────────────────────────────────────
 *
 * He had 43 kg of ivy extract at EGPI, supplied 100 kg more, recorded it as a **Delivery** of 100,
 * and the planner then read **100 kg** instead of 143. Nothing was lost — every report is appended
 * and the newest one IS the current figure — but the one source whose plain meaning is "how much I
 * sent" was being stored as "what the balance is now".
 *
 * Asked which way it should read, he chose: **a delivery ADDS**. So `delivery` is the single
 * movement source — he types what he sent and the balance goes up by it — and `factory_report`,
 * `own_count` and `adjustment` stay what they have always been: a balance somebody counted, stored
 * exactly as typed.
 *
 * ── Why the arithmetic lives here and not in the service ────────────────────────────────────────
 *
 * So it can be tested without a database, and so the screen can show the same sum before saving
 * that the service will store. `tests/production-planning-stock-delivery.test.ts` pins both halves.
 */

/** Every value the `prodplan_stock_entries.source` CHECK allows, in the order the form lists them. */
export const STOCK_SOURCES = ["factory_report", "own_count", "delivery", "adjustment"] as const;

export type StockSource = (typeof STOCK_SOURCES)[number];

/** The one source that means a movement rather than a count. */
export const STOCK_MOVEMENT_SOURCE: StockSource = "delivery";

export function isStockSource(value: unknown): value is StockSource {
  return typeof value === "string" && (STOCK_SOURCES as readonly string[]).includes(value);
}

/**
 * Is this source a movement (added to what is held) rather than a balance (stored as typed)?
 *
 * Deliberately a function over the constant rather than `=== "delivery"` scattered about: the
 * service, the screen and the test all have to agree, and a second spelling is how they stop
 * agreeing.
 */
export function isStockMovement(source: StockSource): boolean {
  return source === STOCK_MOVEMENT_SOURCE;
}

/**
 * What goes in the `qty` column, given what was typed and what was already held.
 *
 * `previousQty` is the balance in force for that material at that location — zero when nothing has
 * ever been reported there. Both are base units (grams or pieces) in micro, as everything in this
 * module is.
 */
export function storedStockQty(args: {
  readonly source: StockSource;
  readonly typedQty: bigint;
  readonly previousQty: bigint;
}): bigint {
  return isStockMovement(args.source) ? args.previousQty + args.typedQty : args.typedQty;
}

/** The newest report standing on one lot. */
export type StandingLot = {
  readonly qty: bigint;
  readonly asOfDate: string;
};

/**
 * The two rows that move a lot to another expiry date.
 *
 * The expiry date is part of a lot's key, so a new report carrying the corrected date opens a SECOND
 * lot beside the old one and the held figure counts the material twice. Moving it therefore closes
 * the old lot at zero and opens the new one, in one insert, and the old report stays in the history.
 *
 * Each row carries a date no older than the report it must supersede. The load reads the newest
 * `as_of_date`, then the newest `created_at`, so a tie goes to these rows. If a lot already stands on
 * the new date the quantities add, because they are then one balance.
 */
export function expiryChangeRows(args: {
  readonly fromExpiryDate: string | null;
  readonly toExpiryDate: string | null;
  readonly from: StandingLot;
  readonly target: StandingLot | null;
}): { readonly expiryDate: string | null; readonly qty: bigint; readonly asOfDate: string }[] {
  const { from, target } = args;
  const asOfDate = target && target.asOfDate > from.asOfDate ? target.asOfDate : from.asOfDate;
  return [
    { asOfDate: from.asOfDate, expiryDate: args.fromExpiryDate, qty: BigInt(0) },
    { asOfDate, expiryDate: args.toExpiryDate, qty: from.qty + (target?.qty ?? BigInt(0)) },
  ];
}

/**
 * The two rows that MOVE an amount from one lot to another — between two stores, or from a material
 * it was entered on by mistake to the right one (owner, 2026-11-11, after both happened in one night:
 * Saginkgo's stock went to the factory and the rest to Sato's store, and 576.885 kg of Saginkgo's foil
 * sat on Guamusin's sachet film).
 *
 * Append-only like every stock report: the source lot is written again with what is left, the target
 * with what it held plus the amount, and both old reports stay in the history. Each row is dated no
 * earlier than the newest report standing on EITHER lot, because the load reads the newest
 * `as_of_date` first and an older-dated row would lose to the report it means to replace.
 *
 * `null` when there is nothing to move: a zero, or more than the source lot holds. Moving more than
 * is there would invent stock in the target and leave a negative nobody counted in the source.
 */
export function moveStockRows(args: {
  readonly from: StandingLot;
  readonly target: StandingLot | null;
  readonly qty: bigint;
  readonly asOfDate: string;
}): { readonly from: StandingLot; readonly to: StandingLot } | null {
  const { from, target, qty } = args;
  if (qty <= BigInt(0) || qty > from.qty) return null;
  const asOfDate = [args.asOfDate, from.asOfDate, target?.asOfDate ?? ""].reduce((latest, date) =>
    date > latest ? date : latest,
  );
  return {
    from: { asOfDate, qty: from.qty - qty },
    to: { asOfDate, qty: (target?.qty ?? BigInt(0)) + qty },
  };
}

// ── Disposal — إعدام (owner, 2026-12-06) ─────────────────────────────────────────────────────────
//
// The planner's own words, passed on by the owner: an active ingredient "خلاص هتبقى expired … هعدمها
// خلاص، مش عايزاها، هتبقى deleted، مش موجودة عندي في الستوكات خالص", and packaging delivered to the
// factory that "بتبقى غير مطابقة … أو بنعمل تحديث معين، فالقديم بيبقى مش نافع". Until now the only way
// to take destroyed stock off the books was a count of zero typed as an adjustment, which reads like
// a recount and records neither that anything was destroyed, nor how much, nor why.
//
// A disposal is ONE appended row on the lot: `qty` is what the lot holds after, `moved_qty` what was
// destroyed, and `disposal_reason` why. Nothing is deleted — "deleted" in her sentence means gone from
// the stock, and the row is the record that it went.

/** The source a disposal row carries. Not in `STOCK_SOURCES`: the add form must never offer it. */
export const STOCK_DISPOSAL_SOURCE = "disposal";

/** Why stock was destroyed — her three cases, in the order the form lists them. */
export const DISPOSAL_REASONS = ["expired", "non_conforming", "superseded"] as const;

export type DisposalReason = (typeof DISPOSAL_REASONS)[number];

export function coerceDisposalReason(value: unknown): DisposalReason | null {
  return (DISPOSAL_REASONS as readonly unknown[]).includes(value) ? (value as DisposalReason) : null;
}

/**
 * The row that destroys an amount of one lot.
 *
 * A `null` quantity destroys the WHOLE lot, which is the usual case — an expired batch goes entirely.
 * The row is dated no earlier than the newest report standing on the lot, for the reason
 * `moveStockRows` gives: the load reads the newest `as_of_date` first, and an older-dated row would
 * lose to the report it means to replace, so the stock would silently come back.
 *
 * `null` when there is nothing to destroy: an empty lot, a zero, or more than the lot holds. Destroying
 * more than is recorded would leave a negative nobody counted; the missing stock is recorded first.
 */
export function disposeStockRow(args: {
  readonly from: StandingLot;
  readonly qty: bigint | null;
  readonly asOfDate: string;
}): { readonly left: StandingLot; readonly destroyed: bigint } | null {
  const { from } = args;
  const destroyed = args.qty ?? from.qty;
  if (destroyed <= BigInt(0) || destroyed > from.qty) return null;
  const asOfDate = args.asOfDate > from.asOfDate ? args.asOfDate : from.asOfDate;
  return { destroyed, left: { asOfDate, qty: from.qty - destroyed } };
}

/**
 * The entries a reversal has undone, so a disposal taken back stops counting as destroyed.
 *
 * A reversal is itself an entry and can be reversed in turn, which puts the first entry back in
 * force. So an entry is undone only while a reversal of it STANDS — one that has not been undone.
 */
export function undoneEntryIds(
  rows: readonly { readonly id: string; readonly reversesEntryId?: string | null }[],
): Set<string> {
  const reversersOf = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.reversesEntryId) continue;
    const list = reversersOf.get(row.reversesEntryId) ?? [];
    list.push(row.id);
    reversersOf.set(row.reversesEntryId, list);
  }
  const known = new Map<string, boolean>();
  const isUndone = (id: string, trail: ReadonlySet<string>): boolean => {
    const cached = known.get(id);
    if (cached !== undefined) return cached;
    // A row cannot reverse itself through a chain; the trail only stops a corrupt loop from spinning.
    if (trail.has(id)) return false;
    const next = new Set(trail).add(id);
    const undone = (reversersOf.get(id) ?? []).some((reverser) => !isUndone(reverser, next));
    known.set(id, undone);
    return undone;
  };
  return new Set([...reversersOf.keys()].filter((id) => isUndone(id, new Set())));
}

/** A production as the disposal rule reads it. */
export type DisposalRun = {
  readonly id: string;
  /** When the production was recorded — the moment its opening figure was read. */
  readonly createdAt: string;
  /** The Cairo day it was recorded on. A lot expired by then was not in its opening figure. */
  readonly recordedOn: string;
  /** Whether it has a line for the material. */
  readonly usesMaterial: boolean;
};

/**
 * The production a disposal AT THE FACTORY is counted against, or `null`.
 *
 * A production's consumption is measured later, as opening + brought − the factory's own balance. If
 * stock that was in the opening figure is destroyed before that balance arrives, the factory reports
 * less — and the difference would read as production waste nobody made, and teach the planner a
 * higher overage for ever after. So a disposal made while a production waits for the factory's balance
 * names that production, and its consumption is read net of it (`consumedNetOfDisposals`).
 *
 * Only when the destroyed lot WAS in the opening figure: it stood at the factory before the production
 * was recorded, and its expiry date had not come that day. A lot delivered afterwards, or one already
 * expired, was never counted, so destroying it changes nothing the production measured.
 *
 * `runs` are the productions of the factory's products still waiting for their balance; the NEWEST
 * one that used the material is taken, because its opening figure is the one the lot stands in now.
 */
export function disposalRunFor(args: {
  readonly runs: readonly DisposalRun[];
  readonly lotExpiryDate: string | null;
  /** `created_at` of the lot's earliest row, as an instant. */
  readonly lotFirstRecordedAt: string | null;
}): string | null {
  const firstRecorded = args.lotFirstRecordedAt === null ? Number.NaN : Date.parse(args.lotFirstRecordedAt);
  if (Number.isNaN(firstRecorded)) return null;
  const candidates = args.runs
    .filter((run) => run.usesMaterial)
    .filter((run) => firstRecorded < Date.parse(run.createdAt))
    .filter((run) => args.lotExpiryDate === null || args.lotExpiryDate > run.recordedOn)
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return candidates[0]?.id ?? null;
}

/**
 * What a production really used, once what was destroyed at its factory meanwhile is taken out.
 *
 * Never below zero: a delivery added to the same lot after the production can make the destroyed
 * amount larger than what the production's figures cover, and a negative consumption would teach the
 * planner that the factory makes material.
 */
export function consumedNetOfDisposals(consumedQty: bigint, disposedQty: bigint): bigint {
  const net = consumedQty - disposedQty;
  return net > BigInt(0) ? net : BigInt(0);
}

/** How `disposedAgainstRuns` keys what was destroyed: one production, one material. */
export function disposalRunKey(runId: string, materialId: string): string {
  return `${runId}/${materialId}`;
}

/**
 * What STANDS destroyed against each production's material, in base micro units.
 *
 * Only disposals that name a production, and only those no standing reversal has undone — a disposal
 * typed by mistake and taken back must not go on lowering that production's consumption.
 */
export function disposedAgainstRuns(rows: readonly StockHistoryRow[]): Map<string, bigint> {
  const undone = undoneEntryIds(rows);
  const out = new Map<string, bigint>();
  for (const row of rows) {
    if (row.source !== STOCK_DISPOSAL_SOURCE || !row.runId || undone.has(row.id)) continue;
    const key = disposalRunKey(row.runId, row.materialId);
    out.set(key, (out.get(key) ?? BigInt(0)) + (row.movedQty ?? BigInt(0)));
  }
  return out;
}

// ── Reversing one wrong entry (owner, 2026-11-24) ────────────────────────────────────────────────
//
// Dr. Sahar asked how she could put right an entry she typed by mistake — the 576 kg of foil at
// Sato's warehouse needed a database write to undo. A reversal is a NEW row that puts the lot back
// to the balance it held before that entry: nothing is deleted, and the wrong entry stays readable.
//
// These entries cannot be reversed this way, each for a reason a person can act on:
//   - one written by a PRODUCTION — the production is cancelled from the Execution tab instead, which
//     gives back every lot it drew on at once;
//   - one written TOGETHER with another row (a move between stores, a change of expiry date, a
//     production's lots): those rows share one insert and one timestamp, and reversing one half
//     would leave the other standing — the move is made back instead;
//   - one that is no longer the NEWEST row of its lot: a later count has already replaced it, so
//     "before it" is no longer what the lot holds — a new count is typed instead;
//   - a COUNT typed right after a production: going back would land on the production's own row and
//     leave that production's opening figure standing on the count — a new count is typed instead,
//     which asks whether it is from before the production or after it. A delivery is fine: it only
//     added on top of the production's balance — and so is a disposal, which only took from it;
//   - a DISPOSAL counted against a production whose factory balance has since arrived: that balance
//     is the factory's stock now — a new count is typed instead.

export type StockHistoryRow = {
  readonly id: string;
  readonly materialId: string;
  readonly locationId: string;
  readonly expiryDate: string | null;
  readonly qty: bigint;
  readonly asOfDate: string;
  readonly source: string;
  readonly createdAt: string;
  /** The production a row belongs to, or the one a disposal is counted against. */
  readonly runId?: string | null;
  /** What a production took, a cancellation gave back, or a disposal destroyed. */
  readonly movedQty?: bigint | null;
  readonly disposalReason?: string | null;
  /** The entry this row reverses. Only a reversal carries one. */
  readonly reversesEntryId?: string | null;
};

export type StockReversalRefusal =
  | "notFound"
  | "production"
  | "paired"
  | "notNewest"
  | "afterProduction"
  | "disposalBalanced";

export type StockReversal =
  | { readonly ok: true; readonly restoreQty: bigint }
  | { readonly ok: false; readonly reason: StockReversalRefusal };

function newestFirst(a: StockHistoryRow, b: StockHistoryRow): number {
  if (a.asOfDate !== b.asOfDate) return a.asOfDate < b.asOfDate ? 1 : -1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return 0;
}

/**
 * Whether `entryId` can be reversed, and the balance its lot goes back to. Rows may come in any order.
 *
 * `balancedRunIds` are the productions whose factory balance is in. A disposal counted against one
 * of them cannot be taken back: the factory's own count came after it and is the factory's stock now,
 * so putting the destroyed amount back would add stock the factory did not report, and raise that
 * production's consumption after it was measured. The right balance is typed as a new count instead.
 */
export function stockReversal(
  rows: readonly StockHistoryRow[],
  entryId: string,
  balancedRunIds: ReadonlySet<string> = new Set(),
): StockReversal {
  const entry = rows.find((row) => row.id === entryId);
  if (!entry) return { ok: false, reason: "notFound" };
  if (entry.source === "production") return { ok: false, reason: "production" };
  if (entry.source === STOCK_DISPOSAL_SOURCE && entry.runId && balancedRunIds.has(entry.runId)) {
    return { ok: false, reason: "disposalBalanced" };
  }
  if (rows.some((row) => row.id !== entry.id && row.createdAt === entry.createdAt)) {
    return { ok: false, reason: "paired" };
  }
  const lot = rows
    .filter(
      (row) =>
        row.materialId === entry.materialId &&
        row.locationId === entry.locationId &&
        row.expiryDate === entry.expiryDate,
    )
    .slice()
    .sort(newestFirst);
  if (lot[0]?.id !== entry.id) return { ok: false, reason: "notNewest" };
  // A delivery only added to the production's balance and a disposal only took from it, so going
  // back lands on the production's own figure, which is right. A COUNT replaced that figure.
  const changedTheBalance = entry.source === STOCK_MOVEMENT_SOURCE || entry.source === STOCK_DISPOSAL_SOURCE;
  if (lot[1]?.source === "production" && !changedTheBalance) {
    return { ok: false, reason: "afterProduction" };
  }
  return { ok: true, restoreQty: lot[1]?.qty ?? BigInt(0) };
}
