import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

import * as timingRules from "../src/lib/phoenix-crm/timings.ts";
import { soleReceivingDay, withDayToggled } from "../src/lib/phoenix-crm/timings.ts";
import type { PhoenixCrmTiming } from "../src/lib/phoenix-crm/types.ts";
import { stripComments } from "./support/comment-strip.ts";

const SAT = 6;
const MON = 1;
const WED = 3;
const at = (weekday: number, startMinute: number, endMinute: number | null = null, season: "normal" | "ramadan" = "normal"): PhoenixCrmTiming => ({
  weekday,
  startMinute,
  endMinute,
  season,
});
const EVENING = at(SAT, 17 * 60, 20 * 60);

type Element = { type: unknown; props: Record<string, unknown> };
type Question = { day: number | null; askFirst: () => boolean; reset: () => void };
type Component = {
  useOtherDaysQuestion: (timings: ReadonlyArray<PhoenixCrmTiming>, alreadyAsked?: boolean) => Question;
  OtherDaysQuestion: (props: Record<string, unknown>) => Element;
};

/** The component file itself, run on a one-component React: each `mount` keeps its own state between renders. */
function loadComponent() {
  let slots: unknown[] = [];
  let cursor = 0;
  let dirty = false;
  let afterLayout: () => void = () => undefined;
  const react = {
    useState(initial: unknown) {
      const index = cursor++;
      if (index === slots.length) slots.push(typeof initial === "function" ? (initial as () => unknown)() : initial);
      const mine = slots;
      return [
        mine[index],
        (next: unknown) => {
          const value = typeof next === "function" ? (next as (current: unknown) => unknown)(mine[index]) : next;
          if (!Object.is(value, mine[index])) dirty = true;
          mine[index] = value;
        },
      ];
    },
    useRef(initial: unknown) {
      const index = cursor++;
      if (index === slots.length) slots.push({ current: initial });
      return slots[index];
    },
    useEffect: () => undefined,
    /** Run by the test once the page has moved, as React does before the browser paints. */
    useLayoutEffect(effect: () => void) {
      afterLayout = effect;
    },
  };
  const realRequire = createRequire(import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync("src/components/phoenix-crm/other-days-question.tsx", "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exported = {} as Component;
  const shim = (name: string) => {
    if (name === "react") return react;
    if (name === "react/jsx-runtime") return realRequire(name);
    if (name === "@/lib/phoenix-crm/timings") return timingRules;
    if (name === "@/lib/utils") return { cn: (...parts: unknown[]) => parts.filter(Boolean).join(" ") };
    if (name === "@/components/phoenix-crm/ui") return { CrmButton: "button", CrmNote: "section" };
    throw new Error(`the question imports something this test does not know: ${name}`);
  };
  new Function("require", "exports", outputText)(shim, exported);
  return {
    exported,
    layout: () => afterLayout(),
    /** A mounted hook or component: every call renders it again, as React does until its state settles. */
    mount<Result>(render: () => Result): () => Result {
      const own: unknown[] = [];
      return () => {
        slots = own;
        let result: Result;
        do {
          dirty = false;
          cursor = 0;
          result = render();
        } while (dirty);
        return result;
      };
    },
  };
}

function textOf(node: unknown): string {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node) return textOf((node as Element).props.title) + textOf((node as Element).props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

function buttonsIn(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(buttonsIn);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as Element;
  return element.type === "button" ? [element] : buttonsIn(element.props.children);
}

function press(tree: unknown, label: string) {
  const button = buttonsIn(tree).find((entry) => textOf(entry) === label);
  assert.ok(button, `there is a button "${label}"`);
  assert.notEqual(button.props.disabled, true, `"${label}" can be pressed`);
  (button.props.onClick as () => void)();
}

/** A rep who saves one clinic day only is asked once whether the customer receives on others (owner, 25 Dec 2026). */
export function runPhoenixCrmOtherDaysTests() {
  // ── Which clinics are asked about ──────────────────────────────────────────────────────────────
  assert.equal(soleReceivingDay([EVENING]), SAT, "one day is asked about");
  assert.equal(soleReceivingDay([at(SAT, 600, 720), EVENING]), SAT, "two sittings on one day are still one day");
  assert.equal(soleReceivingDay([EVENING, at(MON, 1080, null, "ramadan")]), SAT, "a Ramadan day is no second clinic day");
  assert.equal(soleReceivingDay([EVENING, at(MON, 1020)]), null, "two days are not asked about");
  assert.equal(soleReceivingDay([]), null, "no hours yet is the save's own gap, not this question");
  assert.equal(soleReceivingDay([at(SAT, 1080, null, "ramadan")]), null, "and so are Ramadan hours alone");

  // ── A day he taps takes the hours he typed, and a second tap takes it off ──────────────────────
  const twoSittings = [at(SAT, 600, 720), EVENING, at(SAT, 1200, null, "ramadan")];
  const withWed = withDayToggled(twoSittings, SAT, WED);
  assert.deepEqual(
    withDayToggled(withWed, SAT, MON),
    [at(SAT, 600, 720), EVENING, at(MON, 600, 720), at(MON, 1020, 1200), at(WED, 600, 720), at(WED, 1020, 1200), at(SAT, 1200, null, "ramadan")],
    "every sitting is copied, the days read Saturday first, and the Ramadan hours are not spread",
  );
  assert.deepEqual(withDayToggled(withWed, SAT, WED), twoSittings, "a second tap takes the day off and touches nothing else");
  const mondayRamadan = [EVENING, at(MON, 1080, null, "ramadan")];
  assert.deepEqual(withDayToggled(withDayToggled(mondayRamadan, SAT, MON), SAT, MON), mondayRamadan, "and the day's Ramadan hours stay");

  // ── Asked once, and never in the way ───────────────────────────────────────────────────────────
  const { exported, mount, layout } = loadComponent();
  let timings: PhoenixCrmTiming[] = [EVENING];
  let form = mount(() => exported.useOtherDaysQuestion(timings));
  assert.equal(form().day, null, "nothing is asked before he goes on");
  assert.equal(form().askFirst(), true, "the first press asks");
  assert.equal(form().day, SAT, "and the question stands on the form");
  assert.equal(form().askFirst(), false, "a second press goes on without an answer: it is never a refusal");
  assert.equal(form().day, null, "and the question is gone");
  assert.equal(form().askFirst(), false, "he is not asked again on that form");
  form().reset();
  assert.equal(form().askFirst(), true, "a new customer on the same form is asked afresh");

  form = mount(() => exported.useOtherDaysQuestion(timings));
  assert.equal(form().askFirst(), true, "asked");
  timings = [EVENING, at(MON, 1020)];
  assert.equal(form().day, SAT, "the box stays when he adds a day, so he sees it was taken");
  assert.equal(form().askFirst(), false, "and his next press goes on");
  timings = [EVENING];
  assert.equal(form().day, null, "taking that day off again never reopens it");
  assert.equal(form().askFirst(), false, "nor asks a second time");

  form = mount(() => exported.useOtherDaysQuestion(timings));
  assert.equal(form().askFirst(), true, "asked");
  timings = [at(MON, 1020)];
  assert.equal(form().day, null, "a box about a day he has since taken off is not left standing");

  timings = [EVENING];
  form = mount(() => exported.useOtherDaysQuestion(timings, true));
  assert.equal(form().askFirst(), false, "a clinic he was already asked about is not asked about again");
  timings = [EVENING, at(MON, 1020)];
  form = mount(() => exported.useOtherDaysQuestion(timings));
  assert.equal(form().askFirst(), false, "a customer with two days is never asked");

  // ── The question itself: the six other days, one tap each, one tap for no ──────────────────────
  timings = [EVENING];
  let went = 0;
  const question = mount(() =>
    exported.OtherDaysQuestion({ day: SAT, timings, onChange: (next: PhoenixCrmTiming[]) => (timings = next), onNo: () => (went += 1) }),
  );
  assert.deepEqual(
    buttonsIn(question()).map(textOf),
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "No, only Saturday"],
    "the day he has is not offered again, and there is no second button to forget",
  );
  assert.ok(textOf(question()).includes("It takes the Saturday hours, 5:00 PM – 8:00 PM."), "it says which hours the days take");
  press(question(), "No, only Saturday");
  assert.equal(went, 1, "one tap says the one day is right");
  press(question(), "Wed");
  assert.deepEqual(timings, [EVENING, at(WED, 1020, 1200)], "a tap puts the day on the place itself, so pressing Save next loses nothing");
  assert.equal(went, 1, "and never saves by itself");
  assert.ok(textOf(question()).includes("ReceivesSat 5:00 PM – 8:00 PMWed 5:00 PM – 8:00 PM"), "the box says what the place now holds");
  assert.deepEqual(
    buttonsIn(question()).filter((button) => button.props["aria-pressed"] === true).map(textOf),
    ["Wed"],
    "the day he tapped is lit",
  );
  assert.ok(!textOf(question()).includes("No, only"), "with two days there is no 'only Saturday' to press");
  assert.ok(!/check|suspicious|wrong|missing|incomplete|manager|visited/i.test(textOf(question())), "golden rule #1: it never says why it asks");
  press(question(), "Wed");
  assert.deepEqual(timings, [EVENING], "a second tap takes it off");

  // ── The box holds still under his thumb while the list above it grows ──────────────────────────
  const host = globalThis as { window?: unknown };
  const realWindow = host.window;
  let boxTop = 400;
  let scrolled = 0;
  host.window = { scrollBy: ({ top }: { top: number }) => (scrolled += top) };
  try {
    const tree = question();
    (tree.props.ref as { current: unknown }).current = { getBoundingClientRect: () => ({ top: boxTop }) };
    press(tree, "Tue");
    boxTop = 463;
    question();
    layout();
    assert.equal(scrolled, 63, "the page moves by the row the new day added, so his next tap lands on the day he sees");
    boxTop = 500;
    question();
    layout();
    assert.equal(scrolled, 63, "and by nothing when it was not his tap that moved it");
  } finally {
    if (realWindow === undefined) delete host.window;
    else host.window = realWindow;
  }

  // ── Every door a rep saves a clinic's days through asks before the save is sent ────────────────
  const screens = stripComments(readFileSync("src/components/phoenix-crm/list-screens.tsx", "utf8"));
  const outside = stripComments(readFileSync("src/components/phoenix-crm/out-of-list-entry.tsx", "utf8"));
  const between = (source: string, from: string, to: string) => {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    assert.ok(start > 0 && end > start, `found: ${from}`);
    return source.slice(start, end);
  };
  const validate = between(screens, "export function ValidateScreen(", "export function SavedScreen(");
  assert.ok(validate.includes("if (next === 6 && otherDays.askFirst()) {"), "Validate asks before its last step");
  const openStep = between(validate, "function openStep(", "function chooseDoor(");
  assert.ok(openStep.includes("setStep(5);") && !openStep.includes("goStep(5)"), "from another step it lands on the question, never on the top of the hours step");
  assert.ok(validate.includes("onClick={() => openStep(step + 1)}"), "Next goes through the question");
  assert.ok(validate.includes("onJump={openStep}"), "and the rail cannot step around it");
  assert.ok(validate.includes("{step === 5 && otherDays.day !== null ? ("), "it stands on the hours step");
  const addPlace = between(screens, "export function AddPlaceScreen(", "export function EditPlaceScreen(");
  assert.ok(between(addPlace, "async function save()", "crmPost<").includes("if (otherDays.askFirst()) {"), "a second clinic is asked about before it is sent");
  assert.ok(addPlace.includes("initialDraft !== null || initialSeated !== null"), "but not when Add new customer already asked");
  const edit = between(screens, "function EditPlaceForm(", "export function GradeScreen(");
  assert.ok(
    between(edit, "async function save()", "crmPost<").includes(
      "weekTimingsText(draft.timings, false) !== weekTimingsText(place.timings, false) && otherDays.askFirst()",
    ),
    "a change of days is asked about, a change of the clinic's name alone is not",
  );
  assert.ok(between(outside, "async function save(", "crmPost<").includes("if (otherDays.askFirst()) return;"), "a customer met outside the list is asked about");
  assert.ok(between(outside, "function stopAdding()", "function clientProblem()").includes("otherDays.reset();"), "and the next one afresh");
  for (const [name, source, doors] of [
    ["list-screens.tsx", screens, 3],
    ["out-of-list-entry.tsx", outside, 1],
  ] as const) {
    assert.equal(source.split("<OtherDaysQuestion").length - 1, doors, `${name}: every form that asks also shows the question`);
  }

  console.log("phoenix-crm other days: OK");
}
