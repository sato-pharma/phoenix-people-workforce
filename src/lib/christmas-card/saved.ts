import { cookies } from "next/headers";
import { cache } from "react";

import { CHRISTMAS_CARD_COOKIE } from "./door";

/**
 * Has this browser saved its card already? One read per request, whoever asks.
 *
 * A page that draws the offer asks on its first lines (`void christmasCardSaved()`), before it waits for anything. The
 * offer itself is drawn after the page's reads, and by then the person may have left: Next refuses a cookie to a page
 * nobody is waiting for, and that refusal was filed as an error on /employee-portals (26 Dec 2026, 02:53 Cairo). It never
 * rejects, for the same reason: whoever has left is offered nothing.
 */
export const christmasCardSaved = cache(async (): Promise<boolean> => {
  try {
    return (await cookies()).has(CHRISTMAS_CARD_COOKIE);
  } catch {
    return true;
  }
});
