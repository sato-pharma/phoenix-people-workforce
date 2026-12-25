import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

import { placeWithoutMeasurements } from "../src/lib/phoenix-crm/server/blind-payloads.ts";
import { phoenixCrmRefusal } from "../src/lib/phoenix-crm/server/db.ts";
import { mapPlaceRow } from "../src/lib/phoenix-crm/server/list.ts";
import { fixDaysFromSign, releaseSignDays, setDaysFromSign } from "../src/lib/phoenix-crm/server/sign-timings.ts";
import * as signRules from "../src/lib/phoenix-crm/sign-timings-rules.ts";
import { fixedDaysOf, fixedDaysProblem, signMayWriteDays, SIGN_DAYS_FIXED_TEXT, timingsFromSign } from "../src/lib/phoenix-crm/sign-timings-rules.ts";
import type { PhoenixCrmSign, PhoenixCrmSignboardCheck } from "../src/lib/phoenix-crm/signboard-rules.ts";
import * as timingRules from "../src/lib/phoenix-crm/timings.ts";
import type { PhoenixCrmTiming } from "../src/lib/phoenix-crm/types.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, type Row, type Seen } from "./support/postgrest-stand-in.ts";

/**
 * The clinic's own sign gives its days, and they are fixed (owner, 25 Dec 2026).
 */

const [SUN, MON, TUE, WED, THU, FRI, SAT] = [0, 1, 2, 3, 4, 5, 6];
const SAT_TO_THU = [SAT, SUN, MON, TUE, WED, THU];
const NAME = "سامي كمال حافظ";

const at = (weekday: number, startMinute: number, endMinute: number | null = null, season: "normal" | "ramadan" = "normal"): PhoenixCrmTiming => ({
  weekday, startMinute, endMinute, season,
});
const sign = (over: Partial<PhoenixCrmSign>): PhoenixCrmSign => ({ box: null, kind: "medical", legibility: "clear", personNames: [NAME], placeNames: [], text: null, ...over });
const checkOf = (signs: PhoenixCrmSign[], verdict: PhoenixCrmSignboardCheck["verdict"] = "match") =>
  ({ attempts: 1, checkedAt: "2026-12-25T16:00:00.000Z", croppedFraction: 0, nameScore: 1, note: null, personNames: [], placeNames: [], reason: null, signText: null, signs, verdict }) as PhoenixCrmSignboardCheck;
const HIS = `دكتور ${NAME} المواعيد السبت والاثنين والاربعاء من ٥ الى ٨ مساء`;

function theSignWins() {
  const own = [at(SAT, 780, 900), at(TUE, 780, 900), at(FRI, 960, 1080), at(SAT, 1200, 1320, "ramadan")];
  const withHours = timingsFromSign(own, { days: [SAT, MON], fridayUnsaid: false, windows: [{ weekday: SAT, startMinute: 1020, endMinute: 1200 }, { weekday: MON, startMinute: 1020, endMinute: 1200 }] });
  assert.deepEqual(withHours, { days: [SAT, MON], hours: true, timings: [at(SAT, 1020, 1200), at(MON, 1020, 1200), at(SAT, 1200, 1320, "ramadan")] }, "his Tuesday and his hours go, his Ramadan hours stay");

  const daysOnly = timingsFromSign(own, { days: [SAT, MON], fridayUnsaid: false, windows: null });
  assert.deepEqual(daysOnly, { days: [SAT, MON], hours: false, timings: [at(SAT, 780, 900), at(MON, 780, 900), at(SAT, 1200, 1320, "ramadan")] }, "a new day takes the hours he keeps most days");

  const daily = timingsFromSign(own, { days: SAT_TO_THU, fridayUnsaid: true, windows: null });
  assert.deepEqual(daily?.days, [...SAT_TO_THU, FRI], "his own Friday does not contradict a plain daily");
  assert.deepEqual(daily?.timings.filter((timing) => timing.weekday === FRI), [at(FRI, 960, 1080)], "and keeps its hours");
  const dailyHours = timingsFromSign(own, { days: [SAT], fridayUnsaid: true, windows: [{ weekday: SAT, startMinute: 1020, endMinute: 1200 }] });
  assert.deepEqual([dailyHours?.days, dailyHours?.timings], [[SAT, FRI], [at(SAT, 1020, 1200), at(FRI, 960, 1080), at(SAT, 1200, 1320, "ramadan")]], "beside the sign's hours too");
  assert.equal(timingsFromSign([at(SAT, 1200, null, "ramadan")], { days: [SAT], fridayUnsaid: false, windows: null }), null, "no hours anywhere: nothing is written");
}

