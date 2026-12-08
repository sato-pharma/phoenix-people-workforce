/**
 * A District Manager's double-visit confirmation, refused because the position was too rough: what
 * he is told, and the steps that get him through. Pure — no I/O, no clock.
 *
 * WHY IT EXISTS (owner, 8 Dec 2026: "fix the double-visit confirm message to name both
 * precise-location switches and how to turn it on or recommend firefox browser"). Sahar Al-Jallad
 * pressed Confirm on eight double visits in Belqas and every press answered "Your location is too
 * rough (2000 m). Step outside or wait a moment, then confirm again." Stepping outside could never
 * help: her phone sent the SAME point three times that day, seven hours apart, sitting exactly on
 * Android's approximate-location grid — and she could honestly say precise location was on, because
 * Chrome on Android has TWO switches and she had found only one:
 *
 *   1. the phone's own permission for the browser app ("Use precise location"), and
 *   2. the browser's permission for this one site (Precise or Approximate).
 *
 * Either one on approximate hands the page the 2 km grid. Firefox has only the first, which is why
 * it is the way out when the second cannot be found. A day whose first and last double visit are
 * not confirmed pays no allowance (dm-expense-rules.ts), so a refusal nobody can act on costs money.
 *
 * TWO REASONS, NEVER ONE SENTENCE FOR BOTH. A reading on the grid is `approximate_location`: a
 * setting, so the steps are the switches and "step outside" is never said. Any other reading over
 * the line is `rough_location`: usually a phone indoors, so stepping outside comes first and the
 * switches after it.
 *
 * The server's sentence (`roughConfirmMessage`) is complete on its own and guesses at no device; the
 * card, which can read the phone, replaces it with steps for that phone and that browser.
 */
import { BROWSER_PLACEHOLDER } from "@/lib/phoenix-crm/browser-name";

export type RoughConfirmReason = "approximate_location" | "rough_location";

/** What he is holding. "Desktop site" hides a phone behind a computer's name, so the touch screen is read too. */
export type PhoneFamily = "android" | "computer" | "iphone";

const ROUGH_CONFIRM_REASONS: readonly RoughConfirmReason[] = ["approximate_location", "rough_location"];

export function isRoughConfirmReason(value: unknown): value is RoughConfirmReason {
  return typeof value === "string" && (ROUGH_CONFIRM_REASONS as readonly string[]).includes(value);
}

// ── Android's approximate-location grid ──────────────────────────────────────────────────────────

/** Android snaps an approximate position to cells this wide, and reports this as its accuracy. */
const APPROXIMATE_GRID_METERS = 2000;
/** The metres Android itself counts to one degree when it builds that grid. */
const GRID_METERS_PER_DEGREE = 111_000;
/** A millionth of a cell is two millimetres: no real reading lands that close to two grid lines at once. */
const GRID_TOLERANCE_CELLS = 1e-6;

function onGridLine(value: number, stepDegrees: number): boolean {
  const cells = value / stepDegrees;
  return Math.abs(cells - Math.round(cells)) < GRID_TOLERANCE_CELLS;
}

/**
 * True when a position sits on Android's approximate-location grid: the latitude a whole number of
 * 2,000 m cells, and the longitude a whole number of the cells that width makes at that latitude.
 * The 8 Dec 2026 reading (31.207207207207208, 31.346707943179386) is cell 1732 by cell 1488 exactly.
 */
export function sitsOnApproximateLocationGrid(latitude: number | null | undefined, longitude: number | null | undefined): boolean {
  if (typeof latitude !== "number" || typeof longitude !== "number") return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  const latitudeStep = APPROXIMATE_GRID_METERS / GRID_METERS_PER_DEGREE;
  if (!onGridLine(latitude, latitudeStep)) return false;
  const shrink = Math.cos((latitude * Math.PI) / 180);
  if (!(shrink > 0)) return false;
  return onGridLine(longitude, latitudeStep / shrink);
}

/** Why a reading over the line is refused: a phone set to approximate, or a reading that is merely rough. */
export function roughConfirmReason(latitude: number | null | undefined, longitude: number | null | undefined): RoughConfirmReason {
  return sitsOnApproximateLocationGrid(latitude, longitude) ? "approximate_location" : "rough_location";
}

// ── Who is holding what ──────────────────────────────────────────────────────────────────────────

/**
 * The phone in his hand. With "Desktop site" ticked, Chrome and Firefox on Android report a Linux
 * computer and an iPhone reports a Mac — Sahar's own sessions read "X11; Linux x86_64" all week — so
 * a touch screen under one of those names is still the phone.
 */
