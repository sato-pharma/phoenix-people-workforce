// The rules behind "tell me when a saved key is in use" (owner, 25 Dec 2026). Pure: no database, no network.
//
// WHY. Saving a key on Railway restarts the website and the background worker one by one, a few minutes later, and
// either restart can fail while the old copy keeps answering. On 25 Dec 2026 one of the worker's two rebuilds did.
// Nothing told him when a saved key had reached both, so the only way to know was to ask.
//
// HOW. Each service leaves a short fingerprint of every key it started with. The worker compares them with the set he
// was last told about, confirms that the process which left them is the one answering on the public address, and says
// which key is in use and where.
//
// 🔴 NEVER A VALUE, and nothing that leads back to one. A fingerprint is eight characters of an HMAC under
// PHOENIX_AUTH_SECRET, which is only ever on the servers: enough to see a change, and useless to somebody who holds
// the table. The name is part of what is signed, so one value under two names reads as two fingerprints.
// 🔴 "In use" means the service has loaded it. It does not mean the provider accepts it, so no wording here says so.

import { createHmac } from "node:crypto";

import { cairoDateTime } from "@/lib/format/cairo-datetime";
import { INTEGRATIONS, integrationConfiguration } from "@/lib/integrations/registry";

export type KeyService = "website" | "worker";
type Fingerprints = Record<string, string>;
type Env = Record<string, string | undefined>;

export type ServiceKeys = {
  service: KeyService;
  startedAt: string;
  fingerprints: Fingerprints;
  /** What he was last told about on this service. Null: nothing yet, so the first record is learnt in silence. */
  announced: Fingerprints | null;
};

export type SavedKeyDecision =
  | { kind: "nothing" }
  /** Remember these services as they are, and say nothing. */
  | { kind: "learn"; services: KeyService[] }
  | { kind: "wait"; why: string }
  | { kind: "tell"; lines: string[]; names: string[]; title: string };

/** How long one service may lag behind the other before he is told that it does. */
export const LAGGING_SERVICE_MINUTES = 15;

const SIGNING_KEY = "PHOENIX_AUTH_SECRET";
const SAYS_KEY = /(^|_)(KEY|KEYS|TOKEN|SECRET|PASSWORD|PIN|CREDENTIALS)(_|$)/;
const WHERE: Record<KeyService, string> = { website: "the website", worker: "the background worker" };

/** The connection each variable belongs to, by the Integrations page's own list. */
const CONNECTION_OF = new Map<string, string>(
  INTEGRATIONS.flatMap((entry) =>
    entry.credential.kind === "env" ? integrationConfiguration(entry, {}).names.map((name) => [name, entry.name] as const) : [],
  ),
);

/** Whether a variable holds a key: the Integrations page lists it, or its name says so. Railway sets its own. */
export function isSavedKeyName(name: string): boolean {
  return !name.startsWith("RAILWAY_") && (CONNECTION_OF.has(name) || SAYS_KEY.test(name));
}

/** Which of the two services this process is, or null for one that is neither (the robot, a laptop, "all"). */
export function savedKeyService(env: Env): KeyService | null {
  const role = String(env.PHOENIX_PROCESS_ROLE ?? "").trim().toLowerCase();
  return role === "web" ? "website" : role === "worker" ? "worker" : null;
}

/** Why this process must not take part, or null when it may. A laptop's .env.local points at PRODUCTION. */
export function savedKeyNoticeRefusal(env: Env): string | null {
  if (env.NODE_ENV !== "production") return "not a production build";
  if (env.RAILWAY_ENVIRONMENT_NAME !== "production") return "RAILWAY_ENVIRONMENT_NAME is not 'production'";
  if (env.APP_ENV !== "production") return "APP_ENV is not 'production'";
  if (!savedKeyService(env)) return "this is neither the website nor the background worker";
  if (!String(env[SIGNING_KEY] ?? "").trim()) return `${SIGNING_KEY} is not set`;
  return null;
}

export function fingerprintSavedKeys(env: Env): Fingerprints {
  const signingKey = String(env[SIGNING_KEY] ?? "").trim();
  if (!signingKey) throw new Error(`${SIGNING_KEY} is required to fingerprint the saved keys.`);
  const out: Fingerprints = {};
  for (const name of Object.keys(env).sort()) {
    const value = env[name];
    if (!value || !isSavedKeyName(name)) continue;
    out[name] = createHmac("sha256", signingKey).update(`saved-key:v1:${name}:${value}`).digest("hex").slice(0, 8);
  }
  return out;
}

