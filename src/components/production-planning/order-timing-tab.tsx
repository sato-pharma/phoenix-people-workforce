"use client";

/**
 * The planner's "When to order" tab: each raw material Sato buys, how long it lasts at the pace the
 * published closings show, and the last day it can be ordered.
 *
 * It is worked out on the server (order-timing.ts) and only drawn here. Nothing on it changes a stock
 * figure, a plan or the reorder email.
 */

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import {
  adminInsetPanelClassName,
  adminPanelClassName,
  adminSoftPanelClassName,
} from "@/components/admin/admin-design-tokens";
import { phxSelectClassName } from "@/components/ui/form-tokens";
import { spellDate } from "@/lib/production-planning/dates";
import { formatNumberLatin, type ProductionPlanningStrings } from "@/lib/production-planning/strings";
import type { WireOrderTiming, WireOrderTimingRow } from "@/lib/production-planning/wire";
import { cn } from "@/lib/utils";

const HEAD = "px-3 py-2 text-start text-[10px] font-black uppercase tracking-[0.14em] text-slate-500";
const CELL = "px-3 py-2 align-top text-[12px] leading-5 text-slate-800";
const INPUT = cn(phxSelectClassName, "mt-1 w-full min-w-0 px-2 py-1.5 text-[13px] tabular-nums disabled:text-slate-400");
const LABEL = "block text-[10px] font-black uppercase tracking-[0.14em] text-slate-500";
const NOTE = `${adminInsetPanelClassName} px-3 py-2 text-[12px] leading-5 text-slate-700 break-words`;

const TONES: Record<WireOrderTimingRow["status"], string> = {
  enough: "border-emerald-300 bg-emerald-50 text-emerald-800",
  no_delivery_time: "border-slate-300 bg-slate-50 text-slate-600",
  order_now: "border-rose-300 bg-rose-50 text-rose-800",
  order_soon: "border-amber-300 bg-amber-50 text-amber-800",
  out_of_stock: "border-rose-300 bg-rose-50 text-rose-800",
};

function Figure({ children }: { children: ReactNode }) {
  return (
    <span className="tabular-nums" dir="ltr">
      {children}
    </span>
  );
}

function statusWord(status: WireOrderTimingRow["status"], t: ProductionPlanningStrings["t"]): string {
  if (status === "out_of_stock") return t.timingStatusOut;
  if (status === "order_now") return t.timingStatusNow;
  if (status === "order_soon") return t.timingStatusSoon;
  if (status === "enough") return t.timingStatusEnough;
  return t.timingStatusNoLead;
}

function StatusChip({ row, S }: { row: WireOrderTimingRow; S: ProductionPlanningStrings }) {
  return (
    <span className={`inline-flex items-center border px-1.5 py-0.5 text-[10px] font-bold ${TONES[row.status]}`}>
      {statusWord(row.status, S.t)}
    </span>
  );
}

/** Batches on the first line, the same stock as days under it. */
function Stock({ row, S }: { row: WireOrderTimingRow; S: ProductionPlanningStrings }) {
  return (
    <>
      <p className="font-bold text-slate-900">
        <Figure>{formatNumberLatin(row.coverBatches)}</Figure> {row.coverBatches === "1" ? S.t.timingBatchOne : S.t.timingBatches}
      </p>
      <p className="text-slate-600">
        {row.overCeiling ? (
          S.t.timingOverFiveYears
        ) : (
          <>
            <Figure>{formatNumberLatin(row.daysLeft)}</Figure> {S.t.timingDays}
          </>
        )}
      </p>
    </>
  );
}

function LastsUntil({ row, S }: { row: WireOrderTimingRow; S: ProductionPlanningStrings }) {
  return row.overCeiling ? <>{S.t.timingOverFiveYears}</> : <>{spellDate(row.lastsUntil, S.lang)}</>;
}

/**
 * The delivery time, typed where it is used: without one a material has no order date at all, and no other
 * screen of the planner has a field for it. Saved on the material, so it is the same for every product using it.
 */
