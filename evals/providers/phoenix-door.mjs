// AI evals — the ONE promptfoo provider, and it goes through Phoenix's one door (AGENTS.md §4).
//
// promptfoo's own openai:/anthropic: providers are never used for the system under test: they would build
// their own client, read the key themselves and skip the failover, the model choice and the prompt the app
// really sends — a second door (tests/ai-one-door.test.ts refuses one in src/ and app/; this file keeps
// the eval to the same rule). Instead each case calls the app's own code:
//
//   support-bot   the desk's request (supportAssistantRequest, assistant-reader.ts) built from the case's
//                 made-up chat, sent by createOpenAiResponseText, and read back by the desk's own
//                 parseSupportAssistantAnswer — the same three steps writeSupportAssistantReply takes,
//                 WITHOUT its two database steps (the daily AI ceiling and the AI-use row).
//   cv-screening  extractCvFieldsFromBytes (cv-extraction.ts), the function intake calls, on a .docx made
//                 from the case's made-up CV, with the model forced on (forceModel) so a model really reads
//                 it. It writes nothing: the candidate rows are written by its callers, not by it.
//
// 🔴 WRITES NOTHING. Run it through `node scripts/ai-evals.mjs`, which hands this process the AI keys and
// nothing else — no Supabase address or key — and sets PHOENIX_TEST_SUITE=1 and NODE_ENV=test, so the AI
// telemetry (recordAiCall: failure rows, the out-of-credit alarm, the "answering again" notice, Langfuse) and
// the error log stay silent. This file refuses to run without them.

import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { CV_SCREENING_CASES } from "../cases/cv-screening.mjs";
import { EVAL_MONTHLY_CLOSING_PATH, EVAL_PHOENIX_BASE, SUPPORT_BOT_CASES } from "../cases/support-bot.mjs";
import { DOCX_MIME_TYPE, cvTextToDocx } from "../cv-docx.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Environment names that would let this process reach the database. Any one present and the eval refuses. */
export const DATABASE_ENV_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY", "DATABASE_URL", "SUPABASE_DB_URL"];

/**
 * Why this process may not run an eval, or null when it may.
 * @param {Record<string, string | undefined>} [env]
 * @returns {string | null}
 */
export function evalEnvironmentProblem(env = process.env) {
  if (env.PHOENIX_TEST_SUITE !== "1") return "PHOENIX_TEST_SUITE is not 1, so the AI telemetry would write — run `node scripts/ai-evals.mjs`";
  if (env.NODE_ENV !== "test") return "NODE_ENV is not test, so the error log could write — run `node scripts/ai-evals.mjs`";
  const database = DATABASE_ENV_NAMES.filter((name) => env[name]);
  if (database.length) return `the database is reachable (${database.join(", ")}) — run \`node scripts/ai-evals.mjs\`, which passes the AI keys only`;
  return null;
}

let loaderRegistered = false;

/** The repo's TypeScript and `@/` imports, loaded the way the suite loads them (tests/register-alias-loader.mjs). */
async function importRepo(relativePath) {
  if (!loaderRegistered) {
    if (path.resolve(process.cwd()) !== REPO_ROOT) throw new Error(`run from the repo root (${REPO_ROOT}); the alias loader resolves @/ against the working folder`);
    register(pathToFileURL(path.join(REPO_ROOT, "tests", "alias-loader.mjs")).href);
    loaderRegistered = true;
  }
  return import(pathToFileURL(path.join(REPO_ROOT, relativePath)).href);
}

