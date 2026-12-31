#!/usr/bin/env node
// Run a TypeScript file in this repo with the flags it always needs, and without node's warning noise.
//
//   node scripts/run-ts.mjs scripts/owner-ops.ts --dry-run          same as the long form below
//   node scripts/run-ts.mjs --env scripts/owner-ops.ts              also loads .env.local (PRODUCTION)
//
//   node scripts/run-ts.mjs tests/kpi-rules.test.ts [more …]        runs the test(s) in the file, PASS or FAIL
//   node scripts/run-ts.mjs [--env] -e '<code>' [args]              a line of code, `@/…` imports and await allowed
//   node scripts/run-ts.mjs --import <file.mjs> <file.ts> [args]    one more loader before the file
//
// A test, a line of code and one more loader are here since 26 Dec 2026: without them the long form was still
// typed 965 times in a week. The long form it replaces, typed 1,022 times in 87 sessions in the two weeks to 19 Dec 2026, 190 of
// them piped through `grep -v ExperimentalWarning`:
//   node --experimental-strip-types --experimental-specifier-resolution=node \
//     --import ./tests/register-alias-loader.mjs [--env-file=.env.local] <file.ts> [args]
// It works from any folder (it runs the script at this checkout's root, as the long form needed), passes stdin, stdout and stderr
// straight through, and exits with the script's own code. Account: docs/repeat-audit-2026-12-19.md.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The node arguments for `argv` (this script's own arguments). Throws a usage message when it has no file. */
export function nodeArgs(argv, root = ROOT) {
  const args = [...argv];
  const flags = [
    '--experimental-strip-types',
    '--experimental-specifier-resolution=node',
    '--disable-warning=ExperimentalWarning',
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
    '--import',
    pathToFileURL(path.join(root, 'tests', 'register-alias-loader.mjs')).href,
  ];
  for (let flag; (flag = args[0]) === '--env' || flag === '--import'; ) {
    args.shift();
    if (flag === '--env') flags.push(`--env-file=${path.join(root, '.env.local')}`);
    else if (args[0]) flags.push('--import', /^file:/.test(args[0]) ? args.shift() : pathToFileURL(path.resolve(args.shift())).href);
  }
  if (args[0] === '-e' && args[1]) {
    const [, code, ...rest] = args;
    return [...flags, '--input-type=module', '-e', code, ...(rest.length ? ['--', ...rest] : [])];
  }
  if (!args[0] || args[0].startsWith('-')) {
    throw new Error("usage: node scripts/run-ts.mjs [--env] [--import <file.mjs>] <file.ts> [args …] | <file.test.ts …> | -e '<code>' [args …]");
  }
  if (/\.test\.tsx?$/.test(args[0])) {
    const other = args.find((a) => !/\.test\.tsx?$/.test(a));
    if (other) throw new Error(`run-ts: a test file takes no arguments, only more test files; not "${other}"`);
    return [...flags, path.join(root, 'scripts', 'lib', 'run-one-test.mjs'), ...args.map((f) => path.resolve(f))];
  }
  const [file, ...rest] = args;
  return [...flags, path.resolve(file), ...rest];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let args;
  try {
    args = nodeArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  const envFile = args.find((a) => a.startsWith('--env-file='));
  if (envFile && !fs.existsSync(envFile.slice('--env-file='.length))) {
    console.error(`run-ts: ${envFile.slice('--env-file='.length)} does not exist`);
    process.exit(2);
  }
  // The alias loader resolves `@/…` from the checkout, so the script runs at its root, as the long form did.
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: ROOT });
  process.exit(result.status ?? 1);
}
