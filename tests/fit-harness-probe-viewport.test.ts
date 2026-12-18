import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

/**
 * EVERY FIT HARNESS'S OVER-WIDE PROBE HAS TO FIRE IN A BROWSER THAT EMULATES A PHONE.
 *
 * Each of the four fit harnesses proves its own zeros with a positive control: it prepends a strip
 * 400-500px wider than `<main>` and counts the elements past the viewport's right edge. A count of
 * zero there means the harness is not measuring, so its clean readings mean nothing.
 *
 * Measured 2026-12-15 in the app's browser pane, Production Planner portal shell, 375px: the control
 * read ZERO. The pane emulates a phone below 768px, and a phone WIDENS its viewport to fit an
 * over-wide child — `innerWidth` went 375 → 864 the moment the strip was in. Every control read
 * `innerWidth` AFTER the prepend, so it compared the strip against a viewport the strip had just
 * widened, and found nothing past the edge. The page itself was fine (it held at 375 untouched); the
 * instrument could not have said otherwise. Playwright's desktop Chromium never widens, which is why
 * the scripted runs never showed it.
 *
 * So this runs each harness's REAL control expression — read out of the script, since the scripts
 * render and serve at import and cannot be imported — against a stand-in page that widens itself the
 * way a phone does, and against one that does not. Behaviour, not spelling: a control that reads the
 * width first under any name passes, and one that reads it after the prepend fails, whatever it is
 * called.
 */

const HARNESSES = [
  "scripts/measure-cv-lookup-fit.mjs",
  "scripts/measure-needs-you-fit.mjs",
  "scripts/measure-rankings-fit.mjs",
  "scripts/measure-production-planning-fit.mjs",
] as const;

const PROBE_DECLARATION = /const (?:CTRL_PROBE|CONTROL_LEFT_PROBE) = `([\s\S]*?)`;/g;

function probeExpression(file: string): string {
  const source = readFileSync(resolve(file), "utf8");
  const found = [...source.matchAll(PROBE_DECLARATION)];
  assert.equal(found.length, 1, `${file} should declare exactly one over-wide probe control (CTRL_PROBE or CONTROL_LEFT_PROBE)`);
  return found[0][1];
}

type FakeElement = {
  id: string;
  width: number;
  style: { cssText: string };
  getBoundingClientRect: () => { left: number; right: number; width: number };
  remove: () => void;
};

/**
 * A page holding one child that FITS `<main>`. `phone: true` widens the viewport to the widest child
 * plus a gutter as soon as one overflows — what the pane's phone emulation did on 2026-12-15.
 */
function runOnPage(expression: string, options: { viewport: number; main: number; phone: boolean }): number {
  const state = { innerWidth: options.viewport };
  const children: FakeElement[] = [];

  const element = (initialWidth: number): FakeElement => {
    const el: FakeElement = {
      id: "",
      width: initialWidth,
      style: {
        set cssText(value: string) {
          const match = /width:\s*(\d+(?:\.\d+)?)px/.exec(value);
          if (match) el.width = Number(match[1]);
        },
        get cssText() {
          return `width:${el.width}px`;
        },
      },
      getBoundingClientRect: () => ({ left: 0, right: el.width, width: el.width }),
      remove: () => {
        const at = children.indexOf(el);
        if (at !== -1) children.splice(at, 1);
      },
    };
    return el;
  };

  const widen = () => {
    if (!options.phone) return;
    const widest = Math.max(...children.map((child) => child.width));
    if (widest > options.viewport) state.innerWidth = widest + 13;
  };

  const main = {
    clientWidth: options.main,
    prepend(child: FakeElement) {
      children.unshift(child);
      widen();
    },
    appendChild(child: FakeElement) {
      children.push(child);
      widen();
    },
  };
  children.push(element(options.main));

  const document = {
    createElement: () => element(0),
    querySelector: (selector: string) => (selector === "main" ? main : null),
    querySelectorAll: (selector: string) => (selector === "main *" ? [...children] : []),
    getElementById: (id: string) => children.find((child) => child.id === id) ?? null,
  };

  const sandbox: Record<string, unknown> = { document };
  Object.defineProperty(sandbox, "innerWidth", { get: () => state.innerWidth, enumerable: true });
  sandbox.window = sandbox;
  const count = vm.runInNewContext(expression, sandbox) as number;
  assert.equal(typeof count, "number", "the control should return a count");
  return count;
}

export function runFitHarnessProbeViewportTests() {
  for (const file of HARNESSES) {
    const expression = probeExpression(file);

    // The stand-in has to be a control too: with no probe, a page that fits counts nothing even on
    // a "phone", so the counts below come from the probe and not from the stand-in.
    assert.equal(
      runOnPage("(() => [...document.querySelectorAll('main *')].filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5).length)()", {
        viewport: 375,
        main: 351,
        phone: true,
      }),
      0,
      "the stand-in page itself fits",
    );

    assert.ok(
      runOnPage(expression, { viewport: 1024, main: 742, phone: false }) >= 1,
      `${file}: the over-wide probe must be counted on a desktop browser (Playwright's case)`,
    );

    const onPhone = runOnPage(expression, { viewport: 375, main: 351, phone: true });
    assert.ok(
      onPhone >= 1,
      `🔴 ${file}: the over-wide probe read ${onPhone} on a browser that emulates a phone. That browser widens ` +
        "its viewport to fit the probe, so a width read AFTER the prepend is the probe's own width and nothing is " +
        "past it — the control goes quiet and every zero it was meant to prove is unproven. Read innerWidth " +
        "BEFORE main.prepend(...).",
    );
  }
}
