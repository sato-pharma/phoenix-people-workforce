// Run by tests/portal-home-card-reads.test.ts in a process of its own, with node's `react-server` condition:
// Next.js's own server renderer draws a layout and a page side by side, as a full load of the portal does, and
// prints what the page found. React's `cache` answers nothing outside such a render, so only this proves that
// the two really share one gate.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const React = require("react");
const { renderToReadableStream } = require("next/dist/compiled/react-server-dom-webpack/server.node");
const { portalFrameReady, portalFrameStarts, startAfter } = await import("../../src/lib/employee-portal/frame-first.ts");

const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function render(withFrame) {
  const seen = [];
  async function Layout() {
    const frameIsReady = portalFrameStarts();
    await after(5);
    seen.push("frame reads");
    await after(60);
    seen.push("frame ready");
    frameIsReady();
    return "frame";
  }
  async function Page() {
    await after(5);
    const cardsAfter = portalFrameReady();
    seen.push(cardsAfter ? "page waits" : "page does not wait");
    await startAfter(cardsAfter, async () => seen.push("cards start"));
    return "page";
  }
  const page = React.createElement(Page, { key: "page" });
  const tree = withFrame ? [React.createElement(Layout, { key: "layout" }), page] : [page];
  await new Response(renderToReadableStream(tree, {})).text();
  return seen;
}

// The page listed on its own is a tap from another portal page; two full loads together must not share a gate.
const [full, tap, other] = await Promise.all([render(true), render(false), render(true)]);
console.log(JSON.stringify({ full, other, tap }));
process.exit(0);
