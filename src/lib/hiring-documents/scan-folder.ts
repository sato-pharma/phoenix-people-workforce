// ─────────────────────────────────────────────────────────────────────────────────────────────
// The office scanner's inbox, the folder half: Phoenix watches the folder the scanner saves into, from the browser,
// with nothing installed on the computer (Chrome and Edge; every other browser drops or chooses the files instead).
//
// IT ONLY EVER READS. The folder is opened with `mode: "read"`, so nothing in it can be renamed, moved or deleted
// from here, whatever the code asks for.
//
// A SCANNER WRITES ITS FILE OVER SEVERAL SECONDS. A file counts once the same name, size and time have been seen on
// two looks in a row; before that it is half a PDF.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** The part of the browser's folder handle this uses. TypeScript's own DOM types leave the permission calls out. */
export type ScanFolder = {
  name: string;
  queryPermission(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission(options: { mode: "read" }): Promise<PermissionState>;
  values(): AsyncIterable<{ getFile(): Promise<File>; kind: "file" } | { kind: "directory" }>;
};

type FolderPicker = (options: { id: string; mode: "read" }) => Promise<ScanFolder>;

export const SCAN_FOLDER_LOOK_EVERY_MS = 4_000;

/** What a scanner can be set to save and Phoenix can file. */
export const SCAN_FILE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const READABLE = /\.(pdf|jpe?g|png|webp)$/i;
/** What a scanner saves that Phoenix cannot file. Named on screen, because the fix is one setting on the scanner. */
const UNREADABLE_SCAN = /\.(tiff?|bmp|heic|xps|docx?)$/i;

/** The same file seen twice has the same key; the scanner's next `Scan0001.pdf` does not. */
export function scanFileKey(file: { lastModified: number; name: string; size: number }): string {
  return `${file.name}|${file.size}|${file.lastModified}`;
}

/** The files that stopped changing: on this look and on the one before it. */
export function settledScanKeys(previous: ReadonlySet<string>, current: Iterable<string>): string[] {
  return [...current].filter((key) => previous.has(key));
}

/**
 * One watch of the folder, look by look. `pile` is what was lying there when the watch began; `arrived` is what the
 * scanner has finished since. The pile is answered on the second look, never the first: only a file that is the same
 * on two looks goes in it, so a scan still being written as the page opened is not in it half-made. It arrives by
 * itself once the scanner has finished it, like any other new scan.
 */
export function startScanWatch(): (current: Iterable<string>, isNew: (key: string) => boolean) => { arrived: string[]; pile: string[] | null } {
  let previous: ReadonlySet<string> | null = null;
  let lyingThere: ReadonlySet<string> | null = null;
  return (current, isNew) => {
    const seen = new Set(current);
    const settled = previous === null ? null : settledScanKeys(previous, seen).filter(isNew);
    previous = seen;
    if (settled === null) return { arrived: [], pile: null };
    if (lyingThere === null) {
      lyingThere = new Set(settled);
      return { arrived: [], pile: settled };
    }
    const pile = lyingThere;
    return { arrived: settled.filter((key) => !pile.has(key)), pile: null };
  };
}

function folderPicker(): FolderPicker | null {
  if (typeof window === "undefined") return null;
  const picker = (window as unknown as { showDirectoryPicker?: FolderPicker }).showDirectoryPicker;
  return typeof picker === "function" ? picker.bind(window) : null;
}

export function canWatchScanFolder(): boolean {
  return folderPicker() !== null && typeof indexedDB !== "undefined";
}

/** Null when the person closed the picker without choosing. */
export async function pickScanFolder(): Promise<ScanFolder | null> {
  const picker = folderPicker();
  if (!picker) return null;
  try {
    return await picker({ id: "phoenix-scanner", mode: "read" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

export type ScanFolderLook = { files: Map<string, File>; unreadable: number };

/** One look at the folder: the files lying in it, never the ones in folders under it. */
export async function lookInScanFolder(folder: ScanFolder): Promise<ScanFolderLook> {
  const files = new Map<string, File>();
  let unreadable = 0;
  for await (const entry of folder.values()) {
    if (entry.kind !== "file") continue;
    // A file the scanner is still holding, or one removed a moment ago, is simply seen on the next look.
    const file = await entry.getFile().catch(() => null);
    if (!file) continue;
    if (READABLE.test(file.name)) {
      if (file.size > 0) files.set(scanFileKey(file), file);
    } else if (UNREADABLE_SCAN.test(file.name)) {
      unreadable += 1;
    }
  }
  return { files, unreadable };
}

// ── What this browser remembers: the folder, and the files already dealt with ────────────────────

const DB_NAME = "phoenix-scan-inbox";
const STORE = "kept";
const HANDLED_KEPT = 5_000;

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openStore();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = act(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/** The folder chosen last time, or null. A browser that forgot is only asked again. */
export async function rememberedScanFolder(): Promise<ScanFolder | null> {
  return withStore<ScanFolder | undefined>("readonly", (store) => store.get("folder")).then((found) => found ?? null, () => null);
}

export async function rememberScanFolder(folder: ScanFolder | null): Promise<void> {
  try {
    if (folder) await withStore("readwrite", (store) => store.put(folder, "folder"));
    else await withStore("readwrite", (store) => store.delete("folder"));
  } catch {
    // The watch runs all the same; the browser only has to be shown the folder again next time.
  }
}

export async function handledScanKeys(): Promise<Set<string>> {
  const kept = await withStore<string[] | undefined>("readonly", (store) => store.get("handled")).catch(() => undefined);
  return new Set(kept ?? []);
}

/** Forgetting is harmless: a file read twice answers "already on file" and is not filed twice. */
export async function rememberHandledScans(keys: ReadonlySet<string>): Promise<void> {
  await withStore("readwrite", (store) => store.put([...keys].slice(-HANDLED_KEPT), "handled")).catch(() => undefined);
}
