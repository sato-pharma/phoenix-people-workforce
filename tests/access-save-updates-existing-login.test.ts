import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

/**
 * USERS & ACCESS SAVES AN EXISTING LOGIN WITH AN UPDATE, NEVER AN UPSERT.
 *
 * app_auth_users.password_hash is NOT NULL (since the 9 May 2026 auth repair), and the payload an
 * edit builds carries no password_hash. PostgreSQL checks NOT NULL on an upsert's INSERT half before
 * ON CONFLICT can turn it into an update, so every save of an existing login was refused with 23502:
 * no screen edit saved between 9 May and 5 Dec 2026 (the last is 2 May), and it surfaced on 5 Dec
 * when the owner asked for Anti Infective's Senior Product Manager to be given the Product Manager
 * role. The save rolled itself back each time, so nothing was half-written — it simply never saved.
 *
 * These checks read upsertAccessUserCore with its comments stripped, so the explanation above it
 * cannot stand in for the code.
 */
export function runAccessSaveUpdatesExistingLoginTests() {
  const code = stripComments(readFileSync("src/lib/admin/access-control.ts", "utf8"));
  const start = code.indexOf("async function upsertAccessUserCore(");
  assert.notEqual(start, -1, "upsertAccessUserCore must still exist in access-control.ts");
  const end = code.indexOf("catch (mutationError)", start);
  assert.notEqual(end, -1, "upsertAccessUserCore must still end its live write in a compensating catch");
  const liveWrite = code.slice(start, end);

  assert.match(
    liveWrite,
    /existing\s*\?\s*await supabase\s*\.from\("app_auth_users"\)\s*\.update\(payload\)\s*\.eq\("login_id", loginId\)/,
    "an existing login must be saved with update(payload).eq(\"login_id\", loginId) — an upsert without password_hash is refused by the NOT NULL column",
  );

  const upserts = liveWrite.match(/\.from\("app_auth_users"\)\s*\.upsert\(payload/g) ?? [];
  assert.equal(
    upserts.length,
    1,
    "only the new-login branch may upsert app_auth_users (its payload carries the new password_hash)",
  );
  assert.ok(
    liveWrite.indexOf(".update(payload)") < liveWrite.indexOf(".upsert(payload"),
    "the update must be the existing-login branch of the ternary and the upsert the new-login branch",
  );

  assert.match(
    liveWrite,
    /if \(!writtenRows\?\.length\) throw new Error\(/,
    "a save that touched no row must fail loudly, never report the login saved",
  );
}
