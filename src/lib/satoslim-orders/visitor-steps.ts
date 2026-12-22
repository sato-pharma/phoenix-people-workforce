import { getOrLoadShared } from "@/lib/cache/shared-read";
import { mintServiceAccountToken, parseServiceAccountKey } from "@/lib/google/service-account-token";
import { logWarning } from "@/lib/observability/log";

import { parseVisitorSteps, SATOSLIM_GA_PROPERTY, visitorStepsRequest, visitorWindow, type VisitorSteps, type VisitorStepsRead } from "./visitor-steps-shape";

/**
 * The shop's visitor steps, asked of Google Analytics when the dashboard opens (owner, 23 Dec 2026). Read only: the
 * scope is analytics.readonly and the service account is a Viewer of this one property. Nothing is stored in Phoenix;
 * Google keeps the counts. It never throws: a read that fails says so on the page.
 *
 * It signs with ANDROID_MANAGEMENT_KEY, the key the tablet and Search Console readers use, because the company's Google
 * Cloud refuses new keys. Access is granted INSIDE Google Analytics (Property access management, Viewer).
 */

export const ANALYTICS_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
export const ANALYTICS_ENDPOINT = `https://analyticsdata.googleapis.com/v1beta/properties/${SATOSLIM_GA_PROPERTY}:batchRunReports`;
const TIMEOUT_MS = 12_000;
/** The same period asked again within a minute is answered from memory. */
const LIMITS = { maxEntries: 50, maxRowsTotal: 50 };

class AnalyticsRefusal extends Error {}

export type VisitorStepsDeps = { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => number };

async function askGoogle(window: NonNullable<ReturnType<typeof visitorWindow>>, keyText: string, fetchImpl: typeof fetch, nowMs: number): Promise<VisitorSteps> {
  const key = parseServiceAccountKey(keyText);
  if (!key) throw new AnalyticsRefusal("the Google key on this server cannot be read");
  const token = await mintServiceAccountToken({ key, scope: ANALYTICS_SCOPE, fetchImpl, nowMs, timeoutMs: TIMEOUT_MS });
  const response = await fetchImpl(ANALYTICS_ENDPOINT, {
    body: JSON.stringify(visitorStepsRequest(window)),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 401 || response.status === 403) throw new AnalyticsRefusal("Google Analytics no longer lets Phoenix in");
  if (response.status === 429) throw new AnalyticsRefusal("Google's free limit for the hour or day is used up");
  if (!response.ok) throw new AnalyticsRefusal(`Google answered ${response.status}`);
  return parseVisitorSteps(await response.json());
}

/** Null when the whole period is before the counting began: Google is not asked. */
export async function readSatoslimVisitorSteps(from: string, to: string, deps: VisitorStepsDeps = {}): Promise<VisitorStepsRead | null> {
  const window = visitorWindow(from, to);
  if (!window) return null;
  const keyText = (deps.env ?? process.env)["ANDROID_MANAGEMENT_KEY"]?.trim();
  if (!keyText) return { state: "not_connected" };
  const now = deps.now ?? Date.now;
  try {
    const { rows } = await getOrLoadShared<VisitorSteps>(
      "satoslim:visitor-steps",
      `${window.from}:${window.to}`,
      async () => [await askGoogle(window, keyText, deps.fetchImpl ?? fetch, now())],
      LIMITS,
      now,
    );
    if (!rows?.[0]) throw new Error("no answer was kept");
    return { state: "read", steps: rows[0] };
  } catch (error) {
    logWarning("satoslim_visitor_steps_unread", { error });
    return { state: "failed", reason: error instanceof AnalyticsRefusal ? error.message : "Google did not answer properly" };
  }
}
