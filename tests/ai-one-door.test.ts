import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { OPENAI_FAST_MODEL, OPENAI_STRONG_MODEL } from "@/lib/ai/openai-client.ts";
import { stripComments } from "./support/comment-strip.ts";
import { cachedIsDirectory, cachedReaddir, cachedReadFile } from "./support/source-corpus.ts";

// ─────────────────────────────────────────────────────────────────────────────
// ONE DOOR TO THE AI ACCOUNTS (owner, 24 Oct 2026: "pass by all modules that use ai in phoenix and make
// sure they use same rule"). Every AI call goes OpenAI → Anthropic account 1 → Anthropic account 2, and a
// call moves on only when the account it asked is out of credit or refuses its key. That chain lives in
// two places and nowhere else:
//   - src/lib/ai/                    the shared call (createOpenAiResponseText) and the Anthropic leg
//   - src/lib/sales/ai/provider.ts   the sales chain (planSalesAi / runWithSalesAiFailover), which also
//                                    reaches the OpenAI-compatible AI_BASE_URL, Groq and OpenRouter
// A module that builds its own OpenAI client, posts to a provider URL or reads a key itself skips the
// second and third accounts without anyone noticing: it answers until OpenAI runs dry, then fails alone.
// Speech to text has its own two doors, Gemini first and Groq behind it (no Anthropic speech engine; owner,
// 24 Nov 2026: "Switch to Gemini" — Groq's cost ruling of 2026-09-25 still holds for the second).
// ─────────────────────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SOURCE_DIRS = ["src", "app"];
const AI_LIBRARY = "src/lib/ai/";
const SALES_PROVIDER = "src/lib/sales/ai/provider.ts";
const GROQ_SPEECH = "src/lib/ai/groq-transcription.ts";
const GEMINI_SPEECH = "src/lib/ai/gemini-transcription.ts";
// The voice of Phoenix's films (owner, 15 Dec 2026: "use voice 5"): the same Google key, text to speech.
const GEMINI_READER = "src/lib/ai/gemini-speech.ts";
// Workers AI, the second reader of text for meaning behind OpenAI (owner, 15 Dec 2026). Its address and its token.
const CLOUDFLARE_EMBEDDINGS = "src/lib/ai/cloudflare-embeddings.ts";
// The same account asked a short question in words: which of Fino's questions a person means (owner, 31 Dec 2026).
const CLOUDFLARE_TEXT = "src/lib/ai/cloudflare-text.ts";
// The AI library's list of provider HOST NAMES — names the test-account fence lets through, never a call.
const AI_HOST_NAMES = "src/lib/ai/provider-hosts.ts";

type DoorRule = { allowed: (file: string) => boolean; pattern: RegExp; what: string };

