/**
 * A visit is logged from a phone or a tablet, never from a computer (owner, 26 Dec 2026: "make the visits I cannot submit
 * visits from computer. A visit must be submitted from a mobile or tablet"). Everybody who logs one: a rep, and a manager's
 * own visit or his visit with a rep. The rest of Phoenix CRM works on a computer as it always did.
 *
 * 🔴 THE NAME A BROWSER GIVES IS NOT ENOUGH. With "Desktop site" ticked an Android phone calls itself a Linux computer and an
 * iPhone or an iPad calls itself a Mac: seven reps logged 2,032 real visits that way between 1 October and 26 December 2026.
 * So those two names count as a computer only when the page says there is no touch screen, and a page that says nothing (one
 * opened before this rule) is let through. Windows and ChromeOS are computers whatever their screen.
 *
 * Pure: no I/O. The browser's half is `use-on-computer.ts`, the server's `server/visit-device.ts`.
 */

export type VisitDevice = {
  /** The browser's own name for itself. Null outside a browser. */
  userAgent: string | null;
  /** Whether the page found a touch screen. Null is NOT SAID, never "no". */
  touchScreen: boolean | null;
};

export function isComputer({ touchScreen, userAgent }: VisitDevice): boolean {
  const name = userAgent ?? "";
  if (/Android|iPhone|iPad|iPod/.test(name)) return false;
  if (/Windows|CrOS/.test(name)) return true;
  return touchScreen === false && /Macintosh|X11/.test(name);
}

export const COMPUTER_VISIT_TITLE = "Log visits from your phone or tablet";
export const COMPUTER_VISIT_REFUSED = "A visit cannot be logged from a computer. Open Phoenix on your phone or tablet and log it there.";
/** Only while Phoenix CRM opens with a fingerprint: a computer is not asked for one, so it validates nobody (lock-rules.ts). */
export const COMPUTER_VALIDATION_REFUSED = "A customer cannot be validated from a computer. Open Phoenix on your phone or tablet and do it there.";
