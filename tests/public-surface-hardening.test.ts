import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { systemAssets } from "../src/config/system-settings.ts";
import type { AccessContext } from "../src/lib/auth/permissions.ts";
import type { SingleFlightEntry } from "../src/lib/crm/ttl-single-flight.ts";
import { callerMayReadEmailHealthDetail, publicEmailHealthBody } from "../src/lib/email/email-health-access.ts";
import { CHRISTMAS_MENU_LOGO } from "../src/lib/theme/season.ts";
import {
  WORKFLOW_REGISTRY_AUDIT_TTL_MS,
  cachedWorkflowRegistryAudit,
  type WorkflowRegistryAudit,
} from "../src/lib/workflow-registry/audit-cache.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE PUBLIC, UNAUTHENTICATED SURFACE ANSWERS LESS AND COSTS LESS (26 Oct 2026 deep audit, lane D).
 *
 *  - /api/readyz no longer asks Postgres for an exact count of an append-only table on every poll,
 *    and reads the workflow registry at most once a minute — and never keeps a failed read.
 *  - No response carries `X-Powered-By: Next.js`.
 *  - The picture resizer opens Phoenix's own pictures in public/brand and nothing else (31 Dec 2026).
 *  - /api/health/email tells an anonymous caller only { status, timestamp }; the full report (which
 *    mail variables are set, whether mail is diverted to the test inboxes, the provider chain) needs
 *    the cron secret or a signed-in system administrator.
 */

