import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  PORTAL_CARD_BORDER,
  PORTAL_COLLAPSED_SIDEBAR_WIDTH,
  PORTAL_ICON_RAIL,
  PORTAL_RAIL_LINK,
  PORTAL_SIDEBAR_WIDTH,
  SIDEBAR_WIDTH,
} from "../src/config/sidebar-metrics.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Two overflows in the shell chrome, OUTSIDE `main`, so a scrollWidth check over `main` never saw
 * them. Measured 2026-09-16 in headless Chromium with dev-auth request headers, classic scrollbars
 * and display scale 100%, at 375, 768, 1024, 1280 and 1920px.
 *
 *   1. employee-portal-layout.tsx — the portal's dark icon rail. Its nav carried `px-2` and
 *      `.phoenix-employee-sidebar-scroll`, whose `scrollbar-gutter: stable` Chromium counts in the
 *      nav's own width: a 52px link made the nav 78px, centred in a 58px rail. The rail and its
 *      column read scrollWidth 68 > clientWidth 58 on every portal page from 1024px, and the active
 *      section's orange marker, 8px left of its link, sat outside the card's clip.
 *   2. topbar.tsx — the admin global search. "Search employees, reports, pages..." was `truncate`:
 *      215px of text in a 150px span at 1024px (195px at 768px), so it ended in an ellipsis, against
 *      the owner's rule that wrapping wins.
 *   3. topbar.tsx — the strip as a whole, found 26 Dec 2026 on the owner's own page: `md:` and `sm:` ask
 *      the window, and the side menu takes 272px of it, so at 1,032px the strip needed 789px and had 701
 *      and his name ran off the right edge. Its widths are added up here at every window.
 *
 * The rail is held by a MODEL of how the browser sizes that nav, read off its classes and checked
 * against src/config/sidebar-metrics.ts in both rail widths — not by a byte window, which a
 * harmless reorder would break and a new `pl-3` would slip past. The scroller class is modelled as
 * unlayered CSS, which is what it is: it beats every Tailwind utility, so a `[scrollbar-width:none]`
 * placed beside it changes nothing and its gutter is charged whatever else the nav carries.
 *
 * Comments are stripped by the shared scanner in tests/support/comment-strip.ts, not the one-line
 * regex: a line comment in topbar.tsx quotes a wildcard route, which that regex reads as a comment
 * opener, deleting real code up to the next comment close (tests/comment-strip-ratchet.test.ts).
 */

const LAYOUT = "src/components/employee-portal/employee-portal-layout.tsx";
const TOPBAR = "src/components/layout/topbar.tsx";

/** Tailwind v4's `--spacing`. */
const SPACING_PX = 4;

/** The thin track `.phoenix-employee-sidebar-scroll` reserves, measured in Chromium (sidebar-metrics.ts). */
const THIN_GUTTER_PX = 10;

/** A classic scrollbar, measured in the same run: what a nav that scrolls with a visible bar gives up. */
const CLASSIC_TRACK_PX = 15;

function tokens(className: string): string[] {
  return className.split(/\s+/).filter(Boolean);
}

/** A spacing value in px: `2` is 8, `0.5` is 2, `px` is 1, `[3px]` is 3, `[0.25rem]` is 4. */
function spacingPx(value: string): number | null {
  if (value === "px") return 1;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value) * SPACING_PX;
  const arbitrary = value.match(/^\[(-?\d+(?:\.\d+)?)(px|rem)\]$/);
  if (arbitrary) return Number(arbitrary[1]) * (arbitrary[2] === "rem" ? 16 : 1);
  return null;
}

/**
 * Padding on one side. The rail only renders from `lg:`, so an unprefixed token and one scoped to
 * any min-width breakpoint are both live somewhere it is shown; the widest one is charged.
 */
function sidePaddingPx(list: string[], side: "left" | "right"): number {
  const own = side === "left" ? ["pl", "ps"] : ["pr", "pe"];
  let widest = 0;
  for (const token of list) {
    const match = token.match(/^(?:(?:sm|md|lg|xl|2xl):)?(p|px|pl|pr|ps|pe)-(.+)$/);
    if (!match || !(match[1] === "p" || match[1] === "px" || own.includes(match[1]))) continue;
    const px = spacingPx(match[2]);
    if (px !== null) widest = Math.max(widest, px);
  }
  return widest;
}

