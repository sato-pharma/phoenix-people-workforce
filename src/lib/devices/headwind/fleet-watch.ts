/**
 * The tablet fleet watch's judgement (owner, 2026-11-03): read every hour whether a tablet held by a rep
 * has gone quiet, and tell the Super Admin alone.
 *
 * 🔴 READ ONLY, AND SILENT ON THE TABLET. The watch reads the server's device list and its rules' app lists. It never
 * calls `sync/configuration` or `/notifications` for a real device, which consume the actions queued for it,
 * and it never pushes anything, so a rep sees no sign of it. It never registers a tablet either: an
 * unregistered tablet is a count in the message, and adding it to the register stays a person's press.
 *
 * BLIND MEANS FAIL, the same shape as the GitHub watch. Not configured, or a read refused, fails at once. A
 * timeout only logs until the last good read is over three hours old, and that clock is carried in the
 * heartbeat detail, so one slow answer from a small server does not page anyone.
 *
 * THE FIX CLOCK IS LOOSE ON PURPOSE. A rep's tablet reports a fix on each sync only while its location
 * service gets one, and a tablet left in a drawer indoors reports none for days. So "checks in but no fix"
 * waits 72 hours, the same as silence, and it names a tablet to look at. It never says the rep did anything.
 *
 * A TABLET THAT NEVER REPORTED A FIX IS ITS OWN KIND. Read live on 3 Nov 2026: neither tablet carries a location
 * in the device list or in the location history, so every held tablet has none on record. That is true and worth
 * saying, but a daily line about it would drown a tablet that had a fix and lost it, so the alert says it monthly.
 *
 * 🔴 A LAUNCHER LEFT BEHIND ITS RULES IS A FAULT (9 Nov 2026). PHX-TAB-0007 checked in for 17 days on launcher
 * 6.39 while its rules wanted 6.48, because every update run stopped at a dead install link — no location and no
 * remote screen ID the whole time, and nothing said so. The device list carries both halves: the version the
 * server WANTS (the row's top-level `launcherVersion`, `agentVersion` here) and the one the tablet RUNS (its own
 * app list, `launcherVersion` here). The list carries no date for when a version started being wanted, so the
 * watch keeps that clock itself, one entry per wanted version, in the heartbeat detail beside `lastGoodRead`; a
 * held tablet still below a version its rules have wanted for over 24 hours is named. A tablet whose app list
 * names no launcher is not "behind" — that is not reported, and is never guessed either way.
 *
 * 🔴 THE MOBILE-DATA SWITCH IS WATCHED, BECAUSE IT CANNOT BE HELD (26 Nov 2026). Every other way a rep could
 * take a tablet off the network is locked on the rules — aeroplane mode, the Wi-Fi switch, the network's own
 * settings, a network reset — and the mobile-data toggle in quick settings is the one that no Android lock
 * reaches and no launcher build can reach either: turning it back on needs `MODIFY_PHONE_STATE`, which is
 * granted only to a platform-signed build, a carrier app or root, and `DevicePolicyManager` has no API for it
 * at all. So the switch is not closed; it is NOTICED. A tablet held by a person that has not said a word for
 * over three hours of the Cairo working day (Sunday to Thursday, 09:00 to 17:00) is named within the hour, and
 * only from 12:00, so the whole three hours fell inside the working day and a tablet left off overnight or over
 * a weekend is never named for it. The line is a fact about the tablet — data off, no signal and a tablet that
 * is not on all look identical from the server — and never a word about what the rep did.
 *
 * 🔴 AN APP LEFT BEHIND ITS RULES IS A FAULT TOO (owner, 31 Dec 2026). PHX-TAB-0007 skipped every Telegram update for a
 * month: one install failed, and the launcher never tries that app again in the background. Which apps are behind is
 * read in `fleet-app-updates.ts`. The wait is counted in CHECK-INS, not hours: a tablet switched off for a night or a
 * weekend has had no chance to update, and an hours clock would name it the moment it came back. An app still behind
 * after six separate check-ins, about a working day, is named. The counts ride in the heartbeat detail, LAST, because
 * the detail is cut at 2,000 characters and nothing else may be lost to them.
 *
 * A TABLET THAT NEVER SENT ITS HARDWARE REPORT IS COUNTED TOO. One with neither a serial nor an IMEI cannot be
 * added to custody, so `pendingRegistration` leaves it out — and the message used to leave it out with it. Its
 * first update run almost always stalled on an install link; it is said with the unregistered count, monthly.
 */