/** /api/readyz: a bounded existence read, and a registry audit cached on success only. */
export async function checkReadyzProbeLoad(): Promise<void> {
  const readyz = stripComments(readFileSync("app/api/readyz/route.ts", "utf8"));

  assert.doesNotMatch(
    readyz,
    /count:\s*["']exact["']/,
    "🔴 /api/readyz asks for an exact count again. The probe is public and polled through every deploy; an exact count makes Postgres count the whole app_error_events table per call. Read one id instead.",
  );
  assert.match(
    readyz,
    /\.from\("app_error_events"\)\s*\.select\("id"\)\s*\.limit\(1\)/,
    "the readiness DB ping must be a bounded existence read: select one id, limit 1",
  );
  assert.match(
    readyz,
    /withDeadline\(\s*cachedWorkflowRegistryAudit\(auditWorkflowRegistryModules\)/,
    "🔴 /api/readyz reads the workflow registry on every call again — it must go through cachedWorkflowRegistryAudit, still inside withDeadline",
  );

  // The cache itself, on an injected clock.
  const store = new Map<string, SingleFlightEntry<WorkflowRegistryAudit>>();
  let clock = 1_000;
  const now = () => clock;
  let loads = 0;
  let failNext = false;
  const load = async (): Promise<WorkflowRegistryAudit> => {
    loads += 1;
    if (failNext) {
      failNext = false;
      throw new Error("database restarting");
    }
    return { loaded: ["leave"], skipped: [] };
  };

  assert.equal(WORKFLOW_REGISTRY_AUDIT_TTL_MS, 60_000, "the registry audit is kept for one minute");

  await cachedWorkflowRegistryAudit(load, now, store);
  assert.equal(loads, 1, "the first probe reads the registry");

  clock += WORKFLOW_REGISTRY_AUDIT_TTL_MS - 1;
  await cachedWorkflowRegistryAudit(load, now, store);
  assert.equal(loads, 1, "🔴 a probe inside the minute must reuse the last successful audit, not re-read the table");

  clock += 1;
  await cachedWorkflowRegistryAudit(load, now, store);
  assert.equal(loads, 2, "a probe after the minute reads the registry again");

  // A failed read is never kept: the very next probe reads again, even inside the minute.
  clock += WORKFLOW_REGISTRY_AUDIT_TTL_MS;
  failNext = true;
  await assert.rejects(cachedWorkflowRegistryAudit(load, now, store), /database restarting/);
  assert.equal(loads, 3);
  const afterFailure = await cachedWorkflowRegistryAudit(load, now, store);
  assert.equal(loads, 4, "🔴 a failed registry read was kept — a cache never keeps a failed read");
  assert.deepEqual(afterFailure.loaded, ["leave"]);

  // Probes that arrive together share one read.
  clock += WORKFLOW_REGISTRY_AUDIT_TTL_MS;
  await Promise.all([
    cachedWorkflowRegistryAudit(load, now, store),
    cachedWorkflowRegistryAudit(load, now, store),
    cachedWorkflowRegistryAudit(load, now, store),
  ]);
  assert.equal(loads, 5, "concurrent probes share one registry read");
}

/** next.config.ts: no X-Powered-By header on any response. */
export function checkPoweredByHeaderOff(): void {
  const config = stripComments(readFileSync("next.config.ts", "utf8"));
  assert.match(
    config,
    /\bpoweredByHeader:\s*false\b/,
    "🔴 next.config.ts must set poweredByHeader: false — otherwise every response names the framework (X-Powered-By: Next.js)",
  );
}

/** /api/health/email: an anonymous caller gets the verdict only; the detail needs the cron secret or a Super Admin. */
export async function checkEmailHealthDetailGate(): Promise<void> {
  const guest = { role: "Employee", scope: "self" } as Pick<AccessContext, "role" | "scope">;
  const superAdmin = { role: "Super Admin", scope: "system" } as Pick<AccessContext, "role" | "scope">;
  const ceo = { role: "CEO", scope: "company" } as Pick<AccessContext, "role" | "scope">;

  let cronCalls = 0;
  const deps = (who: Pick<AccessContext, "role" | "scope">, cronOk = false) => ({
    cronAuthorized: () => {
      cronCalls += 1;
      return cronOk;
    },
    resolveAccess: async () => who,
  });
  const anonymous = new Request("https://phoenix.test/api/health/email");
  const withBearer = new Request("https://phoenix.test/api/health/email", { headers: { authorization: "Bearer x" } });

  assert.equal(await callerMayReadEmailHealthDetail(anonymous, deps(guest)), false, "🔴 an anonymous caller must not read the email health detail");
  assert.equal(cronCalls, 0, "an anonymous poll is not a cron call — the cron guard (which logs every refusal) is never asked");
  assert.equal(await callerMayReadEmailHealthDetail(withBearer, deps(guest, true)), true, "the cron secret reads the detail");
  assert.equal(await callerMayReadEmailHealthDetail(withBearer, deps(guest, false)), false, "🔴 a wrong bearer reads nothing");
  assert.equal(await callerMayReadEmailHealthDetail(anonymous, deps(superAdmin)), true, "a signed-in Super Admin reads the detail");
  assert.equal(await callerMayReadEmailHealthDetail(anonymous, deps(ceo)), false, "🔴 only a system administrator reads the detail, not every senior role");
  assert.equal(
    await callerMayReadEmailHealthDetail(anonymous, {
      cronAuthorized: () => false,
      resolveAccess: async () => {
        throw new Error("Forbidden: session revoked");
      },
    }),
    false,
    "a session that cannot be resolved is not an administrator",
  );

  const leaky = {
    checks: [{ name: "RESEND_API_KEY", present: false }],
    forceTesting: true,
    status: "degraded",
    timestamp: "2026-10-26T10:00:00.000Z",
  };
  assert.deepEqual(
    Object.keys(publicEmailHealthBody(leaky)).sort(),
    ["status", "timestamp"],
    "🔴 the anonymous answer carries status and timestamp and nothing else",
  );

  const route = stripComments(readFileSync("app/api/health/email/route.ts", "utf8"));
  assert.match(route, /export async function GET\(request: Request\)/, "the route reads the request to decide who is asking");
  assert.match(
    route,
    /callerMayReadEmailHealthDetail\(request, \{\s*cronAuthorized: \(req\) => assertCronAuthorized\(req, "health\/email"\) === null,\s*resolveAccess: resolveAccessContext,\s*\}\)/,
    "🔴 the detail is gated on the shared cron guard or the caller's resolved session",
  );
  assert.match(
    route,
    /if \(!detail\) \{\s*return NextResponse\.json\(publicEmailHealthBody\(\{ status, timestamp \}\), init\);\s*\}/,
    "🔴 a caller without the detail right gets the public body before any detail reaches a response",
  );
  assert.match(route, /status: degraded \? 503 : 200/, "every caller keeps the 200 / 503 a monitor polls for");
  assert.match(route, /"cache-control": "no-store"/, "no cache keeps an administrator's full report for the next caller");
}

/** Every .tsx under a folder. */
function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) tsxFiles(full, out);
    else if (entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

/** The opening tag that starts at `from`: up to the first `>` outside braces and quotes. */
function openingTag(source: string, from: number): string {
  let depth = 0;
  let quote = "";
  for (let i = from; i < source.length; i += 1) {
    const c = source[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (c === ">" && depth === 0) return source.slice(from, i + 1);
  }
  throw new Error("an <Image> tag never closes");
}

/** The addresses a `src` can take, or null for one this test cannot read. */
function brandAddresses(src: string): (string | null)[] {
  const expression = src.replace(/^\{([\s\S]*)\}$/, "$1").trim();
  const choice = /^[^?"]+\?\s*([^:]+?)\s*:\s*([\s\S]+)$/.exec(expression);
  if (choice) return [...brandAddresses(choice[1]), ...brandAddresses(choice[2])];
  const asset = /^systemAssets\.(\w+)$/.exec(expression)?.[1];
  if (asset) return [(systemAssets as Record<string, string>)[asset] ?? null];
  if (expression === "CHRISTMAS_MENU_LOGO") return [CHRISTMAS_MENU_LOGO];
  return [/^"([^"]*)"$/.exec(expression)?.[1] ?? null];
}

/** next.config.ts: the resizer opens public/brand only, and every picture a screen sends it lives there. */
export function checkPictureResizerOpensOnlyBrandPictures(): void {
  // The config cannot be imported here (it reads __dirname), so its one `images` value is read out of it.
  const config = stripComments(readFileSync("next.config.ts", "utf8"));
  const written = [...config.matchAll(/^ {2}images:\s*(\{[\s\S]*?\}),?$/gm)];
  assert.equal(written.length, 1, "🔴 next.config.ts must name what the picture resizer may open, once: with no `images` list it takes any address on this site");
  const images = new Function(`return (${written[0][1]});`)() as { localPatterns?: unknown };
  assert.deepEqual(
    images,
    { localPatterns: [{ pathname: "/brand/**", search: "" }] },
    "🔴 the picture resizer is public and works in the web server's memory: it opens public/brand and nothing else. Draw any other picture with `unoptimized` instead of widening this list",
  );

  // Next.js's own matcher, so this reads what the server will really answer.
  const { hasLocalMatch } = createRequire(import.meta.url)("next/dist/shared/lib/match-local-pattern.js") as {
    hasLocalMatch: (patterns: unknown, address: string) => boolean;
  };
  const opens = (address: string) => hasLocalMatch(images.localPatterns, address);

  for (const refused of [
    "/api/employees/AB-1/photo",
    "/api/hiring-documents/files",
    "/assets/picture.png",
    "/icon.png",
    "/brand/../api/employees/AB-1/photo",
    "/brand/phoenix-bird-icon.png?v=2",
    "/brandx/picture.png",
  ]) {
    assert.equal(opens(refused), false, `🔴 the picture resizer opens ${refused}`);
  }

  const resized: string[] = [];
  for (const file of [...tsxFiles("app"), ...tsxFiles("src")]) {
    const raw = readFileSync(file, "utf8");
    if (!/next\/(?:legacy\/)?image/.test(raw)) continue;
    const source = stripComments(raw);
    assert.doesNotMatch(source, /next\/legacy\/image|\bgetImageProps\b/, `${file}: draw a picture with <Image> from next/image, the one form this test reads`);
    if (!/from\s+["']next\/image["']/.test(source)) continue;
    assert.match(source, /import Image from ["']next\/image["']/, `${file}: import it as Image, or this test cannot see its pictures`);

    for (const match of source.matchAll(/<Image(?=[\s/>])/g)) {
      const tag = openingTag(source, match.index);
      if (/\sunoptimized(?=[\s/>]|=\{true\})/.test(tag)) continue;
      const src = /\ssrc=("[^"]*"|\{[^{}]*\})/.exec(tag)?.[1] ?? "";
      for (const address of brandAddresses(src)) {
        assert.ok(
          address !== null && opens(address),
          `🔴 ${file}: this picture goes through the resizer, which refuses it, so the screen shows a broken picture. Add \`unoptimized\`, or use a picture in public/brand: src=${src}`,
        );
        assert.ok(existsSync(join("public", address)), `${file}: public${address} does not exist`);
        resized.push(address);
      }
    }
  }
  assert.ok(resized.includes(systemAssets.iconLogo), "the scan must find the menu's own logo, or it read nothing");
  assert.ok(resized.includes(CHRISTMAS_MENU_LOGO), "the scan must read both sides of a choice between two pictures");
}

export async function runPublicSurfaceHardeningTests(): Promise<void> {
  await checkReadyzProbeLoad();
  checkPoweredByHeaderOff();
  checkPictureResizerOpensOnlyBrandPictures();
  await checkEmailHealthDetailGate();
}
