"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Clock, FileUp, Loader2, RotateCcw, Upload, XCircle } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import {
  LARGE_FILE_THRESHOLD,
  MONTHS,
  MonthlyUpload,
  StackLabel,
  UPLOAD_YEARS,
  money,
  num,
  readJson,
  stackBody,
  stackCell,
  stackCols,
  stackHead,
  stackRow,
  stackTable,
  type BulkSlotStatus,
  type DetectResponse,
  type MapOption,
  type MonthlyUploadHandle,
} from "@/components/sales/sales-upload-workspace";
import { Card } from "@/components/ui/card";
import { phxButtonAccentClassName, phxButtonGhostClassName, phxLabelTextClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { TableRowDetail, rowDetailToggleProps } from "@/components/ui/table-row-detail";
import { cairoWallClock } from "@/lib/format/cairo-zone";
import type { DistributorProfileSummary, SalesDistributorEntry } from "@/lib/sales/distributor-registry";
import type { SourceOfSalesUploadBatch } from "@/lib/sales/monthly-distributor-import";
import { isOfficeDistributorCode } from "@/lib/sales/office-distributor";
import {
  EPDA_ONE_SHEET_HREF,
  MAX_FILES_TOGETHER,
  buildNameHistory,
  createWorkLine,
  droppedFileKind,
  holdsBothEpdaBooks,
  importOrder,
  monthBefore,
  monthUpload,
  monthWords,
  officeWaitsFor,
  placeFile,
  placementWords,
  repeatedFiles,
  rowWarnings,
  sameFileUploaded,
  slotGoesIn,
  slotWait,
  togetherCode,
  type EpdaBooks,
  type NameHistory,
  type TogetherPlacement,
} from "@/lib/sales/upload-together";
import { cn } from "@/lib/utils";
import { askConfirm } from "@/components/ui/ask";

// ── All files together ──────────────────────────────────────────────────────────────────────────
// The third way on Sales Upload (owner, 2026-12-23: "make me able 2 ways, as today and the one drop
// upload"). One month, every distributor's file dropped at once: each file is placed under its
// distributor (upload-together.ts holds the rules), each distributor's files are checked by the SAME
// MonthlyUpload the other two ways use, and one button imports them one after another. Nothing here
// reads, checks or stores a row itself.

type Props = {
  aiEnabled: boolean;
  batches: SourceOfSalesUploadBatch[];
  brickOptions: MapOption[];
  distributors: SalesDistributorEntry[];
  onImported: (latest: SourceOfSalesUploadBatch[]) => void;
  productOptions: MapOption[];
  summaries: Record<string, DistributorProfileSummary>;
};

type DroppedFile = {
  id: string;
  file: File;
  /** Files dropped together are placed together, so two sheets of one distributor are checked once. */
  drop: number;
  /** null until the file has been read. */
  placement: TogetherPlacement | null;
  sha256: string | null;
  books: EpdaBooks | null;
  /** The distributor he picked himself; it always wins. */
  chosen: string | null;
  leftOut: boolean;
  /** He put back a file this screen had left out. */
  putBack: boolean;
};

type Slot = { key: string; code: string; name: string; files: DroppedFile[]; imported: boolean };
type LeftOut = { file: DroppedFile; why: string; action: "put_back" | "none"; uploaded?: boolean; normalizer?: boolean };
type Tick = { id: string; words: string; given: boolean; ignored?: boolean };

const linkButton = "py-1 text-xs font-bold text-phx-ink-soft underline underline-offset-2 transition hover:text-phx-accent disabled:cursor-not-allowed disabled:opacity-50";
const COLUMNS = 5;

async function sha256Hex(file: File): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null; // only the "same file twice" notes need it; the import refuses a repeat by itself
  }
}

/** The dropped files, a dropped folder opened to the bottom. Entries are taken before the first await. */
async function filesOfDrop(data: DataTransfer): Promise<File[]> {
  const plain = [...data.files];
  const entries = [...data.items].flatMap((item) => (item.kind === "file" ? [item.webkitGetAsEntry?.() ?? null] : []));
  if (!entries.some((entry) => entry?.isDirectory)) return plain;
  const found: File[] = [];
  async function open(entry: FileSystemEntry | null): Promise<void> {
    if (!entry) return;
    if (entry.isFile) {
      found.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)));
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // A reader hands back at most 100 entries a time, and an empty list when it is done.
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (part.length === 0) return;
      for (const child of part) await open(child);
    }
  }
  for (const entry of entries) await open(entry);
  return found;
}