import type { RepHeadwindRow } from "@/lib/devices/headwind/fleet";
import type { TabletAppBehind } from "@/lib/devices/headwind/fleet-app-updates";
import { plural } from "@/lib/format/plural";

const HOUR_MS = 60 * 60 * 1000;

const TABLET_SILENT_LIMIT_HOURS = 72;
export const TABLET_NO_FIX_LIMIT_HOURS = 72;
/** How long a held tablet may run an older launcher than its rules want before the watch names it. */
export const TABLET_LAUNCHER_BEHIND_LIMIT_HOURS = 24;
/** How long a held tablet may say nothing INSIDE the Cairo working day before the watch names it. */
export const TABLET_NETWORK_QUIET_LIMIT_HOURS = 3;
/** How many separate check-ins a held tablet may make on an old app before the watch names it. */
export const TABLET_APP_BEHIND_CHECK_INS = 6;
/** Room for the check-in counts in a heartbeat detail that is cut at 2,000 characters. */
const APP_BEHIND_MARKER_CHARS = 1_200;
/** The Cairo working day the quiet is measured inside: Sunday to Thursday, 09:00 to 17:00. */
const CAIRO_WORK_FIRST_HOUR = 9;
const CAIRO_WORK_LAST_HOUR = 17;
const FLEET_READ_BLIND_LIMIT_MS = 3 * HOUR_MS;

/**
 * The Cairo hour and weekday of a moment, read as NUMBERS.
 *
 * 🔴 NEVER A WEEKDAY OR MONTH NAME. `weekday: "short"` is engine-wording ("Sun" here, "Sun." elsewhere),
 * so the day is taken from the Cairo calendar date instead: the numeric year, month and day are read out
 * and handed to `Date.UTC`, whose `getUTCDay` then gives 0 for Sunday through 6 for Saturday with no
 * timezone of its own left in it. `hour12: false` writes midnight as 24 in en-GB, which is hour 0.
 */
