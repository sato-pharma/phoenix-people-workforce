"use client";

import { AlertTriangle, Cpu, Download, Loader2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { AdminCallout, AdminTableShell } from "@/components/admin/admin-design-system";
import { FormField } from "@/components/ui/form-kit";
import {
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
  phxSelectClassName,
} from "@/components/ui/form-tokens";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  type BrowserFilterCondition,
  type BrowserFilterInput,
  type BrowserFilterSort,
  toDownloadCsv,
} from "@/lib/export/browser-filter";
import type { BrowserFilterEngine, BrowserFilterRow } from "@/lib/export/browser-filter-duckdb";
import {
  CLOSING_DETAILS_BROWSER_COLUMNS,
  type ClosingDetailsBrowserColumnKey,
  type ClosingDetailsBrowserRowsPayload,
} from "@/lib/export/closing-details-browser-rows";
import { readFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import { periodProseLabel } from "@/lib/sales/periods";

// Monthly Closing → Details → "Filter in browser". Loads every row of the chosen line and month ONCE,
// from /api/sales/monthly-closing/details/browser-rows (the Details tab's own loader, scoped and
// gated on the server), into DuckDB-WASM running in a worker, and then filters and sorts there with
// no round trip per filter. The engine is fetched only when the reader presses Load.
//
// 🔒 IT NEVER COMPUTES A FIGURE. It shows how many ROWS match and the rows themselves, each with the
// units and value the closing engine gave it; it prints no total, no average and no sum. The filtered
// download is those same rows. Every statement it runs is built by src/lib/export/browser-filter.ts
// and passes that file's figure guard first.

const PREVIEW_ROWS = 100;

const numberFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const valueFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });

type PickerKey = Extract<ClosingDetailsBrowserColumnKey, "region" | "area" | "product" | "distributor" | "channel" | "inClosing">;

const PICKERS: readonly { key: PickerKey; label: string; all: string }[] = [
  { key: "region", label: "Region", all: "All regions" },
  { key: "area", label: "Area", all: "All areas" },
  { key: "product", label: "Product", all: "All products" },
  { key: "distributor", label: "Distributor", all: "All distributors" },
  { key: "channel", label: "Channel", all: "All channels" },
  { key: "inClosing", label: "In the closing", all: "All rows" },
];

const SORTS: readonly { id: string; label: string; sort: BrowserFilterSort | null }[] = [
  { id: "", label: "As the closing lists them", sort: null },
  { id: "value-desc", label: "Sales value, high to low", sort: { column: "salesValue", direction: "desc" } },
  { id: "units-desc", label: "Units, high to low", sort: { column: "units", direction: "desc" } },
  { id: "customer-asc", label: "Customer, A to Z", sort: { column: "customer", direction: "asc" } },
  { id: "area-asc", label: "Area, A to Z", sort: { column: "area", direction: "asc" } },
  { id: "date-desc", label: "Invoice date, newest first", sort: { column: "invoiceDate", direction: "desc" } },
];

type Phase =
  | { kind: "idle" }
  | { kind: "loading"; step: string }
  | { kind: "ready"; line: string; period: string; total: number }
  | { kind: "error"; message: string };

const EMPTY_PICKS: Record<PickerKey, string> = { region: "", area: "", product: "", distributor: "", channel: "", inClosing: "" };

function text(value: BrowserFilterRow[string]): string {
  return value === null || value === undefined ? "" : String(value);
}

