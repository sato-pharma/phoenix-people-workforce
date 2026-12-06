import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { openTelegramConnectInsidePress } from "../src/components/notifications/telegram-connect.ts";
import { stripComments } from "./support/comment-strip.ts";

// The Connect Telegram press opens the bot INSIDE the press (6 Dec 2026). A phone treats a tab opened
// after a network wait as a pop-up and blocks it without a word, and all three Connect buttons used to
// ask the server first and window.open the link after: 22 of the 28 connected reps had needed 2 to 13
// presses, and 29 of the 40 still unfinished had pressed 2 to 6 times while the bot heard nothing.
//
//   1  the tab is opened before the request goes out, in the same synchronous run as the press
//   2  the link arrives: the same tab goes to the bot, cut from the page that opened it
//   3  a refused or failed request, or no link, closes the blank tab and says so
//   4  no tab at all (blocked, or closed by the person): the link comes back for the screen to offer
//   5  all three buttons call it first thing in the press, and none opens a tab after the wait

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const LINK = "https://t.me/PhoenixBot?start=one-time-token";
const EXPIRES = "2026-12-08T12:00:00.000Z";

type FakeTab = {
  closed: boolean;
  opener: unknown;
  replaced: string[];
  closes: number;
  location: { replace(url: string): void };
  close(): void;
};

function fakeTab(): FakeTab {
  const tab: FakeTab = {
    closed: false,
    opener: { page: "Phoenix" },
    replaced: [],
    closes: 0,
    location: { replace: (url: string) => void tab.replaced.push(url) },
    close: () => {
      tab.closes += 1;
      tab.closed = true;
    },
  };
  return tab;
}

type Answer = { ok: boolean; status: number; payload: unknown } | Error;

/** Runs `body` with a stubbed window.open and fetch; the request answers only when `answer` is called. */
async function withBrowser(
  open: (url: string, target: string, features: string | undefined) => FakeTab | null,
  body: (ctx: { events: string[]; openArgs: unknown[][]; answer: (a: Answer) => void }) => Promise<void>,
) {
  const g = globalThis as { window?: unknown; fetch?: unknown };
  const realWindow = g.window;
  const realFetch = g.fetch;
  const events: string[] = [];
  const openArgs: unknown[][] = [];
  let settle: ((a: Answer) => void) | null = null;
  g.window = {
    open: (...args: [string, string, string | undefined]) => {
      events.push("open");
      openArgs.push(args);
      return open(...args);
    },
  };
  g.fetch = (url: string, init: { method?: string }) => {
    events.push(`fetch ${init?.method ?? "GET"} ${url}`);
    return new Promise((resolve, reject) => {
      settle = (a) => {
        if (a instanceof Error) reject(a);
        else resolve({ ok: a.ok, status: a.status, json: async () => a.payload });
      };
    });
  };
  try {
    await body({
      events,
      openArgs,
      answer: (a) => {
        assert.ok(settle, "the request had gone out");
        settle(a);
      },
    });
  } finally {
    if (realWindow === undefined) delete g.window;
    else g.window = realWindow;
    g.fetch = realFetch;
  }
}