export function cairoHourAndWeekday(nowMs: number): { hour: number; weekday: number } | null {
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    hour: "numeric",
    hour12: false,
    month: "numeric",
    timeZone: "Africa/Cairo",
    year: "numeric",
  }).formatToParts(new Date(nowMs));
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const [year, month, day, rawHour] = [read("year"), read("month"), read("day"), read("hour")];
  if (![year, month, day, rawHour].every((value) => Number.isFinite(value))) return null;
  return { hour: rawHour === 24 ? 0 : rawHour, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

/**
 * Whether now is far enough into a Cairo working day for three hours of silence to have fallen INSIDE it.
 *
 * 🔴 ONLY FROM 12:00, AND NEVER ON FRIDAY OR SATURDAY. A tablet left off overnight or over the weekend has
 * done nothing worth a line, and naming it would teach the owner to ignore the alert that matters. So the
 * window opens three hours after the working day does and closes at 17:00.
 */
export function isCairoWorkingQuietHour(nowMs: number): boolean {
  const moment = cairoHourAndWeekday(nowMs);
  if (!moment) return false;
  // 0 Sunday … 4 Thursday are working days; 5 Friday and 6 Saturday are not.
  if (moment.weekday > 4) return false;
  return (
    moment.hour >= CAIRO_WORK_FIRST_HOUR + TABLET_NETWORK_QUIET_LIMIT_HOURS && moment.hour < CAIRO_WORK_LAST_HOUR
  );
}

/**
 * A launcher version string as one comparable number, or null when there is nothing to parse.
 *
 * 🔴 WHY NOT STRING COMPARE. These are `6.<build>` versions, so 6.39 is newer than 6.9 (build 39 beats
 * build 9) — but "6.39" < "6.9" as strings, which would call the newer tablet behind. The version is
 * split into its numeric segments and each weighted by position, so the order comes out 6.48 > 6.39 >
 * 6.9. A large per-segment base keeps the segments from colliding; launcher builds never approach it.
 * It lives here, not in `dashboard.ts`, because the watch needs it and `dashboard.ts` already imports
 * this file; `dashboard.ts` re-exports it, so there is one copy and no import cycle.
 */
export function launcherRank(version: string | null): number | null {
  if (!version) return null;
  const segments = version.split(/[^0-9]+/).filter((part) => part.length > 0);
  if (segments.length === 0) return null;
  const BASE = 1_000_000;
  let rank = 0;
  for (let index = 0; index < 3; index += 1) {
    const value = index < segments.length ? Number(segments[index]) : 0;
    if (!Number.isFinite(value)) return null;
    rank = rank * BASE + Math.min(value, BASE - 1);
  }
  return rank;
}

export type FleetWatchRow = Pick<
  RepHeadwindRow,
  | "assetTag"
  | "deviceNumber"
  | "holderName"
  | "lastContactAt"
  | "latitude"
  | "locatedAt"
  | "longitude"
  | "name"
  | "registerStatus"
> &
  Partial<Pick<RepHeadwindRow, "agentVersion" | "launcherVersion">> & {
    /** The apps this tablet runs older than its rules ask for, or lacks (`fleet-app-updates.ts`). */
    appsBehind?: readonly TabletAppBehind[];
  };

export type FleetWatchRead =
  | {
      kind: "answered";
      pendingRegistration: number;
      /** Enrolled tablets the register cannot take yet: they never sent a serial number or an IMEI. */
      awaitingHardwareReport?: number;
      registerError: boolean;
      rows: readonly FleetWatchRow[];
    }
  | { kind: "not_configured" }
  | { kind: "refused"; message: string }
  | { kind: "transient"; message: string };

export type FleetTabletFault = {
  deviceNumber: string;
  holderName: string;
  kind: "silent" | "network_quiet" | "no_fix" | "never_fixed" | "launcher_behind" | "app_behind";
  label: string;
  lastAt: string | null;
  /** `launcher_behind` and `app_behind`: the version the tablet runs, and the one its rules want. */
  running?: string;
  wanted?: string;
  /** `app_behind` only. No `running` beside it means the app is not on the tablet at all. */
  app?: { name: string; pkg: string };
};

export type FleetWatchVerdict = {
  detail: string;
  faults: FleetTabletFault[];
  outcome: "success" | "fail";
  serverDown: boolean;
  unregistered: number;
  awaitingHardwareReport: number;
};

const MARKER = /lastGoodRead=(\S+)/;
const WANTED_MARKER = /launcherWantedSince=(\S+)/;
const APP_BEHIND_MARKER = /appBehindCheckIns=(\S+)/;
/** A version written into the marker: no space, comma or `@`, so the marker always reads back whole. */
const MARKER_VERSION = /^[0-9A-Za-z._-]+$/;

export function parseFleetLastGoodRead(detail: string | null | undefined): string | null {
  const iso = MARKER.exec(detail ?? "")?.[1] ?? null;
  return iso && Number.isFinite(Date.parse(iso)) ? iso : null;
}

/** When the watch first saw each launcher version wanted, out of the last heartbeat detail. */
export function parseLauncherWantedSince(detail: string | null | undefined): Map<string, string> {
  const since = new Map<string, string>();
  const raw = WANTED_MARKER.exec(detail ?? "")?.[1];
  if (!raw) return since;
  for (const entry of raw.split(",")) {
    const at = entry.lastIndexOf("@");
    if (at <= 0) continue;
    const version = entry.slice(0, at);
    const iso = entry.slice(at + 1);
    if (MARKER_VERSION.test(version) && Number.isFinite(Date.parse(iso))) since.set(version, iso);
  }
  return since;
}

function wantedSinceMarker(since: ReadonlyMap<string, string>): string {
  if (since.size === 0) return "";
  const entries = [...since.entries()].sort(([left], [right]) => left.localeCompare(right));
  return ` launcherWantedSince=${entries.map(([version, iso]) => `${version}@${iso}`).join(",")}`;
}

/**
 * The wanted-version clock after this read: a version still wanted keeps the moment it was first seen,
 * a new one starts now, and one no tablet wants any more is dropped, so the marker stays short.
 */
export function nextLauncherWantedSince(
  rows: readonly FleetWatchRow[],
  previous: ReadonlyMap<string, string>,
  nowIso: string,
): Map<string, string> {
  const next = new Map<string, string>();
  for (const row of rows) {
    const wanted = row.agentVersion?.trim();
    if (!wanted || !MARKER_VERSION.test(wanted) || next.has(wanted)) continue;
    next.set(wanted, previous.get(wanted) ?? nowIso);
  }
  return next;
}

const appBehindKey = (deviceNumber: string, app: TabletAppBehind): string => `${deviceNumber}/${app.pkg}/${app.wanted}`;

/** How many check-ins each tablet has made on each old app, out of the last heartbeat detail. */
export function parseAppBehindCheckIns(detail: string | null | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of (APP_BEHIND_MARKER.exec(detail ?? "")?.[1] ?? "").split(",")) {
    const at = entry.lastIndexOf("=");
    const count = Number(entry.slice(at + 1));
    if (at > 0 && Number.isInteger(count) && count > 0) counts.set(entry.slice(0, at), count);
  }
  return counts;
}

