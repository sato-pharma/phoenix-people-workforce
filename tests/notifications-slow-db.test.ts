import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { settleBellPulse } from "../src/lib/notifications/bell-pulse-settle.ts";
import { retryReadOnceOnTimeout } from "../src/lib/phoenix-crm/read-retry.ts";

/**
 * THE NOTIFICATIONS SURVIVE A SLOW DATABASE REPLY (owner, 18 Dec 2026: "Fix Notifications"). Three failures in the
 * error table: "Unable to load notifications." on 8 Dec 22:22 and 15 Dec 19:08 Cairo, both from the session pulse's
 * notices read, and "Unable to load notification settings." on 15 Dec 19:08, from the settings read itself.
 *
 * Pinned here:
 *   - a failed poll keeps the bell's list and its unread badge; only a failure before any list arrived shows the error;
 *   - the bell's own read (refresh, Try again, the landing band) and the settings read are tried once more on a timeout,
 *     through the shared `retryReadOnceOnTimeout` (its own rules: tests/read-timeout-retry.test.ts);
 *   - the session is resolved and the permission checked first, outside the retry;
 *   - a SAVE is never retried: marking read, clearing and saving preferences stay single calls;
 *   - the pulse itself is never retried: its next tick is the retry, and every open tab sends one.
 */
const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const between = (text: string, start: string, end?: string) => {
  const from = text.indexOf(start);
  assert.ok(from !== -1, `missing ${start}`);
  const to = end ? text.indexOf(end, from) : -1;
  return text.slice(from, to === -1 ? undefined : to);
};
const RETRY_IMPORT = 'import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";';

const timeout = () => Object.assign(new Error("Supabase request timed out."), { name: "AbortError" });

export async function runNotificationsSlowDbTests(): Promise<void> {
  // 1. The bell keeps a good list through a failed poll.
  const rows = [{ id: "a", isRead: false }];
  assert.deepEqual(settleBellPulse(false, { data: rows }), { kind: "list", data: rows }, "a list replaces what is shown");
  assert.deepEqual(settleBellPulse(true, { data: [] }), { kind: "list", data: [] }, "an empty list is a real answer");
  assert.deepEqual(
    settleBellPulse(true, { error: "notification_load_failed", message: "Unable to load notifications." } as { data?: unknown }),
    { kind: "keep" },
    "HEADLINE: a failed poll after a list has arrived keeps that list, with no error",
  );
  assert.deepEqual(settleBellPulse(false, {}), { kind: "error" }, "a failure before any list arrived still shows the error");

  const bell = source("src/components/layout/in-app-notifications-bell.tsx");
  const pulseEffect = between(bell, "subscribePulseNotices((notices) => {", "useDismissOnOutsideInteraction(");
  assert.match(pulseEffect, /settleBellPulse<InAppNotificationView>\(hasShownList, notices\)/, "the bell decides through settleBellPulse");
  assert.match(pulseEffect, /if \(outcome\.kind === "list"\) \{\s*hasShownList = true;/, "a list that arrived is remembered");
  assert.match(
    pulseEffect,
    /\} else if \(outcome\.kind === "error"\) \{\s*setError\("We couldn't load your notifications\."\);\s*setNotifications\(\[\]\);\s*\}/,
    "HEADLINE: the list is emptied only on the error outcome, never on keep",
  );

  // 2. The bell's own read is tried once more; its saves are not.
  {
    const path = "app/api/notifications/in-app/route.ts";
    const route = source(path);
    assert.ok(route.includes(RETRY_IMPORT), `${path}: uses the shared one-more-try rule`);
    const get = between(route, "export async function GET(", "export async function PATCH(");
    assert.match(
      get,
      /await retryReadOnceOnTimeout\(\(\) =>\s*limit === undefined \? listInAppNotificationsForViewer\(access\) : listInAppNotificationsForViewer\(access, limit\),\s*\)/,
      `HEADLINE: ${path}: the bell's list is tried once more on a timeout`,
    );
    assert.equal((get.match(/\blistInAppNotificationsForViewer\(/g) ?? []).length, 2, `${path}: and read nowhere outside the retry`);
    assert.ok(get.indexOf("await resolveAccessContext(request)") < get.indexOf("retryReadOnceOnTimeout("), `${path}: the session is resolved first`);
    const patch = between(route, "export async function PATCH(");
    assert.ok(!patch.includes("retryReadOnceOnTimeout"), "HEADLINE: marking read and clearing (saves) are never tried twice");
  }

  // 3. The settings read is tried once more; saving preferences is not.
  {
    const path = "app/api/notifications/settings/route.ts";
    const route = source(path);
    assert.ok(route.includes(RETRY_IMPORT), `${path}: uses the shared one-more-try rule`);
    const get = between(route, "export async function GET(", "export async function PATCH(");
    assert.match(
      get,
      /const data = await retryReadOnceOnTimeout\(\(\) => getNotificationSettings\(access\)\);/,
      `HEADLINE: ${path}: the settings are tried once more on a timeout`,
    );
    assert.equal((get.match(/\bgetNotificationSettings\(/g) ?? []).length, 1, `${path}: and read nowhere outside the retry`);
    assert.ok(
      get.indexOf('await assertPermission(access, "employee_profile", "read");') < get.indexOf("retryReadOnceOnTimeout("),
      `${path}: the permission is checked first, outside the retry`,
    );
    const patch = between(route, "export async function PATCH(");
    assert.ok(patch.includes("saveNotificationPreferences(") && !patch.includes("retryReadOnceOnTimeout"), "HEADLINE: saving preferences is never tried twice");
  }

  // 4. The pulse is never retried.
  assert.ok(!source("app/api/auth/pulse/route.ts").includes("retryReadOnceOnTimeout"), "HEADLINE: the 30 s poll is never tried twice");

  // The behaviour the routes rely on: a read that timed out once, then answered; and one that timed out twice.
  let reads = 0;
  const settings = await retryReadOnceOnTimeout(async () => {
    reads += 1;
    if (reads === 1) throw timeout();
    return { preferences: { inAppEnabled: true } };
  });
  assert.deepEqual(settings, { preferences: { inAppEnabled: true } }, "a timeout answered on the second try reaches the screen");
  assert.equal(reads, 2, "after exactly one more try");

  let calls = 0;
  await assert.rejects(
    retryReadOnceOnTimeout(async () => {
      calls += 1;
      throw timeout();
    }),
    /timed out/,
    "a second timeout still fails, to the screen's error and its Try again",
  );
  assert.equal(calls, 2, "never a third try");
}
