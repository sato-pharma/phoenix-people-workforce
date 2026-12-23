/**
 * What a refused download says on the page: the server's sentence, then its `error`, then the caller's own
 * words. `message` comes first because `error` is often a code ("rate_limited"), and a code is not a sentence.
 */
export async function downloadRefusalMessage(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
  for (const text of [body?.message, body?.error]) {
    if (typeof text === "string" && text.trim()) return text;
  }
  return fallback;
}