function appBehindMarker(counts: ReadonlyMap<string, number>): string {
  // The longest-standing first, so if the list ever outgrows its room it is the newest that waits.
  const entries = [...counts.entries()].sort(([left, a], [right, b]) => b - a || left.localeCompare(right));
  let written = "";
  for (const [key, count] of entries) {
    const next = `${written ? "," : ""}${key}=${count}`;
    if (written.length + next.length > APP_BEHIND_MARKER_CHARS) break;
    written += next;
  }
  return written ? ` appBehindCheckIns=${written}` : "";
}

/**
 * The counts after this read. One is added only when the tablet has checked in since the last good read, so a
 * tablet that is off keeps its count and does not grow it. An app that caught up, or whose wanted version changed,
 * drops out. A key that could not be read back whole (a space or a comma in a version) is never written.
 */
export function nextAppBehindCheckIns(
  rows: readonly FleetWatchRow[],
  previous: ReadonlyMap<string, number>,
  lastGoodRead: string,
): Map<string, number> {
  const next = new Map<string, number>();
  for (const row of rows) {
    const contact = row.lastContactAt ? Date.parse(row.lastContactAt) : Number.NaN;
    const checkedIn = Number.isFinite(contact) && contact > Date.parse(lastGoodRead);
    for (const app of row.appsBehind ?? []) {
      const key = appBehindKey(row.deviceNumber, app);
      const count = Math.min((previous.get(key) ?? 0) + (checkedIn ? 1 : 0), 99);
      if (count > 0 && !/[\s,=]/.test(key)) next.set(key, count);
    }
  }
  return next;
}

function olderThan(iso: string | null, nowMs: number, hours: number): boolean {
  if (!iso) return true;
  const at = Date.parse(iso);
  return !Number.isFinite(at) || nowMs - at > hours * HOUR_MS;
}

/**
 * Pure: the tablets to look at. Only a tablet held by a person: one in a cupboard is meant to be quiet.
 *
 * `launcherWantedSince` is the watch's own clock of when each wanted version was first seen (see the
 * header). Without an entry for a tablet's wanted version nothing can say how long it has been behind,
 * so no launcher fault is raised for it. `appBehindCheckIns` is the same for the other apps, in check-ins.
 */
