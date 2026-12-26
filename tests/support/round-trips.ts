/** One read, numbered as it left and as it came back. `asked` is what its address carried. */
export type Trip = { asked: URLSearchParams; ended: number; started: number; table: string };

/** Every answer takes a moment, and each read is noted as it leaves and as it returns. Run inside withPostgrestStandIn. */
export async function tripsOf(run: () => Promise<void>): Promise<Trip[]> {
  const trips: Trip[] = [];
  let step = 0;
  const answer = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const trip: Trip = { asked: url.searchParams, ended: Infinity, started: (step += 1), table: url.pathname.replace("/rest/v1/", "") };
    trips.push(trip);
    await new Promise((resolve) => setTimeout(resolve, 15));
    const response = await answer(input, init);
    trip.ended = step += 1;
    return response;
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = answer;
  }
  return trips;
}

/** How many reads stand one behind another: a read that left after another had already answered waited for it. */
export function waitsInARow(trips: readonly Trip[]): number {
  const depth = new Map<Trip, number>();
  for (const trip of trips) {
    const before = trips.filter((other) => other.ended < trip.started).map((other) => depth.get(other) ?? 0);
    depth.set(trip, 1 + Math.max(0, ...before));
  }
  return Math.max(0, ...depth.values());
}
