/**
 * READING ANOTHER SERVICE'S JSON.
 *
 * `response.json()` and `JSON.parse` raise a bare SyntaxError for a reply that is not JSON (an HTML
 * error page, a cut-off body, a model that answered in prose). `request.json()` raises the very same
 * error for a malformed request, and `toApiError` answers that one "Request body must be valid JSON."
 * with a 400. So when Google sent a broken reply, the person who pressed Save was told THEIR request
 * was wrong, and nothing was logged. Once thrown the two cannot be told apart, so the reply is named
 * here, where it is read: `toApiError` answers it 503 with the sentence below, and logs it.
 *
 * Only a parse failure is renamed. A timeout, an abort or a dropped connection passes through as it was.
 */
export class OutsideReplyError extends Error {
  constructor(service: string, cause: unknown) {
    super(`${service} sent a reply Phoenix could not read. Try again in a few minutes.`, { cause });
    this.name = "OutsideReplyError";
  }
}

/** `response.json()` for a reply from an outside service, named as a person knows it ("Google Maps"). */
export async function readOutsideJson(response: Pick<Response, "json">, service: string): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    throw error instanceof SyntaxError ? new OutsideReplyError(service, error) : error;
  }
}

/** The same for a reply already read as text. */
export function parseOutsideJson(text: string, service: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new OutsideReplyError(service, error);
  }
}