export function findFleetFaults(
  rows: readonly FleetWatchRow[],
  nowMs: number,
  launcherWantedSince: ReadonlyMap<string, string> = new Map(),
  appBehindCheckIns: ReadonlyMap<string, number> = new Map(),
): FleetTabletFault[] {
  const faults: FleetTabletFault[] = [];
  const workingQuietHour = isCairoWorkingQuietHour(nowMs);
  for (const row of rows) {
    const holderName = row.holderName?.trim();
    if (row.registerStatus !== "assigned" || !holderName) continue;
    const label = row.assetTag ?? row.name;
    if (olderThan(row.lastContactAt, nowMs, TABLET_SILENT_LIMIT_HOURS)) {
      // A silent tablet cannot update or locate itself; the silence is the one line worth saying.
      faults.push({ deviceNumber: row.deviceNumber, holderName, kind: "silent", label, lastAt: row.lastContactAt });
      continue;
    }
    if (workingQuietHour && olderThan(row.lastContactAt, nowMs, TABLET_NETWORK_QUIET_LIMIT_HOURS)) {
      // 🔴 THE ONE LINE THAT WATCHES THE MOBILE-DATA SWITCH (see the header). It carries, like the silence,
      // because a tablet Phoenix cannot hear is not a tablet whose launcher or fix can be judged.
      faults.push({
        deviceNumber: row.deviceNumber,
        holderName,
        kind: "network_quiet",
        label,
        lastAt: row.lastContactAt,
      });
      continue;
    }
    const running = row.launcherVersion?.trim() ?? "";
    const wanted = row.agentVersion?.trim() ?? "";
    const runningRank = launcherRank(running || null);
    const wantedRank = launcherRank(wanted || null);
    const wantedSince = wanted ? launcherWantedSince.get(wanted) ?? null : null;
    if (
      runningRank !== null &&
      wantedRank !== null &&
      runningRank < wantedRank &&
      wantedSince !== null &&
      olderThan(wantedSince, nowMs, TABLET_LAUNCHER_BEHIND_LIMIT_HOURS)
    ) {
      faults.push({
        deviceNumber: row.deviceNumber,
        holderName,
        kind: "launcher_behind",
        label,
        lastAt: wantedSince,
        running,
        wanted,
      });
    }
    for (const app of row.appsBehind ?? []) {
      if ((appBehindCheckIns.get(appBehindKey(row.deviceNumber, app)) ?? 0) < TABLET_APP_BEHIND_CHECK_INS) continue;
      faults.push({
        app: { name: app.name, pkg: app.pkg },
        deviceNumber: row.deviceNumber,
        holderName,
        kind: "app_behind",
        label,
        lastAt: null,
        ...(app.running ? { running: app.running } : {}),
        wanted: app.wanted,
      });
    }
    if (!Number.isFinite(row.latitude) || !Number.isFinite(row.longitude)) {
      // 🔴 "NEVER FIXED" IS DECIDED BY THE COORDINATES, NOT THE TIME. A tablet that sent a position
      // without a time of its own HAS reported one; reading the missing time as "never" filed a located
      // tablet under the once-a-month line, where it was not looked at.
      faults.push({ deviceNumber: row.deviceNumber, holderName, kind: "never_fixed", label, lastAt: null });
    } else if (olderThan(row.locatedAt, nowMs, TABLET_NO_FIX_LIMIT_HOURS)) {
      faults.push({ deviceNumber: row.deviceNumber, holderName, kind: "no_fix", label, lastAt: row.locatedAt });
    }
  }
  return faults.sort(
    (left, right) =>
      left.deviceNumber.localeCompare(right.deviceNumber) ||
      left.kind.localeCompare(right.kind) ||
      (left.app?.pkg ?? "").localeCompare(right.app?.pkg ?? ""),
  );
}