function whatStaysHis() {
  const saved = [at(SAT, 1020, 1200), at(MON, 1020, 1200)];
  const whole = { days: [SAT, MON], hours: true };
  const daysOnly = { days: [SAT, MON], hours: false };
  assert.equal(fixedDaysProblem([at(TUE, 600)], saved, null), null, "his own days are his");
  assert.equal(fixedDaysProblem([...saved, at(SAT, 1260, 1380, "ramadan")], saved, whole), null, "Ramadan stays open");
  assert.equal(fixedDaysProblem([at(SAT, 1020, 1200)], saved, whole), SIGN_DAYS_FIXED_TEXT, "a day cannot go");
  assert.equal(fixedDaysProblem([at(SAT, 960, 1200), at(MON, 1020, 1200)], saved, whole), SIGN_DAYS_FIXED_TEXT, "nor the sign's hours move");
  assert.equal(fixedDaysProblem([at(SAT, 960, 1200), at(MON, 1020, 1200)], saved, daysOnly), null, "hours the sign does not give are his");
  assert.match(String(fixedDaysProblem([at(SAT, 960, 1200)], saved, daysOnly)), /Monday/, "a day of the sign's needs its hours, by name");
  assert.equal(fixedDaysProblem([...saved, at(TUE, 960)], saved, daysOnly), SIGN_DAYS_FIXED_TEXT);

  assert.deepEqual(fixedDaysOf({ days: [1, 6], hours: true, how: "text" }), { days: [SAT, MON], hours: true });
  for (const none of [null, undefined, {}, { days: [] }, { released: true, photo_path: "a.jpg" }]) assert.equal(fixedDaysOf(none), null);
  assert.equal(signMayWriteDays(null, "a.jpg"), true);
  assert.equal(signMayWriteDays({ days: [6], how: "text", photo_path: "a.jpg" }, "a.jpg"), true, "a later reading may correct an earlier one");
  assert.equal(signMayWriteDays({ days: [6], how: "photo", photo_path: "a.jpg" }, "a.jpg"), false, "never a person who looked at that photo");
  assert.equal(signMayWriteDays({ released: true, photo_path: "a.jpg" }, "a.jpg"), false, "nor days the Super Admin gave back");
  assert.equal(signMayWriteDays({ released: true, photo_path: "a.jpg" }, "b.jpg"), true, "a new photo is a new sign");
  assert.doesNotMatch(SIGN_DAYS_FIXED_TEXT, /\b(rep|wrong|check|verif|reject|suspicious)/i, "golden rule #1: whose days they are, never that he was checked");
}

const PLACE = "11111111-1111-4111-8111-111111111111";
const COPY = "22222222-2222-4222-8222-222222222222";
const CUSTOMER = "33333333-3333-4333-8333-333333333333";
const OWN = [at(TUE, 780, 900)];
const placeRow = (over: Row = {}): Row => ({ id: PLACE, customer_id: CUSTOMER, status: "active", shared_place_id: null, point_source: "photo", photo_path: "a.jpg", timings: OWN, sign_timings: null, trusted_basis: null, ...over });

/** What `work` asked the database's one door to write, against the real client. */
async function writes(places: Row[], work: () => Promise<unknown>, listType = "PM"): Promise<{ answer: unknown; sent: Row[] }> {
  let answer: unknown;
  let sent: Row[] = [];
  await withPostgrestStandIn(
    { rpc: { phoenix_crm_set_sign_timings: () => ({ set: true }) }, tables: { phoenix_crm_customers: [{ id: CUSTOMER, list_type: listType, name: NAME }], phoenix_crm_places: places } },
    async (seen: Seen[]) => {
      answer = await work();
      sent = rpcCalls(seen, "phoenix_crm_set_sign_timings").map((call) => (call.body as { p: Row }).p);
    },
  );
  return { answer, sent };
}

