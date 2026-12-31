/**
 * Loads every page's own code into the page server just after it starts, so that the first person to open a page after a
 * release does not hold everybody else while it loads.
 *
 * WHY (31 Dec 2026, "Fix the server freezes"). Nine of the first seventeen freezes the recorder read were a page being
 * opened for the first time after a release: its code, and everything that code imports, is read and run in one go on the
 * thread that answers everyone. Measured on a production build: 0.8 s for the portal's home, 0.5 s for the first look at
 * the bell. There were about 40 releases that day. Next does load an "entry" for every page at start, but its routes load
 * lazily, so that is an empty shell: the page's own code still waits for its first visitor.
 *
 * WHEN. Before the server is given anybody: until it is done, /api/readyz says "not ready" and Railway keeps the old
 * version serving (start-up-hold.ts, which also ends the wait after two minutes whatever happened). All of it, 2,109
 * pages and answers, took 3.5 s on a quiet machine and 32 s on a busy one with visitors already in. Each page is one step
 * and the server rests in between.
 *
 * WHAT IT COSTS. About 95 MB of the server's memory (195 MB before the first clean-up), and 23 MB for the print engine, most
 * of which a working day loads anyway. The browser's half of a page is left alone: its first visit takes 0.02 to 0.12 s.
 *
 * It asks for each page with Next's own loader, and walks the page as Next's own build does. Nothing is rendered and no
 * page's work runs. A page that cannot be loaded here is said in the log and left to its first visitor.
 * `PHOENIX_PAGE_CODE_WARM_UP=off` switches it off without a release.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { logInfo, logWarning } from "@/lib/observability/log";
import { unrefTimer } from "@/lib/platform/in-process-host";
import { resolveProcessRole } from "@/lib/platform/process-role";
import { holdVisitors } from "@/lib/platform/start-up-hold";
import { yieldToEventLoop } from "@/lib/platform/yield-to-event-loop";

/** Long enough for the server to be listening first. */
export const PAGE_CODE_WARM_UP_DELAY_MS = 1_000;

/** What Next answers for a page (a tree of files) or for an answer under app/api (`ensureUserland`). */
export type PageEntry = {
  patchFetch?: () => void;
  routeModule: { ensureUserland?: () => Promise<void>; userland?: { loaderTree?: unknown } };
};

export type PageCodeSource = { load: (page: string) => Promise<PageEntry>; pages: () => Promise<string[]> };

export type WarmUpReport = { failed: string[]; loaded: number; longestMs: number; longestPage: string | null; ms: number };

/** Every file of a page, from its outer layout in: Next keeps each as [how to load it, its path]. */
export function filesOfPage(tree: unknown): Array<() => unknown> {
  if (!Array.isArray(tree)) return [];
  const [, inside, files] = tree as [unknown, Record<string, unknown> | undefined, Record<string, unknown> | undefined];
  const own = Object.values(files ?? {}).flatMap((file) => (Array.isArray(file) && typeof file[0] === "function" ? [file[0] as () => unknown] : []));
  return [...own, ...Object.values(inside ?? {}).flatMap(filesOfPage)];
}

/** Loads the code of every page, one step at a time, the server resting after each. A page that fails stops no other. */
export async function loadPageCode(source: PageCodeSource, rest: () => Promise<void> = yieldToEventLoop): Promise<WarmUpReport> {
  const began = performance.now();
  const report: WarmUpReport = { failed: [], loaded: 0, longestMs: 0, longestPage: null, ms: 0 };
  for (const page of await source.pages()) {
    const step = async <T>(work: () => T): Promise<Awaited<T>> => {
      const at = performance.now();
      try {
        return await work();
      } finally {
        const ms = Math.round(performance.now() - at);
        if (ms > report.longestMs) Object.assign(report, { longestMs: ms, longestPage: page });
        await rest();
      }
    };
    try {
      const { patchFetch, routeModule } = await step(() => source.load(page));
      // As Next's own start-up does: its fetch is in place before a page's code can keep a copy of the old one.
      patchFetch?.();
      if (routeModule.ensureUserland) await step(() => routeModule.ensureUserland?.());
      for (const file of filesOfPage(routeModule.userland?.loaderTree)) await step(file);
      report.loaded += 1;
    } catch {
      report.failed.push(page);
    }
  }
  report.ms = Math.round(performance.now() - began);
  return report;
}

