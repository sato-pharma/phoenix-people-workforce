/**
 * The Christmas dress of the whole system (owner, 25 Dec 2026: red then green, gold balls in a row, a tree with 2027 on
 * it and a little snow, "from the login screen until employee portal and admin portal and everything", then "we don't
 * have to build from scratch … the current, and we can edit").
 *
 * IT ENDS BY ITSELF. His words: "you will remove this theme on 10 January 2027 … automatic, without me saying to you".
 * The first moment of 10 January in Cairo is the end, so on that day nobody sees it. The server asks this on every page
 * (app/layout.tsx), and a page left open over that midnight takes the dress off itself (season-provider.tsx).
 *
 * It is one attribute on <html>, `data-season`. Every colour and ornament hangs on it in src/styles/season-christmas.css,
 * so without the attribute Phoenix is exactly what it was. Pinned by tests/season-christmas.test.ts; account in
 * docs/christmas-theme.md.
 */

export type Season = "christmas";

/** 10 January 2027, 00:00 in Cairo, which is two hours ahead of UTC in winter. */
export const CHRISTMAS_ENDS_AT = Date.parse("2027-01-10T00:00:00+02:00");

/** The admin menu's logo and the folded menu's face in Papa Noel's hat, from the owner's own picture. */
export const CHRISTMAS_MENU = { face: "/brand/season/menu-face.webp", logo: "/brand/season/menu-logo.webp" } as const;

/** From the evening he asked for it. */
export const CHRISTMAS_STARTS_AT = Date.parse("2026-12-25T00:00:00+02:00");

/**
 * What people outside the company open, and what is printed: an offer, a joining form, a shared report, a paper. A
 * candidate's offer is not a greeting card, and the phoenix never stands there either (platform-design-tokens.md).
 */
const PLAIN_PATHS = ["/join", "/share", "/r", "/print", "/privacy", "/terms", "/whatsapp-connect", "/connector"] as const;

export function wearsSeason(path: string | null | undefined): boolean {
  const pathname = (path ?? "").split("?")[0];
  return !PLAIN_PATHS.some((plain) => pathname === plain || pathname.startsWith(`${plain}/`));
}

/** The dress this page wears at this moment, or none. */
export function seasonFor(now: number, path: string | null | undefined): Season | null {
  return now >= CHRISTMAS_STARTS_AT && now < CHRISTMAS_ENDS_AT && wearsSeason(path) ? "christmas" : null;
}

/** What the page being drawn now wears. */
export const seasonNow = (path: string | null | undefined) => seasonFor(Date.now(), path);