async function theWriter() {
  const check = checkOf([sign({ text: HIS })]);
  const week = [at(SAT, 1020, 1200), at(MON, 1020, 1200), at(WED, 1020, 1200)];
  const mark = { days: [SAT, MON, WED], hours: true, how: "text", photo_path: "a.jpg" };
  const fix = () => fixDaysFromSign(PLACE, check);

  const first = await writes([placeRow()], fix);
  assert.equal(first.answer, "set");
  assert.deepEqual(first.sent, [{ actor_hr_id: "SYSTEM", expected_timings: OWN, place_id: PLACE, sign_timings: mark, timings: week }], "the sign's week, the mark, and the days it was worked out from");

  const copy = placeRow({ id: COPY, photo_path: null, point_source: "line_twin", trusted_basis: { kind: "line_twin", source_place_id: PLACE } });
  assert.deepEqual((await writes([placeRow(), copy], fix)).sent.map((sent) => sent.place_id), [PLACE, COPY], "the same clinic on another line's list follows");
  assert.deepEqual(await writes([placeRow({ sign_timings: mark, timings: week })], fix), { answer: "same", sent: [] }, "a second reading that says the same writes nothing");
  assert.deepEqual((await writes([placeRow()], fix, "AM")).sent, [], "a hospital account has no doctor's sign");
  assert.deepEqual((await writes([placeRow({ shared_place_id: COPY })], fix)).sent, [], "a customer seated in a building follows the building's timetable");
  assert.deepEqual((await writes([placeRow({ status: "retired" })], fix)).sent, []);
  assert.deepEqual((await writes([placeRow()], () => fixDaysFromSign(PLACE, checkOf([sign({ text: HIS })], "unjudged")))).sent, []);
  assert.deepEqual((await writes([placeRow({ sign_timings: { ...mark, how: "photo", days: [SUN] } })], fix)).sent, [], "a person's look at the photo stands");

  const seen = await writes([placeRow({ sign_timings: mark })], () =>
    setDaysFromSign({ actorHrId: "X-1", how: "photo", placeId: PLACE, sign: { days: [SUN], fridayUnsaid: false, windows: null } }));
  assert.deepEqual([seen.sent[0]?.actor_hr_id, (seen.sent[0]?.sign_timings as Row).how, (seen.sent[0]?.sign_timings as Row).days], ["X-1", "photo", [SUN]]);

  const released = await writes([placeRow({ sign_timings: mark, timings: week })], () => releaseSignDays({ actorHrId: "X-1", placeId: PLACE }));
  assert.deepEqual(released.sent[0]?.sign_timings, { photo_path: "a.jpg", released: true });
  assert.deepEqual(released.sent[0]?.timings, week, "the days stay as they are; only the lock goes");
  assert.deepEqual((await writes([placeRow()], () => releaseSignDays({ actorHrId: "X-1", placeId: PLACE }))).sent, []);
}

