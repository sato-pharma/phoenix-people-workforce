/**
 * WHAT AEGIS ANSWERS, read and checked. `GET <AEGIS_URL>/api/phoenix/messages`, every five minutes.
 *
 * Phoenix treats the answer as somebody else's words: another system wrote it, and it goes to people's
 * phones under Phoenix's name. So it is asked for once, with no redirect followed and a size and a time
 * limit; each line is kept only when it has exactly the shape agreed; a text that carries a link or an
 * e-mail address is refused, because AEGIS never writes one and a stranger would; and a message can open
 * nothing but its own number in AEGIS, through Phoenix's own page.
 */
import { canonicalHrIdKey } from "@/lib/hr-id";

export const AEGIS_FEED_TIMEOUT_MS = 8_000;
const MAX_BYTES = 1_000_000;
const MAX_PEOPLE = 2_000;
const MAX_MESSAGES = 1_000;

export type AegisMessage = { at: string; hrId: string; id: number; text: string; title: string; urgent: boolean };
/** `signsIn`: has a way to sign in to AEGIS. `mayChoose`: may choose the password from here. */
export type AegisPerson = { hrId: string; mayChoose: boolean; signsIn: boolean };
/** `lookedAt`: when AEGIS last looked at what waits for people; null when it never has. `refused`: how many lines were left out. */
export type AegisFeed = { admins: string[]; at: string; lookedAt: string | null; messages: AegisMessage[]; people: AegisPerson[]; refused: number };

export class AegisFeedError extends Error {
  /** One plain word group for the notice to the administrators; never the answer itself. */
  readonly why: "has not answered" | "has refused Phoenix's token" | "has answered something Phoenix cannot read";
  constructor(why: AegisFeedError["why"], detail?: string) {
    super(detail ? `AEGIS ${why}: ${detail}` : `AEGIS ${why}`);
    this.name = "AegisFeedError";
    this.why = why;
  }
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const hrIdOf = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$/.test(value) && canonicalHrIdKey(value) ? value : null;

/**
 * One line of plain words, or null: no control character, no markup, no address of any kind. The marks that keep a date
 * the right way round inside an Arabic sentence (U+2066 to U+2069) are words too; the ones that turn text around are not.
 *
 * A phone makes a link of any two words with a dot between them (aegis-login.shop, bit.ly, an Arabic domain), so any such
 * pair is refused, whatever comes after the dot. "e.g." and "version 2.0" are not pairs of words.
 */
export function wordsOf(value: unknown, longest: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text || text.length > longest) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\u202a-\u202e<>@]/.test(text)) return null;
  return /:\/\/|[\p{L}\p{M}\d-]\.[\p{L}\p{M}]{2,}|\d+\.\d+\.\d+\.\d+/iu.test(text) ? null : text;
}

const instantOf = (value: unknown): string | null =>
  typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;

function messageOf(value: unknown): AegisMessage | null {
  const row = record(value);
  if (!row) return null;
  const { id } = row;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 || id > 999_999_999 || row.path !== `/m/${id}`) return null;
  const hrId = hrIdOf(row.hrId);
  const title = wordsOf(row.title, 160);
  const text = wordsOf(row.text, 800);
  const at = instantOf(row.at);
  if (!hrId || !title || !text || !at || typeof row.urgent !== "boolean") return null;
  return { at, hrId, id, text, title, urgent: row.urgent };
}

/** The answer when its frame is right. A line that is not is left out and counted, never guessed at. */
export function parseAegisFeed(body: unknown): AegisFeed {
  const root = record(body);
  const at = instantOf(root?.at);
  const lookedAt = root?.lookedAt === null ? null : (instantOf(root?.lookedAt) ?? undefined);
  if (!root || !at || lookedAt === undefined || !Array.isArray(root.people) || !Array.isArray(root.messages) || !Array.isArray(root.admins)) {
    throw new AegisFeedError("has answered something Phoenix cannot read", "the frame of the answer is not the one agreed");
  }
  if (root.people.length > MAX_PEOPLE || root.messages.length > MAX_MESSAGES || root.admins.length > 50) {
    throw new AegisFeedError("has answered something Phoenix cannot read", "more lines than the company has people");
  }
  const people = root.people.flatMap((value) => {
    const row = record(value);
    const hrId = hrIdOf(row?.hrId);
    return row && hrId && typeof row.signsIn === "boolean" && typeof row.mayChoose === "boolean"
      ? [{ hrId, mayChoose: row.mayChoose, signsIn: row.signsIn }]
      : [];
  });
  const seen = new Set<number>();
  const messages = root.messages.flatMap((value) => {
    const message = messageOf(value);
    if (!message || seen.has(message.id)) return [];
    seen.add(message.id);
    return [message];
  });
  const admins = root.admins.flatMap((value) => hrIdOf(value) ?? []);
  const refused = root.people.length - people.length + (root.messages.length - messages.length) + (root.admins.length - admins.length);
  return { admins, at, lookedAt, messages, people, refused };
}

async function readBounded(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts).toString("utf8");
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new AegisFeedError("has answered something Phoenix cannot read", "the answer is too long");
    }
    parts.push(value);
  }
}

/** One question to AEGIS with its own token: no redirect, a time and a size limit, and its answer as it came, unread. */
export async function askAegis(
  path: "/api/phoenix/hr" | "/api/phoenix/messages",
  input: { origin: string; token: string },
  fetcher: typeof fetch,
  timeoutMs: number,
): Promise<unknown> {
  let status: number;
  let text: string;
  try {
    const response = await fetcher(`${input.origin}${path}`, {
      cache: "no-store",
      headers: { accept: "application/json", authorization: `Bearer ${input.token}` },
      // The token goes to AEGIS and nowhere AEGIS might point.
      redirect: "error",
      // Over the body too: an answer that starts and never ends is no answer.
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    text = status === 200 ? await readBounded(response) : "";
    if (status !== 200) await response.body?.cancel().catch(() => undefined);
  } catch (error) {
    if (error instanceof AegisFeedError) throw error;
    throw new AegisFeedError("has not answered", error instanceof Error ? error.name : "unknown");
  }
  if (status === 401 || status === 403) throw new AegisFeedError("has refused Phoenix's token", String(status));
  if (status !== 200) throw new AegisFeedError("has not answered", `status ${status}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new AegisFeedError("has answered something Phoenix cannot read", "not JSON");
  }
}

export async function readAegisFeed(
  input: { origin: string; token: string },
  fetcher: typeof fetch = fetch,
  timeoutMs = AEGIS_FEED_TIMEOUT_MS,
): Promise<AegisFeed> {
  return parseAegisFeed(await askAegis("/api/phoenix/messages", input, fetcher, timeoutMs));
}