/** The pages of the build this process serves, through the loader Next itself uses, from the folder it was started in. */
export function builtPages(folder: string = process.cwd()): PageCodeSource {
  // `turbopackIgnore`: a path made at run time, which the bundler must not follow across the whole project.
  const distDir = path.join(/* turbopackIgnore: true */ folder, ".next");
  // Asked of Node at run time, never imported: this must be the very copy the server is running on, not one of the bundle's.
  const nextRequire = process.getBuiltinModule("node:module").createRequire(path.join(/* turbopackIgnore: true */ folder, "server.js"));
  const { loadComponents } = nextRequire("next/dist/server/load-components") as {
    loadComponents: (options: Record<string, unknown>) => Promise<{ ComponentMod: PageEntry }>;
  };
  return {
    load: async (page) => (await loadComponents({ distDir, isAppPath: true, isDev: false, needsManifestsForLegacyReasons: false, page, sriEnabled: false })).ComponentMod,
    pages: async () => Object.keys(JSON.parse(await readFile(/* turbopackIgnore: true */ path.join(/* turbopackIgnore: true */ distDir, "server", "app-paths-manifest.json"), "utf8")) as Record<string, string>),
  };
}

/**
 * The pages, then the engine that prints papers, cards and certificates: whoever printed first after a release loaded it
 * with everybody waiting (0.86 s on 31 Dec 2026, a performance card). Without the engine a print says so, as before.
 */
export async function loadBeforeVisitors(
  source: PageCodeSource = builtPages(),
  loadPrintEngine: () => Promise<unknown> = async () => (await import("@/lib/pdf/chromium")).isChromiumAvailable(),
): Promise<WarmUpReport> {
  const report = await loadPageCode(source);
  await loadPrintEngine();
  return report;
}

/** Why this process does not load the pages' code at start-up, or null when it does. */
export function pageCodeWarmUpRefusal(env: Record<string, string | undefined>): string | null {
  if (env.NODE_ENV !== "production") return "not a production build";
  if (env.PHOENIX_PAGE_CODE_WARM_UP?.trim().toLowerCase() === "off") return "switched off by PHOENIX_PAGE_CODE_WARM_UP";
  if (!(env.RAILWAY_ENVIRONMENT_NAME ?? "").trim()) return "not running on Railway";
  const role = resolveProcessRole(env.PHOENIX_PROCESS_ROLE);
  return role === "web" || role === "all" ? null : `PHOENIX_PROCESS_ROLE is '${role}', which answers no pages`;
}

/** What the log is told. A page that failed is named: its first visitor will wait for it, or meet the same error. */
export function reportWarmUp({ failed, ...report }: WarmUpReport): void {
  const context = { ...report, failed: failed.length, ...(failed.length > 0 ? { firstFailed: failed.slice(0, 5) } : {}) };
  if (failed.length > 0) logWarning("Some pages' code was not loaded at start-up", { context, labels: { event: "page_code_warm_up_incomplete" } });
  else logInfo("every page's code is in memory", { context, labels: { event: "page_code_warmed" } });
}

let started = false;

export function startPageCodeWarmUp(
  env: Record<string, string | undefined> = process.env,
  load: () => Promise<WarmUpReport> = loadBeforeVisitors,
  delayMs: number = PAGE_CODE_WARM_UP_DELAY_MS,
): { reason?: string; started: boolean } {
  if (started) return { reason: "already started", started: false };
  const refusal = pageCodeWarmUpRefusal(env);
  if (refusal) return { reason: refusal, started: false };
  started = true;
  const letVisitorsIn = holdVisitors();
  unrefTimer(
    setTimeout(() => {
      load()
        .finally(letVisitorsIn)
        .then(reportWarmUp, (error) => logWarning("The pages' code was not loaded at start-up", { error, labels: { event: "page_code_warm_up_failed" } }));
    }, delayMs),
  );
  return { started: true };
}

/** Test-only. */
export function _resetPageCodeWarmUp(): void {
  started = false;
}