export function assessTabletFleet(input: {
  firstSeenAt: string | null;
  nowMs: number;
  previousDetail: string | null;
  read: FleetWatchRead;
}): FleetWatchVerdict {
  const nowIso = new Date(input.nowMs).toISOString();
  const lastGood = parseFleetLastGoodRead(input.previousDetail) ?? input.firstSeenAt ?? nowIso;
  const previousWanted = parseLauncherWantedSince(input.previousDetail);
  const previousAppBehind = parseAppBehindCheckIns(input.previousDetail);
  const marker = (iso: string) => `lastGoodRead=${iso}`;
  // 🔴 A BLIND RUN CARRIES THE WANTED-VERSION CLOCK FORWARD UNCHANGED. Dropping it would restart the
  // 24-hour wait after every slow answer, and a tablet stuck for weeks would go quiet for another day.
  const blind = (detail: string, outcome: "success" | "fail", serverDown: boolean): FleetWatchVerdict => ({
    awaitingHardwareReport: 0,
    detail: `${detail} ${marker(lastGood)}${wantedSinceMarker(previousWanted)}${appBehindMarker(previousAppBehind)}`,
    faults: [],
    outcome,
    serverDown,
    unregistered: 0,
  });

  if (input.read.kind === "not_configured") {
    return blind("The Headwind settings are not set, so nothing is watching the tablets.", "fail", true);
  }
  if (input.read.kind === "refused") {
    return blind(`The Headwind server refused the read: ${input.read.message}.`, "fail", true);
  }
  if (input.read.kind === "transient") {
    const blindMs = input.nowMs - Date.parse(lastGood);
    const tooLong = !Number.isFinite(blindMs) || blindMs > FLEET_READ_BLIND_LIMIT_MS;
    return tooLong
      ? blind(`The Headwind server has not answered for over three hours: ${input.read.message}.`, "fail", true)
      : blind(`The Headwind server did not answer on this run: ${input.read.message}.`, "success", false);
  }
  if (input.read.registerError) {
    // Who holds a tablet comes from the register, so nothing can be judged without it.
    return blind("The custody register could not be read, so tablets cannot be matched to people.", "fail", false);
  }

  if (input.read.rows.length === 0) {
    return blind("The Headwind server answered with no tablets at all.", "fail", false);
  }

  const wantedSince = nextLauncherWantedSince(input.read.rows, previousWanted, nowIso);
  const appBehind = nextAppBehindCheckIns(input.read.rows, previousAppBehind, lastGood);
  const faults = findFleetFaults(input.read.rows, input.nowMs, wantedSince, appBehind);
  const silent = faults.filter((fault) => fault.kind === "silent").length;
  const quiet = faults.filter((fault) => fault.kind === "network_quiet").length;
  const noFix = faults.filter((fault) => fault.kind === "no_fix").length;
  const neverFixed = faults.filter((fault) => fault.kind === "never_fixed").length;
  const behind = faults.filter((fault) => fault.kind === "launcher_behind").length;
  const oldApps = faults.filter((fault) => fault.kind === "app_behind").length;
  const awaiting = input.read.awaitingHardwareReport ?? 0;
  return {
    awaitingHardwareReport: awaiting,
    detail: `${input.read.rows.length} ${plural(input.read.rows.length, "tablet")}, ${silent} silent, ${quiet} quiet inside the working day, ${noFix} lost their location fix, ${neverFixed} never reported one, ${behind} on a launcher behind their rules, ${oldApps} app ${plural(oldApps, "update")} not taken, ${input.read.pendingRegistration} unregistered, ${awaiting} never sent their hardware report. ${marker(nowIso)}${wantedSinceMarker(wantedSince)}${appBehindMarker(appBehind)}`,
    faults,
    outcome: "success",
    serverDown: false,
    unregistered: input.read.pendingRegistration,
  };
}

function cairoStamp(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "short",
    timeZone: "Africa/Cairo",
  }).format(new Date(iso));
}