const evalLink = (pathname) => `${EVAL_PHOENIX_BASE}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;

/**
 * Every case the provider can run, by id.
 * @type {Map<string, { assert: Array<(output: unknown) => { pass: boolean; reason: string; score: number }>; description: string; id: string; input: any; system: "support-bot" | "cv-screening" }>}
 */
export const EVAL_CASES = new Map([
  ...SUPPORT_BOT_CASES.map((entry) => [entry.id, { ...entry, system: "support-bot" }]),
  ...CV_SCREENING_CASES.map((entry) => [entry.id, { ...entry, system: "cv-screening" }]),
]);

async function runSupportBot(caseDef) {
  const [assistant, reader, guide, guides, customers, client, json] = await Promise.all([
    importRepo("src/lib/support-bot/assistant.ts"),
    importRepo("src/lib/support-bot/assistant-reader.ts"),
    importRepo("src/lib/support-bot/assistant-guide.ts"),
    importRepo("src/lib/support-bot/guides.ts"),
    importRepo("src/lib/support-bot/assistant-customers.ts"),
    importRepo("src/lib/ai/openai-client.ts"),
    importRepo("src/lib/ai/parse-ai-json.ts"),
  ]);
  const input = caseDef.input;
  const lastPersonLine = [...input.chat].reverse().find((line) => line.who === "person")?.text ?? null;
  let state = assistant.initialSupportAssistant(input.mode, input.currentCustomer ?? null);
  for (const line of input.chat) state = assistant.supportAssistantRemember(state, line);

  let facts;
  let matches = [];
  if (input.mode === "validation") {
    // The rep's own List, matched by the desk's own matcher (findCustomers in assistant-live.ts).
    const list = input.list ?? [];
    const named = lastPersonLine ? customers.supportMatchCustomers(lastPersonLine, list) : [];
    const current = state.customerId ? list.find((customer) => customer.customerId === state.customerId) : undefined;
    const found = current && !named.some((customer) => customer.customerId === current.customerId) ? [...named, current] : named;
    matches = found.map((customer) => customers.supportCustomerFact(customer, evalLink));
    facts = {
      customers: { matches, readable: true },
      guide: assistant.supportValidationGuide(new Map()),
      mode: "validation",
      validationLink: evalLink(customers.SUPPORT_CRM_LIST_PATH),
    };
  } else if (input.mode === "guide") {
    // Every rep page as written in the code, approved as it stands (the owner's own edits live in the database).
    const approvals = new Map(guides.SUPPORT_GUIDES.map((page) => [page.key, { bodyAr: null, bodyEn: null, fingerprint: guides.supportGuideFingerprint(page) }]));
    facts = { mode: "guide", pages: guide.supportRepGuideFacts(approvals, evalLink) };
  } else {
    facts = { closing: { ...input.closing, link: evalLink(EVAL_MONTHLY_CLOSING_PATH) }, mode: "closing" };
  }

  const request = reader.supportAssistantRequest({ facts, firstName: input.firstName, language: input.language, state });
  const response = await client.createOpenAiResponseText(request);
  const raw = json.tryParseAiJson(response.outputText);
  const allowed = assistant.supportAssistantAllowed(facts, state);
  const answer = assistant.parseSupportAssistantAnswer(raw, allowed);
  const problems = raw && typeof raw.reply === "string" && raw.reply.trim() ? assistant.supportAssistantReplyProblems(raw.reply, allowed.links) : [];
  return {
    allowedLinks: allowed.links,
    answer,
    customers: matches.map((customer) => ({ id: customer.id, link: customer.link, name: customer.name })),
    model: response.model,
    problems,
    raw,
    system: "support-bot",
  };
}

async function runCvScreening(caseDef) {
  const [extraction, source] = await Promise.all([importRepo("src/lib/recruitment/cv-extraction.ts"), importRepo("src/lib/recruitment/candidate-source-context.ts")]);
  const input = caseDef.input;
  const read = await extraction.extractCvFieldsFromBytes({
    bytes: await cvTextToDocx(input.text),
    coverMessage: input.cover ? source.formatCoveringMessage({ body: input.cover.body, subject: input.cover.subject }) : null,
    fileName: input.fileName,
    forceModel: true,
    mimeType: DOCX_MIME_TYPE,
    subject: input.cover?.subject ?? null,
  });
  const fields = {};
  const confidence = {};
  for (const [key, field] of Object.entries(read.fields)) {
    fields[key] = field?.value ?? null;
    confidence[key] = field?.confidence ?? "low";
  }
  return { confidence, fields, isCv: read.isCv, model: read.model, modelAnswered: !extraction.isRuleOnlyExtractionModel(read.model), system: "cv-screening" };
}

/** Runs one case by id. Exported for a one-case run by hand; promptfoo calls it through callApi. */
export async function runEvalCase(caseId) {
  const problem = evalEnvironmentProblem();
  if (problem) throw new Error(`The AI eval refuses to run: ${problem}.`);
  const caseDef = EVAL_CASES.get(caseId);
  if (!caseDef) throw new Error(`No eval case "${caseId}".`);
  return caseDef.system === "support-bot" ? runSupportBot(caseDef) : runCvScreening(caseDef);
}

export default class PhoenixDoorProvider {
  constructor(options = {}) {
    this.providerId = options.id ?? "phoenix-door";
    this.label = options.label ?? "Phoenix one door";
  }

  id() {
    return this.providerId;
  }

  async callApi(_prompt, context) {
    const caseId = context?.vars?.case;
    try {
      return { output: JSON.stringify(await runEvalCase(caseId)) };
    } catch (error) {
      return { error: `${caseId ?? "(no case)"}: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
}
