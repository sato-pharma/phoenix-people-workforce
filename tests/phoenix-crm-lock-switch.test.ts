import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import * as format from "../src/components/phoenix-crm/format.ts";
import * as lockRules from "../src/lib/phoenix-crm/lock-rules.ts";
import type { CrmLockRep, CrmLockSwitchView } from "../src/lib/phoenix-crm/lock-rules.ts";
import * as nameFold from "../src/lib/phoenix-crm/name-fold.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import * as suspiciousPaths from "../src/lib/phoenix-crm/suspicious-paths.ts";
import { resolvePhoenixCrmViewer, type PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { loadSettingsView, saveSettingsChange } from "../src/lib/phoenix-crm/server/admin-settings.ts";
import { loadCrmLockSwitch, saveCrmLockSwitch } from "../src/lib/phoenix-crm/server/crm-lock-switch.ts";
import { forgetPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// The switch for the fingerprint lock on Settings (owner, 26 Dec 2026: "A switch only you see in Phoenix CRM Settings: off,
// chosen reps or everyone"). His press alone moves it, it says who will be asked before he presses, and it shows what the
// database holds. Every person here is made up.

const [REP, SECOND, NEW, LEFT] = ["MR-0412", "MR-0500", "MR-0600", "MR-0999"];
const seat = (seatId: string, occupantHrId: string, areaName: string): OrgSeat =>
  ({ seatId, parentSeatId: "D", tier: "REP", path: ["D", seatId], occupantHrId, lineCode: "AI", lineName: "Anti Infective", areaName, regionName: "North", seatLabel: null }) as OrgSeat;
// REP holds two territories, and one of them is being handed over: NEW sits on it too.
const SEATS = [seat("S1", REP, "North 1"), seat("S2", REP, "North 2"), seat("S2", NEW, "North 2"), seat("S3", SECOND, "South 1"), { ...seat("D", "DM-0007", "North"), parentSeatId: null, tier: "DM", path: ["D"] }];

function world(settings: Row = {}): StandIn {
  const person = (hrId: string, name: string) => ({ hr_id: hrId, full_name: name, nickname: null });
  return {
    tables: {
      phoenix_crm_settings: [{ id: 1, grade_targets: {}, lock_mode: "off", lock_named_hr_ids: [], lock_exempt_hr_ids: [], ...settings }],
      phoenix_crm_line_rollout: [{ line_code: "AI", opens_on: "2026-10-01" }],
      phoenix_crm_ramadan_overrides: [],
      au_v_org_tree: SEATS.map((one) => ({ seat_id: one.seatId, parent_seat_id: one.parentSeatId, seat_tier: one.tier, path: one.path, occupant_hr_id: one.occupantHrId, line_code: one.lineCode, line_name: one.lineName, area_name: one.areaName, region_name: one.regionName })),
      employees: [person(REP, "Test Rep"), person(SECOND, "Another Rep"), person(NEW, "New Rep"), person("DM-0007", "Test Manager")],
    },
  };
}

async function inWorld(scene: StandIn, body: () => Promise<void>): Promise<Seen[]> {
  forgetPhoenixCrmConfig();
  try {
    return await withPostgrestStandIn(scene, body);
  } finally {
    forgetPhoenixCrmConfig();
  }
}

const viewerOf = (over: Partial<PhoenixCrmViewer> = {}) =>
  ({
    hrId: "SA-0001", isSuperAdmin: true, canUpdate: true, cairoToday: "2026-12-26", openLines: new Set(["AI"]), org: buildOrgIndex(SEATS),
    config: { settings: {}, lineRollout: [], ramadanOverrides: [], lock: lockRules.CRM_LOCK_OFF }, ...over,
  }) as unknown as PhoenixCrmViewer;
const row = (scene: StandIn) => scene.tables.phoenix_crm_settings![0]!;

function runRules(): void {
  const reps = [{ hrId: REP }, { hrId: SECOND }];
  const problem = (over: Partial<lockRules.CrmLockSettings>) => lockRules.crmLockSwitchProblem({ mode: "named", named: [], exempt: [], ...over }, reps);
  assert.equal(problem({ mode: "off" }), null);
  assert.equal(problem({ mode: "everyone" }), null);
  assert.match(problem({}) ?? "", /Tick at least one rep/, "🔴 chosen reps with nobody chosen would read as on and ask nobody");
  assert.match(problem({ named: [REP, LEFT] }) ?? "", /holds no territory any more/);
  assert.match(problem({ named: [REP], exempt: [REP] }) ?? "", /let in without a fingerprint/);
  assert.equal(problem({ named: [REP, SECOND], exempt: [REP] }), null);
  const asks = (over: Partial<lockRules.CrmLockSettings>) => lockRules.crmLockAsks({ mode: "everyone", named: [REP], exempt: [], ...over }, reps).map((rep) => rep.hrId);
  assert.deepEqual([asks({ mode: "off" }), asks({ mode: "named" }), asks({}), asks({ exempt: [REP] })], [[], [REP], [REP, SECOND], [SECOND]]);
}

async function runServer(): Promise<void> {
  // What he reads: everybody who holds a territory, once, by name, and what the database holds now, not the copy in memory.
  const scene = world({ lock_mode: "named", lock_named_hr_ids: [REP.toLowerCase(), LEFT], lock_exempt_hr_ids: [SECOND] });
  await inWorld(scene, async () => {
    const view = await loadCrmLockSwitch(viewerOf());
    assert.equal(view.mode, "named", "🔴 the viewer's own copy still says off");
    assert.deepEqual(view.reps, [
      { hrId: SECOND, name: "Another Rep", territory: "South 1 · Anti Infective", named: false, letIn: true },
      { hrId: NEW, name: "New Rep", territory: "North 2 · Anti Infective", named: false, letIn: false },
      { hrId: REP, name: "Test Rep", territory: "North 1 · Anti Infective, North 2 · Anti Infective", named: true, letIn: false },
    ] satisfies CrmLockRep[], "both people of a handover seat, one row for two seats, no manager, nobody who left");
    assert.deepEqual((await loadSettingsView(viewerOf())).lock, view, "the Settings page carries it");
  });

  // 🔴 Nobody else reads it or moves it.
  for (const other of [viewerOf({ isSuperAdmin: false }), viewerOf({ canUpdate: false })]) {
    const calls = await inWorld(world(), async () => {
      for (const door of [() => loadCrmLockSwitch(other), () => saveCrmLockSwitch(other, { mode: "everyone" }), () => loadSettingsView(other), () => saveSettingsChange(other, { kind: "lock", mode: "everyone" })]) {
        await assert.rejects(door, /Only the Super Admin/);
      }
    });
    assert.deepEqual(calls, [], "refused before anything is read");
  }

  // His three choices, through the page's own save.
  const save = async (scene_: StandIn, body: Row) => {
    const calls = await inWorld(scene_, () => saveSettingsChange(viewerOf(), { kind: "lock", ...body }));
    return writesTo(calls, "phoenix_crm_settings").map((call) => call.body as Row);
  };
  const held = world({ lock_named_hr_ids: [SECOND], lock_exempt_hr_ids: [NEW] });
  const [all] = await save(held, { mode: "everyone", named: [REP] });
  assert.deepEqual(Object.keys(all!).sort(), ["lock_mode", "updated_at", "updated_by_hr_id"], "🔴 everyone and off write the choice alone: his ticks and the people he let in stay");
  assert.deepEqual([row(held).lock_mode, all!.updated_by_hr_id], ["everyone", "SA-0001"]);
  await save(held, { mode: "off" });
  assert.deepEqual([row(held).lock_mode, row(held).lock_named_hr_ids, row(held).lock_exempt_hr_ids], ["off", [SECOND], [NEW]]);
  const [some] = await save(held, { mode: "named", named: [REP.toLowerCase(), SECOND, REP] });
  assert.deepEqual([some!.lock_mode, some!.lock_named_hr_ids, "lock_exempt_hr_ids" in some!], ["named", [REP, SECOND], false], "once each, as Phoenix writes an HR id, and who is let in is never touched");

  // What it refuses, with nothing written.
  for (const [body, said] of [
    [{ mode: "sometimes" }, /Reload the page/], [{}, /Reload the page/], [{ mode: "named" }, /Tick at least one/], [{ mode: "named", named: REP }, /Tick at least one/],
    [{ mode: "named", named: [LEFT] }, /holds no territory/], [{ mode: "named", named: ["DM-0007"] }, /holds no territory/], [{ mode: "named", named: [NEW] }, /let in without/],
  ] as const) {
    const refused = world({ lock_exempt_hr_ids: [NEW] });
    const calls = await inWorld(refused, async () => void (await assert.rejects(() => saveCrmLockSwitch(viewerOf(), body as Row), said)));
    assert.deepEqual(calls.filter((call) => call.kind !== "read"), [], JSON.stringify(body));
  }

  // 🔴 His press reaches the reps: the settings held in memory are dropped, so the next request of a rep is asked.
  const session = (hrId: string) => ({ hrId, loginId: "test.rep", role: "Medical Rep", source: "session" }) as AccessContext;
  await inWorld(world(), async () => {
    const asked = async (hrId: string) => (await resolvePhoenixCrmViewer(session(hrId))).crmLock !== undefined;
    assert.deepEqual([await asked(REP), await asked(SECOND)], [false, false]);
    await saveCrmLockSwitch(viewerOf(), { mode: "named", named: [REP] });
    assert.deepEqual([await asked(REP), await asked(SECOND)], [true, false], "chosen reps: the one he ticked");
    await saveCrmLockSwitch(viewerOf(), { mode: "everyone" });
    assert.deepEqual([await asked(REP), await asked(SECOND)], [true, true]);
    await saveCrmLockSwitch(viewerOf(), { mode: "off" });
    assert.deepEqual([await asked(REP), await asked(SECOND)], [false, false]);
  });
}

type Props = Record<string, unknown> & { children?: unknown };
type Draft = { mode: lockRules.CrmLockMode; named: readonly string[] };
type Screen = {
  CrmLockSwitch: unknown;
  crmLockChanged: (view: CrmLockSwitchView, draft: Draft | null) => boolean;
  crmLockSavedText: (view: CrmLockSwitchView) => { title: string; message: string };
};

/** The screen itself, drawn by React from its file, with every control it drew. */
function theScreen() {
  const realRequire = createRequire(import.meta.url);
  const { createElement } = realRequire("react") as { createElement: (type: unknown, props: unknown, ...children: unknown[]) => unknown };
  const { renderToStaticMarkup } = realRequire("react-dom/server") as { renderToStaticMarkup: (node: unknown) => string };
  const { outputText } = ts.transpileModule(readFileSync("src/components/phoenix-crm/crm-lock-switch.tsx", "utf8"), {
    compilerOptions: { esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const drawn: Array<{ kind: string; props: Props }> = [];
  const control = (kind: string) => (props: Props) => {
    drawn.push({ kind, props });
    const options = (props.options as Array<{ label: string; note: string }> | undefined)?.map((option) => `${option.label}: ${option.note}`).join(" | ");
    return createElement("div", null, props.title, props.actions, options, props.children);
  };
  const ui = Object.fromEntries(["CrmBlock", "CrmButton", "CrmCheck", "CrmChoice", "CrmPill", "CrmSearchField"].map((kind) => [kind, control(kind)]));
  const screen = {} as Screen;
  const modules: Record<string, unknown> = {
    "@/components/phoenix-crm/format": format, "@/components/phoenix-crm/ui": ui, "@/lib/phoenix-crm/lock-rules": lockRules, "@/lib/phoenix-crm/name-fold": nameFold, "@/lib/phoenix-crm/suspicious-paths": suspiciousPaths,
    "next/link": { __esModule: true, default: (props: Props) => createElement("a", { href: props.href }, props.children) },
  };
  new Function("require", "exports", outputText)((name: string) => modules[name] ?? realRequire(name), screen);
  const draw = (view: CrmLockSwitchView, draft: Draft | null, over: Props = {}) => {
    drawn.length = 0;
    const changes: Array<Draft | null> = [];
    const saves: Draft[] = [];
    const props = { busy: false, draft, locked: false, notice: null, onChange: (next: Draft | null) => changes.push(next), onSave: (next: Draft) => saves.push(next), view, ...over };
    const html = renderToStaticMarkup(createElement(screen.CrmLockSwitch, props)).replace(/<!-- -->/g, "").replaceAll("&#x27;", "'");
    return { changes, controls: [...drawn], html, of: (kind: string) => drawn.filter((entry) => entry.kind === kind).map((entry) => entry.props), saves };
  };
  return { draw, screen };
}

function runScreen(): void {
  const { draw, screen } = theScreen();
  const rep = (hrId: string, name: string, over: Partial<CrmLockRep> = {}): CrmLockRep => ({ hrId, name, territory: "North 1 · Anti Infective", named: false, letIn: false, ...over });
  const off: CrmLockSwitchView = { mode: "off", reps: [rep(REP, "Test Rep"), rep(SECOND, "Another Rep"), rep(NEW, "New Rep", { letIn: true })] };
  const words = (props: Props) => [props.children].flat(3).join("");

  // As it stands: off, nothing to press but the choice itself.
  const still = draw(off, null);
  assert.ok(still.html.includes("Off now") && still.html.includes("Everyone: All 3 reps who hold a territory"));
  assert.equal(still.of("CrmChoice")[0]!.value, "off");
  assert.equal(still.of("CrmButton").length, 0, "🔴 nothing to save until he chooses");
  assert.ok(!still.html.includes("Let in without it"), "off asks nobody, so nobody is let in without it");
  assert.ok(![REP, SECOND, NEW].some((hrId) => still.html.includes(hrId)), "names, never codes");

  // 🔴 A choice alone saves nothing: it only becomes what he may press.
  (still.of("CrmChoice")[0]!.onChange as (mode: string) => void)("everyone");
  assert.deepEqual([still.changes, still.saves], [[{ mode: "everyone", named: [] }], []]);

  const everyone = draw(off, { mode: "everyone", named: [] });
  assert.ok(everyone.html.includes("2 reps will be asked the next time they open Phoenix CRM"), "the one he let in is not counted");
  assert.ok(everyone.html.includes("Let in without it: New Rep") && everyone.html.includes('href="/admin/phoenix-crm/suspicious"'));
  const [turnOn, back] = everyone.of("CrmButton");
  assert.equal(words(turnOn!), "Turn it on for everyone");
  (turnOn!.onClick as () => void)();
  (back!.onClick as () => void)();
  assert.deepEqual([everyone.saves, everyone.changes], [[{ mode: "everyone", named: [] }], [null]]);

  // Chosen reps: ticked by name, and no save while nobody would be asked.
  const none = draw(off, { mode: "named", named: [] });
  assert.ok(none.html.includes("Tick at least one rep.") && none.html.includes("New Rep") && none.html.includes("let in without it"));
  assert.equal(none.of("CrmButton")[0]!.disabled, true);
  (none.of("CrmCheck")[0]!.onChange as (on: boolean) => void)(true);
  assert.deepEqual(none.changes, [{ mode: "named", named: [REP] }]);
  const one = draw(off, { mode: "named", named: [REP] });
  assert.ok(one.html.includes("1 rep chosen: Test Rep"));
  assert.deepEqual([words(one.of("CrmButton")[0]!), one.of("CrmButton")[0]!.disabled], ["Turn it on for 1 rep", false]);
  (one.of("CrmCheck")[0]!.onChange as (on: boolean) => void)(false);
  assert.deepEqual(one.changes, [{ mode: "named", named: [] }]);

  // On already: it says for how many, and off is one choice and one press away.
  const on: CrmLockSwitchView = { mode: "named", reps: off.reps.map((entry) => ({ ...entry, named: entry.hrId === REP })) };
  assert.ok(draw(on, null).html.includes("On now for 1 rep"));
  assert.equal(draw(on, null).of("CrmButton").length, 0);
  assert.equal(words(draw(on, { mode: "off", named: [REP] }).of("CrmButton")[0]!), "Turn it off");
  assert.deepEqual([screen.crmLockChanged(on, null), screen.crmLockChanged(on, { mode: "named", named: [REP] }), screen.crmLockChanged(on, { mode: "named", named: [SECOND] }), screen.crmLockChanged(off, { mode: "off", named: [REP] })], [false, false, true, false], "ticks count only while chosen reps is the choice");
  assert.match(screen.crmLockSavedText(on).title, /on for 1 rep/);
  assert.match(screen.crmLockSavedText({ ...on, mode: "off" }).title, /is off/);

  // While another save runs nothing here answers a press.
  const busy = draw(off, { mode: "named", named: [REP] }, { locked: true });
  (busy.of("CrmChoice")[0]!.onChange as (mode: string) => void)("everyone");
  (busy.of("CrmCheck")[0]!.onChange as (on: boolean) => void)(false);
  assert.deepEqual([busy.changes, busy.of("CrmButton").map((button) => button.disabled)], [[], [true, true]]);

  // A long list opens twelve at a time, with a way to the rest.
  const many: CrmLockSwitchView = { mode: "off", reps: Array.from({ length: 30 }, (_, at) => rep(`MR-${at}`, `Rep ${at}`)) };
  const long = draw(many, { mode: "named", named: ["MR-29"] });
  assert.equal(long.of("CrmCheck").length, 12);
  assert.ok(long.html.includes("Show all 30 reps") && long.html.includes("1 rep chosen: Rep 29"), "one he ticked further down is still named");
}

function runWiring(): void {
  const tab = stripComments(readFileSync("src/components/phoenix-crm/settings-tab.tsx", "utf8")).replace(/\r\n/g, "\n");
  assert.match(tab, /<CrmLockSwitch [^\n]*onSave=\{\(next\) => void saveLock\(next\)\} view=\{view\.lock\} \/>/);
  assert.ok(tab.includes('{ kind: "lock", ...next }'));
  assert.ok(tab.includes("(view !== null && crmLockChanged(view.lock, lockDraft))"), "leaving with a choice unsaved asks first");
  assert.match(tab, /setLockDraft\(null\);\s*setNotice\(\{ key: "lock", tone: "good", \.\.\.crmLockSavedText\(saved\.lock\) \}\)/, "🔴 it says what the server answered, never what he pressed");
}

export async function runPhoenixCrmLockSwitchTests(): Promise<void> {
  runRules();
  await runServer();
  runScreen();
  runWiring();
}
