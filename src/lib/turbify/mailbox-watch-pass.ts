/**
 * The robot service's half of the mailbox watch: read the whole list, post it to the website.
 *
 * It compares nothing and tells nobody itself; missing-mailboxes.ts and mailboxes-due-for-deletion.ts do
 * both, on the website, and the first says why.
 */

import type { TurbifyListingDriver } from "@/lib/mailbox-offboarding/robot/driver";
import { logError, logInfo } from "@/lib/observability/log";

import type { MailboxList } from "./mailbox-list";

export const MAILBOX_WATCH_PATH = "/api/internal/mailbox-watch";

/**
 * One signed-in console for the leavers' robot and the watch that follows it.
 *
 * Turbify has refused and stalled this administrator's sign-in before, so the two never sign in twice.
 * The leavers' robot signs in only when somebody is due; on the other mornings the watch does. A borrower's `close` does nothing; whoever opened the session ends it. A sign-in that failed is not
 * tried again: the next borrower gets the same refusal.
 */
export function shareConsoleSession(create: () => Promise<TurbifyListingDriver>) {
  let built: Promise<TurbifyListingDriver> | null = null;
  let signedIn: Promise<void> | null = null;
  return {
    async borrow(): Promise<TurbifyListingDriver> {
      const driver = await (built ??= create());
      return { ...driver, close: async () => {}, signIn: () => (signedIn ??= driver.signIn()) };
    },
    /** Never throws: `close` does not, and a console that was never built has nothing to close. */
    async end(): Promise<void> {
      await (await built?.catch(() => null))?.close();
    },
  };
}

export type MailboxWatchReport = {
  enabled: boolean;
  /** Set when the list could not be read, or the website could not be told. The heartbeat turns red on it. */
  error: string | null;
  missing: number;
  neverOpened: number;
  seen: number;
};

type WebsiteAnswer = Pick<MailboxWatchReport, "missing" | "neverOpened">;

export async function sendMailboxListToWebsite(
  list: MailboxList,
  fetchImpl: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<WebsiteAnswer> {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (!base || !secret) throw new Error("NEXT_PUBLIC_APP_URL or CRON_SECRET is not set, so the mailbox list could not be sent to the website.");
  const response = await fetchImpl(`${base}${MAILBOX_WATCH_PATH}`, {
    body: JSON.stringify(list),
    cache: "no-store",
    headers: { Authorization: `Bearer ${secret}`, "content-type": "application/json" },
    method: "POST",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`The website answered ${response.status} to the mailbox list, so its check did not finish.`);
  const { missing, neverOpened } = (await response.json()) as WebsiteAnswer;
  return { missing, neverOpened };
}

/** One watch. Never throws: it runs between the two robots, and neither may be lost to it. */
export async function runMailboxWatchPass(input: {
  enabled: boolean;
  openConsole: () => Promise<TurbifyListingDriver>;
  send?: (list: MailboxList) => Promise<WebsiteAnswer>;
}): Promise<MailboxWatchReport> {
  if (!input.enabled) return { enabled: false, error: null, missing: 0, neverOpened: 0, seen: 0 };
  try {
    const driver = await input.openConsole();
    await driver.signIn();
    const list = await driver.listMailboxes();
    const seen = list.addresses.length;
    const { missing, neverOpened } = await (input.send ?? sendMailboxListToWebsite)(list);
    logInfo("Mailbox watch compared Turbify's list with the current employees", {
      labels: { event: "mailbox_watch_run", missing, neverOpened, seen },
    });
    return { enabled: true, error: null, missing, neverOpened, seen };
  } catch (error) {
    logError("The mailbox watch could not run", { error, labels: { event: "mailbox_watch_failed" } });
    return { enabled: true, error: error instanceof Error ? error.message : String(error), missing: 0, neverOpened: 0, seen: 0 };
  }
}
