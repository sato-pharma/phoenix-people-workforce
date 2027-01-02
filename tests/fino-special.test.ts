import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { specialAllowed, specialTarget, type SpecialAccountRow } from "../src/lib/fino/special-access.ts";
import { SPECIAL_EDITION } from "../src/lib/fino/special-dialogue.ts";
import { SPECIAL_ACTIONS, SPECIAL_GESTURES, SPECIAL_MOTIONS } from "../src/lib/fino/special-motion.ts";
import { friendlyFino, specialClock, specialDialogue, specialMemory, specialPick, specialSensitivePath } from "../src/lib/fino/special-state.ts";
import { GET } from "../app/api/fino/special/route.ts";
import { createSessionToken, phoenixSessionCookieName } from "../src/lib/auth/session-token.ts";
import { specialEditionFor } from "../src/lib/fino/special-server.ts";
import { DEV_AUTH_ENV, withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

/** Invented, like every id here: whose edition it is stands in the server's settings alone. */
const FIXTURE_HR_ID = "QA-0901";

export async function runFinoSpecialTests() {
  const viewer: AccessContext = { hrId: FIXTURE_HR_ID.toLowerCase(), loginId: "fixture-assigned-immutable-login", role: "Training Manager", source: "session", scope: "self" };
  const row: SpecialAccountRow = { hr_id: FIXTURE_HR_ID, login_id: viewer.loginId!, role: viewer.role, is_active: true, is_test_persona: false };
  const allowed = (change: Partial<AccessContext> = {}, rows: SpecialAccountRow[] = [row], target = specialTarget({ edition: "true", hrId: FIXTURE_HR_ID })) => specialAllowed(target, { ...viewer, ...change }, rows);
  assert.equal(allowed(), true, "real session and unique primary key mapping");
  assert.equal(allowed({ hrId: "qa-0999", loginId: "fixture-other-account" }), false);
  assert.equal(allowed({ hrId: "fixture-owner", loginId: "fixture-owner-login", role: "Super Admin" }), false);
  assert.equal(allowed({ role: "Super Admin" }), false);
  assert.equal(allowed({ role: "CEO" }), false);
  assert.equal(allowed({ loginId: "fixture-similar-name" }), false);
  assert.equal(allowed({}, []), false, "missing account map");
  assert.equal(allowed({ source: "guest" }), false);
  assert.equal(allowed({ loginId: null }), false);
  assert.equal(allowed({ source: "dev-header" }), false, "spoofed headers cannot activate it");
  assert.equal(allowed({ source: "system" }), false);
  assert.equal(allowed({ seatView: {} as AccessContext["seatView"] }), false);
  assert.equal(allowed({ testPersona: { loginId: "fixture-mirror", mirrorsHrId: FIXTURE_HR_ID } }), false);
  assert.equal(allowed({}, [row, { ...row, login_id: "fixture-duplicate" }]), false);
  assert.equal(allowed({}, [{ ...row, is_active: false }]), false);
  assert.equal(allowed({}, [{ ...row, is_test_persona: true }]), false);
  assert.equal(allowed({}, [{ ...row, is_test_persona: null }]), false, "ambiguous persona status fails closed");
  assert.equal(allowed({}, [{ ...row, role: "Manager" }]), false);
  assert.equal(allowed({}, [{ ...row, hr_id: "QA-0999" }]), false);
  assert.equal(allowed({}, [row], null), false, "emergency disable");
  assert.equal(specialTarget({ edition: "true", hrId: ` ${FIXTURE_HR_ID} ` }), FIXTURE_HR_ID.toLowerCase());
  assert.equal(specialTarget({ edition: "false", hrId: FIXTURE_HR_ID }), null, "the id alone turns on nothing");
  assert.equal(specialTarget({ hrId: FIXTURE_HR_ID }), null);
  for (const hrId of [undefined, "", "  ", "%", "QA_0901", "QA%"]) assert.equal(specialTarget({ edition: "true", hrId }), null, "the switch alone turns on nobody's, and no pattern stands for an id");
  assert.equal(specialAllowed(null, { ...viewer, hrId: null }, [{ ...row, hr_id: null }]), false, "an unset id never matches an account with none");

  // The repository is public: no file of the edition names anybody by an HR id.
  const own = ["app/api/fino/special/route.ts", ...readdirSync("src/lib/fino").filter((f) => f.startsWith("special-")).map((f) => `src/lib/fino/${f}`)];
  assert.ok(own.length >= 7);
  for (const file of own) assert.doesNotMatch(readFileSync(file, "utf8"), /\b[A-Z]{1,3}-\d{2,4}\b/, `${file} names an employee`);

  const dialog = Object.values(SPECIAL_EDITION.dialogues).flat();
  assert.ok(dialog.length >= 250);
  assert.equal(new Set(dialog).size, dialog.length);
  assert.equal(SPECIAL_EDITION.rare.length, 20);
  assert.equal(new Set(SPECIAL_EDITION.rare.map(s => s.animation)).size, 20);
  assert.equal(Object.keys(SPECIAL_MOTIONS).length, 50);
  const scenes = [...SPECIAL_EDITION.opening, ...SPECIAL_EDITION.firstClick, ...SPECIAL_EDITION.secondClick, ...SPECIAL_EDITION.reunion, ...SPECIAL_EDITION.rare];
  assert.equal(new Set(scenes.map(s => s.id)).size, scenes.length);
  const allLines = [...dialog, ...scenes.flatMap(s => s.after ? [s.line, s.after] : [s.line])];
  assert.equal(allLines.length, 341);
  assert.equal(new Set(allLines).size, allLines.length);
  assert.equal(new Set(Object.values(SPECIAL_MOTIONS).map(m => JSON.stringify(m))).size, 50);
  for (const id of [...scenes.map(s => s.animation), ...SPECIAL_GESTURES, ...SPECIAL_ACTIONS]) assert.ok(SPECIAL_MOTIONS[id], `missing motion: ${id}`);
  const engine = readFileSync("src/components/fino/fino-engine.js", "utf8");
  const bodies = /const BODY = \{([\s\S]*?)\n    \}/.exec(engine)?.[1] ?? "";
  const feels = /const FEEL = \{([\s\S]*?)\n  \};/.exec(engine)?.[1] ?? "";
  for (const motion of Object.values(SPECIAL_MOTIONS)) {
    for (const [pose, duration] of motion.frames ?? []) {
      assert.ok(bodies.includes(`"${pose}":`), `unavailable body: ${pose}`);
      assert.ok(duration > 0);
    }
    if (motion.feel) assert.ok(feels.includes(`${motion.feel}:`), `unavailable face film: ${motion.feel}`);
  }
  const today = specialMemory({ story: "playing", day: "2027-01-01", spoken: 7, recent: ["hide"], muted: true }, "2027-01-01");
  assert.equal(today.story, "complete", "an interrupted introduction is never repeated after a reload");
  assert.equal(today.spoken, 6);
  assert.equal(today.muted, true);
  assert.equal(specialDialogue(SPECIAL_EDITION, today, 9), undefined);
  const tomorrow = specialMemory(today, "2027-01-02");
  assert.equal(tomorrow.spoken, 0);
  assert.equal(tomorrow.story, "complete");
  assert.equal(tomorrow.muted, true);
  assert.equal(specialPick([{ id: "first" }, { id: "second" }], ["first"], () => 0)?.id, "second");
  const clock = specialClock(() => 0);
  for (let i = 0; i < 2400; i++) assert.equal(clock(false), null, "paused time never accumulates");
  for (let i = 0; i < 44; i++) assert.equal(clock(true), null);
  assert.equal(clock(true), "gesture");
  assert.equal(friendlyFino("خلاص يا فينو"), true);
  assert.equal(friendlyFino("متزعلش"), true);
  assert.equal(friendlyFino("خلاص يا فينو، هات المرتب"), false, "never intercept a real question");
  for (const path of ["/admin/payroll", "/admin/employee-directory", "/admin/expenses", "/employee-portals/payslips", "/hr/employees", "/hr/employees/record-gaps", "/hr/offers", "/hr/resignations", "/hr/cv-database", "/hr/cv-lookup", "/recruitment/candidates", "/hr/new-hire-mailboxes"]) assert.equal(specialSensitivePath(path), true, path);
  for (const path of ["/admin/dashboard", "/hr/admin/hr-command-center", "/hr/hr-calendar", "/employee-portals"]) assert.equal(specialSensitivePath(path), false, path);

  // These are source contracts, not a claim that a real session or browser was exercised.
  const route = readFileSync("app/api/fino/start/route.ts", "utf8");
  assert.match(route, /force-dynamic/);
  assert.match(route, /return special \? \{ \.\.\.start, special \} : start/);
  assert.match(readFileSync("src/lib/fino/http.ts", "utf8"), /Cache-Control.*no-store/);
  const server = readFileSync("src/lib/fino/special-server.ts", "utf8");
  assert.match(server, /import "server-only"/);
  assert.match(server, /allowRecentCopy: false/);
  assert.match(server, /\.ilike\("hr_id", target\)\.limit\(2\)/);
  assert.doesNotMatch(engine, /special-dialogue|special-access/);
  assert.match(readFileSync("src/components/fino/fino-host.tsx", "utf8"), /fino:session-ended/);
  assert.match(readFileSync("src/lib/auth/sign-out-client.ts", "utf8"), /fino:session-ended/);
  assert.match(engine, /delete START\.special/);
  // Exercise the actual signed-cookie and PostgREST mapping path using a network stand-in.
  const makeAccount = (hrId: string, login: string): Row => ({
    hr_id: hrId, login_id: login, role: viewer.role, is_active: true, is_test_persona: false, session_version: 1,
  });
  const target = makeAccount(FIXTURE_HR_ID, viewer.loginId!);
  const other = makeAccount("QA-0999", "fixture-unrelated-login");
  let serial = 0;
  async function signedCheck(account: Row, mapping: Row[], expected: boolean, enabled = true, hrId = FIXTURE_HR_ID) {
    const sid = `fino-special-fixture-${++serial}`;
    const expires = () => new Date(Date.now() + 3600000).toISOString();
    const hr = String(account.hr_id), login = String(account.login_id);
    await withPostgrestStandIn({ tables: { app_auth_users: mapping, audit_logs: [], app_error_events: [] }, rpc: {
      phx_auth_session_bundle: () => ({ app_session: { id: sid, hr_id: hr, login_id: login, role: viewer.role, session_version: 1, created_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), absolute_expires_at: expires(), idle_expires_at: expires(), revoked_at: null }, auth_user: account, employee: { employment_status: "active", last_working_date: null }, employee_key: hr, employee_lookup_failed: false }),
    } }, async (seen) => {
      const token = createSessionToken({ loginId: login, hrId: hr, role: viewer.role, sessionId: sid, sessionVersion: 1, maxAgeSeconds: 600 });
      const req = new Request("http://localhost:3000/api/fino/special", { headers: { cookie: `${phoenixSessionCookieName}=${token}` } });
      const response = await GET(req);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), { allowed: expected });
      const payload = await specialEditionFor({ ...viewer, loginId: login, hrId: hr.toLowerCase() }, req);
      assert.equal(Boolean(payload), expected, "only the verified signed account has a payload");
      assert.ok(seen.every(entry => entry.kind !== "outbound"), "no external network");
      const spoof = await GET(new Request("http://localhost:3000/api/fino/special", { headers: { host: "localhost:3000", origin: "http://localhost:3000", "x-phoenix-role": viewer.role, "x-phoenix-hr-id": FIXTURE_HR_ID } }));
      const spoofBody = await spoof.json();
      assert.ok(spoof.status === 401 || (spoof.status === 200 && spoofBody.allowed === false));
      assert.equal(spoof.headers.get("cache-control"), "no-store");
      const guest = await GET(new Request("http://localhost:3000/api/fino/special", { headers: { cookie: `${phoenixSessionCookieName}=invalid` } }));
      assert.equal(guest.status, 401);
      assert.equal(guest.headers.get("cache-control"), "no-store");
    }, { env: { ...DEV_AUTH_ENV, PHOENIX_AUTH_SECRET: "synthetic-fino-special-session-test-key", PHOENIX_FINO_SPECIAL_EDITION: String(enabled), PHOENIX_FINO_SPECIAL_HR_ID: hrId } });
  }
  await signedCheck(target, [target, other], true);
  await signedCheck(other, [target, other], false);
  await signedCheck(target, [], false);
  await signedCheck(target, [target, { ...target, login_id: "fixture-duplicate-mapping" }], false);
  await signedCheck(target, [target], false, false);
  await signedCheck(target, [target], false, true, "");
  console.log(`Fino special edition: ${dialog.length} spontaneous and ${allLines.length} total unique dialogue lines, ${Object.keys(SPECIAL_MOTIONS).length} motion compositions, ${SPECIAL_EDITION.rare.length} rare scenes; 20 synthetic account decisions passed.`);
  console.log("Signed-session route: six mapping/config variants, each with cookie, spoofed-header, invalid-cookie and no-store checks passed.");
}
