import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  MARKETING_PANEL_MAX_IN_FLIGHT,
  MARKETING_PANEL_REUSE_MS,
  marketingPanelQueueState,
  readMarketingPanel,
  resetMarketingPanelReadsForTests,
} from "../src/components/marketing-requests/marketing-panel-reads.ts";

/**
 * The marketing approver inbox flooded the database on 30 Nov 2026 (10:36–10:38 Cairo): one
 * approver's 20-request queue fired 40 heavy panel reads at once on every inbox open, the app's
 * database traffic went from ~90 to ~2,100 calls a minute and every user's database calls slowed.
 *
 * These call the real queue with a stand-in fetch and pin the three limits that stop it:
 *   1. never more than MARKETING_PANEL_MAX_IN_FLIGHT reads at once, however many panels ask;
 *   2. two panels asking for the same answer share ONE read, and the answer is reused inside
 *      MARKETING_PANEL_REUSE_MS, then read again after it;
 *   3. a failed or refused read is never reused.
 * Plus the wiring: each of the three panels reads through the queue and only once near the screen.
 */

type PendingFetch = { resolve: (response: Response) => void; url: string };

function installFetchStandIn() {
  const pending: PendingFetch[] = [];
  const calls: string[] = [];
  let maxInFlight = 0;
  let inFlight = 0;
  const original = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    return new Promise<Response>((resolve) => {
      pending.push({
        resolve: (response) => {
          inFlight -= 1;
          resolve(response);
        },
        url,
      });
    });
  }) as typeof fetch;
  return {
    calls,
    maxInFlight: () => maxInFlight,
    pending,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" }, status });
}

async function settle() {
  for (let index = 0; index < 5; index += 1) await new Promise((resolve) => setImmediate(resolve));
}

async function drainAll(standIn: ReturnType<typeof installFetchStandIn>) {
  // Answer whatever is in flight until nothing is left waiting.
  for (let guard = 0; guard < 200; guard += 1) {
    await settle();
    const next = standIn.pending.shift();
    if (!next) {
      if (marketingPanelQueueState().waiting === 0 && marketingPanelQueueState().inFlight === 0) return;
      continue;
    }
    next.resolve(jsonResponse({ url: next.url }));
  }
  throw new Error("the panel queue never drained");
}

export async function runMarketingPanelReadsTests() {
  assert.equal(MARKETING_PANEL_MAX_IN_FLIGHT, 3, "three reads at once, page-wide");
  assert.equal(MARKETING_PANEL_REUSE_MS, 180_000, "an answer is reused for three minutes");

  // ── 1. A 20-card inbox: 40 reads asked at once, never more than three running ───────────────────
  {
    resetMarketingPanelReadsForTests();
    const standIn = installFetchStandIn();
    try {
      const now = 1_000_000;
      const asked: Array<Promise<{ ok: boolean; payload: unknown }>> = [];
      for (let card = 0; card < 20; card += 1) {
        asked.push(readMarketingPanel(`/api/marketing-requests/req-${card}/sales-evidence`, now));
        asked.push(readMarketingPanel(`/api/marketing-requests/req-${card}/approver-detail`, now));
      }
      await settle();
      assert.equal(standIn.calls.length, MARKETING_PANEL_MAX_IN_FLIGHT, "only three reads may start at once");
      assert.equal(marketingPanelQueueState().waiting, 40 - MARKETING_PANEL_MAX_IN_FLIGHT);

      await drainAll(standIn);
      const results = await Promise.all(asked);
      assert.equal(standIn.calls.length, 40, "every panel is still answered");
      assert.ok(results.every((result) => result.ok), "every panel gets its own answer");
      assert.ok(
        standIn.maxInFlight() <= MARKETING_PANEL_MAX_IN_FLIGHT,
        `at most ${MARKETING_PANEL_MAX_IN_FLIGHT} reads ran at once, saw ${standIn.maxInFlight()}`,
      );
      // Order is kept: the cards at the top of the inbox are read first.
      assert.equal(standIn.calls[0], "/api/marketing-requests/req-0/sales-evidence");
      assert.equal(standIn.calls[1], "/api/marketing-requests/req-0/approver-detail");
    } finally {
      standIn.restore();
    }
  }

  // ── 2. Shared and reused answers; read again once the window has passed ─────────────────────────
  {
    resetMarketingPanelReadsForTests();
    const standIn = installFetchStandIn();
    try {
      const url = "/api/marketing-requests/req-shared/sales-evidence";
      const now = 5_000_000;
      const strip = readMarketingPanel(url, now);
      const decisionPage = readMarketingPanel(url, now);
      await drainAll(standIn);
      assert.deepEqual(await strip, await decisionPage);
      assert.equal(standIn.calls.length, 1, "two panels asking at once share ONE read");

      await readMarketingPanel(url, now + MARKETING_PANEL_REUSE_MS - 1);
      assert.equal(standIn.calls.length, 1, "inside three minutes the answer is reused — coming back costs nothing");

      const again = readMarketingPanel(url, now + MARKETING_PANEL_REUSE_MS);
      await drainAll(standIn);
      await again;
      assert.equal(standIn.calls.length, 2, "after three minutes the panel reads again");
    } finally {
      standIn.restore();
    }
  }

  // ── 3. A failed or refused read is never reused ──────────────────────────────────────────────────
  {
    resetMarketingPanelReadsForTests();
    const standIn = installFetchStandIn();
    try {
      const url = "/api/marketing-requests/req-refused/approver-detail";
      const now = 9_000_000;
      const first = readMarketingPanel(url, now);
      await settle();
      standIn.pending.shift()?.resolve(jsonResponse({ message: "Not your step." }, 403));
      const refused = await first;
      assert.equal(refused.ok, false);
      assert.deepEqual(refused.payload, { message: "Not your step." }, "the refusal's own message reaches the panel");
      await settle();

      const second = readMarketingPanel(url, now + 1);
      await settle();
      assert.equal(standIn.calls.length, 2, "a refused read is asked again, never served from memory");
      standIn.pending.shift()?.resolve(jsonResponse({ ok: true }));
      assert.equal((await second).ok, true);
      assert.equal(marketingPanelQueueState().inFlight, 0, "the slot is handed back after a refusal");
    } finally {
      standIn.restore();
    }
  }

  // ── 4. Wiring: the three panels read through the queue, and only once near the screen ───────────
  for (const path of [
    "src/components/marketing-requests/marketing-requested-product-history.tsx",
    "src/components/marketing-requests/marketing-request-approver-detail.tsx",
    "src/components/marketing-requests/marketing-sales-evidence-panel.tsx",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /await readMarketingPanel\(/, `${path} must read through the shared panel queue`);
    assert.doesNotMatch(
      source,
      /fetch\(\s*`\/api\/marketing-requests\/[^`]*\/(approver-detail|sales-evidence)`/,
      `${path} must not fetch its panel around the shared queue`,
    );
    assert.match(source, /if \(!isNear\) return;/, `${path} must wait until its card is near the screen`);
    assert.match(source, /ref=\{nearRef\}/, `${path} must mark its loading state for the near-screen check`);
  }
}
