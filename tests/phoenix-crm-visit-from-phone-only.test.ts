import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { CRM_LOCKED_CODE } from "../src/lib/phoenix-crm/lock-rules.ts";
import { buildOrgIndex, heldManagerSeats, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import { resolvePhoenixCrmViewer, territoryForFocusPush, territoryForRepWrite, territoryForValidation, territoryForVisit, type PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { crmLockForPage, startCrmOpening } from "../src/lib/phoenix-crm/server/crm-lock.ts";
import { logManagerVisit } from "../src/lib/phoenix-crm/server/manager-visits.ts";
import { forgetPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { saveVisit } from "../src/lib/phoenix-crm/server/visits.ts";
import { COMPUTER_VALIDATION_REFUSED, COMPUTER_VISIT_REFUSED, isComputer } from "../src/lib/phoenix-crm/visit-device-rules.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// ────────────────────────────────────────────────────────────────────────────────────────────────
// A visit is logged from a phone or a tablet, never from a computer (owner, 26 Dec 2026). A phone in "Desktop site" calls
// itself a computer, and seven reps log all their visits that way: the touch screen is what tells the two apart.
// ────────────────────────────────────────────────────────────────────────────────────────────────

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const CHROMEBOOK = "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Safari/605.1.15";
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const TABLET = "Mozilla/5.0 (Linux; Android 14; TB311FU) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/604.1";

const REP = "MR-0412";
const MANAGER = "DM-0007";
const seat = (over: Partial<OrgSeat>): OrgSeat =>
  ({ seatId: "SEAT-R", parentSeatId: "SEAT-D", tier: "REP", path: ["SEAT-D", "SEAT-R"], occupantHrId: REP, lineCode: "AI", lineName: "Anti Infective", areaName: "North 1", regionName: null, seatLabel: null, ...over }) as OrgSeat;
const SEAT = seat({});
const SEATS = [SEAT, seat({ seatId: "SEAT-D", parentSeatId: null, tier: "DM", path: ["SEAT-D"], occupantHrId: MANAGER })];
const ORG = buildOrgIndex(SEATS);

const viewerOf = (over: Partial<PhoenixCrmViewer> = {}) =>
  ({
    access: { loginId: "test.rep" }, hrId: REP, role: "Medical Rep", isSuperAdmin: false, isSfeManager: false, isTestPersona: false, basis: "tree", canCreate: true, canApprove: false, canUpdate: false,
    org: ORG, config: { lineRollout: [], settings: {} }, cairoToday: "2026-12-26", visitDay: "2026-12-26", openLines: new Set(["AI"]), ownTerritories: [SEAT], waitingTerritories: [], scopeTerritories: [SEAT],
    waitingScopeTerritories: [], managerSeats: [], productManagers: [], trainingManagers: [], ...over,
  }) as unknown as PhoenixCrmViewer;
const manager = viewerOf({ hrId: MANAGER, role: "District Manager", ownTerritories: [], managerSeats: heldManagerSeats(ORG, MANAGER) });

/** The browser a save comes from, as Next hands its headers to the server. */
function from<T>(userAgent: string, ask: () => T): T {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external.js");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external.js");
  const { RequestCookies } = require("next/dist/server/web/spec-extension/cookies.js");
  const headers = new Headers({ "user-agent": userAgent });
  return workAsyncStorage.run({ route: "/api/phoenix-crm/visits" }, () => workUnitAsyncStorage.run({ cookies: new RequestCookies(headers), headers, phase: "action", type: "request" }, ask));
}

function runTheRule(): void {
  const devices: Array<[string, string | null, boolean | null, boolean]> = [
    ["Windows", WINDOWS, false, true],
    ["a Windows laptop with a touch screen", WINDOWS, true, true],
    ["Windows, a page opened before the rule", WINDOWS, null, true],
    ["a Chromebook with a touch screen", CHROMEBOOK, true, true],
    ["a Mac", MAC, false, true],
    ["a Linux computer", LINUX, false, true],
    ["an iPhone", IPHONE, true, false],
    ["an iPad", IPAD, true, false],
    ["an Android phone", ANDROID, true, false],
    ["an Android tablet", TABLET, true, false],
    ["a phone whose browser denies its touch screen", ANDROID, false, false],
    ["🔴 an iPhone or iPad in Desktop site calls itself a Mac", MAC, true, false],
    ["🔴 an Android phone in Desktop site calls itself Linux", LINUX, true, false],
    ["🔴 the same phone, a page opened before the rule", LINUX, null, false],
    ["the same iPad, a page opened before the rule", MAC, null, false],
    ["no browser at all", null, false, false],
  ];
  for (const [what, userAgent, touchScreen, computer] of devices) assert.equal(isComputer({ touchScreen, userAgent }), computer, what);
}

async function runTheSaves(): Promise<void> {
  const world: StandIn = { tables: {} };
  const answer = async (save: () => Promise<unknown>): Promise<string> => {
    try {
      await save();
    } catch (error) {
      return (error as Error).message;
    }
    return "saved";
  };
  const screen = (touchScreen?: boolean) => (touchScreen === undefined ? {} : { touchScreen });
  const visit = (viewer: PhoenixCrmViewer, agent: string, touchScreen?: boolean) =>
    answer(() => from(agent, () => saveVisit(viewer, { id: "11111111-1111-4111-8111-111111111111", seatId: "SEAT-R", ...screen(touchScreen) }, "browser")));
  const own = (viewer: PhoenixCrmViewer, agent: string, touchScreen?: boolean) => answer(() => from(agent, () => logManagerVisit(viewer, { clientRef: "own-visit-1", ...screen(touchScreen) })));

  const read = await withPostgrestStandIn(world, async () => {
    assert.equal(await visit(viewerOf(), WINDOWS, false), COMPUTER_VISIT_REFUSED, "🔴 a rep's visit from a computer");
    assert.equal(await visit(viewerOf(), WINDOWS), COMPUTER_VISIT_REFUSED, "🔴 and from a page that says nothing about its screen");
    assert.equal(await visit(viewerOf(), MAC, false), COMPUTER_VISIT_REFUSED, "a Mac");
    assert.equal(await visit(manager, WINDOWS, false), COMPUTER_VISIT_REFUSED, "🔴 a manager's visit with his rep");
    assert.equal(await own(manager, WINDOWS, false), COMPUTER_VISIT_REFUSED, "🔴 and his own single visit");
  });
  assert.equal(read.length, 0, "refused before a row is read or written, and nobody is told");

  await withPostgrestStandIn(world, async () => {
    for (const [what, agent, touch] of [["a phone", ANDROID, true], ["an iPad in Desktop site", MAC, true], ["a phone in Desktop site", LINUX, true], ["the same, from an older page", LINUX, undefined]] as const) {
      const said = [await visit(viewerOf(), agent, touch), await own(manager, agent, touch)];
      assert.ok(!said.includes(COMPUTER_VISIT_REFUSED) && !said.includes("saved"), `🔴 ${what} gets as far as the form's own questions: ${said.join(" / ")}`);
    }
    // A TEST account is never refused a visit (owner, 13 Dec 2026).
    assert.notEqual(await visit(viewerOf({ isTestPersona: true }), WINDOWS, false), COMPUTER_VISIT_REFUSED);
  });
}

/** While Phoenix CRM opens with a fingerprint, a computer is not asked for one, and saves neither a visit nor a validation. */
async function runTheLock(): Promise<void> {
  const world: StandIn = {
    tables: {
      phoenix_crm_settings: [{ id: 1, grade_targets: {}, lock_mode: "everyone", lock_named_hr_ids: [], lock_exempt_hr_ids: [] }],
      phoenix_crm_line_rollout: [{ line_code: "AI", opens_on: "2026-10-01" }],
      au_v_org_tree: SEATS.map(
        (entry): Row => ({
          seat_id: entry.seatId, parent_seat_id: entry.parentSeatId, seat_tier: entry.tier, path: entry.path, occupant_hr_id: entry.occupantHrId, line_code: entry.lineCode, line_name: entry.lineName, area_name: entry.areaName,
        }),
      ),
      employees: [REP, MANAGER].map((hrId) => ({ hr_id: hrId, full_name: `Test ${hrId}`, status: "active" })),
      app_auth_users: [],
    },
  };
  const access = { hrId: REP, loginId: "test.rep", role: "Medical Rep", source: "session" } as AccessContext;
  const on = async (agent: string) => {
    let page: unknown = "none";
    const viewers: PhoenixCrmViewer[] = [];
    forgetPhoenixCrmConfig();
    try {
      await withPostgrestStandIn(world, () =>
        from(agent, async () => {
          page = await crmLockForPage(access);
          viewers.push(await resolvePhoenixCrmViewer(access));
        }),
      );
    } finally {
      forgetPhoenixCrmConfig();
    }
    return { page, viewer: viewers[0]! };
  };

  const computer = await on(WINDOWS);
  assert.equal(computer.page, null, "the list and the plan open on a computer as they always did");
  assert.equal(territoryForRepWrite(computer.viewer, "SEAT-R", false).seat.seatId, "SEAT-R", "and are saved from it");
  assert.equal(territoryForFocusPush(computer.viewer, "SEAT-R").seat.seatId, "SEAT-R");
  assert.throws(() => territoryForVisit(computer.viewer, "SEAT-R", false), { message: COMPUTER_VISIT_REFUSED }, "🔴 a colleague's phone that calls itself a computer saves no visit");
  assert.throws(() => territoryForValidation(computer.viewer, "SEAT-R", false), { message: COMPUTER_VALIDATION_REFUSED }, "🔴 nor a validation");
  // The same sign-in on a phone gets as far as the address it is on; on a computer there is nothing to open.
  const press = (onComputer: boolean) => startCrmOpening({ ...computer.viewer, crmLock: { sid: "sign-in-1", openedAt: null, onComputer } }, new Request("https://elsewhere.example.net/api/phoenix-crm/lock"), {});
  await assert.rejects(() => press(false), /company's own address/);
  await assert.rejects(() => press(true), /already open/, "🔴 and makes no key on it");

  for (const [what, agent] of [["a phone", ANDROID], ["🔴 a phone in Desktop site", LINUX], ["an iPad in Desktop site", MAC]] as const) {
    const phone = await on(agent);
    assert.deepEqual(phone.page, { openUntil: null }, `${what} is asked for the fingerprint`);
    const doors = { territoryForVisit, territoryForRepWrite, territoryForValidation, territoryForFocusPush };
    for (const [name, door] of Object.entries(doors)) assert.throws(() => door(phone.viewer, "SEAT-R", false), (error: { code?: string }) => error.code === CRM_LOCKED_CODE, `${what}: ${name}`);
  }
}

function runTheScreens(): void {
  const code = (path: string) => stripComments(readFileSync(path, "utf8")).replace(/\r\n/g, "\n");
  const form = code("src/components/phoenix-crm/visit-log-form.tsx");
  const single = code("src/components/phoenix-crm/manager-single-visits.tsx");
  const visits = code("src/components/phoenix-crm/visits-tab.tsx");
  // 🔴 Without it a Mac or a Linux computer is never told from a phone, and nothing would be refused there.
  assert.match(form, /const body = \{[^\n]*touchScreen: hasTouchScreen\(\) \};/, "the rep's visit says whether the screen is a touch screen");
  assert.match(single, /touchScreen: hasTouchScreen\(\),\n\s*test,\n\s*\};/, "and so does a manager's own");
  // Read before anything is typed, never after it; a test account is not told what does not apply to it.
  for (const screen of [single, visits]) assert.match(screen, /const phoneOnly = useOnComputer\(\) && !test;/);
  assert.match(visits, /if \(phoneOnly && \(step\.name !== "start" \|\| canSetDayActivity === false\)\) \{/, "whatever road led to Add visit");
  assert.match(visits, /visitsOpen=\{!dayOnly && !phoneOnly\}/, "the day's own record stays on a computer, the visits go");
  assert.match(visits, /const formWanted = !phoneOnly && /, "and the visit form is not read for nothing");
  assert.match(single, /logging && !phoneOnly \?/);
  assert.match(single, /!phoneOnly && !customer\.logged/);
  assert.match(single, /logging \|\| phoneOnly \? null/);
}

export async function runPhoenixCrmVisitFromPhoneOnlyTests(): Promise<void> {
  runTheRule();
  await runTheSaves();
  await runTheLock();
  runTheScreens();
}
