// Phoenix CRM — a read that timed out is tried once more. A pure leaf (it imports nothing), so the rules modules
// that run on the phone and in the tests can use it; `tests/phoenix-crm-boundary.test.ts` keeps them off `@/lib/supabase`.

/**
 * True when a read gave up waiting rather than being answered: the client's own "Supabase request timed out." (an
 * AbortError, `src/lib/supabase/server.ts`), whether it arrives as an Error or as PostgREST's plain error object with
 * that message and an empty code. A database answer (any error carrying a code, such as PGRST116, 42501 or a
 * statement timeout's 57014) is not one.
 */
export function isReadTimeout(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const shape = error as { name?: unknown; message?: unknown; code?: unknown };
  const code = typeof shape.code === "string" ? shape.code.trim() : "";
  if (code !== "") return false;
  const message = typeof shape.message === "string" ? shape.message : "";
  return shape.name === "AbortError" || /\btimed out\b/i.test(message) || /AbortError/.test(message);
}

/**
 * 🔴 A READ THAT TIMED OUT IS TRIED ONCE MORE, AND ONLY THAT — for the reads that call this, never every read.
 *
 * Twice in two days (17 Dec 17:16 and 18 Dec 14:36 Cairo) one request never reached Supabase: its edge log has no
 * line for it, the server and the database were both healthy, and the same read answered in under a second on the
 * reload. One more try saves the screen. Only a TIMEOUT (`isReadTimeout`) is tried again, never a real database
 * answer, and only once, so the worst case is one extra wait. The app-wide rule in `src/lib/supabase/server.ts` (no
 * retry on a timeout, because in a real overload a retry doubles the queue) is unchanged: a caller opts in here, and
 * only for a READ, where a repeat is safe.
 */
export async function retryReadOnceOnTimeout<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!isReadTimeout(error)) throw error;
    return read();
  }
}
