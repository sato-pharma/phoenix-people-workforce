#!/usr/bin/env node
// AI evals — run the promptfoo suite in evals/ ON DEMAND: are the support bot's answers and the CV reads as
// good as they were? Never in CI, never in the required checks (docs/testing.md, "AI evals").
//
//   node scripts/ai-evals.mjs                       every case, through promptfoo (pinned below)
//   node scripts/ai-evals.mjs --filter-pattern cv-  the vetted promptfoo flags below pass straight through;
//   node scripts/ai-evals.mjs -- --any-promptfoo-flag   anything after a bare -- goes to promptfoo unjudged
//   node scripts/ai-evals.mjs --case cv-ar-accountant   one case, without promptfoo: the answer and each check
//   node scripts/ai-evals.mjs --list                the case ids
//
// promptfoo is NOT a dependency (it is large, with native parts): it is fetched on demand at one exact version.
//
// 🔴 THE EVAL WRITES NOTHING. The child process gets the AI keys (OPENAI_*, ANTHROPIC_*, AI_PROVIDER, from
// this environment or .env.local) and NO database address or key, plus PHOENIX_TEST_SUITE=1 and NODE_ENV=test
// so the AI telemetry and the error log stay silent. The provider refuses to run without all three.

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

// This script's own flags, then the promptfoo eval flags it passes through: a misspelt one is refused, never
// ignored. Anything after a bare `--` goes to promptfoo unjudged.
refuseUnknownFlags({
  entry: import.meta.url,
  hints: ["node scripts/ai-evals.mjs --list   the case ids", "node scripts/ai-evals.mjs -- <flag>   hands any other promptfoo flag through"],
  known: ["--case", "--list", "--run-case", "--filter-pattern", "--filter-first-n", "--filter-failing", "--filter-metadata", "-o", "--output", "--repeat", "--verbose", "-j", "--max-concurrency", "--no-table", "--table-cell-max-length"],
  name: "ai-evals",
});

export const PROMPTFOO_VERSION = "0.128.0";
export const EVAL_CONFIG = "evals/promptfooconfig.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The names of the AI settings the one door reads — and the only ones taken from .env.local. */
export function isAiSettingName(name) {
  return /^(OPENAI_|ANTHROPIC_)[A-Z0-9_]+$/.test(name) || name === "AI_PROVIDER";
}

/** Names that could reach the database, send a message or trace a call: never handed to the eval. */
export function isWithheldName(name) {
  return /SUPABASE|DATABASE_URL|POSTGRES|^PG[A-Z]*$|RESEND|TELEGRAM|LANGFUSE|SMTP|RAILWAY|CRON_SECRET|SERVICE_ROLE/i.test(name);
}

/**
 * KEY=value lines, quotes off; comments and blanks skipped.
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseEnvFile(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[match[1]] = value;
  }
  return out;
}

/**
 * The environment the eval runs in: this one with everything withheld taken out, the AI keys, the quiet flags.
 * @param {Record<string, string | undefined>} base
 * @param {Record<string, string>} envFile
 * @returns {Record<string, string>}
 */
export function evalChildEnv(base, envFile) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const [name, value] of Object.entries(base)) if (!isWithheldName(name) && value !== undefined) env[name] = value;
  for (const [name, value] of Object.entries(envFile)) if (isAiSettingName(name) && value && !env[name]) env[name] = value;
  env.PHOENIX_TEST_SUITE = "1";
  env.NODE_ENV = "test";
  env.PROMPTFOO_DISABLE_TELEMETRY = "1";
  env.PROMPTFOO_DISABLE_UPDATE = "1";
  // The repo's .ts files load as ES modules without a "type" field; say nothing about it on every case.
  env.NODE_OPTIONS = [base.NODE_OPTIONS, "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON"].filter(Boolean).join(" ");
  return env;
}

function readEnvLocal() {
  const file = path.join(REPO_ROOT, ".env.local");
  return existsSync(file) ? parseEnvFile(readFileSync(file, "utf8")) : {};
}

/** One argument as a Windows command line needs it: quoted when it holds a space or a quote. */
export function quoteForShell(arg) {
  return /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

function run(command, args, env, shell = false) {
  return new Promise((resolve) => {
    // Through a shell (npx is a .cmd on Windows) the line is built here, quoted — never an argument list,
    // which Node concatenates unescaped (DEP0190).
    const child = shell
      ? spawn([command, ...args].map(quoteForShell).join(" "), { cwd: REPO_ROOT, env, shell: true, stdio: "inherit" })
      : spawn(command, args, { cwd: REPO_ROOT, env, stdio: "inherit" });
    child.on("exit", (code) => resolve(code ?? 1));
    child.on("error", (error) => {
      console.error(`ai-evals: could not start ${command}: ${error.message}`);
      resolve(1);
    });
  });
}

/**
 * One case, straight through the provider, in the child this script starts (`--run-case`, internal): the
 * answer, then each check with its reason. 1 when a check failed. A file, never `node -e`: an inline module
 * makes the CV reader's worker thread an ES module too, and its CommonJS source then cannot `require`.
 */
async function runOneCase(id) {
  const { EVAL_CASES, runEvalCase } = await import("../evals/providers/phoenix-door.mjs");
  const caseDef = EVAL_CASES.get(id);
  if (!caseDef) {
    console.error(`ai-evals: no case ${JSON.stringify(id)} — see --list.`);
    return 2;
  }
  const answer = await runEvalCase(id);
  console.log(JSON.stringify(answer, null, 2));
  let failed = 0;
  for (const check of caseDef.assert) {
    const result = check(answer);
    if (!result.pass) failed += 1;
    console.log(`${result.pass ? "PASS" : "FAIL"} ${check.name} — ${result.reason}`);
  }
  console.log(failed ? `${failed} of ${caseDef.assert.length} checks failed` : `all ${caseDef.assert.length} checks passed`);
  return failed ? 1 : 0;
}

async function main(argv) {
  const childIndex = argv.indexOf("--run-case");
  if (childIndex !== -1) return runOneCase(argv[childIndex + 1]);

  if (argv.includes("--list")) {
    const { EVAL_CASES } = await import("../evals/providers/phoenix-door.mjs");
    for (const [id, entry] of EVAL_CASES) console.log(`${id.padEnd(42)}${entry.system}`);
    return 0;
  }

  const envFile = readEnvLocal();
  const env = evalChildEnv(process.env, envFile);

  if (!env.OPENAI_API_KEY && !env.ANTHROPIC_API_KEY && !env.ANTHROPIC_API_KEY_2) {
    console.error("ai-evals: no AI key. Set OPENAI_API_KEY or ANTHROPIC_API_KEY (here or in .env.local); the eval asks a real model.");
    return 2;
  }

  const caseIndex = argv.indexOf("--case");
  if (caseIndex !== -1) {
    const id = argv[caseIndex + 1];
    if (!id) {
      console.error("ai-evals: --case needs a case id (see --list).");
      return 2;
    }
    return run(process.execPath, [fileURLToPath(import.meta.url), "--run-case", id], env);
  }

  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  return run(npx, ["--yes", `promptfoo@${PROMPTFOO_VERSION}`, "eval", "-c", EVAL_CONFIG, "--no-cache", ...argv.filter((arg) => arg !== "--")], env, process.platform === "win32");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
