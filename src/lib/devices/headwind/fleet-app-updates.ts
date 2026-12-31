/**
 * Which apps each tablet runs older than its rules ask for (owner, 31 Dec 2026: "Build the alert").
 *
 * WHY. PHX-TAB-0007 skipped every Telegram update from at least 30 Nov to 31 Dec 2026 and nothing said so. The
 * launcher remembers a failed install by the file's path and never tries that app again in the background
 * ("Skip download due to previous install failure"), so the tablet checks in, reports healthy and stays old.
 * The watch already named an old LAUNCHER; this is the same question for every other app on the rules.
 *
 * 🔴 READ ONLY, AND SILENT ON THE TABLET. It reads the server's device list and each set of rules' app list, both
 * from the console's side. Neither consumes anything queued for a tablet and nothing is pushed.
 *
 * A failed read throws, and the watch's own read turns that into its blind state, never into "all up to date".
 */

import { readHeadwindConfigurationApplications } from "@/lib/devices/headwind/configurations";
import { listHeadwindDevices } from "@/lib/devices/headwind/devices";

/** The watch judges the launcher by its own rule and its own clock (`launcher_behind`). */
const LAUNCHER_PACKAGE = "com.hmdm.launcher";
/** What a set of rules does with an app: 1 is "install it". */
const ACTION_INSTALL = 1;

export type TabletAppBehind = {
  pkg: string;
  name: string;
  /** The version the tablet reports, or null when the app is not on it at all. */
  running: string | null;
  wanted: string;
};

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

function segments(version: string): number[] | null {
  const parts = version.split(/[^0-9]+/).filter((part) => part.length > 0).map(Number);
  return parts.length > 0 && parts.every(Number.isFinite) ? parts : null;
}

/** Is `running` older than `wanted`? Number by number, so 6.9 is older than 6.39. Unreadable is never "older". */
export function isOlderVersion(running: string, wanted: string): boolean {
  const left = segments(running);
  const right = segments(wanted);
  if (!left || !right) return false;
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
}

/**
 * Pure: the apps one tablet is behind on. `reported` is the tablet's own app list, `rules` the app list of the rules
 * it follows. A tablet NEWER than its rules is fine (PHX-TAB-0008 updates WhatsApp itself), and one that has sent no
 * app list says nothing either way.
 */
export function appsBehindRules(reported: unknown, rules: readonly Record<string, unknown>[]): TabletAppBehind[] {
  if (!Array.isArray(reported) || reported.length === 0) return [];
  const installed = new Map<string, string | null>();
  for (const app of reported as Array<Record<string, unknown> | null>) {
    const pkg = text(app?.pkg);
    if (pkg) installed.set(pkg, text(app?.version));
  }
  const behind: TabletAppBehind[] = [];
  for (const rule of rules) {
    const pkg = text(rule.pkg);
    const wanted = text(rule.version);
    if (rule.action !== ACTION_INSTALL || !pkg || !wanted || pkg === LAUNCHER_PACKAGE || !segments(wanted)) continue;
    const running = installed.get(pkg) ?? null;
    // On the tablet with no version of its own is not evidence of an old one.
    if (installed.has(pkg) && (running === null || !isOlderVersion(running, wanted))) continue;
    behind.push({ name: text(rule.name) ?? pkg, pkg, running, wanted });
  }
  return behind.sort((left, right) => left.pkg.localeCompare(right.pkg));
}

/** Every tablet's apps behind its rules, by device number. Each set of rules is read once. */
export async function readTabletAppsBehind(
  fetchImpl: typeof fetch = fetch,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Map<string, TabletAppBehind[]>> {
  const devices = await listHeadwindDevices(fetchImpl, env);
  const ruleIds = [...new Set(devices.map((device) => Number(device.configurationId)))].filter((id) => Number.isInteger(id) && id > 0);
  const rules = new Map(
    await Promise.all(ruleIds.map(async (id) => [id, await readHeadwindConfigurationApplications(id, fetchImpl, env)] as const)),
  );
  return new Map(
    devices.map((device) => [
      device.deviceNumber,
      appsBehindRules(device.info.applications, rules.get(Number(device.configurationId)) ?? []),
    ]),
  );
}