function changedNames(row: ServiceKeys): string[] {
  return Object.keys(row.fingerprints).filter((name) => row.fingerprints[name] !== row.announced?.[name]);
}

function isRemembered(row: ServiceKeys): boolean {
  return changedNames(row).length === 0 && Object.keys(row.announced ?? {}).every((name) => name in row.fingerprints);
}

/** Whether the public addresses need asking at all. Most minutes nothing has changed, and nothing is called. */
export function savedKeysNeedALook(rows: readonly ServiceKeys[]): boolean {
  return rows.length === 2 && rows.every((row) => row.announced !== null) && !rows.every(isRemembered);
}

function keyLabel(name: string): string {
  const connection = CONNECTION_OF.get(name);
  return connection ? `${connection} (${name})` : name;
}

function sentence(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}

/**
 * What to do about the two services' keys at this moment. `answering` is the start time each public address gives
 * right now, or null when it did not answer.
 */
export function decideSavedKeyNotice(
  rows: readonly ServiceKeys[],
  answering: Record<KeyService, string | null>,
  nowMs: number,
): SavedKeyDecision {
  const website = rows.find((row) => row.service === "website");
  const worker = rows.find((row) => row.service === "worker");
  if (!website || !worker) return { kind: "wait", why: "one of the two services has not recorded its keys yet" };
  const both = [website, worker];

  const unlearnt = both.filter((row) => row.announced === null);
  if (unlearnt.length > 0) return { kind: "learn", services: unlearnt.map((row) => row.service) };
  if (both.every(isRemembered)) return { kind: "nothing" };

  for (const row of both) {
    const answers = answering[row.service];
    // Two seconds to spare: see src/lib/platform/process-start.ts.
    if (!answers || Math.abs(Date.parse(answers) - Date.parse(row.startedAt)) > 2_000) {
      return { kind: "wait", why: `${WHERE[row.service]} is still changing over` };
    }
  }

  let names = [...new Set(both.flatMap(changedNames))].sort();
  // Only a key was taken away. Nothing is newly in use, so there is nothing to say.
  if (names.length === 0) return { kind: "learn", services: ["website", "worker"] };
  // The signing key itself changed, so every fingerprint did, and only that one change is known.
  if (names.includes(SIGNING_KEY)) names = [SIGNING_KEY];
  const comparable = website.fingerprints[SIGNING_KEY] === worker.fingerprints[SIGNING_KEY];

  // He saves a key on the two services one after the other, so the second is given time to follow the first.
  const newestStart = Math.max(...both.map((row) => Date.parse(row.startedAt)));
  const mayStillFollow = nowMs - newestStart < LAGGING_SERVICE_MINUTES * 60_000;
  const since = (users: ServiceKeys[]) => cairoDateTime(users.map((row) => row.startedAt).sort().at(-1)).slice(-5);

  const lines: string[] = [];
  let apart = false;
  for (const name of names) {
    const fresh = both.filter((row) => changedNames(row).includes(name));
    const [first] = fresh;
    const other = first === website ? worker : website;
    const onBoth = name in website.fingerprints && name in worker.fingerprints;
    const same = name === SIGNING_KEY || comparable ? website.fingerprints[name] === worker.fingerprints[name] : fresh.length === 2;

    if (onBoth && same) {
      lines.push(`${keyLabel(name)}: the website and the background worker have both been using it since ${since(both)}.`);
      continue;
    }
    // A key that only ever lived on one service is told at once; a new one may still be on its way to the other.
    const alwaysOnOne = !onBoth && name in (first.announced ?? {});
    if (mayStillFollow && !alwaysOnOne) return { kind: "wait", why: `${WHERE[other.service]} may still be about to get ${name}` };

    const usedBy = `${keyLabel(name)}: ${WHERE[first.service]} has been using it since ${since([first])}.`;
    if (!onBoth) {
      lines.push(`${usedBy} ${sentence(WHERE[other.service])} does not have this key.`);
    } else {
      apart = true;
      lines.push(
        fresh.length === 2
          ? `${keyLabel(name)}: the website and the background worker are using two different values.`
          : `${usedBy} ${sentence(WHERE[other.service])} still has the value it had before.`,
      );
    }
  }
  const title = apart ? "A saved key is not on both services" : names.length === 1 ? "Your saved key is in use" : "Your saved keys are in use";
  return { kind: "tell", lines, names, title };
}
