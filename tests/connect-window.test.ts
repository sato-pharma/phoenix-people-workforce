/**
 * The per-address connect window: how long Node lets an IPv4 handshake run before it gives up on it
 * and tries the host's IPv6 address instead.
 *
 * On the night of 4–5 Dec 2026 three Telegram notices to the Super Admin used all five of their
 * attempts over six hours and were lost, the punch-feed alert among them. Railway's flow log for the
 * worker showed 27 of its 31 connections to api.telegram.org as one SYN and nothing after it. Node 24
 * gave each IPv4 attempt 250 ms (net.getDefaultAutoSelectFamilyAttemptTimeout()), far short of the
 * SYN retransmits at ~1 s and ~3 s, then tried IPv6, which Railway cannot route, and every attempt
 * ended as a bare `fetch failed` [ETIMEDOUT, ENETUNREACH] after about 0.3 s.
 *
 * This pins the decision (raise to 3.5 s, never lower a wider window), and that the boot hook makes it
 * first, before any socket can open. It never touches this test process's own net defaults: the
 * whole suite shares one process, and a fake net module answers instead.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import net from "node:net";

import { CONNECT_ATTEMPT_WINDOW_MS, widenConnectAttemptWindow } from "../src/lib/observability/connect-window.ts";

function fakeNet(startMs: number) {
  let current = startMs;
  const sets: number[] = [];
  return {
    module: {
      getDefaultAutoSelectFamilyAttemptTimeout: () => current,
      setDefaultAutoSelectFamilyAttemptTimeout: (value: number) => {
        sets.push(value);
        current = value;
      },
    },
    sets,
  };
}

export function runConnectWindowTests() {
  // ── The window itself: room for both retransmitted SYNs, inside every caller's own deadline ──
  assert.ok(
    CONNECT_ATTEMPT_WINDOW_MS > 3_000,
    "the window must outlast the second SYN retransmit at ~3 s, or a slow handshake is still dropped",
  );
  assert.ok(
    CONNECT_ATTEMPT_WINDOW_MS < 8_000,
    "the window must stay under the Telegram send's own 8 s deadline (TELEGRAM_SEND_TIMEOUT_MS), so the send still times out by its own rule",
  );

  // ── Node's default (250 ms) is raised ──
  const fromDefault = fakeNet(250);
  const raised = widenConnectAttemptWindow(fromDefault.module);
  assert.deepEqual(fromDefault.sets, [CONNECT_ATTEMPT_WINDOW_MS], "a 250 ms window is raised, once, to the full window");
  assert.deepEqual(
    raised,
    { afterMs: CONNECT_ATTEMPT_WINDOW_MS, beforeMs: 250, widened: true },
    "the boot line reports the real before and after",
  );

  // ── A wider window someone set on purpose is never lowered ──
  const alreadyWide = fakeNet(5_000);
  const kept = widenConnectAttemptWindow(alreadyWide.module);
  assert.deepEqual(alreadyWide.sets, [], "a window already wider than ours is never written over");
  assert.deepEqual(kept, { afterMs: 5_000, beforeMs: 5_000, widened: false });

  // ── Exactly our window: nothing to do ──
  const exact = fakeNet(CONNECT_ATTEMPT_WINDOW_MS);
  assert.equal(widenConnectAttemptWindow(exact.module).widened, false);
  assert.deepEqual(exact.sets, [], "an equal window is left alone");

  // ── The Node this runs on has the setting at all (read only, never written here) ──
  assert.equal(typeof net.getDefaultAutoSelectFamilyAttemptTimeout, "function", "Node exposes the per-address window");
  assert.equal(typeof net.setDefaultAutoSelectFamilyAttemptTimeout, "function", "and lets the process set it");

  // ── The boot hook makes the change FIRST, inside the Node-only branch, and imports it dynamically ──
  const instrumentation = readFileSync(new URL("../instrumentation.ts", import.meta.url), "utf8");
  const nodeBranchAt = instrumentation.indexOf('process.env.NEXT_RUNTIME === "nodejs"');
  const importAt = instrumentation.indexOf('await import("@/lib/observability/connect-window")');
  const callAt = instrumentation.indexOf("widenConnectAttemptWindow()");
  const fenceAt = instrumentation.indexOf("installTestDryRunFetchFence()");
  const keepAliveAt = instrumentation.indexOf("pinKeepAliveDispatcher()");
  assert.ok(nodeBranchAt >= 0, "instrumentation.ts still opens with the Node-only branch");
  assert.ok(importAt > nodeBranchAt, "the connect window is imported inside the Node-only branch (the hook is also bundled for the edge runtime)");
  assert.ok(callAt > importAt, "instrumentation.ts must call widenConnectAttemptWindow() at boot");
  assert.ok(callAt < fenceAt && callAt < keepAliveAt, "the window is widened before the dry-run fence and the keep-alive pin, before any call can leave");
  assert.doesNotMatch(
    instrumentation,
    /^import [^;]*connect-window/m,
    "a static import would pull node:net into the edge bundle; it must stay a dynamic import",
  );
}
