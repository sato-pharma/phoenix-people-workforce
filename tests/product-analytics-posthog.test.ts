import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  POSTHOG_EU_API_HOST,
  buildPostHogOptions,
  mayCaptureEvents,
  mayRecordSession,
  resolvePostHogKey,
  roleProperties,
  scrubEventProperties,
  scrubUrl,
} from "../src/lib/analytics/product-analytics.ts";
import { stripComments } from "./support/comment-strip.ts";

const read = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

// PostHog (EU), item 28 of the owner's free-integrations list. The rules: a rep is never recorded or
// counted (Phoenix CRM golden rule #1), no personal data leaves, EU host only, and no key = nothing.
export function runProductAnalyticsPosthogTests() {
  // ── No key, no PostHog ──────────────────────────────────────────────────────────────────────────
  assert.equal(resolvePostHogKey({}), null, "no variable → nothing loads");
  assert.equal(resolvePostHogKey({ POSTHOG_PROJECT_KEY: "   " }), null, "a blank variable is no key");
  assert.equal(
    resolvePostHogKey({ POSTHOG_PROJECT_KEY: "phx_personalApiKey123456" }),
    null,
    "a personal API key (phx_) must never be handed to a browser",
  );
  assert.equal(resolvePostHogKey({ POSTHOG_PROJECT_KEY: " phc_abcDEF123456789 " }), "phc_abcDEF123456789");

  // ── The rep is blind: no events, no recording, anywhere ─────────────────────────────────────────
  assert.equal(mayCaptureEvents("Medical Rep"), false, "a rep's browser sends no event");
  assert.equal(mayCaptureEvents("HR Operations"), true);
  assert.equal(mayCaptureEvents("District Manager"), true);
  for (const path of ["/admin/employees", "/employee-portals/phoenix-crm", "/attendance"]) {
    assert.equal(mayRecordSession("Medical Rep", path), false, `a rep is never recorded, even on ${path}`);
  }
  const repOptions = buildPostHogOptions({ role: "Medical Rep", pathname: "/employee-portals" });
  assert.equal(repOptions.opt_out_capturing_by_default, true, "a rep is opted out before anything can be sent");
  assert.equal(repOptions.capture_pageview, false);
  assert.equal(repOptions.capture_pageleave, false);

  // ── No recording on any portal screen (every rep screen lives there), for anyone ────────────────
  assert.equal(mayRecordSession("District Manager", "/employee-portals/phoenix-crm/visits"), false);
  assert.equal(mayRecordSession("Super Admin", "/employee-portals"), false);
  assert.equal(mayRecordSession("HR Operations", "/employee/outstation"), false);
  assert.equal(mayRecordSession("HR Operations", "/admin/employees"), true, "an HR admin screen may be recorded");
  assert.equal(mayRecordSession("HR Operations", "/employee-portalsx"), true, "a prefix match is by whole segment");

  // ── The options: EU host, no person profiles, no autocapture, masked recordings, recording off ──
  const options = buildPostHogOptions({ role: "HR Operations", pathname: "/admin" });
  assert.equal(options.api_host, "https://eu.i.posthog.com");
  assert.equal(POSTHOG_EU_API_HOST, "https://eu.i.posthog.com");
  assert.equal(options.person_profiles, "never", "no person profile is ever created");
  assert.equal(options.autocapture, false, "autocapture carries the clicked text, often a person's name");
  assert.equal(options.disable_session_recording, true, "recording starts only where this module allows it");
  assert.equal(options.session_recording.maskAllInputs, true);
  assert.equal(options.session_recording.maskTextSelector, "*", "every text in a recording is masked");
  assert.equal(options.mask_all_text, true);
  assert.equal(options.opt_out_capturing_by_default, false);

  // ── URLs are page shapes: no IDs, no query, no hash ─────────────────────────────────────────────
  assert.equal(scrubUrl("https://phoenix-hr.satopharma.com/admin/employees/B-10?tab=pay#x"), "https://phoenix-hr.satopharma.com/admin/employees/:id");
  assert.equal(scrubUrl("/admin/employees/CN-0013/payroll"), "/admin/employees/:id/payroll");
  assert.equal(scrubUrl("/recruitment/candidates/3f2b8c1e-1d2a-4b5c-9e8f-0123456789ab"), "/recruitment/candidates/:id");
  assert.equal(scrubUrl("/org/AA"), "/org/:id", "the CEO's code is an ID too");
  assert.equal(scrubUrl("/x/someone%40satopharma.com"), "/x/:id", "an e-mail in a path is removed");
  assert.equal(scrubUrl("/x/01012345678"), "/x/:id", "a phone in a path is removed");
  assert.equal(scrubUrl("/x/29801011234567"), "/x/:id", "a national ID in a path is removed");
  assert.equal(scrubUrl("/x/%D8%A3%D8%AD%D9%85%D8%AF"), "/x/:id", "an Arabic name in a path is removed");
  assert.equal(scrubUrl("/leave-management/requests"), "/leave-management/requests", "plain route words stay");

  // ── Event properties: personal fields dropped, URLs shaped ──────────────────────────────────────
  const scrubbed = scrubEventProperties({
    $current_url: "https://x.test/admin/employees/B-10?q=Ahmed",
    $pathname: "/admin/employees/B-10",
    $referrer: "https://x.test/hr/people/CN-0001",
    $el_text: "Ahmed Ali",
    $ip: "1.2.3.4",
    $set: { name: "Ahmed" },
    email: "a@b.c",
    phone: "0100",
    utm_source: "mail",
    phoenix_role: "HR Operations",
  });
  assert.equal(scrubbed.$current_url, "https://x.test/admin/employees/:id");
  assert.equal(scrubbed.$pathname, "/admin/employees/:id");
  assert.equal(scrubbed.$referrer, "https://x.test/hr/people/:id");
  for (const key of ["$el_text", "$ip", "$set", "email", "phone", "utm_source"]) {
    assert.equal(key in scrubbed, false, `${key} never leaves the browser`);
  }
  assert.equal(scrubbed.phoenix_role, "HR Operations", "the role is a seat, not a person, and it stays");
  assert.deepEqual(roleProperties(null), { phoenix_role: "Unknown" });

  // ── The browser side: no identify, scrub on every event, no US host anywhere ────────────────────
  const component = stripComments(read("src/components/analytics/product-analytics.tsx"));
  assert.ok(!/\.identify\s*\(/.test(component), "no identify(): events stay anonymous");
  assert.ok(/before_send/.test(component) && /scrubEventProperties\(/.test(component), "every event is scrubbed before it is sent");
  assert.ok(/mayCaptureEvents\(role\)/.test(component), "before_send drops a rep's events as a second fence");
  assert.ok(/import\("posthog-js"\)/.test(component), "the library loads on first use, never in the main bundle");
  for (const file of ["src/lib/analytics/product-analytics.ts", "src/components/analytics/product-analytics.tsx", "src/lib/security/content-security-policy.ts", "next.config.ts"]) {
    const source = read(file);
    assert.ok(!/us\.i\.posthog\.com|us-assets\.i\.posthog\.com|app\.posthog\.com/.test(source), `${file} names the EU host only`);
  }
  for (const file of ["src/lib/security/content-security-policy.ts", "next.config.ts"]) {
    const source = read(file);
    assert.ok(/connect-src[^"`]*https:\/\/eu\.i\.posthog\.com/.test(source), `${file} lets the EU host receive events`);
  }

  // ── Both shells mount it, with the key read on the server ───────────────────────────────────────
  for (const layout of ["app/(admin)/layout.tsx", "app/employee-portals/layout.tsx"]) {
    const source = stripComments(read(layout));
    assert.ok(
      /<ProductAnalytics projectKey=\{resolvePostHogKey\(\)\} role=\{access\.role \?\? null\} \/>/.test(source),
      `${layout} mounts PostHog with the server-read key and the viewer's role`,
    );
  }
}
