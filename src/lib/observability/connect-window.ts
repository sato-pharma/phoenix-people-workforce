// Gives every outbound connection a real chance to open over IPv4 before Node gives up on it.
//
// WHY. Node 24 opens a connection to a host that has BOTH an IPv4 and an IPv6 address by trying them in
// turn ("happy eyeballs", net.getDefaultAutoSelectFamily() is true), and gives every address but the last
// only `autoSelectFamilyAttemptTimeout`: 250 ms by default. On Railway the IPv4 address is tried first and
// the IPv6 one cannot work at all. Railway's DNS log answers AAAA for Telegram's API host, its network flow
// log has never shown one IPv6 connection from either service, and the attempt fails on the spot with
// ENETUNREACH. So an IPv4 handshake that takes longer than a quarter of a second does not wait for its
// retransmitted SYN, which Linux sends at about 1 s and again at 3 s. It is dropped, IPv6 fails
// instantly, and the request ends as a bare `TypeError: fetch failed` whose cause is
// [ETIMEDOUT, ENETUNREACH].
//
// MEASURED, night of 4–5 Dec 2026. Railway's flow log for the worker shows 27 of its 31 connections to
// Telegram's API as ONE 74-byte packet (a SYN) and nothing after it. That evening 18 of 20 had carried a
// message. Three Telegram notices to the Super Admin used all five of their attempts over six hours and
// were lost; one was the punch-feed alert. Web's 28 Telegram connections the next morning all opened. A
// probe on node v24.15.0 against a SYN-swallowing IPv4 address and an unroutable IPv6 one gives the same
// error after 297 ms with the default window, and waits the full window once it is raised. Node's
// built-in fetch follows the process default, since neither its own dispatcher nor the keep-alive one
// (keep-alive.ts) sets a window of its own.
//
// 3.5 s lets both retransmitted SYNs land. A healthy handshake takes milliseconds and never waits for
// it. A host with only one address family is not affected, because the window only applies between
// addresses. The worst case is a dead IPv4 route failing at about 3.5 s, not 0.3 s, still inside every
// caller's own deadline (Telegram 8 s, undici's connect 10 s).

import net from "node:net";

/** The per-address window: room for the SYN retransmits at ~1 s and ~3 s. Node's default is 250 ms. */
export const CONNECT_ATTEMPT_WINDOW_MS = 3_500;

type NetDefaults = Pick<typeof net, "getDefaultAutoSelectFamilyAttemptTimeout" | "setDefaultAutoSelectFamilyAttemptTimeout">;

export type ConnectWindowResult = { beforeMs: number; afterMs: number; widened: boolean };

/**
 * Raises the process-wide window to CONNECT_ATTEMPT_WINDOW_MS, never lowers one already wider. Called
 * once at boot from instrumentation.ts, which runs in the web process and the worker alike. `netModule`
 * is injectable so a test can read the decision without touching this process's own sockets.
 */
export function widenConnectAttemptWindow(netModule: NetDefaults = net): ConnectWindowResult {
  const beforeMs = netModule.getDefaultAutoSelectFamilyAttemptTimeout();
  if (beforeMs < CONNECT_ATTEMPT_WINDOW_MS) netModule.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_ATTEMPT_WINDOW_MS);
  const afterMs = netModule.getDefaultAutoSelectFamilyAttemptTimeout();
  return { afterMs, beforeMs, widened: afterMs > beforeMs };
}
