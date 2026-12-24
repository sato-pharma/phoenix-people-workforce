/**
 * The Turbify console driver — the contract between the runner and a real browser.
 *
 * WHY AN INTERFACE AND NOT JUST THE PUPPETEER CODE. Two reasons, and the second is the important
 * one. First, the runner's logic is then testable without a browser. Second, and this is what the
 * interface is really for: the real driver depends on the DOM of a third party's admin console,
 * which can change without notice and which no test in this repository can pin. Keeping that
 * dependency behind one small surface means a Turbify redesign breaks ONE file with three methods,
 * not the revocation pipeline.
 *
 * 🔴 THE RULE EVERY IMPLEMENTATION MUST OBEY: never resolve as success without having positively
 * observed the console confirm it. A browser automation that assumes success because it clicked
 * something is worse than no automation, because it writes a `revoked` row for a mailbox that is
 * still live — and a false `revoked` is precisely the state this whole register exists to prevent.
 * When in doubt, THROW. A thrown step leaves the task pending, the daily sweep keeps alerting, and
 * a person looks at it. That is the safe failure.
 */

import type { MailboxList } from "@/lib/turbify/mailbox-list";

/** What one console action did. `already` means the console reported nothing left to do. */
export type RobotStepResult = "done" | "already";

/**
 * The console was read, and there is no password on this mailbox to reset. Not a failure of the robot.
 *
 * `never_activated`: Turbify shows the mailbox as Pending, so nobody ever set a password on it.
 * `not_in_turbify`: the list was drawn, and the search for this address found no mailbox that carries it.
 * It was deleted by hand, or the address on the employee record is not the real one, so a person looks.
 *
 * The first live run (24 Dec 2026) met three of the first and one of the second in its first five.
 */
export class NothingToResetError extends Error {
  readonly why: "never_activated" | "not_in_turbify";
  constructor(why: "never_activated" | "not_in_turbify", message: string) {
    super(message);
    this.name = "NothingToResetError";
    this.why = why;
  }
}

/**
 * What the leavers' robot can do in the Turbify console: sign in, reset one password, close.
 *
 * 🔴 THERE IS NO DELETE HERE, AND NONE IS TO BE ADDED (owner, 23 Dec 2026: no automated deletion). A mailbox
 * due for deletion is named to him and he deletes it himself
 * (src/lib/turbify/mailboxes-due-for-deletion.ts). Until 24 Dec 2026 this type carried a `deleteMailbox`
 * that only ever threw, which would have turned the robots' heartbeat red every morning from 23 Jan 2027.
 *
 * 🔴 AND NOTHING HERE DISCONNECTS A PHONE, BECAUSE NO ROBOT CAN. Yahoo app passwords survive a password
 * change, so a reset alone leaves the phone and the Outlook already configured syncing mail. The admin
 * console has NO control that clears them: its only per-mailbox actions are Reset password, Edit,
 * Transfer account and Delete user (confirmed against the live console, 2026-09-24). They live in the
 * mailbox owner's own pages, and signing in as the leaver after a reset stops on Yahoo's terms, which
 * only a person may accept: `robot/clear-app-passwords.ts` says it in full.
 *
 * `resetPassword` blocks web login and any NEW device immediately, and it is reversible.
 */
export type TurbifyConsoleDriver = {
  /**
   * Sign in and prove it. Must throw if the session is not usable — a driver that silently
   * continues unauthenticated will "successfully" do nothing to every mailbox in the run.
   */
  signIn(): Promise<void>;
  /** Reset the mailbox password to something nobody holds. Reversible; the immediate step. */
  resetPassword(address: string): Promise<RobotStepResult>;
  /** Release the browser. Must never throw — a failed close must not fail a completed run. */
  close(): Promise<void>;
};

/** The real console driver, which can also read the whole list. Only the mailbox watch asks it to. */
export type TurbifyListingDriver = TurbifyConsoleDriver & {
  /** Every mailbox in the console, or a throw. It presses nothing but "next page". */
  listMailboxes(): Promise<MailboxList>;
};

/**
 * A driver that touches nothing and reports what it would have done.
 *
 * Not a test double — this is what `PHOENIX_TURBIFY_ROBOT_DRY_RUN` selects in production, so a run
 * can be proven end to end (gates, ordering, cap, reporting) against the real register before any
 * mailbox is touched. It reports `done` so the run exercises the same path a live one would; the
 * runner is told separately that it is a dry run and writes no attestation.
 */
export function createDryRunDriver(): TurbifyConsoleDriver {
  return {
    async signIn() {},
    async resetPassword() {
      return "done";
    },
    async close() {},
  };
}
