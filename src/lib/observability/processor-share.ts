// How long the page thread RAN, and how long it was ready to run but was given no processor.
//
// WHY (31 Dec 2026). After a day of removing the code that held the page server, two freezes of 1.2 and 1.3 s named no
// code at all. The machine was the reason: Railway runs many customers on one, that one carried about 130 jobs on 48
// processors, and the page thread had waited 139 s for its turn against 140 s of work. The same loop ran three times
// faster on staging's machine, which was quiet. Nothing in the log said so. The kernel keeps the account; this reads it.
//
// `/proc/self/schedstat` is the FIRST thread of the process, which in the page server is the one that answers everybody,
// whichever thread asks. Linux only: anywhere else there is no answer, never a zero.

import { readFileSync } from "node:fs";

export type ProcessorShare = { ranMs: number; waitedMs: number };

export const PROCESSOR_SHARE_FILE = "/proc/self/schedstat";

/** "<ran ns> <waited ns> <turns>", in whole milliseconds; null when it is not that. */
export function parseProcessorShare(text: string): ProcessorShare | null {
  const [ran, waited] = text.trim().split(/\s+/).map(Number);
  if (!Number.isFinite(ran) || !Number.isFinite(waited)) return null;
  return { ranMs: Math.round(ran / 1e6), waitedMs: Math.round(waited / 1e6) };
}

/** Since the process started, or null where the kernel does not say. */
export function readProcessorShare(): ProcessorShare | null {
  try {
    // `turbopackIgnore`: the kernel's file, not one of the build's to trace.
    return parseProcessorShare(readFileSync(/* turbopackIgnore: true */ PROCESSOR_SHARE_FILE, "utf8"));
  } catch {
    return null;
  }
}

/** What was added between two readings; null when either is missing. */
export function processorShareBetween(before: ProcessorShare | null, after: ProcessorShare | null): ProcessorShare | null {
  if (!before || !after) return null;
  return { ranMs: after.ranMs - before.ranMs, waitedMs: after.waitedMs - before.waitedMs };
}
