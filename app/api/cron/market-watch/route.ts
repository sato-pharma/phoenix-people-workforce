import { NextResponse } from "next/server";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { refreshMarketWatch, type MarketRefresh } from "@/lib/market-watch/more-sources";
import { tellMarketWatch } from "@/lib/market-watch/notify";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const JOB_SLUG = "phoenix-market-watch";

/**
 * Twice a day, 08:10 and 16:10 Cairo (owner, 2026-12-24): the Egyptian Drug Authority's notices and warning letters,
 * the medicine news since the last run with its articles, public prices, and once a day the regulators abroad (owner,
 * 2026-12-27), then the bell. The rules are in src/lib/market-watch/.
 *
 * The switch is pinged directly, never through withDeadMansSwitch, which would report success for a run that could
 * read no source. A source that could not be read is tried again at the next run and loses nothing.
 * `?dryRun=1` reads and reports, with no write, no bell and no ping.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/market-watch");
  if (denied) return denied;
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
  try {
    const result = await refreshMarketWatch({ dryRun });
    if (dryRun) return NextResponse.json({ dryRun: true, success: true, ...result });
    const { failed, notices } = await tellMarketWatch();
    await pingDeadMansSwitch(JOB_SLUG, result.problems.length === 0 && failed === 0 ? "success" : "fail", detail(result, notices.length - failed));
    return NextResponse.json({ success: true, told: notices.length - failed, ...result });
  } catch (error) {
    logError("Market Watch failed", { error, labels: { event: "cron_failed", job: "market-watch" } });
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ error: "market_watch_failed", success: false }, { status: 500 });
  }
}

function detail({ abroad, articles, news, notices, prices, problems }: MarketRefresh, told: number): string {
  return [
    notices ? `${notices.listed} notices listed, ${notices.added} new, ${notices.lettersRead} letters read, ${notices.lettersLeft} waiting.` : "",
    news ? `${news.kept} headlines kept from ${news.files} files, read to ${news.readUntil}.` : "",
    articles ? `${articles.read} articles opened, ${articles.failed} refused.` : "",
    prices ? `${prices.asked} names priced, ${prices.packs} packs, ${prices.changes} price changes.` : "",
    abroad ? `${abroad.reports} reports from abroad.` : "",
    `${told} told.`,
    problems.length > 0 ? `Not read: ${problems.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export async function POST(request: Request) {
  return GET(request);
}