function figure(value: BrowserFilterRow[string]): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function fileName(line: string, period: string): string {
  const slug = `${line}-${period}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `closing-details-${slug}-filtered.csv`;
}

async function readError(response: Response, fallback: string): Promise<string> {
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  return payload?.error || fallback;
}

export function ClosingDetailsBrowserFilter({ line, period }: { line: string | null; period: string | null }) {
  const engineRef = useRef<BrowserFilterEngine | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [options, setOptions] = useState<Record<PickerKey, string[]>>({
    region: [],
    area: [],
    product: [],
    distributor: [],
    channel: [],
    inClosing: [],
  });
  const [picks, setPicks] = useState<Record<PickerKey, string>>(EMPTY_PICKS);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortId, setSortId] = useState("");
  const [matches, setMatches] = useState<number | null>(null);
  const [preview, setPreview] = useState<BrowserFilterRow[]>([]);
  const [isQuerying, setIsQuerying] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  // A different line or month makes the loaded rows the wrong rows: drop them, never relabel them.
  useEffect(() => {
    return () => {
      const engine = engineRef.current;
      engineRef.current = null;
      if (engine) void engine.close();
      setPhase({ kind: "idle" });
      setMatches(null);
      setPreview([]);
    };
  }, [line, period]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const filter = useMemo<BrowserFilterInput>(() => {
    const conditions: BrowserFilterCondition[] = PICKERS.filter((picker) => picks[picker.key] !== "").map((picker) => ({
      column: picker.key,
      op: "equals",
      value: picks[picker.key],
    }));
    return {
      search: debouncedSearch,
      conditions,
      sort: SORTS.find((entry) => entry.id === sortId)?.sort ?? null,
    };
  }, [debouncedSearch, picks, sortId]);

  const ready = phase.kind === "ready";

  useEffect(() => {
    const engine = engineRef.current;
    if (!ready || !engine) return;
    let cancelled = false;
    setIsQuerying(true);
    setQueryError(null);
    void Promise.all([engine.countMatches(filter), engine.previewMatches(filter, PREVIEW_ROWS)])
      .then(([count, rows]) => {
        if (cancelled) return;
        setMatches(count);
        setPreview(rows);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setQueryError(readFailureMessage(caught, "The filter could not run."));
      })
      .finally(() => {
        if (!cancelled) setIsQuerying(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filter, ready]);

  async function load() {
    if (!line || !period) return;
    const previous = engineRef.current;
    engineRef.current = null;
    if (previous) await previous.close();
    setPicks(EMPTY_PICKS);
    setSearch("");
    setDebouncedSearch("");
    setSortId("");
    setQueryError(null);
    try {
      setPhase({ kind: "loading", step: "Fetching the month's rows from the closing…" });
      const query = new URLSearchParams({ line, period });
      const response = await fetch(`/api/sales/monthly-closing/details/browser-rows?${query.toString()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response, "The rows could not be loaded."));
      const payload = (await response.json()) as { data?: ClosingDetailsBrowserRowsPayload; success: boolean; error?: string };
      if (!payload.success || !payload.data) throw new Error(replyMessage(payload, "The rows could not be loaded."));
      const data = payload.data;

      setPhase({ kind: "loading", step: `Starting the in-browser engine for ${numberFmt.format(data.rows.length)} rows…` });
      const { openBrowserFilterEngine } = await import("@/lib/export/browser-filter-duckdb");
      const engine = await openBrowserFilterEngine(CLOSING_DETAILS_BROWSER_COLUMNS, data.rows);

      const lists = await Promise.all(PICKERS.map((picker) => engine.distinctValues(picker.key)));
      const nextOptions = {} as Record<PickerKey, string[]>;
      PICKERS.forEach((picker, index) => {
        nextOptions[picker.key] = lists[index];
      });
      engineRef.current = engine;
      setOptions(nextOptions);
      setPhase({ kind: "ready", line: data.line, period: data.period, total: data.rows.length });
    } catch (caught) {
      setPhase({ kind: "error", message: readFailureMessage(caught, "The rows could not be loaded.") });
    }
  }

  async function unload() {
    const engine = engineRef.current;
    engineRef.current = null;
    if (engine) await engine.close();
    setPhase({ kind: "idle" });
    setMatches(null);
    setPreview([]);
  }

  async function download() {
    const engine = engineRef.current;
    if (!engine || phase.kind !== "ready") return;
    setIsDownloading(true);
    setQueryError(null);
    try {
      const rows = await engine.allMatches(filter);
      const blob = new Blob([toDownloadCsv(CLOSING_DETAILS_BROWSER_COLUMNS, rows)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName(phase.line, phase.period);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setQueryError(readFailureMessage(caught, "The download could not be built."));
    } finally {
      setIsDownloading(false);
    }
  }

  const action = ready ? (
    <div className="flex flex-wrap items-center gap-2">
      <button
        className={phxButtonPrimaryClassName}
        disabled={isDownloading || !matches}
        onClick={() => void download()}
        type="button"
      >
        {isDownloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        Download filtered CSV
      </button>
      <button className={phxButtonGhostClassName} onClick={() => void unload()} type="button">
        <X className="h-4 w-4" />
        Unload
      </button>
    </div>
  ) : (
    <button
      className={phxButtonPrimaryClassName}
      disabled={!line || !period || phase.kind === "loading"}
      onClick={() => void load()}
      type="button"
    >
      {phase.kind === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cpu className="h-4 w-4" />}
      Load rows into the browser
    </button>
  );

  return (
    <AdminTableShell
      action={action}
      description="Load every row of this line and month into your browser once, then filter and sort without waiting for the server. The units and values are the closing's own; nothing here adds them up or recalculates them."
      title="Filter in browser"
    >
      {phase.kind === "idle" ? (
        <div className="p-4 md:p-5">
          <AdminCallout tone="neutral">
            <Cpu className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="min-w-0 break-words">
              {line && period
                ? `Loads ${line}, ${periodProseLabel(period)}: the same rows as the table above, all of them at once. The first load also fetches the filter engine, a large one-time download.`
                : "Pick a line and month above first."}
            </p>
          </AdminCallout>
        </div>
      ) : null}

      {phase.kind === "loading" ? (
        <div className="flex items-center gap-2 px-4 py-10 text-sm font-semibold text-slate-500 md:px-5">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span className="min-w-0 break-words">{phase.step}</span>
        </div>
      ) : null}

      {phase.kind === "error" ? (
        <div className="p-4 md:p-5">
          <AdminCallout tone="danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="min-w-0 break-words">{phase.message}</p>
          </AdminCallout>
        </div>
      ) : null}

      {phase.kind === "ready" ? (
        <div className="space-y-4 pb-4">
          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 px-4 pb-4 pt-4 sm:grid-cols-2 lg:grid-cols-4 md:px-5">
            <FormField className="sm:col-span-2" htmlFor="browser-filter-search" label="Search">
              <input
                className={phxFieldClassName}
                id="browser-filter-search"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Customer, brick, area, product, code"
                value={search}
              />
            </FormField>
            <FormField label="Sort">
              <SearchableSelect className={phxSelectClassName} onChange={(event) => setSortId(event.target.value)} value={sortId}>
                {SORTS.map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.label}</option>
                ))}
              </SearchableSelect>
            </FormField>
            {PICKERS.filter((picker) => options[picker.key].length > 1).map((picker) => (
              <FormField key={picker.key} label={picker.label}>
                <SearchableSelect
                  className={phxSelectClassName}
                  onChange={(event) => setPicks((current) => ({ ...current, [picker.key]: event.target.value }))}
                  value={picks[picker.key]}
                >
                  <option value="">{picker.all}</option>
                  {options[picker.key].map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </SearchableSelect>
              </FormField>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 px-4 text-sm font-semibold text-slate-600 md:px-5">
            {isQuerying ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : null}
            <p className="min-w-0 break-words">
              {matches === null
                ? "Filtering…"
                : `${numberFmt.format(matches)} of ${numberFmt.format(phase.total)} rows match (${phase.line}, ${periodProseLabel(phase.period)})${
                    matches > preview.length ? `, showing the first ${numberFmt.format(preview.length)}` : ""
                  }. The download takes every match.`}
            </p>
          </div>

          {queryError ? (
            <div className="px-4 md:px-5">
              <AdminCallout tone="danger">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="min-w-0 break-words">{queryError}</p>
              </AdminCallout>
            </div>
          ) : null}

          {matches === 0 ? (
            <div className="px-4 md:px-5">
              <AdminCallout tone="neutral">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>No rows match these filters.</p>
              </AdminCallout>
            </div>
          ) : preview.length > 0 ? (
            <>
              <MatchTable rows={preview} />
              <MatchCards rows={preview} />
            </>
          ) : null}
        </div>
      ) : null}
    </AdminTableShell>
  );
}

function placeOf(row: BrowserFilterRow): string {
  return [text(row.brick), text(row.area), text(row.region), text(row.distributorFile)].filter(Boolean).join(" · ");
}

function counted(row: BrowserFilterRow): boolean {
  return text(row.inClosing) === "Yes";
}

/**
 * Desktop and tablet: the Details table's own four merged columns, so nothing is cut and nothing
 * scrolls sideways — the place rides under the customer, the closing status under the value.
 */
function MatchTable({ rows }: { rows: BrowserFilterRow[] }) {
  return (
    <div className="hidden md:block">
      <table className="w-full table-fixed border-collapse text-left text-xs">
        <colgroup>
          <col className="w-[42%]" />
          <col className="w-[24%]" />
          <col className="w-[14%]" />
          <col className="w-[20%]" />
        </colgroup>
        <thead>
          <tr className="bg-[#0B0B0B] text-white">
            <th className="px-3 py-2 font-bold">Customer</th>
            <th className="px-3 py-2 font-bold">Product</th>
            <th className="px-2 py-2 text-right font-bold">Units</th>
            <th className="px-3 py-2 text-right font-bold">Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr className={`border-b border-slate-100 align-top ${counted(row) ? "" : "bg-amber-50/70"}`} key={index}>
              <td className="px-3 py-2">
                <p className="break-words font-semibold text-slate-800">
                  {text(row.customer) || <span className="text-slate-500">— no customer —</span>}
                </p>
                <p className="mt-0.5 break-words text-phx-sm text-slate-500">{placeOf(row)}</p>
              </td>
              <td className="px-3 py-2">
                <p className="break-words text-slate-600">{text(row.product)}</p>
                <p className="mt-0.5 break-words text-phx-sm text-slate-500">{text(row.invoiceDate)}</p>
              </td>
              <td className="px-2 py-2 text-right tabular-nums text-slate-700">{numberFmt.format(figure(row.units))}</td>
              <td className="px-3 py-2 text-right">
                <p className="font-semibold tabular-nums text-slate-800">{valueFmt.format(figure(row.salesValue))}</p>
                <p className={`mt-0.5 break-words text-phx-sm font-bold ${counted(row) ? "text-emerald-700" : "text-amber-700"}`}>
                  {counted(row)
                    ? text(row.channel) === "Direct" ? "In closing · direct" : "In closing"
                    : text(row.inClosing)}
                </p>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Mobile: cards, never a horizontally scrolling table. */
function MatchCards({ rows }: { rows: BrowserFilterRow[] }) {
  return (
    <div className="space-y-2 px-4 md:hidden">
      {rows.map((row, index) => (
        <div className={`border p-3 ${counted(row) ? "border-slate-200 bg-white" : "border-amber-200 bg-amber-50/70"}`} key={index}>
          <p className="break-words text-sm font-bold text-slate-900">{text(row.customer) || "— no customer —"}</p>
          <p className="mt-0.5 break-words text-xs text-slate-500">{placeOf(row)}</p>
          <p className="mt-1 break-words text-xs font-semibold text-slate-700">{text(row.product)}</p>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <div>
              <dt className="text-phx-sm font-bold uppercase text-slate-500">Units</dt>
              <dd className="font-bold tabular-nums text-slate-800">{numberFmt.format(figure(row.units))}</dd>
            </div>
            <div>
              <dt className="text-phx-sm font-bold uppercase text-slate-500">Value</dt>
              <dd className="font-bold tabular-nums text-slate-800">{valueFmt.format(figure(row.salesValue))}</dd>
            </div>
          </dl>
          {counted(row) ? (
            text(row.channel) === "Direct" ? (
              <p className="mt-2 text-xs font-semibold text-blue-700">In closing · direct order</p>
            ) : null
          ) : (
            <p className="mt-2 break-words text-xs font-semibold text-amber-700">{text(row.inClosing)}</p>
          )}
        </div>
      ))}
    </div>
  );
}
