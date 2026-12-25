// Run by tests/closing-performance-review-lists-once.test.ts in a process of its own, with node's `react-server`
// condition: Next.js's own server renderer opens the Performance Review twice, and this prints how often each shared
// list was asked in each. React's `cache` remembers nothing outside such a render, so only this proves the sharing.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToReadableStream } = require("next/dist/compiled/react-server-dom-webpack/server.node");
const { loadClosingPerformanceReview } = await import("../../src/lib/sales/closing-performance-review.ts");
const { withPostgrestStandIn } = await import("./postgrest-stand-in.ts");
const { REVIEW_LINE, REVIEW_MONTHS, reviewDatabase } = await import("./performance-review-database.ts");

const open = () => loadClosingPerformanceReview({ availablePeriods: [...REVIEW_MONTHS], line: REVIEW_LINE, periods: [REVIEW_MONTHS.at(-1)] });

const tally = (seen) => {
  const counts = {};
  for (const entry of seen) {
    if (entry.kind !== "read") continue;
    const what = `${entry.table}?${entry.params.get("select")}`;
    counts[what] = (counts[what] ?? 0) + 1;
  }
  return counts;
};

async function rendered() {
  let review = null;
  async function Page() {
    review = await open();
    return "done";
  }
  const stream = renderToReadableStream(React.createElement(Page), {});
  for await (const chunk of stream) void chunk;
  return review;
}

const figures = (review) => JSON.stringify({ ...review, generatedAt: "" });
const out = {};
let page;
out.first = tally(await withPostgrestStandIn(reviewDatabase(), async () => { page = await rendered(); }));
out.second = tally(await withPostgrestStandIn(reviewDatabase(), async () => { await rendered(); }));
let alone;
out.outside = tally(await withPostgrestStandIn(reviewDatabase(), async () => { alone = await open(); }));
out.same = figures(page) === figures(alone);
console.log(JSON.stringify(out));
