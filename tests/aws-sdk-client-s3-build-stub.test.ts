// The stand-in for `@aws-sdk/client-s3` that keeps `next build` working.
//
// WHY THIS EXISTS. #1001 pinned exceljs's unzipper to 0.12 for GHSA-2756-j7rr-9464. unzipper 0.12
// names `@aws-sdk/client-s3` inside `Open.s3_v3`, exceljs is bundled in production, and this repo does
// not install the S3 client, so main's build failed on 8 Dec 2026 with "Module not found: Can't
// resolve '@aws-sdk/client-s3'" and every deploy was held. A pull request never builds, so nothing
// before the merge could see it. next.config.ts now aliases the name to
// src/lib/build-stubs/aws-sdk-client-s3.ts. This test pins the three things that alias depends on:
//   1. the alias in next.config.ts names a file that exists;
//   2. that file exports every name the INSTALLED unzipper asks the S3 client for, so an unzipper
//      upgrade that asks for one more goes red here instead of on main's build;
//   3. each export throws a clear error when used, so the stand-in can never silently do nothing.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import * as stub from "@/lib/build-stubs/aws-sdk-client-s3";

const repoRoot = process.cwd();

function aliasTargetInNextConfig(): string {
  const config = readFileSync(path.join(repoRoot, "next.config.ts"), "utf8");
  const match = config.match(/"@aws-sdk\/client-s3":\s*"([^"]+)"/);
  assert.ok(match, "next.config.ts must alias @aws-sdk/client-s3 under turbopack.resolveAlias");
  assert.match(config, /turbopack:\s*\{\s*resolveAlias:\s*\{[^}]*"@aws-sdk\/client-s3"/, "the alias must sit in turbopack.resolveAlias, which `next build` reads");
  return match[1];
}

function namesUnzipperAsksFor(): string[] {
  const requireFromExceljs = createRequire(createRequire(path.join(repoRoot, "package.json")).resolve("exceljs/package.json"));
  const openFile = path.join(path.dirname(requireFromExceljs.resolve("unzipper/package.json")), "lib", "Open", "index.js");
  const source = readFileSync(openFile, "utf8");
  const names = new Set<string>();
  for (const match of source.matchAll(/const\s*\{([^}]+)\}\s*=\s*require\(\s*['"]@aws-sdk\/client-s3['"]\s*\)/g)) {
    for (const name of match[1].split(",")) names.add(name.trim().split(":")[0].trim());
  }
  return [...names].filter(Boolean);
}

export async function runAwsSdkClientS3BuildStubTests(): Promise<void> {
  const target = aliasTargetInNextConfig();
  assert.ok(existsSync(path.join(repoRoot, target)), `the alias target ${target} must exist, or \`next build\` fails again`);
  assert.equal(path.normalize(target), path.normalize("./src/lib/build-stubs/aws-sdk-client-s3.ts"));

  const asked = namesUnzipperAsksFor();
  assert.ok(asked.length > 0, "the installed unzipper no longer asks for @aws-sdk/client-s3 — the alias and this stand-in can go");
  for (const name of asked) {
    assert.equal(typeof (stub as Record<string, unknown>)[name], "function", `the stand-in must export ${name}, which unzipper asks the S3 client for`);
  }

  for (const [name, Command] of Object.entries(stub)) {
    assert.throws(
      () => new (Command as new () => unknown)(),
      /@aws-sdk\/client-s3 is not installed: Phoenix does not read zip files from Amazon S3/,
      `${name} must throw a clear error, never act as a working S3 command`,
    );
  }
}
