import { getOrLoadShared } from "@/lib/cache/shared-read";
import { mintServiceAccountToken, parseServiceAccountKey } from "@/lib/google/service-account-token";
import { logWarning } from "@/lib/observability/log";

import { parseShopNow, shopNowRequests, type ShopNow, type ShopNowRead } from "./shop-now-shape";
import { cairoToday } from "./summary-shape";
import { finishedWindow, parseVisitorSteps, SATOSLIM_GA_PROPERTY, visitorStepsRequest, visitorWindow, type VisitorSteps, type VisitorStepsRead } from "./visitor-steps-shape";

/**
 * The shop's visitor steps, asked of Google Analytics when the dashboard opens (owner, 23 Dec 2026). Read only: the
 * scope is analytics.readonly and the service account is a Viewer of this one property. Nothing is stored in Phoenix;
 * Google keeps the counts. It never throws: a read that fails says so on the page.
 *
 * It signs with ANDROID_MANAGEMENT_KEY, the key the tablet and Search Console readers use, because the company's Google
 * Cloud refuses new keys. Access is granted INSIDE Google Analytics (Property access management, Viewer).
 */

export const ANALYTICS_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const PROPERTY_URL = `https://analyticsdata.googleapis.com/v1beta/properties/${SATOSLIM_GA_PROPERTY}`;
export const ANALYTICS_ENDPOINT = `${PROPERTY_URL}:batchRunReports`;
export const ANALYTICS_NOW_ENDPOINT = `${PROPERTY_URL}:runRealtimeReport`;
const TIMEOUT_MS = 12_000;
/** The same period asked again within a minute is answered from memory. */
const LIMITS = { maxEntries: 50, maxRowsTotal: 50 };

class AnalyticsRefusal extends Error {}

export type VisitorStepsDeps = { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; now?: () => number };

/** One sign-in, then each request's answer in order. */
async function askGoogle(url: string, requests: readonly object[], keyText: string, fetchImpl: typeof fetch, nowMs: number): Promise<unknown[]> {
  const key = parseServiceAccountKey(keyText);
  if (!key) throw new AnalyticsRefusal("the Google key on this server cannot be read");
  const token = await mintServiceAccountToken({ key, scope: ANALYTICS_SCOPE, fetchImpl, nowMs, timeoutMs: TIMEOUT_MS });
  return Promise.all(
    requests.map(async (request) => {
      const response = await fetchImpl(url, {
        body: JSON.stringify(request),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) throw new AnalyticsRefusal("Google Analytics no longer lets Phoenix in");
      if (response.status === 429) throw new AnalyticsRefusal("Google's free limit for the hour or day is used up");
      if (!response.ok) throw new AnalyticsRefusal(`Google answered ${response.status}`);
      return (await response.json()) as unknown;
    }),
  );
}

const keyOf = (deps: VisitorStepsDeps) => (deps.env ?? process.env)["ANDROID_MANAGEMENT_KEY"]?.trim();
const failure = (error: unknown): { state: "failed"; reason: string } => {
  logWarning("satoslim_visitor_steps_unread", { error });
  return { state: "failed", reason: error instanceof AnalyticsRefusal ? error.message : "Google did not answer properly" };
};

/** Null when the whole period is before the counting began: Google is not asked. */
export async function readSatoslimVisitorSteps(from: string, to: string, deps: VisitorStepsDeps = {}): Promise<VisitorStepsRead | null> {
  const window = visitorWindow(from, to);
  if (!window) return null;
  const keyText = keyOf(deps);
  if (!keyText) return { state: "not_connected" };
  const now = deps.now ?? Date.now;
  const finished = finishedWindow(window, cairoToday(new Date(now())));
  try {
    const { rows } = await getOrLoadShared<VisitorSteps>(
      "satoslim:visitor-steps",
      `${window.from}:${window.to}:${finished?.to ?? ""}`,
      async () => {
        const [body] = await askGoogle(ANALYTICS_ENDPOINT, [visitorStepsRequest(window, finished)], keyText, deps.fetchImpl ?? fetch, now());
        return [parseVisitorSteps(body, finished !== null)];
      },
      LIMITS,
      now,
    );
    if (!rows?.[0]) throw new Error("no answer was kept");
    return { state: "read", steps: rows[0] };
  } catch (error) {
    return failure(error);
  }
}

/** Who is in the shop right now (the last 30 minutes): Google has this at once, while a day takes it up to two. */
export async function readSatoslimShopNow(deps: VisitorStepsDeps = {}): Promise<ShopNowRead> {
  const keyText = keyOf(deps);
  if (!keyText) return { state: "not_connected" };
  const now = deps.now ?? Date.now;
  try {
    const { rows } = await getOrLoadShared<ShopNow>(
      "satoslim:shop-now",
      "now",
      async () => {
        const at = now();
        return [{ ...parseShopNow(await askGoogle(ANALYTICS_NOW_ENDPOINT, shopNowRequests(), keyText, deps.fetchImpl ?? fetch, at)), at }];
      },
      LIMITS,
      now,
    );
    if (!rows?.[0]) throw new Error("no answer was kept");
    return { state: "read", now: rows[0] };
  } catch (error) {
    return failure(error);
  }
}
