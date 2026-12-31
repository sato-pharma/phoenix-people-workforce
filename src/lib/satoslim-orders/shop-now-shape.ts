import { formatCount } from "./summary-shape";
import { countCell, VISITOR_STEPS } from "./visitor-steps-shape";

/**
 * WHO IS IN THE SHOP RIGHT NOW (owner, 23 Dec 2026: "is this the best you can do?") — the last 30 minutes, which Google
 * has at once. Pure: no key, no network.
 *
 * Google gives PEOPLE only for the shop as a whole here; for each step it gives how many TIMES it happened. The words
 * say which is which, and the two are never divided by each other.
 */

const STEPS_NOW = VISITOR_STEPS.slice(1);

/** `times`: product opened, order form started, order placed. `at`: when Google was asked, in milliseconds. */
export type ShopNow = { people: number; times: number[]; at: number };
export type ShopNowRead = { state: "read"; now: ShopNow } | { state: "not_connected" } | { state: "failed"; reason: string };

export function shopNowRequests(): object[] {
  return [
    { metrics: [{ name: "activeUsers" }] },
    {
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "eventCount" }],
      dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: STEPS_NOW.map((step) => step.event) } } },
    },
  ];
}

type NowRow = { dimensionValues?: Array<{ value?: string }>; metricValues?: Array<{ value?: string }> };

/** Read strictly: an answer Phoenix does not fully know throws, so it is never taken for an empty shop. */
export function parseShopNow(bodies: readonly unknown[]): Omit<ShopNow, "at"> {
  const [people, steps] = bodies.map((body) => {
    const report = body as { rows?: NowRow[]; metricHeaders?: unknown[] } | null;
    if (!Array.isArray(report?.metricHeaders)) throw new Error("Google's live answer had no headings");
    return report.rows ?? [];
  });
  if (!people || !steps || people.length > 1) throw new Error("Google's live answer did not hold both reports");
  const countOf = (row: NowRow) => {
    const text = row.metricValues?.[0]?.value ?? "";
    if (!/^\d+$/.test(text)) throw new Error("Google's live answer held a figure Phoenix cannot read");
    return Number(text);
  };
  const times = STEPS_NOW.map(() => 0);
  for (const row of steps) {
    const step = STEPS_NOW.findIndex((candidate) => candidate.event === row.dimensionValues?.[0]?.value);
    if (step < 0) throw new Error("Google's live answer held a step Phoenix does not know");
    times[step] += countOf(row);
  }
  return { people: people[0] ? countOf(people[0]) : 0, times };
}

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const timesCell = (count: number) => (count === 0 ? "None" : count === 1 ? "Once" : `${formatCount(count)} times`);

export function shopNowView(read: ShopNowRead): { cards: Array<{ label: string; value: string; description: string }>; notice: string | null } {
  if (read.state === "not_connected") return { cards: [], notice: "Not connected: this server has no key for Google Analytics, so the live count is unread, not zero." };
  if (read.state === "failed") return { cards: [], notice: `The live count could not be read just now: ${read.reason}. It is unread, not zero.` };
  const { people, times, at } = read.now;
  return {
    notice: null,
    cards: [
      { label: "People in the shop", value: countCell(people), description: `In the 30 minutes to ${CLOCK.format(new Date(at))}` },
      { label: "Product opened", value: timesCell(times[0]), description: "One person can open it more than once" },
      { label: "Order form started", value: timesCell(times[1]), description: "In the same 30 minutes" },
      { label: "Orders placed", value: countCell(times[2]), description: "As Google was told by the shop" },
    ],
  };
}
