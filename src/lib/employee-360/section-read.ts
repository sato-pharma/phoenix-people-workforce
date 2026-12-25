// Employee 360 — one section of the report, read on its own.

export type SectionResult<T> = { ok: true; value: T } | { ok: false; error: unknown };

/**
 * Starts one section's read and turns its failure into a value at once, so a read still in flight when
 * the profile fails (and the page returns early) is never an unhandled rejection.
 */
export function startSection<T>(read: () => Promise<T>): Promise<SectionResult<T>> {
  return Promise.resolve()
    .then(read)
    .then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
}

export function sectionValue<T>(result: SectionResult<T> | null): T | null {
  return result?.ok ? result.value : null;
}
