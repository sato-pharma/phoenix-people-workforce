import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  isPortalTourJoiner,
  placeTourCard,
  PORTAL_TOUR_STEPS,
  portalTourSeenKey,
  visibleTourBox,
} from "../src/lib/employee-portal/portal-tour.ts";

/**
 * The portal's short tour (owner, 2026-12-26). It is offered by itself once, to a new joiner on his own
 * sign-in, and it points only at pieces that are really on the frame of every page.
 */
export function runPortalTourTests() {
  const today = "2026-12-26";
  assert.equal(isPortalTourJoiner("2026-12-26", today), true, "the first day");
  assert.equal(isPortalTourJoiner("2026-11-26", today), true, "thirty days in");
  assert.equal(isPortalTourJoiner("2026-11-25", today), false, "and not the thirty-first");
  assert.equal(isPortalTourJoiner("2027-01-03", today), true, "a login made before the first day");
  assert.equal(isPortalTourJoiner(null, today), false, "no hire date is not a new joiner");
  assert.equal(isPortalTourJoiner("", today), false);
  assert.equal(portalTourSeenKey(" zz-1 "), portalTourSeenKey("ZZ-1"), "one mark however the id is typed");

  // The card never covers its piece and never leaves the screen: a desktop menu, a header button, a phone's "+".
  const deskCard = { height: 170, width: 340 };
  const desktop = { height: 800, width: 1280 };
  const phone = { height: 760, width: 360 };
  const phoneCard = { height: 190, width: 336 };
  const cases = [
    { box: { height: 690, left: 32, top: 78, width: 78 }, card: deskCard, viewport: desktop },
    { box: { height: 36, left: 1210, top: 14, width: 60 }, card: deskCard, viewport: desktop },
    { box: { height: 40, left: 8, top: 8, width: 40 }, card: phoneCard, viewport: phone },
    { box: { height: 48, left: 300, top: 640, width: 48 }, card: phoneCard, viewport: phone },
  ];
  for (const { box, card: size, viewport } of cases) {
    const place = placeTourCard(box, size, viewport);
    assert.ok(place.left >= 12 && place.left + size.width <= viewport.width - 12, `inside the width: ${JSON.stringify(place)}`);
    assert.ok(place.top >= 12 && place.top + size.height <= viewport.height - 12, `inside the height: ${JSON.stringify(place)}`);
    const apart =
      place.left >= box.left + box.width ||
      place.left + size.width <= box.left ||
      place.top >= box.top + box.height ||
      place.top + size.height <= box.top;
    assert.ok(apart, `clear of its piece: ${JSON.stringify(place)}`);
  }
  assert.deepEqual(
    visibleTourBox({ height: 2000, left: -5, top: 78, width: 105 }, desktop),
    { height: 722, left: 0, top: 78, width: 100 },
    "a menu taller than the window is outlined only where it shows",
  );

  // Every step has its piece on the frame, for the phone and for the desktop.
  const layout = readFileSync("src/components/employee-portal/employee-portal-layout.tsx", "utf8");
  const phoneBar = readFileSync("src/components/employee-portal/portal-bottom-nav-widgets.tsx", "utf8");
  for (const step of PORTAL_TOUR_STEPS) {
    assert.ok(`${layout}${phoneBar}`.includes(`data-tour="${step.key}"`), `${step.key} is on the frame`);
    assert.ok(!/track|GPS|check(ed|ing) on you/i.test(`${step.title} ${step.body}`), step.key);
  }
  for (const key of ["menu", "search"]) {
    assert.equal(layout.split(`data-tour="${key}"`).length - 1, 2, `${key}: one piece for the phone, one for the desktop`);
  }

  // Loaded only when it opens, never inside the app shell, never for somebody viewing another person's seat.
  assert.match(layout, /const PortalTour = dynamic\(\(\) => import\("@\/components\/employee-portal\/portal-tour"\)/);
  assert.match(layout, /hrId: data\.pushHrId \?\? null/);
  assert.match(layout, /onHome: !appShell && pathname === "\/employee-portals"/);
  assert.match(layout, /Show me around/);
  const card = readFileSync("src/components/employee-portal/portal-tour.tsx", "utf8");
  assert.match(card, /if \(placed\) nextRef\.current\?\.focus\(/, "the button takes the keyboard only once the card is on screen");
  const hook = readFileSync("src/components/employee-portal/use-portal-tour.ts", "utf8");
  assert.match(hook, /if \(!onHome \|\| !hrId \|\| !isPortalTourJoiner\(/);
  assert.match(hook, /getItem\(key\) !== null\) return;\s+window\.localStorage\.setItem\(key, "1"\);\s+\} catch \{\s+return;/);
}