export async function runTelegramConnectInsidePressTests() {
  // 1 + 2. The tab is opened inside the press, before the request; then it goes to the bot.
  {
    const tab = fakeTab();
    await withBrowser(() => tab, async ({ events, openArgs, answer }) => {
      const pending = openTelegramConnectInsidePress();
      assert.deepEqual(
        events,
        ["open", "fetch POST /api/integrations/telegram/connect"],
        "the tab is opened in the press itself, before the request goes out and before any wait",
      );
      assert.deepEqual(openArgs[0], ["", "_blank"], "a blank tab, with no noopener feature (that makes window.open answer null)");
      assert.deepEqual(tab.replaced, [], "nothing is loaded into it before the link exists");
      answer({ ok: true, status: 200, payload: { data: { link: LINK, expiresAt: EXPIRES } } });
      const result = await pending;
      assert.deepEqual(tab.replaced, [LINK], "the same tab is sent to the bot once the link arrives");
      assert.equal(tab.opener, null, "and is cut from the page that opened it before it leaves");
      assert.equal(tab.closes, 0, "an opened tab is left open");
      assert.deepEqual(result, { link: LINK, expiresAt: EXPIRES, opened: true }, "the screen is told it opened, with the link to offer again");
    });
  }

  // 3. A refusal closes the blank tab and its sentence reaches the screen.
  {
    const tab = fakeTab();
    await withBrowser(() => tab, async ({ answer }) => {
      const pending = openTelegramConnectInsidePress();
      answer({ ok: false, status: 403, payload: { error: "forbidden" } });
      await assert.rejects(pending, /You don't have permission to manage Telegram notifications/, "a 403 says permission, as before");
      assert.equal(tab.closes, 1, "the blank tab is closed, never left empty on his phone");
      assert.deepEqual(tab.replaced, [], "and never sent anywhere");
    });
  }
  {
    const tab = fakeTab();
    await withBrowser(() => tab, async ({ answer }) => {
      const pending = openTelegramConnectInsidePress();
      answer(new TypeError("Load failed"));
      await assert.rejects(pending, /Load failed/, "a dropped connection still reaches the screen");
      assert.equal(tab.closes, 1, "and closes the blank tab");
    });
  }
  {
    const tab = fakeTab();
    await withBrowser(() => tab, async ({ answer }) => {
      const pending = openTelegramConnectInsidePress();
      answer({ ok: true, status: 200, payload: { data: { link: null, expiresAt: null } } });
      const result = await pending;
      assert.equal(tab.closes, 1, "no link: the blank tab is closed");
      assert.deepEqual(result, { link: null, expiresAt: null, opened: false }, "and the screen hears there is no link");
    });
  }

  // 4. No tab: the link comes back unopened, so the screen draws it as a link to tap.
  for (const [why, open] of [
    ["a blocked tab (window.open answers null)", () => null],
    ["a browser whose window.open throws", () => {
      throw new Error("blocked");
    }],
  ] as const) {
    await withBrowser(open, async ({ answer }) => {
      const pending = openTelegramConnectInsidePress();
      answer({ ok: true, status: 200, payload: { data: { link: LINK, expiresAt: EXPIRES } } });
      assert.deepEqual(await pending, { link: LINK, expiresAt: EXPIRES, opened: false }, `${why}: the link is handed back, never an error`);
    });
  }
  {
    const tab = fakeTab();
    await withBrowser(() => tab, async ({ answer }) => {
      const pending = openTelegramConnectInsidePress();
      tab.closed = true; // he closed the blank tab while the link was on its way
      answer({ ok: true, status: 200, payload: { data: { link: LINK, expiresAt: EXPIRES } } });
      assert.deepEqual(await pending, { link: LINK, expiresAt: EXPIRES, opened: false }, "a tab he closed is not used: the screen offers the link");
      assert.deepEqual(tab.replaced, [], "nothing is loaded into a closed tab");
    });
  }

  // 5. All three buttons go through it first thing in the press, and none opens a tab after the wait.
  const buttons = [
    ["src/components/phoenix-crm/telegram-connect-card.tsx", "async function connect() {"],
    ["src/components/notifications/telegram-home-card.tsx", "async function connect() {"],
    ["src/components/notifications/notification-settings-panel.tsx", "async function connectTelegram() {"],
  ] as const;
  for (const [file, start] of buttons) {
    const code = stripComments(read(file));
    assert.ok(code.includes(start), `${file} still has its Connect press`);
    const from = code.indexOf(start);
    const body = code.slice(from, code.indexOf("\n  }\n", from));
    assert.ok(body.includes("await openTelegramConnectInsidePress()"), `${file}: the press opens Telegram through the one helper`);
    assert.equal(body.indexOf("await "), body.indexOf("await openTelegramConnectInsidePress()"), `${file}: nothing is awaited before it, so the tab still counts as the press`);
    assert.equal(/window\.open\(/.test(code), false, `${file} opens no tab of its own after the wait`);
    assert.equal(code.includes("requestTelegramConnectLink"), false, `${file} no longer asks for the link apart from opening the tab`);
  }
}