function DeliveryTime({ row, onSaved, S }: { row: WireOrderTimingRow; onSaved: () => void; S: ProductionPlanningStrings }) {
  const t = S.t;
  const saved = row.leadTimeDays === null ? "" : String(row.leadTimeDays);
  const [days, setDays] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typed = days.trim();

  const save = async () => {
    if (typed !== "" && (!/^\d{1,3}$/.test(typed) || Number(typed) > 730)) {
      setError(t.timingLeadTimeInvalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/production-planning/materials", {
        body: JSON.stringify({ lang: S.lang, leadTimeDays: typed === "" ? null : Number(typed), materialId: row.materialId }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      if (response.ok) {
        onSaved();
        return;
      }
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      setError(payload?.message ?? t.saveFailed);
    } catch {
      setError(t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1 min-w-0">
      <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
        <span>{t.timingLeadTime}</span>
        <input
          aria-label={`${t.timingLeadTime}: ${S.name(row)}`}
          className={cn(phxSelectClassName, "h-8 w-16 min-w-0 px-2 py-0 text-[12px] tabular-nums")}
          dir="ltr"
          inputMode="numeric"
          onChange={(event) => setDays(event.target.value)}
          value={days}
        />
        <span>{t.timingDays}</span>
        {typed === saved ? null : (
          <button
            className="inline-flex h-8 items-center border border-slate-900 bg-slate-900 px-2 text-[12px] font-bold text-white hover:bg-slate-800 disabled:border-slate-300 disabled:bg-slate-200 disabled:text-slate-500"
            disabled={busy}
            onClick={() => void save()}
            type="button"
          >
            {t.save}
          </button>
        )}
      </div>
      {error ? (
        <p className="mt-1 font-bold text-rose-800" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function OrderBy({ row, onSaved, S }: { row: WireOrderTimingRow; onSaved: (() => void) | null; S: ProductionPlanningStrings }) {
  const t = S.t;
  const delivery = onSaved ? <DeliveryTime S={S} key={row.leadTimeDays ?? "none"} onSaved={onSaved} row={row} /> : null;
  if (row.orderBy === null) {
    return (
      <>
        <p className="text-slate-600">{t.timingNoLeadTime}</p>
        {delivery}
      </>
    );
  }
  return (
    <>
      <p className="font-bold text-slate-900">
        {row.overCeiling ? t.timingOverFiveYears : spellDate(row.orderBy, S.lang)}
      </p>
      {row.daysLate > 0 ? (
        <p className="font-bold text-rose-800">
          {t.timingLateBy} <Figure>{formatNumberLatin(row.daysLate)}</Figure> {t.timingDays}
        </p>
      ) : null}
      {delivery ?? (
        <p className="text-slate-600">
          {t.timingLeadTime}: <Figure>{formatNumberLatin(row.leadTimeDays ?? 0)}</Figure> {t.timingDays}
        </p>
      )}
    </>
  );
}

function Tile({ label, value, unit, warn }: { label: string; value: string; unit: ReactNode; warn?: boolean }) {
  return (
    <div
      className={cn(
        "px-3 py-3 text-center",
        warn ? "border border-rose-300 bg-rose-50" : adminPanelClassName,
      )}
    >
      <p className={LABEL}>{label}</p>
      <p className="mt-1 text-3xl font-black leading-none text-slate-900">
        <Figure>{formatNumberLatin(value)}</Figure>
      </p>
      <p className="mt-1 text-[11px] font-semibold text-slate-500">{unit}</p>
    </div>
  );
}

function Setup({
  timing,
  productId,
  onSaved,
  S,
}: {
  timing: WireOrderTiming;
  productId: string;
  onSaved: () => void;
  S: ProductionPlanningStrings;
}) {
  const t = S.t;
  const [code, setCode] = useState(timing.salesProductCode ?? "");
  const [days, setDays] = useState(String(timing.safetyDays));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unchanged = code.trim().toUpperCase() === (timing.salesProductCode ?? "") && days.trim() === String(timing.safetyDays);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/production-planning/order-timing", {
        body: JSON.stringify({ lang: S.lang, productId, safetyDays: days.trim(), salesProductCode: code.trim() }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { message?: string } | null;
        setError(payload?.message ?? t.saveFailed);
        return;
      }
      onSaved();
    } catch {
      setError(t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${adminPanelClassName} px-4 py-4`}>
      <h3 className="mb-3 text-[13px] font-black text-slate-900">{t.timingSetup}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block min-w-0">
          <span className={LABEL}>{t.timingSalesCode}</span>
          <input className={INPUT} dir="ltr" onChange={(event) => setCode(event.target.value)} value={code} />
          <span className="mt-1 block text-[11px] leading-4 text-slate-500">{t.timingSalesCodeHint}</span>
        </label>
        <label className="block min-w-0">
          <span className={LABEL}>{t.timingSafetyDays}</span>
          <input
            className={INPUT}
            dir="ltr"
            inputMode="numeric"
            onChange={(event) => setDays(event.target.value)}
            value={days}
          />
          <span className="mt-1 block text-[11px] leading-4 text-slate-500">{t.timingSafetyDaysHint}</span>
        </label>
      </div>
      {error ? (
        <p className="mt-3 border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-900" role="alert">
          {error}
        </p>
      ) : null}
      <button
        className="mt-3 inline-flex items-center justify-center border border-slate-900 bg-slate-900 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-slate-800 disabled:border-slate-300 disabled:bg-slate-200 disabled:text-slate-500"
        disabled={busy || unchanged}
        onClick={() => void save()}
        type="button"
      >
        {t.save}
      </button>
    </section>
  );
}

/** Mounted with the product as its key, so a late answer can never land on another product. */
export function OrderTimingTab({ productId, S }: { productId: string; S: ProductionPlanningStrings }) {
  const t = S.t;
  const [timing, setTiming] = useState<WireOrderTiming | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((current) => current + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/production-planning/order-timing?productId=${encodeURIComponent(productId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const payload = (await response.json()) as WireOrderTiming;
        setTiming(payload);
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [productId, version]);

  if (failed) return <p className={NOTE}>{t.loadFailed}</p>;
  if (!timing) return <p className="px-1 py-8 text-center text-[13px] text-slate-500">{t.loading}</p>;

  const late = timing.rows.filter((row) => row.status === "out_of_stock" || row.status === "order_now").length;
  // With no delivery time nothing can be late, and a calm "0" would hide that nobody can tell.
  const missing = timing.rows.filter((row) => row.leadTimeDays === null).length;
  const countsMissing = late === 0 && missing > 0;

  return (
    <div className="min-w-0 space-y-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-black tracking-[-0.02em] text-slate-900">{t.timingTitle}</h2>
        <p className="mt-1 text-[12px] leading-5 text-slate-500 break-words">{t.timingSubtitle}</p>
      </div>

      {timing.salesProductCode === null ? <p className={NOTE}>{t.timingNotLinked}</p> : null}
      {timing.salesProductCode !== null && timing.batchesPerMonth === null ? (
        <p className={NOTE}>{t.timingNoSales}</p>
      ) : null}

      {timing.batchesPerMonth !== null ? (
        <>
          <div className={cn("grid grid-cols-1 gap-3", timing.boxesPerMonth === null ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
            <Tile label={t.timingPace} unit={t.timingPaceUnit} value={timing.batchesPerMonth} />
            {timing.boxesPerMonth === null ? null : (
              <Tile label={t.timingBoxesPerMonth} unit={t.timingBoxesUnit} value={timing.boxesPerMonth} />
            )}
            <Tile
              label={countsMissing ? t.timingMissing : t.timingLate}
              unit={
                <>
                  {t.timingLateUnit} <Figure>{formatNumberLatin(timing.rows.length)}</Figure>
                </>
              }
              value={String(countsMissing ? missing : late)}
              warn={late > 0 || countsMissing}
            />
          </div>

          {timing.sharedWith.length > 0 ? (
            <p className={NOTE}>
              {t.timingShared} {timing.sharedWith.map((other) => S.name(other)).join(t.listSeparator)}
            </p>
          ) : null}

          <table className={`hidden w-full table-fixed ${adminPanelClassName} lg:table`}>
            <colgroup>
              <col className="w-[34%]" />
              <col className="w-[20%]" />
              <col className="w-[20%]" />
              <col className="w-[26%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-300 bg-slate-50">
                {[t.timingMaterial, t.timingStock, t.timingLasts, t.timingOrderBy].map((heading) => (
                  <th className={HEAD} key={heading} scope="col">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {timing.rows.map((row) => (
                <tr className="border-b border-slate-200 last:border-b-0" key={row.materialId}>
                  <td className={CELL}>
                    <p className="mb-1 font-bold text-slate-900 break-words">{S.name(row)}</p>
                    <StatusChip S={S} row={row} />
                  </td>
                  <td className={CELL}>
                    <Stock S={S} row={row} />
                  </td>
                  <td className={cn(CELL, "font-bold text-slate-900")}>
                    <LastsUntil S={S} row={row} />
                  </td>
                  <td className={CELL}>
                    <OrderBy S={S} onSaved={timing.canWrite ? reload : null} row={row} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="space-y-2 lg:hidden">
            {timing.rows.map((row) => (
              <article className={`${adminSoftPanelClassName} px-3 py-3`} key={row.materialId}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 text-[13px] font-bold text-slate-900 break-words">{S.name(row)}</p>
                  <StatusChip S={S} row={row} />
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-3 text-[12px] leading-5 text-slate-800">
                  <div className="min-w-0">
                    <dt className={LABEL}>{t.timingStock}</dt>
                    <dd>
                      <Stock S={S} row={row} />
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className={LABEL}>{t.timingLasts}</dt>
                    <dd className="font-bold text-slate-900">
                      <LastsUntil S={S} row={row} />
                    </dd>
                  </div>
                  <div className="col-span-2 min-w-0">
                    <dt className={LABEL}>{t.timingOrderBy}</dt>
                    <dd>
                      <OrderBy S={S} onSaved={timing.canWrite ? reload : null} row={row} />
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>

          <p className={NOTE}>{t.timingLimits}</p>

          {timing.monthlySales ? (
            <p className={`${NOTE} flex flex-wrap gap-x-4`}>
              <span className="font-bold">{t.timingMonths}</span>
              {timing.monthlySales.map((month) => (
                <span className="whitespace-nowrap" key={month.period}>
                  <Figure>{`${month.period.slice(5)}/${month.period.slice(0, 4)}`}</Figure>{" "}
                  <strong>
                    <Figure>{formatNumberLatin(month.units)}</Figure>
                  </strong>
                </span>
              ))}
            </p>
          ) : null}
        </>
      ) : null}

      {timing.canWrite ? (
        <Setup
          S={S}
          key={`${timing.salesProductCode ?? ""}|${timing.safetyDays}`}
          onSaved={reload}
          productId={productId}
          timing={timing}
        />
      ) : null}
    </div>
  );
}
