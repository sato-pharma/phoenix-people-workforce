// What a Supabase error means. A leaf module, so a reader on the shell's path or the process-health
// tick can ask without loading a whole domain's reads.

/**
 * True when an error means "this database has no such FUNCTION": the migration has not reached it yet
 * (a fresh clone, staging before it lands, a rollback). PostgREST answers PGRST202, Postgres 42883.
 */
export function isMissingRpcError(error: unknown): boolean {
  if (!error) return false;
  const shape = error as { code?: string | null; message?: string | null };
  const code = String(shape.code ?? "");
  if (code === "PGRST202" || code === "42883") return true;
  const message = String(shape.message ?? (error instanceof Error ? error.message : ""));
  return /could not find the function|function .*does not exist/i.test(message);
}

/** True when the client gave up on a request: its fetch throws "Supabase request timed out." (server.ts). */
export function isSupabaseTimeout(error: unknown): boolean {
  return (error instanceof Error ? error.message : String(error)).toLowerCase().includes("timed out");
}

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
