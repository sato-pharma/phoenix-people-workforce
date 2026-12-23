"use client";

import { Eye, EyeOff, FileUp, FolderOpen, Loader2 } from "lucide-react";
import * as React from "react";

import { AdminTableShell } from "@/components/admin/admin-design-system";
import { ScanPaperView } from "@/components/hiring-documents/scan-paper-view";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/form-kit";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  canWatchScanFolder,
  handledScanKeys,
  lookInScanFolder,
  pickScanFolder,
  rememberedScanFolder,
  rememberHandledScans,
  rememberScanFolder,
  SCAN_FILE_ACCEPT,
  SCAN_FOLDER_LOOK_EVERY_MS,
  scanFileKey,
  settledScanKeys,
  type ScanFolder,
} from "@/lib/hiring-documents/scan-folder";
import { SCAN_CHECK_REASONS, type ScanInboxAnswer, type ScanMatchedBy } from "@/lib/hiring-documents/scan-match";
import type { HiringDocumentDefinition, HiringDocumentEmployeeRow } from "@/lib/hiring-documents/types";
import { cn } from "@/lib/utils";

type Props = {
  documents: HiringDocumentDefinition[];
  employees: HiringDocumentEmployeeRow[];
  leavers: HiringDocumentEmployeeRow[];
  /** How many scans are waiting for a person's answer, for the tab that holds this. */
  onAsking: (count: number) => void;
  /** Reload the dashboard once the pile is through, so the ticks and counts follow it. */
  onChanged: () => void | Promise<void>;
  /** Opens a filed paper's person and slot in the form below, where it can be removed. */
  onOpenPaper: (employeeHrId: string, documentId: string) => void;
};

type FiledScan = {
  already: boolean;
  documentId: string;
  documentName: string;
  employeeHrId: string;
  employeeName: string;
  fileId: string | null;
  matchedBy: ScanMatchedBy | "person";
};

type ScanRow = {
  documentId: string;
  employeeHrId: string;
  error: string | null;
  file: File;
  filed: FiledScan | null;
  id: string;
  question: string | null;
  nameOnPaper: string | null;
  state: "asking" | "failed" | "filed" | "filing" | "reading" | "waiting";
};

type Watch =
  | { phase: "asks" | "lost" | "watching"; folder: ScanFolder }
  | { folder: null; phase: "none" | "unsupported" };

const READ_AT_ONCE = 2;
const READABLE_TYPES = new Set(SCAN_FILE_ACCEPT.split(","));
const FILED_BY: Record<FiledScan["matchedBy"], string> = {
  name: "By the name on the paper",
  national_id: "By the ID number on the paper",
  person: "By you",
};
const headingClassName = "text-phx-2xs font-black uppercase tracking-[0.12em] text-phx-ink-soft";

const files = (count: number) => `${count} ${count === 1 ? "file" : "files"}`;

/**
 * The office scanner's inbox (owner, 23 Dec 2026). Scans come from the scanner's own folder, or are dropped here.
 * Phoenix files the ones it is sure of and asks about the rest; the rule for "sure" is `scan-match.ts`.
 * Nothing is filed as a guess and nothing leaves the scanning computer until it is filed or read.
 */