/** The width a vertical scrollbar takes from the nav, and why. */
function scrollbarTrack(list: string[]): { px: number; why: string } {
  if (list.includes("phoenix-employee-sidebar-scroll")) {
    return {
      px: THIN_GUTTER_PX,
      why: "`.phoenix-employee-sidebar-scroll` is unlayered and reserves a thin track with scrollbar-gutter: stable",
    };
  }
  const scrolls = list.some((token) => /^overflow(-y)?-(auto|scroll)$/.test(token));
  if (scrolls && !list.includes("[scrollbar-width:none]")) {
    return {
      px: CLASSIC_TRACK_PX,
      why: "it scrolls with a visible bar, and a short window with many sections makes it scroll",
    };
  }
  return { px: 0, why: "no track" };
}

/** `left-0` is 0, `left-2` is 8, `left-[-8px]` and `-left-2` are -8. */
function leftInsetPx(list: string[]): number | null {
  for (const token of list) {
    const match = token.match(/^(-)?left-(.+)$/);
    if (!match) continue;
    const px = spacingPx(match[2]);
    if (px === null) return null;
    return match[1] ? -px : px;
  }
  return null;
}

const LEADING: Record<string, number> = {
  none: 1,
  tight: 1.25,
  snug: 1.375,
  normal: 1.5,
  relaxed: 1.625,
  loose: 2,
};

function lineHeightPx(list: string[], fontPx: number, inheritedPx: number): number {
  for (const token of list) {
    const match = token.match(/^leading-(.+)$/);
    if (!match) continue;
    if (match[1] in LEADING) return LEADING[match[1]] * fontPx;
    const px = spacingPx(match[1]);
    if (px !== null) return px;
  }
  return inheritedPx;
}

const WINDOW_PX: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, "2xl": 1536 };

/** The classes in force in a window and a strip of these widths, unprefixed, the strongest last. */
function inForce(className: string, windowPx: number, stripPx: number): string[] {
  const live: Array<{ from: number; token: string }> = [];
  for (const token of tokens(className)) {
    const strip = token.match(/^@min-\[(\d+(?:\.\d+)?)rem\]\/strip:(.+)$/);
    const window = token.match(/^(sm|md|lg|xl|2xl):(.+)$/);
    if (strip) {
      if (stripPx >= Number(strip[1]) * 16) live.push({ from: 10_000 + Number(strip[1]), token: strip[2] });
    } else if (window) {
      if (windowPx >= WINDOW_PX[window[1]]) live.push({ from: WINDOW_PX[window[1]], token: window[2] });
    } else live.push({ from: 0, token });
  }
  return live.sort((a, b) => a.from - b.from).map((entry) => entry.token);
}

function shown(list: string[]): boolean {
  return list.filter((token) => /^(hidden|flex|inline-flex|block)$/.test(token)).at(-1) !== "hidden";
}

/** The last `gap-3`, `w-9`, `pr-2` … in px; 0 when there is none. */
function lastPx(list: string[], name: string): number {
  const values = list.flatMap((token) => {
    const px = token.startsWith(`${name}-`) ? spacingPx(token.slice(name.length + 1)) : null;
    return px === null ? [] : [px];
  });
  return values.at(-1) ?? 0;
}

