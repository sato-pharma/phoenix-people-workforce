/**
 * Every mailbox in the Turbify console, read page by page — or a throw. Never a part of the list.
 *
 * WHY ALL OR NOTHING. Its one reader asks "whose mailbox is missing?", and a page that was skipped, read
 * twice or read half drawn answers that with the names of people whose mailbox is fine. So each page must
 * start exactly where the last one stopped and hold as many rows as its own label says, and the total must
 * match the console's at the end.
 *
 * Measured on the live console on 24 Dec 2026: a label "1-10 of 207" with two buttons beside it, previous
 * and next. 🔴 The next button sits in the same COLUMN as the "Reset password" keys, where a press resets a
 * working mailbox with no confirm step. It is found from the label, checked and pressed in one in-page
 * call, never by its position on the screen.
 */

import { COMPANY_MAIL_DOMAIN } from "@/lib/new-hire-mailbox/address";

import { MAILBOX_ROW_QUERY, readMailboxRowCells, type ConsoleMailboxRow } from "./resolve";

/** The account list, in the console. */
export const MAILBOX_LIST_URL = `https://ecp.turbify.com/${COMPANY_MAIL_DOMAIN}`;

/** The page methods the reader needs. `evaluate` takes a real function, never a string (resolve.ts). */
export type MailboxListPage = {
  $$eval: <T>(selector: string, fn: (elements: Element[]) => T) => Promise<T>;
  evaluate: <T, A extends unknown[] = []>(fn: (...args: A) => T, ...args: A) => Promise<T>;
  goto: (url: string, options?: Record<string, unknown>) => Promise<unknown>;
};

type MailboxPager = { from: number; pressed: boolean; to: number; total: number };

/**
 * Where the list stands, and — only when it still starts at `pressNextAt` — one press on its next button.
 * Runs in the page, so it closes over nothing. Null when the label or its two buttons are not there.
 */
export function mailboxPagerInPage(pressNextAt: number | null): MailboxPager | null {
  const label = Array.from(document.querySelectorAll("*"))
    .filter((element) => /^\s*\d+\s*[-\u2013]\s*\d+\s+of\s+\d+\s*$/.test(element.textContent ?? ""))
    .pop();
  const buttons = Array.from(label?.parentElement?.querySelectorAll("button") ?? []);
  const [from, to, total] = (label?.textContent?.match(/\d+/g) ?? []).map(Number);
  if (!total || buttons.length !== 2) return null;
  const next = buttons[1];
  const pressed =
    pressNextAt === from
    && !next.disabled
    && !next.closest("tr, [role=row]")
    && !(next.getAttribute("aria-label") ?? "").toLowerCase().includes("password");
  if (pressed) next.click();
  return { from, pressed, to, total };
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How often one page is read again while it is still drawing. */
const PAGE_WAIT = { everyMs: 1_000, reads: 20 } as const;

/** The whole list. `neverOpened` is the part of `addresses` Turbify shows as Pending: made, and taking no mail. */
export type MailboxList = { addresses: readonly string[]; neverOpened: readonly string[] };

/** Every mailbox in the console, on a page already signed in. */
export async function readAllMailboxes(
  page: MailboxListPage,
  pause: (ms: number) => Promise<void> = wait,
): Promise<MailboxList> {
  await page.goto(MAILBOX_LIST_URL, { timeout: 60_000, waitUntil: "networkidle2" });

  const found = new Map<string, ConsoleMailboxRow>();
  let total: number | null = null;
  const stop = (why: string) =>
    new Error(`Turbify's mailbox list could not be read in full (${found.size} of ${total ?? "?"}): ${why}. Nobody was compared.`);

  for (;;) {
    let at: MailboxPager | null = null;
    let fresh: ConsoleMailboxRow[] = [];
    for (let read = 0; read < PAGE_WAIT.reads; read += 1) {
      if (read > 0) await pause(PAGE_WAIT.everyMs);
      const pager = await page.evaluate(mailboxPagerInPage, null).catch(() => null);
      const rows = await page.$$eval<ConsoleMailboxRow[]>(MAILBOX_ROW_QUERY, readMailboxRowCells).catch(() => []);
      fresh = [...new Map(rows.map((row) => [row.address, row])).values()].filter((row) => !found.has(row.address));
      if (pager && pager.from === found.size + 1 && fresh.length === pager.to - pager.from + 1) {
        at = pager;
        break;
      }
    }
    if (!at) throw stop("the next page never appeared whole");
    if (total !== null && at.total !== total) throw stop(`the console's own count changed to ${at.total} while it was being read`);

    total = at.total;
    for (const row of fresh) found.set(row.address, row);
    if (found.size === total) {
      const neverOpened = [...found.values()].filter((row) => row.status === "pending").map((row) => row.address);
      return { addresses: [...found.keys()], neverOpened };
    }

    const moved = await page.evaluate(mailboxPagerInPage, at.from).catch(() => null);
    if (!moved?.pressed) throw stop("the next-page button could not be pressed");
  }
}