export function HiringScanInbox({ documents, employees, leavers, onAsking, onChanged, onOpenPaper }: Props) {
  const [rows, setRows] = React.useState<ScanRow[]>([]);
  const [watch, setWatch] = React.useState<Watch>({ folder: null, phase: "none" });
  /** What was already lying in the folder when the watch began. It waits for a press. */
  const [backlog, setBacklog] = React.useState<File[]>([]);
  const [unreadable, setUnreadable] = React.useState(0);
  const [refused, setRefused] = React.useState(0);
  const [over, setOver] = React.useState(false);
  /** The one paper drawn open beside its question. One at a time: a drawn page holds a lot of memory. */
  const [openId, setOpenId] = React.useState<string | null>(null);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const handledRef = React.useRef<Set<string>>(new Set());
  const takenRef = React.useRef<Set<string>>(new Set());
  const filedSinceReloadRef = React.useRef(false);

  const asking = rows.filter((row) => row.state === "asking" || row.state === "filing");
  const failed = rows.filter((row) => row.state === "failed");
  const filed = rows.filter((row) => row.state === "filed");
  const reading = rows.filter((row) => row.state === "reading");
  const waiting = rows.filter((row) => row.state === "waiting");
  const askingCount = asking.length + failed.length;
  // The name says who. The HR ID joins it only where two people share one name, or HR could not tell them apart.
  const sharedNames = React.useMemo(() => {
    const seen = new Set<string>();
    const shared = new Set<string>();
    for (const { fullName } of [...employees, ...leavers]) (seen.has(fullName) ? shared : seen).add(fullName);
    return shared;
  }, [employees, leavers]);
  const personLabel = ({ fullName, hrId }: HiringDocumentEmployeeRow) => (sharedNames.has(fullName) ? `${fullName} — ${hrId}` : fullName);
  const idle = reading.length + waiting.length === 0 && !rows.some((row) => row.state === "filing");

  const change = React.useCallback((id: string, next: Partial<ScanRow>) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...next } : row)));
  }, []);

  const markHandled = React.useCallback((ids: readonly string[]) => {
    for (const id of ids) handledRef.current.add(id);
    void rememberHandledScans(handledRef.current);
  }, []);

  /** Into the pile, once each: the same file dropped twice is one row. */
  const take = React.useCallback((incoming: readonly File[]) => {
    const fresh = incoming.filter((file) => {
      const id = scanFileKey(file);
      if (takenRef.current.has(id)) return false;
      takenRef.current.add(id);
      return true;
    });
    if (fresh.length === 0) return;
    setRows((current) => [
      ...current,
      ...fresh.map((file) => ({
        documentId: "",
        employeeHrId: "",
        error: null,
        file,
        filed: null,
        id: scanFileKey(file),
        nameOnPaper: null,
        question: null,
        state: "waiting" as const,
      })),
    ]);
  }, []);

  function takeChosen(chosen: readonly File[]) {
    const readable = chosen.filter((file) => READABLE_TYPES.has(file.type));
    setRefused(chosen.length - readable.length);
    take(readable);
  }

  function leaveOut(ids: readonly string[]) {
    markHandled(ids);
    setRows((current) => current.filter((row) => !ids.includes(row.id)));
  }

  // ── Reading ────────────────────────────────────────────────────────────────────────────────────

  const read = React.useCallback(
    async (row: ScanRow) => {
      change(row.id, { error: null, state: "reading" });
      try {
        const body = new FormData();
        body.append("file", row.file);
        const response = await fetch("/api/hiring-documents/scan-inbox", { body, method: "POST" });
        const payload = (await response.json().catch(() => null)) as { answer?: ScanInboxAnswer; message?: string } | null;
        const answer = payload?.answer;
        if (!response.ok || !answer) {
          change(row.id, { error: payload?.message ?? "Phoenix could not take this file.", state: "failed" });
          return;
        }
        if (answer.outcome === "check") {
          change(row.id, {
            documentId: answer.documentId ?? "",
            employeeHrId: answer.employeeHrId ?? "",
            nameOnPaper: answer.nameOnPaper,
            question: SCAN_CHECK_REASONS[answer.reason],
            state: "asking",
          });
          return;
        }
        if (answer.outcome === "filed") filedSinceReloadRef.current = true;
        markHandled([row.id]);
        change(row.id, { filed: { ...answer, already: answer.outcome === "already_on_file" }, state: "filed" });
      } catch {
        change(row.id, { error: "The file did not reach Phoenix. Check the connection and try again.", state: "failed" });
      }
    },
    [change, markHandled],
  );

  React.useEffect(() => {
    const next = rows.find((row) => row.state === "waiting");
    if (!next || rows.filter((row) => row.state === "reading").length >= READ_AT_ONCE) return;
    const timer = setTimeout(() => void read(next), 0);
    return () => clearTimeout(timer);
  }, [read, rows]);

  /** The person's own answer, filed through the same door as any upload on this screen. */
  async function fileAsChosen(row: ScanRow) {
    if (!row.employeeHrId || !row.documentId) return;
    change(row.id, { error: null, state: "filing" });
    try {
      const body = new FormData();
      body.set("employeeHrId", row.employeeHrId);
      body.set("documentId", row.documentId);
      body.set("mode", "upload");
      body.append("file", row.file);
      const response = await fetch("/api/hiring-documents/files", { body, method: "POST" });
      const payload = (await response.json().catch(() => null)) as { files?: Array<{ id: string }>; message?: string } | null;
      if (!response.ok) {
        change(row.id, { error: payload?.message ?? "Phoenix could not file this paper.", state: "asking" });
        return;
      }
      filedSinceReloadRef.current = true;
      markHandled([row.id]);
      const person = [...employees, ...leavers].find((employee) => employee.hrId === row.employeeHrId);
      change(row.id, {
        filed: {
          already: false,
          documentId: row.documentId,
          documentName: documents.find((document) => document.id === row.documentId)?.name ?? "",
          employeeHrId: row.employeeHrId,
          employeeName: person?.fullName ?? "",
          fileId: payload?.files?.[0]?.id ?? null,
          matchedBy: "person",
        },
        state: "filed",
      });
    } catch {
      change(row.id, { error: "The file did not reach Phoenix. Check the connection and try again.", state: "asking" });
    }
  }

  // One reload when the pile is through, not one a paper: a tray of forty would redraw the page forty times.
  const onChangedRef = React.useRef(onChanged);
  React.useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);
  React.useEffect(() => {
    if (!idle || !filedSinceReloadRef.current) return;
    filedSinceReloadRef.current = false;
    void onChangedRef.current();
  }, [idle]);

  React.useEffect(() => {
    onAsking(askingCount);
  }, [askingCount, onAsking]);

  // ── The scanner's folder ───────────────────────────────────────────────────────────────────────

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!canWatchScanFolder()) {
        if (!cancelled) setWatch({ folder: null, phase: "unsupported" });
        return;
      }
      const folder = await rememberedScanFolder();
      if (!folder || cancelled) return;
      const permission = await folder.queryPermission({ mode: "read" }).catch(() => "denied" as const);
      if (!cancelled) setWatch({ folder, phase: permission === "granted" ? "watching" : "asks" });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const watchedFolder = watch.phase === "watching" ? watch.folder : null;
  React.useEffect(() => {
    if (!watchedFolder) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previous: Set<string> | null = null;
    // The files lying there when the watch began. Null until the second look: only a file that is the same on
    // two looks goes in the pile, so a scan still being written as the page opened is not in it half-made. It
    // arrives by itself once the scanner has finished it, like any other new scan.
    let lyingThere: Set<string> | null = null;

    async function look(folder: ScanFolder) {
      try {
        if (previous === null) for (const id of await handledScanKeys()) handledRef.current.add(id);
        const found = await lookInScanFolder(folder);
        if (stopped) return;
        const isNew = (id: string) => !handledRef.current.has(id) && !takenRef.current.has(id);
        if (previous !== null) {
          const settled = settledScanKeys(previous, found.files.keys()).filter(isNew);
          if (lyingThere === null) {
            lyingThere = new Set(settled);
            setBacklog(settled.flatMap((id) => found.files.get(id) ?? []));
          } else {
            const pile = lyingThere;
            take(settled.filter((id) => !pile.has(id)).flatMap((id) => found.files.get(id) ?? []));
          }
        }
        previous = new Set(found.files.keys());
        setUnreadable(found.unreadable);
      } catch {
        if (!stopped) setWatch({ folder, phase: "lost" });
        return;
      }
      timer = setTimeout(() => void look(folder), SCAN_FOLDER_LOOK_EVERY_MS);
    }

    void look(watchedFolder);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [take, watchedFolder]);

  async function chooseFolder() {
    const folder = await pickScanFolder().catch(() => null);
    if (!folder) return;
    await rememberScanFolder(folder);
    setBacklog([]);
    setWatch({ folder, phase: "watching" });
  }

  async function carryOn(folder: ScanFolder) {
    const permission = await folder.requestPermission({ mode: "read" }).catch(() => "denied" as const);
    if (permission === "granted") setWatch({ folder, phase: "watching" });
  }

  function stopWatching() {
    void rememberScanFolder(null);
    setBacklog([]);
    setUnreadable(0);
    setWatch({ folder: null, phase: "none" });
  }

  function answerBacklog(sort: boolean) {
    if (sort) take(backlog);
    else markHandled(backlog.map(scanFileKey));
    setBacklog([]);
  }

  return (
    <AdminTableShell
      description="Scan signed papers on any scanner. Phoenix reads each one, finds the employee and files it. When it is not sure, it asks you."
      title="From the office scanner"
    >
      <div className="space-y-4 p-4">
        <div className="grid items-stretch gap-4 lg:grid-cols-2">
          <div className={cn("border border-phx-line bg-white p-4", watch.phase === "unsupported" && "hidden sm:block")}>
            {watch.phase === "watching" ? (
              <>
                <p className={headingClassName}>Watching the scanner’s folder</p>
                <p className="mt-1 break-words text-sm font-black text-phx-ink">{watch.folder.name}</p>
                <p className="mt-0.5 text-sm text-phx-ink-soft">
                  Every new scan is picked up by itself while this page is open. Nothing in the folder is changed.
                </p>
                {backlog.length > 0 ? (
                  <div className="mt-3 border border-phx-line bg-phx-paper p-3">
                    <p className="text-sm font-bold text-phx-ink">{files(backlog.length)} already in the folder.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button className="h-9" onClick={() => answerBacklog(true)} type="button">
                        Sort {backlog.length === 1 ? "it" : "them"} now
                      </Button>
                      <Button className="h-9" onClick={() => answerBacklog(false)} type="button" variant="secondary">
                        Leave {backlog.length === 1 ? "it" : "them"}
                      </Button>
                    </div>
                  </div>
                ) : null}
                {unreadable > 0 ? (
                  <p className="mt-3 text-sm font-bold text-phx-warn">
                    {files(unreadable)} in the folder cannot be filed. Set the scanner to save as PDF or JPG.
                  </p>
                ) : null}
                <Button className="mt-3 h-9" onClick={stopWatching} type="button" variant="secondary">
                  Stop watching
                </Button>
              </>
            ) : watch.phase === "asks" ? (
              <>
                <p className={headingClassName}>The scanner’s folder</p>
                <p className="mt-1 break-words text-sm font-black text-phx-ink">{watch.folder.name}</p>
                <p className="mt-0.5 text-sm text-phx-ink-soft">
                  The browser asks once more before Phoenix may read it. Choose “Allow on every visit” and it will not ask again.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button className="h-9" onClick={() => void carryOn(watch.folder)} type="button">
                    Start watching
                  </Button>
                  <Button className="h-9" onClick={() => void chooseFolder()} type="button" variant="secondary">
                    Choose another folder
                  </Button>
                </div>
              </>
            ) : watch.phase === "unsupported" ? (
              <>
                <p className={headingClassName}>The scanner’s folder</p>
                <p className="mt-1 text-sm text-phx-ink-soft">
                  This browser cannot watch a folder. Open Phoenix in Chrome or Edge on the computer to have new scans picked up by themselves.
                </p>
              </>
            ) : (
              <>
                <p className={headingClassName}>The scanner’s folder</p>
                <p className="mt-1 text-sm font-black text-phx-ink">
                  {watch.phase === "lost" ? `Phoenix can no longer open “${watch.folder.name}”.` : "Let Phoenix pick up new scans by itself"}
                </p>
                <p className="mt-0.5 text-sm text-phx-ink-soft">
                  Choose the folder the scanner saves into, once. Phoenix only reads it and changes nothing in it.
                </p>
                <Button className="mt-3 h-9 gap-2" onClick={() => void chooseFolder()} type="button">
                  <FolderOpen aria-hidden className="h-4 w-4" />
                  Choose the folder
                </Button>
              </>
            )}
          </div>

          <div
            className={cn(
              "flex flex-col items-start justify-center gap-2 border border-dashed p-4",
              over ? "border-phx-accent bg-phx-accent-soft" : "border-phx-line-strong bg-white",
            )}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setOver(false);
              takeChosen(Array.from(event.dataTransfer.files));
            }}
          >
            <p className="text-sm font-black text-phx-ink">
              <span className="hidden sm:inline">Drop scanned files here, for any number of people</span>
              <span className="sm:hidden">Choose scanned files, for any number of people</span>
            </p>
            <p className="text-sm text-phx-ink-soft">One paper in each file. PDF, JPG, PNG or WEBP, up to 15 MB each.</p>
            <input
              accept={SCAN_FILE_ACCEPT}
              className="hidden"
              multiple
              onChange={(event) => {
                const chosen = Array.from(event.target.files ?? []);
                event.target.value = "";
                takeChosen(chosen);
              }}
              ref={inputRef}
              type="file"
            />
            <Button className="h-9 gap-2" onClick={() => inputRef.current?.click()} type="button" variant="secondary">
              <FileUp aria-hidden className="h-4 w-4" />
              Choose files
            </Button>
            {refused > 0 ? (
              <p className="text-sm font-bold text-phx-warn">{files(refused)} left out: only PDF, JPG, PNG and WEBP can be filed.</p>
            ) : null}
          </div>
        </div>

        <div aria-live="polite">
          {reading.length + waiting.length > 0 ? (
            <p className="flex items-center gap-2 text-sm font-bold text-phx-ink">
              <Loader2 aria-hidden className="h-4 w-4 animate-spin text-phx-accent-press" />
              Reading {files(reading.length + waiting.length)}
            </p>
          ) : null}
        </div>

        {askingCount > 0 ? (
          <div>
            <h3 className={headingClassName}>Needs your answer · {askingCount}</h3>
            <ul className="mt-2 space-y-2">
              {[...asking, ...failed].map((row) => (
                <li className="border border-l-[3px] border-phx-line border-l-phx-warn bg-white p-3" key={row.id}>
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="text-sm font-black text-phx-ink">{row.state === "failed" ? row.error : row.question}</p>
                      {row.nameOnPaper ? (
                        <p className="mt-0.5 break-words text-sm text-phx-ink">
                          Name on the paper: <bdi className="font-bold">{row.nameOnPaper}</bdi>
                        </p>
                      ) : null}
                      <p className="mt-0.5 break-words text-phx-xs font-semibold text-phx-ink-soft">{row.file.name}</p>
                    </div>
                    <Button
                      aria-expanded={openId === row.id}
                      className="h-9 gap-2"
                      onClick={() => setOpenId(openId === row.id ? null : row.id)}
                      type="button"
                      variant="secondary"
                    >
                      {openId === row.id ? <EyeOff aria-hidden className="h-4 w-4" /> : <Eye aria-hidden className="h-4 w-4" />}
                      {openId === row.id ? "Hide the paper" : "See the paper"}
                    </Button>
                  </div>
                  {openId === row.id ? <ScanPaperView file={row.file} /> : null}
                  {row.state === "failed" ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button className="h-9" onClick={() => change(row.id, { state: "waiting" })} type="button">
                        Try again
                      </Button>
                      <Button className="h-9" onClick={() => leaveOut([row.id])} type="button" variant="secondary">
                        Leave it out
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-3 grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                      <div>
                        <FieldLabel htmlFor={`scan-person-${row.id}`}>Employee</FieldLabel>
                        <SearchableSelect
                          disabled={row.state === "filing"}
                          id={`scan-person-${row.id}`}
                          onChange={(event) => change(row.id, { employeeHrId: event.target.value })}
                          value={row.employeeHrId}
                          wrapValue
                        >
                          <option value="">Choose an employee</option>
                          {employees.map((employee) => (
                            <option key={employee.hrId} value={employee.hrId}>
                              {personLabel(employee)}
                            </option>
                          ))}
                          {leavers.map((leaver) => (
                            <option key={leaver.hrId} value={leaver.hrId}>
                              {personLabel(leaver)} (left)
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                      <div>
                        <FieldLabel htmlFor={`scan-paper-${row.id}`}>Paper</FieldLabel>
                        <SearchableSelect
                          disabled={row.state === "filing"}
                          id={`scan-paper-${row.id}`}
                          onChange={(event) => change(row.id, { documentId: event.target.value })}
                          value={row.documentId}
                          wrapValue
                        >
                          <option value="">Choose a paper</option>
                          {documents.map((document) => (
                            <option key={document.id} value={document.id}>
                              {document.name}
                            </option>
                          ))}
                        </SearchableSelect>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          className="h-10 gap-2"
                          disabled={row.state === "filing" || !row.employeeHrId || !row.documentId}
                          onClick={() => void fileAsChosen(row)}
                          type="button"
                        >
                          {row.state === "filing" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : null}
                          File it
                        </Button>
                        <Button
                          className="h-10"
                          disabled={row.state === "filing"}
                          onClick={() => leaveOut([row.id])}
                          type="button"
                          variant="secondary"
                        >
                          Leave it out
                        </Button>
                      </div>
                      {row.error ? <p className="text-sm font-bold text-phx-danger md:col-span-3">{row.error}</p> : null}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {filed.length > 0 ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={headingClassName}>Filed · {filed.length}</h3>
              <Button
                className="h-8"
                onClick={() => setRows((current) => current.filter((row) => row.state !== "filed"))}
                type="button"
                variant="secondary"
              >
                Clear this list
              </Button>
            </div>
            <ul className="mt-2 divide-y divide-phx-line border border-phx-line bg-white">
              {filed.map(({ filed: paper, id }) =>
                paper ? (
                  <li
                    className="grid items-center gap-x-4 gap-y-1 px-3 py-2.5 md:grid-cols-[minmax(0,3fr)_minmax(0,3fr)_minmax(0,3fr)_auto]"
                    key={id}
                  >
                    <p className="break-words text-sm font-black text-phx-ink">{paper.employeeName}</p>
                    <p className="break-words text-sm font-semibold text-phx-ink">{paper.documentName}</p>
                    <p className={cn("text-phx-xs font-bold", paper.already ? "text-phx-ink-soft" : "text-phx-ok")}>
                      {paper.already ? "Already on file, not filed twice" : FILED_BY[paper.matchedBy]}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-2 md:mt-0">
                      {paper.fileId ? (
                        <Button asChild className="h-8" variant="secondary">
                          <a href={`/api/hiring-documents/files/${paper.fileId}`} rel="noreferrer" target="_blank">
                            See it
                          </a>
                        </Button>
                      ) : null}
                      <Button
                        aria-label={`Open ${paper.documentName} of ${paper.employeeName}`}
                        className="h-8"
                        onClick={() => onOpenPaper(paper.employeeHrId, paper.documentId)}
                        type="button"
                        variant="secondary"
                      >
                        Open
                      </Button>
                    </div>
                  </li>
                ) : null,
              )}
            </ul>
          </div>
        ) : null}
      </div>
    </AdminTableShell>
  );
}
