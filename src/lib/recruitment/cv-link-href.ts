/**
 * THE ADDRESS A LINK PRINTED IN A CV MAY OPEN (owner, 20 Dec 2026: "clickable links are not working").
 *
 * A PDF CV carries its own link annotations — an email, a LinkedIn profile, a portfolio — and the
 * viewer now lays them over the page so a click opens them. The address comes from the applicant's
 * file, so it is untrusted: only a web page or an email opens, in a new tab. Anything else
 * (`javascript:`, `data:`, `file:`, a jump inside the PDF) is left as plain ink.
 */
const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export function safeCvLinkHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return null;
  if (parsed.protocol !== "mailto:" && !parsed.hostname) return null;
  return parsed.href;
}

/**
 * THE ADDRESSES PRINTED AS PLAIN TEXT. Six of the nine newest PDF CVs on production (20 Dec 2026)
 * print their email or LinkedIn as text with no link annotation behind it, so the viewer also
 * finds addresses in each run of the page's text, as a browser's own PDF viewer does: an email
 * opens a new message, `www.` / `http(s)://` / `linkedin.com/…` opens the page. Every result has
 * passed `safeCvLinkHref`; `start`/`end` index the run it was found in.
 */
export type CvTextLink = { start: number; end: number; href: string };

const TEXT_LINK_PATTERN =
  /(?<email>[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})|(?<web>(?:https?:\/\/|www\.)[^\s<>"'()]+|(?:[a-z]{2,3}\.)?linkedin\.com\/[^\s<>"'()]+)/gi;
const TRAILING_PUNCTUATION = /[.,;:!?|\]}>]+$/;

export function findCvTextLinks(text: string): CvTextLink[] {
  const found: CvTextLink[] = [];
  for (const match of text.matchAll(TEXT_LINK_PATTERN)) {
    const start = match.index ?? 0;
    const shown = match[0].replace(TRAILING_PUNCTUATION, "");
    if (!shown) continue;
    const isEmail = Boolean(match.groups?.email);
    const raw = isEmail ? `mailto:${shown}` : /^https?:\/\//i.test(shown) ? shown : `https://${shown}`;
    const href = safeCvLinkHref(raw);
    if (href) found.push({ start, end: start + shown.length, href });
  }
  return found;
}