/** The form itself, drawn by React with the clinic's days fixed or not. */
function drawEditor(fixed: signRules.FixedDays | null, value: PhoenixCrmTiming[]): string {
  const realRequire = createRequire(import.meta.url);
  const { createElement } = realRequire("react") as { createElement: (type: unknown, props: unknown, ...children: unknown[]) => unknown };
  const { renderToStaticMarkup } = realRequire("react-dom/server") as { renderToStaticMarkup: (node: unknown) => string };
  const { outputText } = ts.transpileModule(readFileSync("src/components/phoenix-crm/timings-editor.tsx", "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const plain = (props: { children?: unknown; label?: string }) => createElement("div", null, props.label, props.children);
  const exported = {} as { TimingsEditor: unknown };
  const shim = (name: string) => {
    if (name === "@/lib/phoenix-crm/timings") return timingRules;
    if (name === "@/lib/phoenix-crm/sign-timings-rules") return signRules;
    if (name === "@/lib/utils") return { cn: (...parts: unknown[]) => parts.filter(Boolean).join(" ") };
    if (name === "@/components/phoenix-crm/ui") return { CrmButton: plain, CrmField: plain, CrmNote: plain, crmInputClassName: "" };
    if (name === "lucide-react") return { Plus: () => null, X: () => null };
    return realRequire(name);
  };
  new Function("require", "exports", outputText)(shim, exported);
  return renderToStaticMarkup(createElement(exported.TimingsEditor, { fixed, idPrefix: "t", onChange: () => undefined, value }));
}

function theForm() {
  const value = [at(SAT, 1020, 1200), at(MON, 1020, 1200)];
  const closed = (html: string, day: string) => new RegExp(`<button[^>]*aria-label="${day}"[^>]*disabled=""`).test(html) || new RegExp(`<button[^>]*disabled=""[^>]*aria-label="${day}"`).test(html);

  const his = drawEditor(null, value);
  assert.match(his, /aria-label="Remove Saturday/, "his own days can be removed");
  assert.match(his, /Normal hours/);
  assert.doesNotMatch(his, /own sign/);
  assert.equal(closed(his, "Tuesday"), false);

  const whole = drawEditor({ days: [SAT, MON], hours: true }, value);
  assert.doesNotMatch(whole, /aria-label="Remove /, "the sign's days have no remove button");
  assert.doesNotMatch(whole, /Normal hours/, "and no way to add to the ordinary week");
  assert.match(whole, /Days and hours from the clinic(&#x27;|')s own sign\./);
  assert.match(whole, /Ramadan hours/);
  assert.equal(closed(whole, "Tuesday"), false, "any day may carry a Ramadan hour");

  const daysOnly = drawEditor({ days: [SAT, MON], hours: false }, value);
  assert.match(daysOnly, /aria-label="Remove Saturday/, "the hours are his where the sign gives none");
  assert.deepEqual([closed(daysOnly, "Tuesday"), closed(daysOnly, "Monday")], [true, false], "only the sign's days can take hours");
}

function theDoors() {
  const row = mapPlaceRow({ id: PLACE, captured_at: "2026-12-25T10:00:00Z", lat: 30, lon: 31, sign_timings: { days: [6, 1], hours: true, how: "text" }, timings: [at(SAT, 1020)] });
  assert.deepEqual(row.fixedDays, { days: [SAT, MON], hours: true });
  assert.deepEqual(placeWithoutMeasurements(row).fixedDays, { days: [SAT, MON], hours: true }, "the rep's own copy says why he cannot change them");
  assert.equal(mapPlaceRow({ id: PLACE, captured_at: "2026-12-25T10:00:00Z", lat: 30, lon: 31, timings: [] }).fixedDays, null);
  assert.equal(phoenixCrmRefusal({ message: "phoenix_crm:sign_days_fixed" })?.message, SIGN_DAYS_FIXED_TEXT, "the database's refusal reaches him in the form's own words");

  const code = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
  const record = code("src/lib/phoenix-crm/server/signboard-check.ts").split("export async function recordPlaceSignboard(")[1]?.split("\nexport ")[0] ?? "";
  assert.match(record, /throwIfError\(error\);\s*await fixDaysFromSign\(placeId, check\);/, "every reading that is kept sets the days, the door's and the night's");
  const retake = code("src/lib/phoenix-crm/server/list.ts").split('"phoenix_crm_retake_place_signboard"')[1] ?? "";
  assert.match(retake.slice(0, 900), /await fixDaysFromSign\(placeId, kept\);/, "and the retaken photo's, which keeps its reading itself");
  assert.doesNotMatch(code("src/lib/phoenix-crm/sign-timings-rules.ts"), /import \{[^}]*\} from "@\/lib\/phoenix-crm\/(sign-timetable|signboard-rules)"/, "the rep's phone never downloads the reader of signs");
}

export async function runPhoenixCrmSignDaysTests(): Promise<void> {
  theSignWins();
  whatStaysHis();
  await theWriter();
  theForm();
  theDoors();
}
