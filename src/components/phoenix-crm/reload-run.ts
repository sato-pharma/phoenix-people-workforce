/**
 * Phoenix CRM: one re-read for a run of decisions on the Team tab, never one each.
 *
 * 🔴 16 DEC 2026, 10:57 CAIRO. Seventeen off-plan visits were decided in 24 seconds, and each decision read
 * the team, the week's plans, the month's plans and the overview again: about 40 heavy reads on top of one
 * another. The browser drops an answer it no longer wants, but the server finishes the work all the same, and
 * every request in the company waited up to 14 seconds behind it.
 *
 * The first decision reads at once, as before. While that read runs, and for `gapMs` after it started, later
 * decisions only leave word that one more read is owed. Nothing on screen waits for it: each card says what
 * was saved the moment the server said yes. The clock is passed in so a test can run that morning's presses.
 */
export const TEAM_RELOAD_GAP_MS = 4_000;
/** A read still running after this is taken as lost, so a decision is never left waiting behind it. */
export const TEAM_RELOAD_LOST_MS = 30_000;

type Clock<Handle> = { clear: (handle: Handle) => void; now: () => number; set: (run: () => void, ms: number) => Handle };

export type ReloadRun = {
  /** A decision was saved: read now, or once when the read running now is done. */
  ask: () => void;
  /** Whether the tab's reads are running, told on every change. */
  busy: (running: boolean) => void;
  /** The screen is closing. A read still owed is done now, so the page's own counts are right. */
  close: () => void;
  /** What a read is, kept current with what is on screen. */
  use: (read: () => void) => void;
};

export function createReloadRun<Handle>(clock: Clock<Handle>, gapMs = TEAM_RELOAD_GAP_MS, lostMs = TEAM_RELOAD_LOST_MS): ReloadRun {
  let read: () => void = () => {};
  let startedAt: number | null = null;
  let running = false;
  let owed = false;
  let waiting: Handle | null = null;

  const dropTimer = () => {
    if (waiting === null) return;
    clock.clear(waiting);
    waiting = null;
  };

  const start = () => {
    dropTimer();
    owed = false;
    running = true;
    startedAt = clock.now();
    read();
  };

  /** Starts the read that is owed, or sets the one timer that will. */
  const settle = () => {
    if (!owed) return;
    const since = startedAt === null ? Number.POSITIVE_INFINITY : clock.now() - startedAt;
    const due = running ? lostMs : gapMs;
    if (since >= due) {
      start();
      return;
    }
    dropTimer();
    waiting = clock.set(() => {
      waiting = null;
      settle();
    }, due - since);
  };

  return {
    ask: () => {
      owed = true;
      settle();
    },
    busy: (next) => {
      // Only the END of a read is news: `start` already marked the beginning.
      if (next || !running) return;
      running = false;
      settle();
    },
    close: () => {
      dropTimer();
      if (owed) start();
    },
    use: (next) => {
      read = next;
    },
  };
}
