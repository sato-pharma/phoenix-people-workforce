/**
 * One build for the same question asked many times at the same moment.
 *
 * 🔴 16 DEC 2026, 16:30:37 CAIRO. A rep's phone had held her taps while its connection was dead, then sent
 * them all inside 0.4 s: 55 requests for Phoenix CRM and 11 for the portal home. Each was built on its own,
 * so about 270 reads, a dozen copies of each, reached the database in one second. Everyone else's requests
 * waited behind them, hit the 15 second limit, and a plan and two customer potentials failed to save
 * (docs/observability.md, "A burst of identical requests").
 *
 * A caller joins a build of the same key that is still running and started less than `joinForMs` ago, and may
 * take one that finished less than `keepMs` ago. A build that fails is never kept: everyone already waiting on
 * it hears the failure, and the next caller builds afresh.
 *
 * 🔴 THE KEY IS THE ACCESS BOUNDARY. It must hold everything the answer depends on, the whole access context
 * included (`accessKey`), or one person is handed another's page. Everyone gets the SAME object, so a build's
 * answer is read and never changed.
 */
type Entry<T> = { finishedAt: number | null; promise: Promise<T>; startedAt: number };

export type SharedBuild<T> = {
  get: (key: string, build: () => Promise<T>) => Promise<T>;
  /** Builds running or kept right now, for tests. */
  size: () => number;
};

export function createSharedBuild<T>(config: {
  joinForMs: number;
  keepMs: number;
  now?: () => number;
  /** Runs `drop` once `ms` has passed. The default never keeps the process alive. */
  later?: (drop: () => void, ms: number) => void;
}): SharedBuild<T> {
  const now = config.now ?? Date.now;
  const later =
    config.later ??
    ((drop: () => void, ms: number) => {
      const timer = setTimeout(drop, ms);
      if (typeof timer === "object") timer.unref();
    });
  const entries = new Map<string, Entry<T>>();

  function usable(entry: Entry<T>): boolean {
    if (entry.finishedAt === null) return now() - entry.startedAt < config.joinForMs;
    return now() - entry.finishedAt < config.keepMs;
  }

  return {
    size: () => entries.size,
    get(key, build) {
      const existing = entries.get(key);
      if (existing && usable(existing)) return existing.promise;

      const entry: Entry<T> = { finishedAt: null, promise: undefined as unknown as Promise<T>, startedAt: now() };
      const drop = () => {
        if (entries.get(key) === entry) entries.delete(key);
      };
      // The async wrapper turns a build that throws at once into a rejection, so it is not kept either.
      entry.promise = (async () => build())().then(
        (value) => {
          entry.finishedAt = now();
          if (config.keepMs > 0) later(drop, config.keepMs);
          else drop();
          return value;
        },
        (error: unknown) => {
          drop();
          throw error;
        },
      );
      entries.set(key, entry);
      return entry.promise;
    },
  };
}

/** Everything about who is asking, as one string: role, person, scope, test account and seat view alike. */
export function accessKey(access: object): string {
  return JSON.stringify(access);
}

/**
 * How long one person's landing page build is shared: a second, far longer than a held burst takes to land
 * and far shorter than anyone needs to save something and come back.
 */
export const PAGE_BUILD_SHARE_MS = 1_000;
