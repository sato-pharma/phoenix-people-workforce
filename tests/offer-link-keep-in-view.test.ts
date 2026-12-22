import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { keepInView } from "../src/components/offers/keep-in-view.ts";

/**
 * /offers?offer=<id> lands on that offer (22 Dec 2026).
 *
 * The first version scrolled once, before the letter preview above the list had loaded; the preview then
 * pushed the offer off the screen and the reader saw an empty new-offer form.
 */
export async function runOfferLinkKeepInViewTests() {
  const setUp = () => {
    const state = { cleared: 0, disconnected: 0, observed: [] as unknown[], shown: 0 };
    const listeners = new Map<string, () => void>();
    let grow = () => {};
    let timeUp = () => {};
    const view = {
      addEventListener: (name: string, run: () => void) => void listeners.set(name, run),
      clearTimeout: () => void (state.cleared += 1),
      removeEventListener: (name: string) => void listeners.delete(name),
      setTimeout: (run: () => void) => {
        timeUp = run;
        return 1;
      },
    };
    const page = { name: "page" };
    const stop = keepInView(
      { scrollIntoView: () => void (state.shown += 1) },
      [page as unknown as Element],
      view as unknown as Window,
      (onChange) => {
        let on = true;
        grow = () => {
          if (on) onChange();
        };
        return {
          disconnect: () => {
            on = false;
            state.disconnected += 1;
          },
          observe: (element) => void state.observed.push(element),
        };
      },
    );
    return { grow: () => grow(), listeners, page, state, stop, timeUp: () => timeUp() };
  };

  const loading = setUp();
  assert.equal(loading.state.shown, 1, "the offer is brought into view at once");
  assert.deepEqual(loading.state.observed, [loading.page], "the page's own height is watched");
  loading.grow();
  assert.equal(loading.state.shown, 2, "the letter preview loading above it brings the offer back into view");

  for (const name of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    const reading = setUp();
    reading.listeners.get(name)?.();
    reading.grow();
    assert.equal(reading.state.shown, 1, `after the reader's ${name} the page never moves by itself`);
    assert.equal(reading.listeners.size, 0, "nothing is left listening");
  }

  const late = setUp();
  late.timeUp();
  late.grow();
  assert.equal(late.state.shown, 1, "once the time is up the page never moves by itself");

  const gone = setUp();
  gone.stop();
  assert.equal(gone.state.disconnected, 1, "leaving the page stops the watching");
  assert.equal(gone.state.cleared, 1, "and its timer");

  const composer = readFileSync(new URL("../src/components/offers/offer-composer.tsx", import.meta.url), "utf8");
  assert.match(composer, /return keepInView\(list, \[/, "the Job Offers page opens a linked offer this way");
}