export function runShellChromeOverflowsTests() {
  // ── 1. the portal icon rail ────────────────────────────────────────────────────────────────
  const layout = stripComments(readFileSync(LAYOUT, "utf8"));
  const sidebarStart = layout.indexOf("export function EmployeePortalSidebar");
  assert.notEqual(sidebarStart, -1, `${LAYOUT}: EmployeePortalSidebar is gone — re-point this test.`);
  const sidebar = layout.slice(sidebarStart);

  const aside = sidebar.match(/<aside className=\{`[^`]*\$\{collapsed \? "w-\[(\d+)px\]" : "w-\[(\d+)px\]"\}`\}>/);
  assert.ok(aside, `${LAYOUT}: the sidebar <aside> no longer switches "w-[…px]" on \`collapsed\`.`);
  const collapsedAside = Number(aside[1]);
  const expandedAside = Number(aside[2]);
  assert.equal(
    expandedAside,
    PORTAL_SIDEBAR_WIDTH,
    `${LAYOUT}: the aside is ${expandedAside}px but sidebar-metrics.ts budgets ${PORTAL_SIDEBAR_WIDTH}px.`,
  );
  assert.equal(
    collapsedAside,
    PORTAL_COLLAPSED_SIDEBAR_WIDTH,
    `${LAYOUT}: the collapsed aside is ${collapsedAside}px but sidebar-metrics.ts budgets ` +
      `${PORTAL_COLLAPSED_SIDEBAR_WIDTH}px.`,
  );

  const railMatch = sidebar.match(/<div className=\{`\$\{collapsed \? "w-full" : "w-\[(\d+)px\]"\} shrink-0[^`]*`\}>/);
  assert.ok(
    railMatch && railMatch.index !== undefined,
    `${LAYOUT}: the icon rail is no longer \`\${collapsed ? "w-full" : "w-[…px]"} shrink-0 …\`.`,
  );
  const railWidth = Number(railMatch[1]);
  assert.equal(
    railWidth,
    PORTAL_ICON_RAIL,
    `${LAYOUT}: the icon rail is ${railWidth}px but sidebar-metrics.ts budgets ${PORTAL_ICON_RAIL}px. ` +
      `Change both, and the label budget that depends on it, together.`,
  );
  const rail = sidebar.slice(railMatch.index);

  const navMatch = rail.match(/<nav className="([^"]*)">/);
  assert.ok(navMatch && navMatch.index !== undefined, `${LAYOUT}: the icon rail no longer holds a <nav> with a literal className.`);
  const nav = tokens(navMatch[1]);
  const afterNav = rail.slice(navMatch.index);

  const linkMatch = afterNav.match(/className=\{`([^`$]*)\$\{/);
  assert.ok(
    linkMatch && linkMatch.index !== undefined,
    `${LAYOUT}: the rail link no longer opens with a static className before its active-state switch.`,
  );
  const link = tokens(linkMatch[1]);
  const linkWidthToken = link.map((token) => token.match(/^w-\[(\d+)px\]$/)).find(Boolean);
  assert.ok(linkWidthToken, `${LAYOUT}: the rail link "${linkMatch[1].trim()}" has no fixed "w-[…px]".`);
  const linkWidth = Number(linkWidthToken[1]);
  assert.equal(
    linkWidth,
    PORTAL_RAIL_LINK,
    `${LAYOUT}: the rail link is ${linkWidth}px but sidebar-metrics.ts budgets ${PORTAL_RAIL_LINK}px.`,
  );

  const markerMatch = afterNav.slice(linkMatch.index).match(/<span className="([^"]*\babsolute\b[^"]*)" \/>/);
  assert.ok(markerMatch, `${LAYOUT}: the rail link no longer draws its active marker as an absolute <span>.`);
  const marker = tokens(markerMatch[1]);
  const markerInset = leftInsetPx(marker);
  assert.ok(markerInset !== null, `${LAYOUT}: the active marker "${markerMatch[1]}" has no readable left-… inset.`);
  const markerWidthToken = marker.map((token) => token.match(/^w-\[(\d+)px\]$/)).find(Boolean);
  const markerWidth = markerWidthToken ? Number(markerWidthToken[1]) : 0;

  const padLeft = sidePaddingPx(nav, "left");
  const padRight = sidePaddingPx(nav, "right");
  const track = scrollbarTrack(nav);
  const navNeeds = linkWidth + padLeft + padRight + track.px;
  const navFillsRail = nav.includes("w-full") || nav.includes("self-stretch");
  const markerContext = link.includes("relative") ? "link" : nav.includes("relative") ? "nav" : null;
  assert.ok(
    markerContext,
    `${LAYOUT}: neither the rail link nor its nav is \`relative\`, so the active marker is placed ` +
      `against some ancestor outside the rail.`,
  );

  const rails: Array<{ state: string; width: number }> = [
    { state: "expanded", width: railWidth },
    { state: "collapsed", width: collapsedAside - PORTAL_CARD_BORDER },
  ];
  for (const { state, width } of rails) {
    assert.ok(
      navNeeds <= width,
      `${LAYOUT}: the icon rail's nav needs ${navNeeds}px (a ${linkWidth}px link + ${padLeft}px + ` +
        `${padRight}px side padding + a ${track.px}px scrollbar track: ${track.why}) but the ${state} ` +
        `rail is ${width}px. That is the overflow measured on 2026-09-16: the nav is centred past both ` +
        `edges of the rail, the rail reads scrollWidth > clientWidth on every portal page from 1024px, ` +
        `and the card's clip swallows the active marker. Nav: "${navMatch[1]}".`,
    );

    // Typed on purpose. assert.ok is overloaded in @types/node, so TypeScript type-checks each call's
    // message while it narrows the loop, and the message below reads these values: left to
    // inference, they depend on themselves (TS7022 under strict).
    const navWidth: number = navFillsRail ? width : navNeeds;
    const navX: number = (width - navWidth) / 2;
    const linkX: number = navX + padLeft + (navWidth - padLeft - padRight - track.px - linkWidth) / 2;
    const markerX: number = (markerContext === "link" ? linkX : navX) + markerInset;
    assert.ok(
      markerX >= 0 && markerX + markerWidth <= width,
      `${LAYOUT}: in the ${state} ${width}px rail the active section's marker lands at ${markerX}px ` +
        `(${markerInset}px from its ${markerContext}, which starts at ` +
        `${markerContext === "link" ? linkX : navX}px). The card is overflow-hidden at the rail's ` +
        `edges, so a marker outside 0–${width}px is not drawn at all — the reader loses which section ` +
        `is open. Marker: "${markerMatch[1]}".`,
    );
  }

  // ── 2. the admin global search placeholder ─────────────────────────────────────────────────
  const topbar = stripComments(readFileSync(TOPBAR, "utf8"));

  const placeholder = topbar.match(/<span className="([^"]*)">\{systemUiText\.globalSearchPlaceholder\}<\/span>/);
  assert.ok(
    placeholder,
    `${TOPBAR}: the global search no longer renders {systemUiText.globalSearchPlaceholder} in a <span> ` +
      `with a literal className. Re-point this test at whatever prints the placeholder — do not drop it.`,
  );
  const clipsText = (token: string) =>
    /^(?:[a-z0-9]+:)?(truncate|text-ellipsis|text-clip|whitespace-nowrap|overflow-hidden|overflow-clip|line-clamp-\d+)$/.test(
      token,
    );
  const spanClips = tokens(placeholder[1]).filter(clipsText);
  assert.deepEqual(
    spanClips,
    [],
    `${TOPBAR}: the search placeholder is "${placeholder[1]}" — ${JSON.stringify(spanClips)} is back. ` +
      `Below xl the box is narrower than "Search employees, reports, pages...": at 1024px it gave ` +
      `the text 150px of the 215px it needs, so the line ended in an ellipsis. The owner's rule is ` +
      `that text never ends in an ellipsis — it wraps.`,
  );

  const button = topbar.match(/aria-label="Open command palette"\s+className=\{`([^`$]*@min-\[54rem\]\/strip:flex[^`$]*)/);
  assert.ok(button, `${TOPBAR}: the wide-strip "Open command palette" button no longer has a static className.`);
  const buttonTokens = tokens(button[1]);
  const buttonClips = buttonTokens.filter(clipsText);
  assert.deepEqual(
    buttonClips,
    [],
    `${TOPBAR}: the search button carries ${JSON.stringify(buttonClips)}, which cuts the placeholder ` +
      `from outside the span.`,
  );

  const heightToken = buttonTokens.map((token) => token.match(/^h-(\d+)$/)).find(Boolean);
  assert.ok(heightToken && buttonTokens.includes("text-sm"), `${TOPBAR}: the search button is no longer "h-N … text-sm".`);
  const innerHeight = Number(heightToken[1]) * SPACING_PX - (buttonTokens.includes("border") ? 2 : 0);
  // text-sm is 14px on a 20px line in Tailwind v4.
  const lineHeight = lineHeightPx(tokens(placeholder[1]), 14, lineHeightPx(buttonTokens, 14, 20));
  assert.ok(
    2 * lineHeight <= innerHeight,
    `${TOPBAR}: the placeholder wraps to two lines at 1024px (a 150px span), and two ${lineHeight}px ` +
      `lines need ${2 * lineHeight}px — more than the ${innerHeight}px inside the search box, so the ` +
      `second line would spill over its border. "leading-tight" (17.5px) is what keeps both inside.`,
  );

  // ── 3. the red strip as a whole: the viewer's name is never pushed off its right edge ──────
  // Widths read in Chromium, 26 Dec 2026: the search box at its narrowest, the zoom control, and the
  // widest name or title in the admin shell ("Group Product Manager", 129px).
  const SEARCH_BOX_PX = 126;
  const ZOOM_CONTROL_PX = 104;
  const WIDEST_TEXT_PX = 130;
  const SCROLLBAR_PX = 15;
  const literal = (source: string, pattern: RegExp, what: string): string => {
    const found = source.match(pattern);
    assert.ok(found, `${what} is no longer where this test reads it — re-point it, do not drop it.`);
    return found[1];
  };
  const read = (file: string) => stripComments(readFileSync(`src/components/layout/${file}.tsx`, "utf8"));
  const deskTool = (file: string) => literal(read(file), /className=\{cn\("([^"]+)", deskToolButtonClassName/, `${file}: the button`);

  const header = literal(topbar, /<header className=\{`([^`$]*)\$\{/, `${TOPBAR}: the <header>`);
  assert.ok(
    tokens(header).includes("@container/strip"),
    `${TOPBAR}: the header is not "@container/strip", so every "@min-[…]/strip:" class below it is dead and the search box never shows.`,
  );
  const strip = {
    box: button[1],
    calculator: "h-9 w-9",
    calendar: "h-9 w-9",
    christmas: literal(topbar, /christmasDoorClassName =\s*"([^"]+)"/, `${TOPBAR}: the Christmas card's button`),
    employeeCard: `w-9 ${deskTool("employee-quick-card-widget")}`,
    group: literal(topbar, /<div className="(ml-auto flex [^"]*)">/, `${TOPBAR}: the row of buttons`),
    menu: literal(topbar, /aria-label="Open menu"\s+className=\{`([^`$]*)/, `${TOPBAR}: the menu button`),
    name: literal(topbar, /<div className="([^"]*)">\s*<p className=\{[^}]*\}`\}>\{viewer\.displayName\}/, `${TOPBAR}: the name`),
    notes: `w-9 ${deskTool("desk-notes-widget")}`,
    profile: literal(topbar, /aria-haspopup="menu"\s+className=\{`([^`$]*)/, `${TOPBAR}: the account button`),
    emblem: literal(topbar, /<Image\s+alt="Phoenix"\s+className="([^"]*)"/, `${TOPBAR}: the emblem`),
    row: literal(topbar, /<div className="(mx-auto flex [^"]*)">/, `${TOPBAR}: the strip's row`),
    searchIcon: literal(topbar, /className=\{`(inline-flex h-9 w-9 [^`$]*\/strip:hidden[^`$]*)/, `${TOPBAR}: the search icon`),
    zoom: literal(read("display-scale-control"), /className=\{`(hidden shrink-0 [^`$]*)/, "display-scale-control: the zoom control"),
  };

  for (let windowPx = 360; windowPx <= 1920; windowPx += 1) {
    const phone = windowPx < WINDOW_PX.sm;
    // A phone's scrollbar floats over the page; the side menu stands beside the strip from `lg`.
    const headerPx = windowPx - (phone ? 0 : SCROLLBAR_PX) - (windowPx >= WINDOW_PX.lg ? SIDEBAR_WIDTH : 0);
    const roomPx = headerPx - 2 * lastPx(inForce(header, windowPx, 0), "px");
    const at = (className: string) => inForce(className, windowPx, roomPx);

    const box = shown(at(strip.box));
    const icon = shown(at(strip.searchIcon));
    assert.notEqual(box, icon, `${TOPBAR}: a ${windowPx}px window shows ${box ? "two searches" : "no search"}: the box and its icon must trade places at one width.`);

    const named = shown(at(strip.name));
    const profile = at(strip.profile);
    const inner = named ? 2 * lastPx(profile, "gap") + WIDEST_TEXT_PX + 16 : 0;
    const profilePx = 2 + lastPx(profile, "pl") + lastPx(at(strip.emblem), "w") + inner + lastPx(profile, "pr");
    const buttons = [strip.christmas, strip.calculator, strip.calendar, strip.notes, strip.employeeCard, "w-9", "w-9"]
      .filter((className) => shown(at(className)))
      .map((className) => lastPx(at(className), "w"));
    if (icon) buttons.push(lastPx(at(strip.searchIcon), "w"));
    if (shown(at(strip.zoom))) buttons.push(ZOOM_CONTROL_PX);
    const group = buttons.reduce((sum, px) => sum + px, 0) + profilePx + buttons.length * lastPx(at(strip.group), "gap");
    const left = [shown(at(strip.menu)) ? lastPx(at(strip.menu), "w") : 0, box ? SEARCH_BOX_PX : 0].filter((px) => px > 0);
    const needs = group + left.reduce((sum, px) => sum + px, 0) + left.length * lastPx(at(strip.row), "gap");
    assert.ok(
      needs <= roomPx,
      `${TOPBAR}: in a ${windowPx}px window the strip has ${roomPx}px and needs ${needs}px, so the viewer's name runs ` +
        `${needs - roomPx}px off its right edge. The side menu takes ${SIDEBAR_WIDTH}px of the window: choose what the strip ` +
        `shows with "@min-[…]/strip:", never with "sm:" or "md:".`,
    );
  }

  // A name longer than any today still wraps between its words, and it is the only thing that gives way.
  assert.ok(
    tokens(strip.group).includes("min-w-0") && !tokens(strip.group).includes("shrink-0") && tokens(strip.group).includes("[&>*:not(:last-child)]:shrink-0"),
    `${TOPBAR}: the row of buttons must be able to narrow, through the name alone.`,
  );
  assert.ok(tokens(strip.name).includes("min-w-0"), `${TOPBAR}: the name must be able to wrap.`);
  assert.deepEqual(tokens(strip.name).filter(clipsText), [], `${TOPBAR}: a name is never cut.`);
}