/** The first thing that stops a refused upload, in the check's own words. */
function refusalWords(status: BulkSlotStatus): string {
  if (status.error) return status.error;
  const finding = status.validation?.findings.find((f) => f.severity === "error");
  if (finding) return `${finding.title}. ${finding.fixHint ?? finding.detail}`;
  return "Some customers or territories in it have no brick yet. Open the check to map them.";
}

/** One distributor's check, kept in the page while its panel is closed. */
function TogetherSlot({
  line,
  onStatus,
  register,
  slotKey,
  ...upload
}: {
  line: ReturnType<typeof createWorkLine>;
  onStatus: (key: string, status: BulkSlotStatus) => void;
  register: (key: string, handle: MonthlyUploadHandle | null) => void;
  slotKey: string;
} & Pick<React.ComponentProps<typeof MonthlyUpload>, "aiEnabled" | "brickOptions" | "distributorCode" | "distributorName" | "givenFiles" | "hasDateColumn" | "initialPeriod" | "productOptions">) {
  const handle = useRef<MonthlyUploadHandle | null>(null);
  const setHandle = useCallback((next: MonthlyUploadHandle | null) => { handle.current = next; register(slotKey, next); }, [register, slotKey]);
  const report = useCallback((status: BulkSlotStatus) => onStatus(slotKey, status), [onStatus, slotKey]);
  useEffect(() => {
    line.add(slotKey, async () => { await handle.current?.check(); });
    return () => line.drop(slotKey);
  }, [line, slotKey]);
  return <MonthlyUpload {...upload} hasProfile onStatusChange={report} ref={setHandle} />;
}

