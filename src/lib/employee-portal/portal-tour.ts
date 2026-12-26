/**
 * The portal's short tour: five things on the frame of every page, pointed at one by one.
 *
 * Offered by itself ONCE, to somebody whose hire date is inside the last 30 days, on the portal's home; after
 * that it is a line in the account menu for anybody. It points only at pieces of the frame (the menu, the "+",
 * the search, the switches, the account), so it is the same for every job and never opens a page or a form.
 *
 * Pure: the words, who is offered it, and where the card stands. The drawing is
 * src/components/employee-portal/portal-tour.tsx.
 */

/** Days after the hire date in which the tour is offered unasked. */
export const PORTAL_TOUR_JOINER_DAYS = 30;

export type PortalTourKey = "menu" | "start" | "search" | "tools" | "account";

export type PortalTourStep = { readonly key: PortalTourKey; readonly title: string; readonly body: string };

/** In the order they are shown. One whose piece is not on this screen is left out. */
export const PORTAL_TOUR_STEPS: readonly PortalTourStep[] = [
  { key: "menu", title: "Your menu", body: "Every page you have is here, in groups. Press a group to see its pages." },
  { key: "start", title: "Start something new", body: "Press + to begin a request, such as leave." },
  { key: "search", title: "Find a page", body: "Type part of its name, such as payslips, and open it from the list." },
  { key: "tools", title: "Your screen and your notices", body: "Change to the dark screen here, and read what Phoenix has sent you." },
  { key: "account", title: "Your account", body: "Your profile and your payslips are here. So is this tour, under Show me around." },
];

/** One mark per person and browser: a shared computer shows it once to each of them. */
export function portalTourSeenKey(hrId: string): string {
  return `phoenix-portal-tour-seen:${hrId.trim().toUpperCase()}`;
}

/** True up to PORTAL_TOUR_JOINER_DAYS after the hire date, and before it for a login made early. */
export function isPortalTourJoiner(hireDate: string | null | undefined, today: string): boolean {
  const hired = Date.parse(`${(hireDate ?? "").slice(0, 10)}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(hired) || !Number.isFinite(now)) return false;
  return (now - hired) / 86_400_000 <= PORTAL_TOUR_JOINER_DAYS;
}

export type TourBox = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

const EDGE = 12;
const GAP = 12;

/** The part of a piece that is on the screen: the menu can be taller than the window. */
export function visibleTourBox(box: TourBox, viewport: { readonly width: number; readonly height: number }): TourBox {
  const left = Math.max(0, box.left);
  const top = Math.max(0, box.top);
  return {
    height: Math.max(0, Math.min(viewport.height, box.top + box.height) - top),
    left,
    top,
    width: Math.max(0, Math.min(viewport.width, box.left + box.width) - left),
  };
}

/**
 * Where the card stands so that it covers neither the piece it speaks of nor the edge of the screen:
 * beside a tall piece (the desktop menu), otherwise under it, otherwise over it.
 */
export function placeTourCard(
  box: TourBox,
  card: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
): { left: number; top: number } {
  const clampLeft = (left: number) => Math.max(EDGE, Math.min(left, viewport.width - card.width - EDGE));
  const clampTop = (top: number) => Math.max(EDGE, Math.min(top, viewport.height - card.height - EDGE));
  const right = box.left + box.width;
  if (box.height > viewport.height / 2 && right + GAP + card.width + EDGE <= viewport.width) {
    return { left: right + GAP, top: clampTop(box.top) };
  }
  const centred = clampLeft(box.left + box.width / 2 - card.width / 2);
  const under = box.top + box.height + GAP;
  if (under + card.height + EDGE <= viewport.height) return { left: centred, top: under };
  return { left: centred, top: clampTop(box.top - GAP - card.height) };
}
