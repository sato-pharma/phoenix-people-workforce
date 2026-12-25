/**
 * How the Christmas card is opened, from any page. A button says it, and the one card on the page answers
 * (src/components/christmas-card/christmas-card-host.tsx, which stands beside the snow and leaves with it).
 */
export const CHRISTMAS_CARD_EVENT = "phoenix:christmas-card";

/** This browser has saved its card, so the home page stops offering it. The account menu keeps it. */
export const CHRISTMAS_CARD_COOKIE = "phoenix-christmas-card";

/** One word, nothing about the person, gone by itself a little after the season. */
export function christmasCardSavedCookie(secure: boolean): string {
  return `${CHRISTMAS_CARD_COOKIE}=saved; path=/; max-age=${21 * 24 * 60 * 60}; samesite=lax${secure ? "; secure" : ""}`;
}