export function AllFilesTogetherWorkspace({ aiEnabled, batches, brickOptions, distributors, onImported, productOptions, summaries }: Props) {
  const choices = useMemo(() => distributors.filter((d) => d.monthlySupported).map((d) => ({ code: togetherCode(d.code), name: d.name })), [distributors]);
  const nameOf = useCallback((code: string) => choices.find((d) => d.code === code)?.name ?? code, [choices]);

  const [period, setPeriod] = useState(() => {
    const now = cairoWallClock(new Date());
    return monthBefore(now.getUTCFullYear(), now.getUTCMonth() + 1);
  });
  const [year, month] = period.split("-");
  const [files, setFiles] = useState<DroppedFile[]>([]);
  const [known, setKnown] = useState(batches);
  const [notRead, setNotRead] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, BulkSlotStatus>>({});
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [importedIds, setImportedIds] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [changing, setChanging] = useState<string | null>(null);
  const [importing, setImporting] = useState<{ at: number; of: number; key: string; name: string } | null>(null);
  const [over, setOver] = useState(false);

  const pickRef = useRef<HTMLInputElement>(null);
  const counter = useRef(0);
  const handles = useRef(new Map<string, MonthlyUploadHandle>());
  // Two at a time: each reading and each check opens a whole workbook on the server.
  const [readLine] = useState(() => createWorkLine(2));
  const [checkLine] = useState(() => createWorkLine(2));

  const register = useCallback((key: string, handle: MonthlyUploadHandle | null) => {
    if (handle) handles.current.set(key, handle);
    else handles.current.delete(key);
  }, []);
  const onStatus = useCallback((key: string, status: BulkSlotStatus) => setStatuses((prev) => ({ ...prev, [key]: status })), []);

  // A file let go beside the box would open in the browser and take the whole screen with it.
  useEffect(() => {
    const hold = (event: DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    window.addEventListener("dragover", hold);
    window.addEventListener("drop", hold);
    return () => { window.removeEventListener("dragover", hold); window.removeEventListener("drop", hold); };
  }, []);
  const isImporting = importing !== null;
  useEffect(() => {
    if (!isImporting) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isImporting]);

  /** The uploads as they stand now; the last ones read when the read fails (the check asks the server again). */
  async function readUploads(): Promise<SourceOfSalesUploadBatch[] | null> {
    try {
      const payload = await readJson<{ success: boolean; data?: SourceOfSalesUploadBatch[] }>(await fetch("/api/sales/monthly-import/batches", { cache: "no-store" }));
      if (!payload.success || !payload.data) return null;
      setKnown(payload.data);
      return payload.data;
    } catch {
      return null;
    }
  }

  async function readFile(dropped: DroppedFile, history: NameHistory) {
    const sha256 = await sha256Hex(dropped.file);
    let fits: string[] | null = null;
    let books: EpdaBooks | null = null;
    // A larger file would need the storage door just to be recognized; its name places it, and the check
    // reads its columns before anything is stored.
    if (dropped.file.size <= LARGE_FILE_THRESHOLD) {
      try {
        const form = new FormData();
        form.append("file", dropped.file);
        const payload = await readJson<DetectResponse>(await fetch("/api/sales/monthly-import/detect", { body: form, method: "POST" }));
        if (payload.success && payload.data) {
          fits = (payload.data.matches ?? []).map((m) => m.distributorCode);
          books = payload.data.epdaBooks ?? null;
        }
      } catch { /* placed by its name, or asked */ }
    }
    const placement = placeFile({ distributors: choices, epda: books, fileName: dropped.file.name, fits, history });
    setFiles((prev) => prev.map((f) => (f.id === dropped.id ? { ...f, books, placement, sha256 } : f)));
  }

  async function take(list: File[]) {
    const workbooks = list.filter((f) => droppedFileKind(f.name) === "workbook");
    setNotRead(list.filter((f) => droppedFileKind(f.name) === "other").map((f) => f.name));
    const room = MAX_FILES_TOGETHER - files.length;
    if (workbooks.length > room) {
      setNotice(`At most ${MAX_FILES_TOGETHER} files at once. None of these ${workbooks.length} were taken.`);
      return;
    }
    setNotice(null);
    if (workbooks.length === 0) return;
    const drop = (counter.current += 1);
    const added: DroppedFile[] = workbooks.map((file, index) => ({
      books: null, chosen: null, drop, file, id: `${drop}-${index}`, leftOut: false, placement: null, putBack: false, sha256: null,
    }));
    setFiles((prev) => [...prev, ...added]);
    const history = buildNameHistory((await readUploads()) ?? known);
    for (const dropped of added) readLine.add(dropped.id, () => readFile(dropped, history));
  }

  function patch(id: string, change: Partial<DroppedFile>) {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...change } : f)));
    setChanging(null);
  }

  async function startAgain() {
    if (files.some((f) => !importedIds.has(f.id)) && !(await askConfirm("Clear every file here? The files not imported yet, and their checks, will be gone from this screen.", { title: "Start again", confirmLabel: "Clear the files", tone: "danger" }))) return;
    setFiles([]); setStatuses({}); setTicked(new Set()); setImportedIds(new Set()); setOpen(new Set()); setNotRead([]); setNotice(null); setChanging(null);
  }

  // ── Where every file stands ───────────────────────────────────────────────────────────────────
  const { reading, leftOut, unplaced, slots } = useMemo(() => {
    const readingDrops = new Set(files.filter((f) => !f.placement).map((f) => f.drop));
    const settled = files.filter((f) => !readingDrops.has(f.drop));
    const repeats = repeatedFiles(files.map((f) => (f.leftOut ? null : f.sha256)));
    const out: LeftOut[] = [];
    const asked: DroppedFile[] = [];
    const placed = new Map<string, Slot>();
    for (const file of settled) {
      const imported = importedIds.has(file.id);
      if (!imported) {
        if (file.leftOut) { out.push({ action: "put_back", file, why: "You left it out." }); continue; }
        const first = repeats.get(files.indexOf(file));
        if (first !== undefined) { out.push({ action: "none", file, why: `The same file as ${files[first].file.name}.` }); continue; }
        const uploaded = file.putBack ? null : sameFileUploaded(known, file.sha256, period);
        if (uploaded) { out.push({ action: "put_back", file, uploaded: true, why: `Already uploaded for ${monthWords(period)}, under ${uploaded.distributorName || nameOf(togetherCode(uploaded.distributorCode))}.` }); continue; }
        if (!file.putBack && !file.chosen && holdsBothEpdaBooks(file.books)) {
          out.push({ action: "put_back", file, normalizer: true, why: `Holds both EPDA books: ${num(file.books?.bulk ?? 0)} bulk rows and ${num(file.books?.pharmacies ?? 0)} pharmacy rows.` });
          continue;
        }
      }
      const code = file.chosen ?? file.placement?.code ?? null;
      if (!code) { asked.push(file); continue; }
      const group = `${code}|${imported ? "in" : ""}`;
      const slot = placed.get(group) ?? { code, files: [], imported, key: "", name: nameOf(code) };
      slot.files.push(file);
      placed.set(group, slot);
    }
    const ordered = [...placed.values()]
      .map((slot) => ({ ...slot, key: `${period}|${slot.code}|${slot.files.map((f) => f.id).join(",")}` }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { leftOut: out, reading: files.filter((f) => readingDrops.has(f.drop)), slots: importOrder(ordered), unplaced: asked };
  }, [files, importedIds, known, nameOf, period]);

  function ticksOf(slot: Slot, status: BulkSlotStatus | undefined): Tick[] {
    if (!status || slot.imported) return [];
    const ticks: Tick[] = [];
    const checked = status.stage === "ready" || status.stage === "commit_failed" || status.needsReview;
    if (!checked) return ticks;
    const existing = monthUpload(known, slot.code, period);
    if (existing) {
      const id = `${slot.key}|replace|${existing.batchId}`;
      ticks.push({ given: ticked.has(id), id, words: `Replace what is already uploaded for ${monthWords(period)} (${money(existing.totalValue)}).` });
    }
    const redated = status.validation?.findings.find((f) => f.code === "rows_redated");
    if (redated) {
      const id = `${slot.key}|redated|${redated.count}|${redated.detail}`;
      ticks.push({ given: ticked.has(id), id, words: redated.detail });
    }
    if (status.ignored.length > 0) {
      // Each name keeps its own direction, or a list of Arabic products runs together backwards in the English line.
      const names = status.ignored.slice(0, 6).map((item) => `\u2068${item.displayName || item.raw}\u2069`).join(", ");
      const more = status.ignored.length > 6 ? ` and ${status.ignored.length - 6} more` : "";
      ticks.push({ given: !status.needsReview, id: `${slot.key}|ignored`, ignored: true, words: `Leave out as before: ${names}${more}.` });
    }
    return ticks;
  }

  const facing = slots.map((slot) => {
    const status = statuses[slot.key];
    const ticks = ticksOf(slot, status);
    const facts = {
      needsReview: Boolean(status?.needsReview),
      stage: slot.imported ? ("committed" as const) : status?.stage,
      ticksLeft: ticks.filter((t) => !t.given && !t.ignored).length,
    };
    return { code: slot.code, goesIn: slotGoesIn(facts), slot, status, stored: Boolean(monthUpload(known, slot.code, period)), ticks, wait: slotWait(facts) };
  });
  const officeHeldBy = officeWaitsFor(facing).map((r) => r.slot.name);
  const rows = facing.map((r) => {
    const held = r.goesIn && officeHeldBy.length > 0 && isOfficeDistributorCode(r.code);
    return { ...r, goesIn: r.goesIn && !held, held };
  });
  const going = rows.filter((r) => r.goesIn);
  const checking = rows.filter((r) => r.wait === "check");
  const ticking = rows.filter((r) => r.wait === "tick");
  const refused = rows.filter((r) => r.wait === "refused");
  const imported = rows.filter((r) => r.slot.imported);
  const canImport = going.length > 0 && !isImporting && reading.length === 0 && unplaced.length === 0 && checking.length === 0 && ticking.length === 0;
  const goingValue = going.reduce((sum, r) => sum + (r.status?.reconciliation?.totalValue ?? 0), 0);

  async function checkAgain(slotKey: string | null) {
    await readUploads();
    if (slotKey) checkLine.add(slotKey, async () => { await handles.current.get(slotKey)?.check(); });
  }

  function tick(slotKey: string, item: Tick, on: boolean) {
    if (item.ignored) { handles.current.get(slotKey)?.keepIgnored(on); return; }
    setTicked((prev) => { const next = new Set(prev); if (on) next.add(item.id); else next.delete(item.id); return next; });
  }

  async function importAll() {
    if (!canImport) return;
    let failed = false;
    try {
      for (const [index, { slot }] of going.entries()) {
        // Office is spread by the others' stored sales: if one of them did not go in, it waits for them.
        if (failed && isOfficeDistributorCode(slot.code)) break;
        setImporting({ at: index + 1, key: slot.key, name: slot.name, of: going.length });
        const stored = (await handles.current.get(slot.key)?.commit()) ?? false;
        if (stored) setImportedIds((prev) => new Set([...prev, ...slot.files.map((f) => f.id)]));
        else failed = true;
      }
    } finally {
      const latest = await readUploads();
      if (latest) onImported(latest);
      setImporting(null);
    }
  }

  const locked = isImporting || importedIds.size > 0;
  const picker = (file: DroppedFile) => {
    const likely = file.placement?.likely ?? [];
    const rest = choices.filter((d) => !likely.includes(d.code));
    return (
      <SearchableSelect
        aria-label={`Distributor of ${file.file.name}`}
        className={phxSelectClassName}
        disabled={isImporting}
        onValueChange={(code) => { if (code) patch(file.id, { chosen: code }); }}
        placeholder="Choose the distributor"
        value={file.chosen ?? file.placement?.code ?? ""}
        wrapValue
      >
        <option value="">Choose the distributor</option>
        {likely.map((code) => <option key={code} value={code}>{nameOf(code)}</option>)}
        {rest.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
      </SearchableSelect>
    );
  };

  return (
    <div className="space-y-4">
      {/* ── The month and the files ── */}
      <Card className="gap-0 space-y-4 rounded-[6px] border border-phx-line bg-white p-4">
        <div>
          <span className={phxLabelTextClassName} id="together-month">Month of these files</span>
          <div className="mt-1.5 grid max-w-sm grid-cols-2 gap-2">
            <select aria-labelledby="together-month" className={phxSelectClassName} disabled={locked} onChange={(e) => setPeriod(`${year}-${e.target.value}`)} value={month}>
              {MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, "0")}>{m}</option>)}
            </select>
            <select aria-label="Year of these files" className={phxSelectClassName} disabled={locked} onChange={(e) => setPeriod(`${e.target.value}-${month}`)} value={year}>
              {UPLOAD_YEARS.map((y) => <option key={y} value={String(y)}>{y}</option>)}
            </select>
          </div>
          <p className="mt-1.5 text-xs font-medium text-phx-ink-soft">
            {locked ? `These files are going into ${monthWords(period)}. Start again to upload another month.` : `Every file below is checked for ${monthWords(period)}.`}
          </p>
        </div>

        <div
          className={cn("flex flex-col items-center gap-3 border-2 border-dashed px-4 py-8 text-center transition", over ? "border-phx-accent bg-orange-50" : "border-phx-line-strong bg-[#FCFDFE]", isImporting && "opacity-60")}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
          onDragOver={(e) => { e.preventDefault(); if (!isImporting) setOver(true); }}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (isImporting) return;
            void filesOfDrop(e.dataTransfer).then(take, () => setNotice("The dropped folder could not be opened. Choose its files instead."));
          }}
        >
          <FileUp aria-hidden className="h-7 w-7 text-phx-accent" />
          <div>
            <p className="text-sm font-black text-phx-ink">Drop all the distributor files here, or the folder they are in</p>
            <p className="mt-0.5 text-xs font-medium text-phx-ink-soft">Excel files (.xlsx). Nothing is stored until you press Import.</p>
          </div>
          <button className={phxButtonGhostClassName} disabled={isImporting} onClick={() => pickRef.current?.click()} type="button">Choose files</button>
          <input
            accept=".xlsx"
            className="hidden"
            multiple
            onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; void take(list); }}
            ref={pickRef}
            type="file"
          />
        </div>
        {notice ? <AdminCallout tone="warning"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{notice}</span></AdminCallout> : null}
        {notRead.length > 0 ? (
          <AdminCallout tone="warning"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0 break-words">Not taken, because only .xlsx files are read: {notRead.join(", ")}.</span></AdminCallout>
        ) : null}
      </Card>

      {/* ── One row per distributor ── */}
      {files.length > 0 ? (
        <Card className="gap-0 space-y-3 rounded-[6px] border border-phx-line bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-black tracking-tight text-phx-ink">{files.length} {files.length === 1 ? "file" : "files"} for {monthWords(period)}</h2>
            <button className={phxButtonGhostClassName} disabled={isImporting} onClick={startAgain} type="button"><RotateCcw className="h-4 w-4" /> Start again</button>
          </div>
          {slots.length + unplaced.length + reading.length > 0 ? (
            <table className={stackTable}>
              <colgroup className={stackCols}>
                <col style={{ width: "18%" }} />
                <col style={{ width: "33%" }} />
                <col style={{ width: "9%" }} />
                <col style={{ width: "14%" }} />
                <col style={{ width: "26%" }} />
              </colgroup>
              <thead className={stackHead}>
                <tr>
                  <th className="px-3 py-1.5">Distributor</th>
                  <th className="px-3 py-1.5">File</th>
                  <th className="px-3 py-1.5 text-right">Rows</th>
                  <th className="px-3 py-1.5 text-right">Value</th>
                  <th className="px-3 py-1.5">State</th>
                </tr>
              </thead>
              <tbody className={stackBody}>
                {unplaced.map((file) => (
                  <tr className={cn(stackRow, "bg-amber-50/60")} key={file.id}>
                    <td className={stackCell}><StackLabel>Distributor</StackLabel>{picker(file)}</td>
                    <td className={stackCell}>
                      <StackLabel>File</StackLabel>
                      <span className="block break-words font-semibold text-phx-ink">{file.file.name}</span>
                      <button className={linkButton} disabled={isImporting} onClick={() => patch(file.id, { leftOut: true })} type="button">Leave out</button>
                    </td>
                    <td className={cn(stackCell, "hidden md:table-cell")} />
                    <td className={cn(stackCell, "hidden md:table-cell")} />
                    <td className={stackCell}>
                      <StackLabel>State</StackLabel>
                      <StateLine icon={AlertTriangle} tone="warning" word="Whose file is it?" />
                      <p className="mt-0.5 text-xs text-phx-ink-2">{placementWords(file.placement?.reason ?? "unknown", (file.placement?.likely ?? []).map(nameOf))}</p>
                    </td>
                  </tr>
                ))}
                {rows.map(({ held, slot, status, ticks }) => {
                  const panelId = `together-${slot.key}`;
                  const isOpen = open.has(slot.key);
                  const summary = summaries[slot.code];
                  const totals = status?.stage === "rejected" && !status.reconciliation?.rowsCoded ? null : status?.reconciliation;
                  const office = isOfficeDistributorCode(slot.code);
                  const checked = Boolean(status && !status.checking && status.stage !== "working" && status.stage !== "idle") || Boolean(status?.needsReview);
                  const placedByBoth = slot.files.every((f) => !f.chosen && f.placement?.reason === "columns_and_name");
                  const warnings = checked && !slot.imported && status?.stage !== "rejected" ? rowWarnings(status?.validation?.findings ?? [], placedByBoth) : [];
                  return (
                    <Fragment key={slot.key}>
                      <tr className={stackRow}>
                        <td className={stackCell}>
                          <StackLabel>Distributor</StackLabel>
                          <span className="font-black text-phx-ink">{slot.name}</span>
                          {office && !slot.imported ? <span className="mt-0.5 block text-xs text-phx-ink-soft">Goes in last: its units are spread by the other distributors&apos; sales.</span> : null}
                        </td>
                        <td className={stackCell}>
                          <StackLabel>{slot.files.length === 1 ? "File" : "Files"}</StackLabel>
                          <ul className="space-y-1.5">
                            {slot.files.map((file, index) => (
                              <li key={file.id}>
                                <span className="block break-words font-semibold text-phx-ink">{file.file.name}</span>
                                {slot.files.length > 1 && status?.fileRows?.[index] !== undefined ? <span className="block text-xs text-phx-ink-soft">{num(status.fileRows[index])} rows</span> : null}
                                {!file.chosen && file.placement && file.placement.reason !== "columns_and_name" ? <span className="block text-xs text-phx-ink-soft">{placementWords(file.placement.reason, [])}</span> : null}
                                {slot.imported ? null : changing === file.id ? (
                                  <div className="mt-1 space-y-1">{picker(file)}<button className={linkButton} onClick={() => setChanging(null)} type="button">Keep {slot.name}</button></div>
                                ) : (
                                  <span className="flex flex-wrap gap-x-3">
                                    <button className={linkButton} disabled={isImporting} onClick={() => setChanging(file.id)} type="button">Change distributor</button>
                                    <button className={linkButton} disabled={isImporting} onClick={() => patch(file.id, { leftOut: true })} type="button">Leave out</button>
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </td>
                        <td className={cn(stackCell, "tabular-nums text-phx-ink-2 md:text-right")}><StackLabel>Rows</StackLabel>{totals ? num(totals.rowsCoded) : "—"}{totals && office ? <span className="block text-xs text-phx-ink-soft">after the spread</span> : null}</td>
                        <td className={cn(stackCell, "font-semibold tabular-nums text-phx-ink md:text-right")}><StackLabel>Value</StackLabel>{totals ? money(totals.totalValue) : "—"}</td>
                        <td className={stackCell}>
                          <StackLabel>State</StackLabel>
                          {held ? (
                            <>
                              <StateLine icon={Clock} tone="warning" word={`Waits for ${officeHeldBy.join(", ")}`} />
                              <p className="mt-0.5 text-xs text-phx-ink-2">Their sales are part of the spread. Fix that file, or leave it out, and this one goes in.</p>
                            </>
                          ) : <SlotState importingNow={importing?.key === slot.key} slotImported={slot.imported} status={status} waitsForTick={ticks.some((t) => !t.given)} />}
                          {warnings.length > 0 ? <p className="mt-0.5 break-words text-xs font-medium text-amber-800">{warnings.length === 1 ? "Look at this first" : "Look at these first"}: {warnings.join("; ")}.</p> : null}
                          {ticks.map((item) => (
                            <label className="mt-1.5 flex cursor-pointer items-start gap-2 text-xs font-medium text-phx-ink-2" key={item.id}>
                              <input checked={item.given} className="mt-0.5 h-4 w-4 shrink-0 accent-phx-accent" disabled={isImporting} onChange={(e) => tick(slot.key, item, e.target.checked)} type="checkbox" />
                              <span className="min-w-0 break-words">{item.words}</span>
                            </label>
                          ))}
                          <span className="mt-0.5 flex flex-wrap gap-x-3">
                            {checked || isOpen ? (
                              <button {...rowDetailToggleProps(panelId, isOpen)} className={cn(linkButton, "inline-flex items-center gap-1")} onClick={() => setOpen((prev) => { const next = new Set(prev); if (isOpen) next.delete(slot.key); else next.add(slot.key); return next; })} type="button">
                                {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}{isOpen ? "Close the check" : "Open the check"}
                              </button>
                            ) : null}
                            {!slot.imported && status?.stage === "rejected" ? <button className={linkButton} disabled={isImporting || status.checking} onClick={() => void checkAgain(slot.key)} type="button">Check again</button> : null}
                          </span>
                        </td>
                      </tr>
                      <TableRowDetail closed={!isOpen} colSpan={COLUMNS} id={panelId} stacked>
                        <TogetherSlot
                          aiEnabled={aiEnabled}
                          brickOptions={brickOptions}
                          distributorCode={slot.code}
                          distributorName={slot.name}
                          givenFiles={slot.files.map((f) => f.file)}
                          hasDateColumn={summary?.hasDateColumn ?? true}
                          initialPeriod={period}
                          line={checkLine}
                          onStatus={onStatus}
                          productOptions={productOptions}
                          register={register}
                          slotKey={slot.key}
                        />
                      </TableRowDetail>
                    </Fragment>
                  );
                })}
                {reading.map((file) => (
                  <tr className={stackRow} key={file.id}>
                    <td className={cn(stackCell, "hidden md:table-cell")} />
                    <td className={stackCell}><StackLabel>File</StackLabel><span className="block break-words font-semibold text-phx-ink">{file.file.name}</span></td>
                    <td className={cn(stackCell, "hidden md:table-cell")} />
                    <td className={cn(stackCell, "hidden md:table-cell")} />
                    <td className={stackCell}><StackLabel>State</StackLabel>{file.placement ? <StateLine icon={Clock} tone="quiet" word="Read" /> : <StateLine icon={Loader2} spin tone="quiet" word="Reading whose it is" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {leftOut.length > 0 ? (
            <div className="border border-phx-line bg-[#FCFDFE] px-3 py-2">
              <p className={phxLabelTextClassName}>Left out ({leftOut.length})</p>
              <ul className="mt-1 divide-y divide-phx-line">
                {leftOut.map((item) => (
                  <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5" key={item.file.id}>
                    <span className="min-w-0 break-words text-sm"><b className="font-semibold text-phx-ink">{item.file.file.name}</b> <span className="text-xs text-phx-ink-soft">{item.why}</span></span>
                    <span className="flex flex-wrap gap-x-3">
                      {item.normalizer ? <Link className={linkButton} href={EPDA_ONE_SHEET_HREF}>Split it in the Source Normalizer</Link> : null}
                      {item.uploaded ? <button className={linkButton} disabled={isImporting} onClick={() => void checkAgain(null)} type="button">Look again</button> : null}
                      {item.action === "put_back" ? <button className={linkButton} disabled={isImporting} onClick={() => patch(item.file.id, { leftOut: false, putBack: item.file.leftOut ? item.file.putBack : true })} type="button">Put it back</button> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* ── One confirm for all of them ── */}
          <div className="space-y-2 border-t border-phx-line pt-4">
            {imported.length > 0 && !isImporting ? (
              <AdminCallout tone="success"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /><span>{imported.length} {imported.length === 1 ? "distributor file is" : "distributor files are"} imported into {monthWords(period)}: {imported.map((r) => r.slot.name).join(", ")}.</span></AdminCallout>
            ) : null}
            {isImporting || going.length > 0 || checking.length + ticking.length + unplaced.length + reading.length > 0 ? (
              <div className="flex flex-wrap items-center gap-3">
                <button className={phxButtonAccentClassName} disabled={!canImport} onClick={() => void importAll()} type="button">
                  {isImporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  {importing ? `Importing ${importing.at} of ${importing.of}: ${importing.name}` : going.length > 0 ? `Import ${going.length} ${going.length === 1 ? "distributor file" : "distributor files"} into ${monthWords(period)}` : `Import into ${monthWords(period)}`}
                </button>
                {isImporting ? <span className="text-xs font-medium text-phx-ink-soft">Keep this page open until it ends.</span> : going.length > 0 ? <span className="text-xs font-medium text-phx-ink-soft">Worth {money(goingValue)} together.</span> : null}
              </div>
            ) : null}
            {isImporting ? null : (
              <ul aria-live="polite" className="space-y-0.5 text-xs font-semibold text-amber-800">
                {reading.length > 0 ? <li>Reading {reading.length} {reading.length === 1 ? "file" : "files"}.</li> : null}
                {unplaced.length > 0 ? <li>{unplaced.length} {unplaced.length === 1 ? "file waits" : "files wait"} for you to choose the distributor.</li> : null}
                {checking.length > 0 ? <li>Checking {checking.length} more: {checking.map((r) => r.slot.name).join(", ")}.</li> : null}
                {ticking.length > 0 ? <li>Waiting for your tick: {ticking.map((r) => r.slot.name).join(", ")}.</li> : null}
                {refused.length > 0 ? <li className="text-rose-700">Not going in: {refused.map((r) => r.slot.name).join(", ")}. The reason is on its row.</li> : null}
              </ul>
            )}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

type Tone = "quiet" | "good" | "warning" | "danger";
const TONE: Record<Tone, string> = { danger: "text-rose-700", good: "text-emerald-700", quiet: "text-phx-ink-soft", warning: "text-amber-700" };

function StateLine({ icon: Icon, spin, tone, word }: { icon: typeof Clock; spin?: boolean; tone: Tone; word: string }) {
  return <span className={cn("inline-flex items-center gap-1.5 text-sm font-black", TONE[tone])}><Icon aria-hidden className={cn("h-4 w-4 shrink-0", spin && "animate-spin")} />{word}</span>;
}

function SlotState({ importingNow, slotImported, status, waitsForTick }: { importingNow: boolean; slotImported: boolean; status: BulkSlotStatus | undefined; waitsForTick: boolean }) {
  if (slotImported) return <StateLine icon={CheckCircle2} tone="good" word="Imported" />;
  if (importingNow) return <StateLine icon={Loader2} spin tone="quiet" word="Importing" />;
  if (status?.checking) return <StateLine icon={Loader2} spin tone="quiet" word="Checking" />;
  if (!status || status.stage === "idle" || (status.stage === "working" && !status.needsReview)) return <StateLine icon={Clock} tone="quiet" word="Waiting its turn" />;
  if (status.stage === "rejected") {
    return <><StateLine icon={XCircle} tone="danger" word="Refused" /><p className="mt-0.5 break-words text-xs text-phx-ink-2">{refusalWords(status)}</p></>;
  }
  if (status.stage === "commit_failed") {
    return <><StateLine icon={XCircle} tone="danger" word="Not imported" /><p className="mt-0.5 break-words text-xs text-phx-ink-2">{status.error ?? "The import did not finish."} It is tried again with the next import.</p></>;
  }
  if (waitsForTick) return <StateLine icon={AlertTriangle} tone="warning" word="Needs your tick" />;
  return <StateLine icon={CheckCircle2} tone="good" word="Ready" />;
}
