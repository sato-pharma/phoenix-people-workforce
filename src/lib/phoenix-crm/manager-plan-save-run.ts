/**
 * Phoenix CRM — how a manager's weekly plan saves its half-days: the decisions, apart from the screen that makes them.
 *
 * `manager-plan-board.tsx` owns the drafts, the addresses and the words; this owns the ORDER of things — one save at a
 * time, who waits for whom, which version each half-day carries, whose answer may take the screen, and what is left on
 * the page when a save fails. Pure: nothing here knows React, the browser or the server.
 */

/** What a run has to know between one call and the next. One per board, kept in a ref. */
export type PlanSaveTurn = {
  saving: boolean;
  /** Resolves when the save on its way has finished, whatever it answered. */
  done: Promise<void> | null;
  /** 🔴 A timer that fired during a save is owed another try. */
  missed: boolean;
  /** 🔴 A save whose answer never came back may still have landed: the week is read before the next one is sent. */
  versionUnknown: boolean;
};

export function newPlanSaveTurn(): PlanSaveTurn {
  return { done: null, missed: false, saving: false, versionUnknown: false };
}

export type PlanSaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "failed"; message: string };

export type PlanSaveIo<Board, Draft> = {
  /** The half-days on the page not saved yet, as they are NOW. */
  drafts: () => Record<string, Draft>;
  /** The board on screen. */
  shown: () => Board | null;
  readWeek: (shown: Board | null) => Promise<Board>;
  /** Against the board this run holds: send it, nothing to send (the week holds it already), or not finished yet. */
  judge: (key: string, draft: Draft, held: Board | null) => "send" | "nothing" | "not_ready";
  post: (key: string, draft: Draft, held: Board | null) => Promise<Board>;
  /** Every half-day in ONE request that outlives the page. */
  flush: (halves: ReadonlyArray<readonly [string, Draft]>, held: Board | null) => Promise<unknown>;
  /** An answer came: the screen takes it, or reads its own week again (`planAnswerFits`). */
  take: (answer: Board) => void;
  /** This half-day is saved, unless it was changed meanwhile. */
  settle: (key: string, draft: Draft) => void;
  onState: (state: PlanSaveState) => void;
  /** The sentence for a refused or lost half-day; `key` is null when the read before the save failed. */
  failure: (key: string | null, error: unknown, held: Board | null) => string;
  /** The save may have landed, its answer lost. */
  mayHaveLanded: (error: unknown) => boolean;
  /** Another screen moved the week first. */
  movedElsewhere: (error: unknown) => boolean;
  reload: () => void;
  /** Arms the autosave timer again. */
  again: () => void;
};

/**
 * Whose answer takes the screen. 🔴 AN ANSWER IS THE BOARD OF THE WEEK IT WAS ASKED FOR: once he has picked the other week
 * that week has the screen, and this one never takes it nor lends it its version. Nor does the answer of another scope,
 * nor any answer while a read is on its way, which would land over it.
 */
export function planAnswerFits(
  answer: { weekStart: string; scope: string | null },
  screen: { readOnItsWay: boolean; scope: string | null; week: string | null },
): { draw: boolean; isTheWeek: boolean } {
  const isTheWeek = screen.week === null || answer.weekStart === screen.week;
  return { draw: isTheWeek && (answer.scope ?? null) === screen.scope && !screen.readOnItsWay, isTheWeek };
}

/** Saves every half-day that can be saved, one at a time; the rest wait and say why. True when nothing is left unsaved. */
export async function runPlanSave<Board, Draft>(turn: PlanSaveTurn, options: { keepalive?: boolean; wait?: boolean }, io: PlanSaveIo<Board, Draft>): Promise<boolean> {
  // Send, or the other week, pressed while an autosave is on its way waits for it, then saves what is left: nothing
  // failed, so it never reads "could not be saved". The board's requests all have a time limit, so this ends.
  while (options.wait && turn.saving && turn.done) await turn.done;
  if (turn.saving) {
    turn.missed = true;
    return false;
  }
  turn.saving = true;
  let finished: () => void = () => undefined;
  turn.done = new Promise<void>((resolve) => {
    finished = resolve;
  });
  // 🔴 THE BOARD THIS RUN SAVES AGAINST: the one on screen as it began, then each answer of its own, so its next half-day
  // carries its own week's version whatever is on screen by then.
  let held = io.shown();
  try {
    if (options.keepalive) return await flushHalves(turn, io, held);
    if (turn.versionUnknown) {
      try {
        held = await io.readWeek(held);
      } catch (error) {
        io.onState({ kind: "failed", message: io.failure(null, error, held) });
        return false;
      }
      turn.versionUnknown = false;
      io.take(held);
    }
    let allSaved = true;
    for (const [key, draft] of Object.entries(io.drafts())) {
      const verdict = io.judge(key, draft, held);
      if (verdict === "nothing") {
        io.settle(key, draft);
        continue;
      }
      if (verdict === "not_ready") {
        allSaved = false;
        continue;
      }
      io.onState({ kind: "saving" });
      try {
        held = await io.post(key, draft, held);
      } catch (error) {
        io.onState({ kind: "failed", message: io.failure(key, error, held) });
        if (io.mayHaveLanded(error)) turn.versionUnknown = true;
        // His edit stays on the page.
        if (io.movedElsewhere(error)) io.reload();
        return false;
      }
      io.take(held);
      io.settle(key, draft);
    }
    io.onState({ kind: allSaved ? "saved" : "idle" });
    return allSaved;
  } finally {
    turn.saving = false;
    finished();
    if (turn.missed) {
      turn.missed = false;
      io.again();
    }
  }
}

/**
 * The page is being hidden or closed. 🔴 EVERY HALF-DAY GOES IN ONE REQUEST: nothing runs after the page has gone, so a
 * second request was never sent, and one sent beside the first carried the version the first had just moved. The answer
 * is not read back, so the week is read before the next save.
 */
async function flushHalves<Board, Draft>(turn: PlanSaveTurn, io: PlanSaveIo<Board, Draft>, held: Board | null): Promise<boolean> {
  const entries = Object.entries(io.drafts());
  const halves = entries.filter(([key, draft]) => io.judge(key, draft, held) === "send");
  if (halves.length === 0) return entries.length === 0;
  turn.versionUnknown = true;
  io.onState({ kind: "saving" });
  try {
    await io.flush(halves, held);
    io.onState({ kind: "saved" });
    return true;
  } catch {
    io.onState({ kind: "idle" });
    return false;
  }
}

/** At most a week's half-days travel in one request. */
export const PLAN_HALVES_IN_ONE_SAVE_MAX = 14;

/**
 * The server's side of that one request: the half-days saved in order, each with the version the one before it left. One
 * refused half-day never costs the others; the first refusal is the answer once all of them were tried.
 */
export async function savePlanHalvesInOrder<Half, Board>(
  halves: readonly Half[],
  firstVersion: unknown,
  save: (half: Half, expectedVersion: unknown) => Promise<Board>,
  versionOf: (board: Board) => number | null,
): Promise<Board> {
  let version = firstVersion;
  let board: Board | null = null;
  let refusal: { error: unknown } | null = null;
  for (const half of halves) {
    try {
      board = await save(half, version);
      version = versionOf(board);
    } catch (error) {
      refusal = refusal ?? { error };
    }
  }
  if (refusal) throw refusal.error;
  if (board === null) throw new Error("No half-day was sent.");
  return board;
}