/** Pure: the message. Goes to the Super Admin alone, and says what the tablet did, never what a rep did. */
export function buildFleetWatchMessage(
  verdict: Pick<FleetWatchVerdict, "faults" | "unregistered"> & Partial<Pick<FleetWatchVerdict, "awaitingHardwareReport">>,
): string {
  const lines: string[] = [];
  const silent = verdict.faults.filter((fault) => fault.kind === "silent");
  const quiet = verdict.faults.filter((fault) => fault.kind === "network_quiet");
  const noFix = verdict.faults.filter((fault) => fault.kind === "no_fix");
  const neverFixed = verdict.faults.filter((fault) => fault.kind === "never_fixed");
  const behind = verdict.faults.filter((fault) => fault.kind === "launcher_behind");
  const oldApps = verdict.faults.filter((fault) => fault.kind === "app_behind");
  const awaiting = verdict.awaitingHardwareReport ?? 0;
  if (quiet.length > 0) {
    // 🔴 FIRST, because this is the only sign Phoenix gets of the one switch no lock on the rules can hold.
    lines.push(`Nothing heard for over ${TABLET_NETWORK_QUIET_LIMIT_HOURS} hours of today's working day:`);
    for (const fault of quiet) {
      lines.push(
        `• ${fault.label}, held by ${fault.holderName}: last heard ${fault.lastAt ? `${cairoStamp(fault.lastAt)} Cairo` : "never"}. Mobile data off, no signal, or a tablet that is not on all look the same from here.`,
      );
    }
  }
  if (silent.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(`No check-in for over ${TABLET_SILENT_LIMIT_HOURS} hours:`);
    for (const fault of silent) {
      lines.push(`• ${fault.label}, held by ${fault.holderName}: ${fault.lastAt ? `last ${cairoStamp(fault.lastAt)} Cairo` : "never checked in"}.`);
    }
  }
  if (behind.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(`Checks in, but still runs an older launcher than its rules want, for over ${TABLET_LAUNCHER_BEHIND_LIMIT_HOURS} hours:`);
    for (const fault of behind) {
      const since = fault.lastAt ? `, wanted since at least ${cairoStamp(fault.lastAt)} Cairo` : "";
      lines.push(
        `• ${fault.label}, held by ${fault.holderName}: runs ${fault.running}, its rules want ${fault.wanted}${since}. Its update run is probably stopping at an install link.`,
      );
    }
  }
  if (oldApps.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(`Checks in, but has not taken an app update after ${TABLET_APP_BEHIND_CHECK_INS} check-ins:`);
    for (const fault of oldApps) {
      const has = fault.running ? `still on ${fault.running}` : "not installed";
      lines.push(`• ${fault.label}, held by ${fault.holderName}: ${fault.app?.name} ${has}, its rules want ${fault.wanted}.`);
    }
    lines.push("One install probably failed, and the tablet skips that app from then on. It needs its download history cleared.");
  }
  if (noFix.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(`Checks in, but no location fix for over ${TABLET_NO_FIX_LIMIT_HOURS} hours:`);
    for (const fault of noFix) {
      lines.push(`• ${fault.label}, held by ${fault.holderName}: last fix ${fault.lastAt ? `${cairoStamp(fault.lastAt)} Cairo` : "time not reported by the tablet"}.`);
    }
  }
  if (neverFixed.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("Checks in, but has never reported a location:");
    for (const fault of neverFixed) lines.push(`• ${fault.label}, held by ${fault.holderName}.`);
  }
  if (verdict.unregistered > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(`${verdict.unregistered} tablet(s) are not in the custody register yet. Adding one is a press on the Tablet Dashboard.`);
  }
  if (awaiting > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(
      `${awaiting} enrolled tablet(s) never sent their hardware report (serial number or IMEI), so they cannot be added to custody yet. Their first update run probably stalled on an install link.`,
    );
  }
  return lines.join("\n");
}
