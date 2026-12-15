import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import {
  PAGE_FILE_OFFLINE_WAIT_MS,
  PAGE_FILE_RETRY_BOOT_SCRIPT,
  PAGE_FILE_RETRY_WAITS_MS,
} from "../src/lib/error-monitor/page-file-retry.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * A page file lost on a weak connection is fetched again before the page is reloaded for it.
 *
 * Next's own loader asks twice inside 0.6 s and rejects; the app then reloads the page, and whatever
 * the person had typed goes with it. Of 30 such failures on production (12 Nov to 15 Dec 2026), 23
 * were files the server had and never refused.
 *
 * The boot script is a string that runs before any bundle, so it is run here the way a browser runs
 * it: in its own context, against a small window whose capture listener hears a script's failure
 * before the script's own handler does. That order is the whole mechanism.
 */

const FILE = "/_next/static/chunks/abc.js";
const ORIGIN = "https://phoenix.example";

type Answer = "lost" | "here" | 404 | 500;

class FakeEvent {
  type: string;
  target: unknown = null;
  stopped = false;
  constructor(type: string) {
    this.type = type;
  }
  stopImmediatePropagation() {
    this.stopped = true;
  }
}

class FakeScript {
  tagName = "SCRIPT";
  attributes: Record<string, string> = {};
  parentNode: { removeChild(child: FakeScript): void } | null = null;
  nonce = "";
  crossOrigin: string | null = null;
  onload: (() => void) | null = null;
  /** What the page file loader's own handlers heard. */
  heard: string[] = [];
  private win: FakeWindow;
  constructor(win: FakeWindow) {
    this.win = win;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  get src() {
    return ORIGIN + (this.attributes.src ?? "");
  }
  dispatchEvent(event: FakeEvent) {
    event.target = this;
    // Only `error` is heard on window, and only in the capture phase: a resource event never bubbles.
    if (event.type === "error") for (const listener of this.win.captureError) listener(event);
    if (!event.stopped) this.heard.push(event.type);
  }
}

class FakeWindow {
  captureError: Array<(event: FakeEvent) => void> = [];
  online: Array<() => void> = [];
  navigator = { onLine: true };
  timers: Array<{ id: number; at: number; run: () => void }> = [];
  now = 0;
  private nextId = 1;
  answers: Answer[] = [];
  asked: number[] = [];
  added: FakeScript[] = [];
  /** What the browser's own timing record says the last answer for the file was. */
  recordedStatus = 0;
  performance = { getEntriesByName: () => [{ responseStatus: this.recordedStatus }] };
  Event = FakeEvent;
  /** Runs a script the retry adds: true means it loads, false means it is lost again. */
  addedScriptLoads = true;
  document = {
    createElement: () => new FakeScript(this),
    head: {
      appendChild: (script: FakeScript) => {
        this.added.push(script);
        script.parentNode = { removeChild: (child) => { child.parentNode = null; } };
        if (this.addedScriptLoads) script.onload?.();
        else script.dispatchEvent(new FakeEvent("error"));
      },
    },
  };
  addEventListener(type: string, listener: never, capture?: boolean) {
    if (type === "error") {
      assert.equal(capture, true, "a script's failure never bubbles, so only a capture listener hears it");
      this.captureError.push(listener);
    } else if (type === "online") this.online.push(listener);
  }
  removeEventListener(type: string, listener: never) {
    if (type === "online") this.online = this.online.filter((l) => l !== listener);
  }
  setTimeout(run: () => void, ms: number) {
    const id = this.nextId++;
    this.timers.push({ id, at: this.now + ms, run });
    return id;
  }
  clearTimeout(id: number) {
    this.timers = this.timers.filter((t) => t.id !== id);
  }
  fetch(src: string) {
    assert.equal(src, FILE);
    this.asked.push(this.now);
    const answer = this.answers.shift() ?? "lost";
    if (answer === "lost") return Promise.reject(new TypeError("Failed to fetch"));
    const status = answer === "here" ? 200 : answer;
    return Promise.resolve({ ok: status === 200, status, text: () => Promise.resolve("") });
  }
  /** Moves the clock, running each timer that falls due and letting its promises settle. */
  async pass(ms: number) {
    const until = this.now + ms;
    for (;;) {
      await settle();
      const due = this.timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.now = due.at;
      due.run();
    }
    this.now = until;
  }
}

async function settle() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

function install(win = new FakeWindow(), times = 1) {
  const sandbox = vm.createContext({ window: win, document: win.document });
  for (let i = 0; i < times; i += 1) vm.runInContext(PAGE_FILE_RETRY_BOOT_SCRIPT, sandbox);
  return win;
}

function loseScript(win: FakeWindow, src = FILE) {
  const script = new FakeScript(win);
  script.setAttribute("src", src);
  script.nonce = "page-nonce";
  script.dispatchEvent(new FakeEvent("error"));
  return script;
}

const ALL_WAITS = PAGE_FILE_RETRY_WAITS_MS.reduce((sum, ms) => sum + ms, 0);

export async function runPageFileRetryTests() {
  // ── without the script, the loader hears the failure at once: the fixture reproduces the fault ──
  assert.deepEqual(loseScript(new FakeWindow()).heard, ["error"]);

  // ── a connection that comes back: the file runs, and the loader never hears a failure ──────────
  {
    const win = install();
    win.answers = ["lost", "lost", "here"];
    const script = loseScript(win);
    assert.deepEqual(script.heard, [], "the failure is held, so the loader does not give up");
    await win.pass(ALL_WAITS);
    assert.deepEqual(
      win.asked,
      [300, 1_300, 3_300],
      "each attempt waits longer than the one before, and they stop once the file arrives",
    );
    assert.equal(win.added.length, 1, "the file runs once");
    assert.equal(
      win.added[0].getAttribute("src"),
      FILE,
      "the new script carries the SAME src attribute: the loader matches a file to its import by it",
    );
    assert.equal(win.added[0].nonce, "page-nonce", "the page's script nonce is carried over");
    assert.deepEqual(script.heard, ["load"], "the script that was lost reports that it loaded");
  }

  // ── a file the server no longer has: no retry, the reload happens as it always did ─────────────
  {
    const win = install();
    win.recordedStatus = 404;
    const script = loseScript(win);
    assert.deepEqual(script.heard, ["error"], "a replaced file goes straight back to the loader");
    await win.pass(ALL_WAITS);
    assert.deepEqual(win.asked, [], "and nothing is asked again for it");
  }
  {
    // Safari does not record the status, so the first attempt is what finds out.
    const win = install();
    win.answers = [404];
    const script = loseScript(win);
    await win.pass(ALL_WAITS);
    assert.deepEqual(win.asked, [300], "one answer of 404 ends the retries");
    assert.deepEqual(script.heard, ["error"]);
    assert.equal(win.added.length, 0);
  }

  // ── every attempt lost: the loader hears it once, and its own last try is not held again ───────
  {
    const win = install();
    win.answers = ["lost", 500, "lost", "lost"];
    const script = loseScript(win);
    await win.pass(ALL_WAITS);
    assert.equal(win.asked.length, PAGE_FILE_RETRY_WAITS_MS.length, "a server error is worth another attempt");
    assert.deepEqual(script.heard, ["error"], "a file that stays lost reaches the loader, then the reload");
    assert.deepEqual(loseScript(win).heard, ["error"], "the loader's own last request is left alone");
  }

  // ── the file arrives but its script is lost again: counted as a lost attempt, never an endless loop
  {
    const win = install();
    win.addedScriptLoads = false;
    win.answers = ["here", "here", "here", "here", "here", "here"];
    const script = loseScript(win);
    await win.pass(ALL_WAITS * 3);
    assert.equal(win.asked.length, PAGE_FILE_RETRY_WAITS_MS.length);
    assert.ok(win.added.every((added) => added.heard.length === 0 && added.parentNode === null));
    assert.deepEqual(script.heard, ["error"]);
  }

  // ── offline: no attempt is spent until the connection returns ──────────────────────────────────
  {
    const win = install();
    win.navigator.onLine = false;
    win.answers = ["here"];
    const script = loseScript(win);
    await win.pass(20_000);
    assert.deepEqual(win.asked, [], "a device that says it is offline is not asked to try");
    win.navigator.onLine = true;
    for (const listener of win.online) listener();
    await win.pass(0);
    assert.deepEqual(win.asked, [20_000], "the attempt goes out the moment it is back online");
    assert.deepEqual(script.heard, ["load"]);
    assert.equal(win.online.length, 0, "no listener is left behind");
    await win.pass(PAGE_FILE_OFFLINE_WAIT_MS);
    assert.equal(win.asked.length, 1, "and the timer it beat does not ask a second time");
  }
  {
    const win = install();
    win.navigator.onLine = false;
    loseScript(win);
    await win.pass(PAGE_FILE_OFFLINE_WAIT_MS);
    assert.equal(win.asked.length, 1, "a device wrongly marked offline still tries after the longest wait");
  }

  // ── two scripts waiting on one file share one set of attempts ──────────────────────────────────
  {
    const win = install();
    win.answers = ["here"];
    const both = [loseScript(win), loseScript(win)];
    await win.pass(ALL_WAITS);
    assert.equal(win.asked.length, 1);
    assert.deepEqual(both.map((script) => script.heard), [["load"], ["load"]]);
  }

  // ── everything that is not one of our page files is left alone ─────────────────────────────────
  {
    const win = install();
    assert.deepEqual(loseScript(win, "https://cdn.onesignal.com/sdk.js").heard, ["error"]);
    const thrown = new FakeEvent("error");
    thrown.target = win;
    for (const listener of win.captureError) listener(thrown);
    assert.equal(thrown.stopped, false, "an ordinary JavaScript error still reaches the error reporter");
    await win.pass(ALL_WAITS);
    assert.deepEqual(win.asked, []);
  }

  // ── safe to run twice, safe on a browser without fetch, and plain ES5 ──────────────────────────
  assert.equal(install(new FakeWindow(), 2).captureError.length, 1, "a second copy of the script is a no-op");
  {
    const win = new FakeWindow();
    (win as { fetch?: unknown }).fetch = undefined;
    install(win);
    assert.equal(win.captureError.length, 0, "without fetch the browser behaves as it did before");
  }
  assert.ok(
    !/=>|\blet\b|\bconst\b|`/.test(PAGE_FILE_RETRY_BOOT_SCRIPT),
    "the boot script must stay ES5 — no arrow functions, let, const or template strings",
  );

  // ── the page carries it, with the nonce the page policy asks for, before React renders ─────────
  const layout = stripComments(readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8"));
  const tag = layout.indexOf(
    "<script nonce={nonce} dangerouslySetInnerHTML={{ __html: PAGE_FILE_RETRY_BOOT_SCRIPT }} />",
  );
  assert.ok(tag > 0, "app/layout.tsx must render the retry as an inline script carrying the page nonce");
  assert.ok(layout.indexOf("<GlobalErrorReporter") > tag, "and before any component");
}
