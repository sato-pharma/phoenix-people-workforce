/**
 * THE SIDE MENU ARRIVES AS THIS BROWSER LEFT IT (owner, 25 Dec 2026: "fix the side menu").
 *
 * Whether the portal's desktop menu is folded is remembered in the browser's own storage, which the server
 * cannot read, so every page was drawn folded and the menu opened a second later: the page narrowed and
 * everything on it moved. The browser now says it in a cookie too, and the server draws the menu that way.
 * The stored choice stays the truth; the cookie only repeats it for the next page.
 *
 * Pure: read by the server and written by the browser. It holds one word and nothing about the person.
 */
export const PORTAL_MENU_COOKIE = "phoenix-portal-menu";

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Open only when this browser said so. No answer is the folded default (owner, 2026-09-29). */
export function portalMenuOpenFrom(value: string | null | undefined): boolean {
  return value === "open";
}

/** What the browser writes. `secure` on https only, or a local copy of the app would lose it. */
export function portalMenuCookie(open: boolean, secure: boolean): string {
  return `${PORTAL_MENU_COOKIE}=${open ? "open" : "folded"}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax${secure ? "; secure" : ""}`;
}
