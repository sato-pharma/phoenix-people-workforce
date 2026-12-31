import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { registerFailedLoginAttempt } from "../src/lib/auth/audit.ts";
import { rpcCalls, withPostgrestStandIn, writesTo } from "./support/postgrest-stand-in.ts";

// Deeper audit finding G: recordLoginAttempt failures (both the failed-login and
// successful-login paths in registerFailedLoginAttempt / clearFailedLoginState) were
// swallowed with a bare .catch(() => undefined) — a DB blip there could silently
// undercount the IP-based rate-limit signal isLoginRateLimited reads, with no trace
// anywhere it happened. Behavior is unchanged (still resolves to undefined either way);
// this only adds error-table visibility into a failure that was previously invisible.
export async function runAuthAuditHardeningTests() {
  const source = readFileSync("src/lib/auth/audit.ts", "utf8");


  assert.doesNotMatch(
    source,
    /await recordLoginAttempt\(\{[\s\S]*?\}\)\.catch\(\(\) => undefined\);/,
    "recordLoginAttempt failures must not be swallowed without logging",
  );

  const failedLoginMatches = [...source.matchAll(/await recordLoginAttempt\(\{[\s\S]*?success: false,\s*\}\)\.catch\(\(error: unknown\) => \{\s*logError\("recordLoginAttempt failed to record a failed login", \{ labels: \{ event: "record_login_attempt_failed", component: "auth", context: "recordLoginAttempt\.failed" \}, error \}\);\s*\}\);/g)];
  assert.equal(failedLoginMatches.length, 1, "the failed-login recordLoginAttempt call must log its error through logError");

  const successLoginMatches = [...source.matchAll(/await recordLoginAttempt\(\{[\s\S]*?success: true,\s*\}\)\.catch\(\(error: unknown\) => \{\s*logError\("recordLoginAttempt failed to record a successful login", \{ labels: \{ event: "record_login_attempt_failed", component: "auth", context: "recordLoginAttempt\.success" \}, error \}\);\s*\}\);/g)];
  assert.equal(successLoginMatches.length, 1, "the successful-login recordLoginAttempt call must log its error through logError");

  // Wrong passwords sent at the same moment: the count is raised by the database in one step, never
  // read here and written back (which counted twelve as three on staging, 23 Dec 2026).
  await withPostgrestStandIn(
    {
      rpc: { phx_register_failed_login: () => 1 },
      tables: {
        app_auth_users: [{ failed_login_attempts: 9, hr_id: "ZZ-1", is_active: true, last_failed_login_at: new Date().toISOString(), locked_until: null, login_id: "ZZ-1" }],
        auth_login_attempts: [],
      },
    },
    async (seen) => {
      await registerFailedLoginAttempt({ ip: "192.0.2.1", loginId: "zz-1" });
      assert.deepEqual(
        rpcCalls(seen, "phx_register_failed_login").map((call) => call.body),
        [{ p_lock_minutes: 30, p_login_id: "ZZ-1", p_max_failures: 10, p_window_minutes: 15 }],
        "HEADLINE: one failed sign-in is one call that counts it, with the policy's own limits",
      );
      assert.equal(writesTo(seen, "app_auth_users").length, 0, "HEADLINE: the count is never written back from here");
      assert.equal(writesTo(seen, "auth_login_attempts").length, 1, "and the attempt keeps its own row, which the lockout also reads");
    },
  );
}
