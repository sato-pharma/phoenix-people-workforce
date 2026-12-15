import type { Server } from "node:net";

/**
 * The unprivileged ports `fetch` refuses before it opens a socket ("fetch failed", cause "bad port"), from the
 * Fetch standard's list. `trusted-timestamp.test.ts` checks every one against the running Node.
 */
export const FETCH_BLOCKED_PORTS: readonly number[] = [
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
];

type Listener = Pick<Server, "address" | "close" | "listen">;

/**
 * Starts a loopback server on a free port that `fetch` will call, and returns the port.
 *
 * WHY. `listen(0)` takes whatever the system hands out, and where that range starts at 1024 (the owner's laptop)
 * it can be a blocked one. The request then fails as if the server were down: the trusted-timestamp test did so
 * once in 2,233 runs (15 Dec 2026). Use this in any test whose own server is called through `fetch`.
 */
export async function listenForFetch(server: Listener): Promise<number> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("expected a TCP address");
    if (!FETCH_BLOCKED_PORTS.includes(address.port)) return address.port;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  throw new Error("no port that fetch will call was handed out in 20 tries");
}