export function phoneFamilyOf(device: { maxTouchPoints?: number | null; userAgent?: string | null }): PhoneFamily {
  const userAgent = typeof device.userAgent === "string" ? device.userAgent : "";
  const touch = Number(device.maxTouchPoints ?? 0) > 0;
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iphone";
  if (/Android/.test(userAgent)) return "android";
  if (touch && /Macintosh/.test(userAgent)) return "iphone";
  if (touch && /X11; Linux/.test(userAgent)) return "android";
  return "computer";
}

// ── The words ────────────────────────────────────────────────────────────────────────────────────

/** His own reading, in whole metres, written the same on the server and on every phone. */
function metres(accuracyMeters: number | null | undefined): string | null {
  if (typeof accuracyMeters !== "number" || !Number.isFinite(accuracyMeters)) return null;
  return `${Math.round(accuracyMeters).toLocaleString("en-US")} m`;
}

/** The one sentence over the steps: what the phone sent, and that nothing was confirmed. */
export function roughConfirmHeadline(reason: RoughConfirmReason, accuracyMeters: number | null | undefined): string {
  const reading = metres(accuracyMeters);
  if (reason === "approximate_location") {
    return `Your phone sent an approximate location${reading ? ` (${reading})` : ""}, not a precise one, so the visit was not confirmed. Two switches decide this, and both must be on precise:`;
  }
  return `Your location is too rough${reading ? ` (${reading})` : ""}, so the visit was not confirmed. Do these in order:`;
}

const STEP_OUTSIDE = "Step outside the building, wait a few seconds, and press Confirm again.";
const CONFIRM_AGAIN = "Reload this page and press Confirm again.";
const USE_THE_PHONE = "Confirm from your phone. A computer has no GPS, so the location it sent is too rough to confirm a visit.";
const TRY_FIREFOX =
  "Still refused? Open Phoenix in the Firefox browser, choose Precise when the phone asks about location, and confirm from there.";

/** Switch 1 on Android: the phone's own permission for the browser app. */
function androidPhoneSwitch(browser: string): string {
  return `On the phone: Settings → Apps → ${browser} → Permissions → Location → turn on "Use precise location".`;
}

/** Switch 2 on Android: the browser's permission for this one site. Chrome's own menu, so only Chrome is sent there. */
function androidSiteSwitch(browser: string): string {
  return `In ${browser}: tap the icon beside the site address at the top → Permissions → Location → choose Precise, not Approximate. If that choice is not there, tap Reset permissions, reload this page, and choose Precise when ${browser} asks.`;
}

/** The one switch an iPhone has, filed under the browser's own name (Safari's is "Safari Websites"). */
function iphoneSwitch(browser: string | null): string {
  const entry = browser === null || browser === "Safari" ? "Safari Websites" : browser;
  return `On the iPhone: Settings → Privacy & Security → Location Services → ${entry} → turn on Precise Location.`;
}

/**
 * The numbered steps under the headline, for the phone and browser he is holding. `browser` is the
 * name on his own settings screen (browser-name.ts), or null when it cannot be named with confidence:
 * the steps then say "your browser" and still read as sentences.
 *
 * Chrome alone is sent to the per-site switch, because the path is Chrome's own menu; a browser we
 * cannot name is treated as Chrome, the one twelve of the District Managers use. Firefox is offered
 * to everyone on Android except the person already in it.
 */
export function roughConfirmSteps(
  reason: RoughConfirmReason,
  device: { browser?: string | null; family: PhoneFamily },
): string[] {
  if (device.family === "computer") return [USE_THE_PHONE];
  const browser = device.browser ? device.browser : null;
  const outside = reason === "rough_location" ? [STEP_OUTSIDE] : [];
  if (device.family === "iphone") return [...outside, iphoneSwitch(browser), CONFIRM_AGAIN];

  const named = browser ?? BROWSER_PLACEHOLDER;
  const hasSiteSwitch = browser === null || browser === "Chrome";
  return [
    ...outside,
    androidPhoneSwitch(named),
    ...(hasSiteSwitch ? [androidSiteSwitch(named)] : []),
    CONFIRM_AGAIN,
    ...(browser === "Firefox" ? [] : [TRY_FIREFOX]),
  ];
}

/**
 * The server's whole refusal, readable with nothing substituted: the headline and the Android steps
 * numbered in one paragraph. It names no browser, because the server never reads the user agent; the
 * card shows the steps for the real phone instead, and a screen that knows nothing of `reason` — an
 * older bundle still open on a phone — prints this.
 */
export function roughConfirmMessage(reason: RoughConfirmReason, accuracyMeters: number | null | undefined): string {
  const steps = roughConfirmSteps(reason, { browser: null, family: "android" });
  return `${roughConfirmHeadline(reason, accuracyMeters)} ${steps.map((step, index) => `${index + 1}. ${step}`).join(" ")}`;
}