const RULES: DoorRule[] = [
  {
    allowed: (file) => file === "src/lib/ai/openai-client.ts",
    pattern: /from\s+["'](?:openai|@openai\/[^"']+)["']|require\(\s*["'](?:openai|@openai\/[^"']+)["']\s*\)|\bnew\s+OpenAI\s*\(/,
    what: "the OpenAI SDK (use createOpenAiResponseText from src/lib/ai/openai-client.ts)",
  },
  {
    allowed: (file) => file.startsWith(AI_LIBRARY) || file === SALES_PROVIDER,
    pattern: /api\.openai\.com/,
    what: "the OpenAI address",
  },
  {
    allowed: (file) => file.startsWith(AI_LIBRARY),
    pattern: /api\.anthropic\.com/,
    what: "the Anthropic address (use the shared call; it reaches both Anthropic accounts)",
  },
  {
    allowed: (file) => file.startsWith(AI_LIBRARY),
    pattern: /env\s*(?:\.\s*|\[\s*["'])ANTHROPIC_API_KEY/,
    what: "an Anthropic key read (use hasAiApiKey() to ask whether AI is configured)",
  },
  {
    allowed: (file) => file.startsWith(AI_LIBRARY) || file === SALES_PROVIDER,
    pattern: /env\s*(?:\.\s*|\[\s*["'])OPENAI_API_KEY/,
    what: "an OpenAI key read (use hasAiApiKey() to ask whether AI is configured)",
  },
  {
    allowed: (file) => file === GROQ_SPEECH || file === SALES_PROVIDER || file === AI_HOST_NAMES,
    pattern: /api\.groq\.com|openrouter\.ai/,
    what: "a Groq or OpenRouter address",
  },
  {
    allowed: (file) => file === GEMINI_SPEECH || file === GEMINI_READER || file === AI_HOST_NAMES,
    pattern: /generativelanguage\.googleapis\.com|env\s*(?:\.\s*|\[\s*["'])GEMINI_API_KEY/,
    what: "the Gemini address or key (speech to text goes through src/lib/ai/gemini-transcription.ts, reading aloud through src/lib/ai/gemini-speech.ts)",
  },
  {
    allowed: (file) => file === CLOUDFLARE_EMBEDDINGS || file === CLOUDFLARE_TEXT,
    pattern: /api\.cloudflare\.com\/client\/v4\/accounts\/[^"'`\s]*\/ai\/|env\s*(?:\.\s*|\[\s*["'])CLOUDFLARE_AI_TOKEN/,
    what: "the Workers AI address or key (meaning vectors go through src/lib/ai/cloudflare-embeddings.ts, words through cloudflare-text.ts)",
  },
];

/**
 * The OpenAI names that stop answering, read off OpenAI's own closing list on 15 Dec 2026
 * (developers.openai.com/api/docs/deprecations). A call that still names one fails on that day with "model not
 * found", which is not a dead account, so nothing fails over. Phoenix asks OPENAI_FAST_MODEL instead; when
 * OpenAI closes another name, add it here with its date and the sweep finds every place that spells it.
 */
const CLOSING_MODELS: Readonly<Record<string, string>> = {
  "gpt-4.1": "14 Jan 2027",
  "gpt-4.1-mini": "14 Jan 2027",
  "gpt-4o": "14 Jan 2027",
  "gpt-4o-mini": "14 Jan 2027",
  "gpt-4o-mini-transcribe": "26 Feb 2027",
  "gpt-4o-mini-tts": "6 Jan 2027",
  "gpt-4o-transcribe": "26 Feb 2027",
  "gpt-5.1": "1 Apr 2027",
  "gpt-5.4-nano": "1 Apr 2027",
  "tts-1": "6 Jan 2027",
  "tts-1-hd": "6 Jan 2027",
  "whisper-1": "26 Feb 2027",
};
/** The one file that may still spell one: the price of readings already stored under the old name. */
const CLOSING_MODEL_PRICE_LIST = "src/lib/support-bot/cost.ts";

export function findClosingModels(files: { code: string; file: string }[]): string[] {
  const found: string[] = [];
  for (const { code, file } of files) {
    if (file === CLOSING_MODEL_PRICE_LIST) continue;
    for (const match of code.matchAll(/["'`](?:openai\/)?((?:gpt|tts|whisper)-[a-z0-9.-]+?)(?:-\d{4}-\d{2}-\d{2})?["'`]/gi)) {
      const closes = CLOSING_MODELS[match[1].toLowerCase()];
      if (closes) found.push(`${file}: ${match[1]} stops answering on ${closes} — ask OPENAI_FAST_MODEL`);
    }
  }
  return found;
}

function sourceFiles(relativeDir: string, out: string[] = []): string[] {
  const absolute = path.join(ROOT, relativeDir);
  for (const name of cachedReaddir(absolute)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const relative = `${relativeDir}/${name}`;
    if (cachedIsDirectory(path.join(absolute, name))) sourceFiles(relative, out);
    else if (/\.(?:ts|tsx|mts|js|mjs)$/.test(name)) out.push(relative);
  }
  return out;
}

export function findAiDoorBreaches(files: { code: string; file: string }[]): string[] {
  const breaches: string[] = [];
  for (const { code, file } of files) {
    for (const rule of RULES) {
      if (!rule.allowed(file) && rule.pattern.test(code)) breaches.push(`${file}: ${rule.what}`);
    }
  }
  return breaches;
}

export async function runAiOneDoorTests() {
  const files = SOURCE_DIRS.flatMap((dir) => sourceFiles(dir)).map((file) => ({
    code: stripComments(cachedReadFile(path.join(ROOT, file))),
    file,
  }));
  assert.ok(files.length > 1000, `the sweep read only ${files.length} files: a sweep that reads less reports a clean tree`);
  assert.ok(
    files.some((entry) => entry.file === "src/lib/ai/openai-client.ts" && /new\s+OpenAI\s*\(/.test(entry.code)),
    "the shared call must still be where the sweep looks for it",
  );

  assert.deepEqual(
    findAiDoorBreaches(files),
    [],
    "RED an AI call outside the one door skips the two Anthropic accounts: route it through src/lib/ai/ or the sales chain",
  );

  assert.deepEqual(findClosingModels(files), [], "🔴 a model OpenAI is closing is still named in the code");
  assert.ok(!(OPENAI_FAST_MODEL in CLOSING_MODELS) && !(OPENAI_STRONG_MODEL in CLOSING_MODELS), "neither shared tier is on OpenAI's closing list");
  for (const code of ['const m = "gpt-4o";', "model: 'gpt-4o-mini-2024-07-18'", 'const M = { openrouter: "openai/gpt-4o-mini" };', 'const FAST = "gpt-5.4-nano";']) {
    assert.equal(findClosingModels([{ code, file: "src/lib/expenses/notes.ts" }]).length, 1, `the closing-model sweep must refuse: ${code}`);
  }
  assert.deepEqual(findClosingModels([{ code: 'const a = ["gpt-6-luna", "gpt-5.4", "gpt-5.4-mini"];', file: "src/lib/expenses/notes.ts" }]), [], "a name OpenAI keeps is left alone");

  // The sweep itself must fire: each rule refuses a planted breach in an ordinary module.
  const planted = [
    'import OpenAI from "openai";\nconst client = new OpenAI({ apiKey: "x" });',
    'await fetch("https://api.openai.com/v1/responses");',
    'await fetch("https://api.anthropic.com/v1/messages");',
    "const key = process.env.ANTHROPIC_API_KEY_2;",
    'const key = process.env["OPENAI_API_KEY"];',
    'await fetch("https://api.groq.com/openai/v1/chat/completions");',
    'await fetch("https://generativelanguage.googleapis.com/v1beta/models/x:generateContent");',
    "const key = process.env.GEMINI_API_KEY;",
    'await fetch("https://api.cloudflare.com/client/v4/accounts/abc/ai/run/@cf/baai/bge-m3");',
    "const key = process.env.CLOUDFLARE_AI_TOKEN;",
  ];
  for (const code of planted) {
    assert.equal(findAiDoorBreaches([{ code, file: "src/lib/expenses/notes.ts" }]).length > 0, true, `the sweep must refuse: ${code}`);
  }
  assert.deepEqual(
    findAiDoorBreaches([{ code: 'await fetch("https://api.groq.com/openai/v1/audio/transcriptions");', file: GROQ_SPEECH }]),
    [],
    "Groq speech to text keeps its own door",
  );
  assert.deepEqual(
    findAiDoorBreaches([{ code: 'const k = process.env.GEMINI_API_KEY; await fetch("https://generativelanguage.googleapis.com/v1beta");', file: GEMINI_SPEECH }]),
    [],
    "Gemini speech to text keeps its own door",
  );
  assert.deepEqual(
    findAiDoorBreaches([{ code: 'const k = process.env.CLOUDFLARE_AI_TOKEN; await fetch("https://api.cloudflare.com/client/v4/accounts/abc/ai/run/x");', file: CLOUDFLARE_EMBEDDINGS }]),
    [],
    "Workers AI keeps its own door",
  );
  assert.deepEqual(
    findAiDoorBreaches([{ code: 'await fetch("https://api.cloudflare.com/client/v4/zones/abc/dns_records");', file: "scripts/x.ts" }]),
    [],
    "a Cloudflare address that is not Workers AI is not an AI door",
  );
  assert.deepEqual(
    findAiDoorBreaches([{ code: 'const k = env.OPENAI_API_KEY; const u = "https://api.openai.com/v1";', file: SALES_PROVIDER }]),
    [],
    "the sales chain reaches its OpenAI-compatible providers itself",
  );
}
