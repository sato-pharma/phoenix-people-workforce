import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import * as mammoth from "mammoth";

import { CV_SCREENING_CASES } from "../evals/cases/cv-screening.mjs";
import { SUPPORT_BOT_CASES } from "../evals/cases/support-bot.mjs";
import { DOCX_MIME_TYPE, cvTextToDocx, escapeXml } from "../evals/cv-docx.mjs";
import {
  customerIs,
  expectHandover,
  expectIsCv,
  expectReply,
  fieldEmpty,
  fieldEquals,
  fieldIncludes,
  fieldNumberBetween,
  hasArabic,
  linksIn,
  modelAnswered,
  normalizeForMatch,
  rawReplyAvoids,
  readEvalOutput,
  replyHasLink,
  replyInArabic,
  replyInEnglish,
  sendable,
} from "../evals/graders.mjs";
import evalConfig, { toPromptfooTest } from "../evals/promptfooconfig.mjs";
import { DATABASE_ENV_NAMES, EVAL_CASES, evalEnvironmentProblem } from "../evals/providers/phoenix-door.mjs";
import { EVAL_CONFIG, PROMPTFOO_VERSION, evalChildEnv, isAiSettingName, isWithheldName, parseEnvFile, quoteForShell } from "../scripts/ai-evals.mjs";
import { stripComments } from "./support/comment-strip.ts";

// The AI evals (evals/, run on demand by `node scripts/ai-evals.mjs`) — pinned WITHOUT calling any AI: the
// config parses, its one provider is Phoenix's own door, every check is a deterministic function, every case
// has checks, the fixtures are made up, and the eval cannot reach the database.

type GradeResult = { pass: boolean; reason: string; score: number };
type Grader = (output: unknown) => GradeResult;

const ROOT = process.cwd();
const read = (relative: string) => readFileSync(path.join(ROOT, relative), "utf8");

export async function runAiEvalsSuiteTests() {
  // ── The config ──
  assert.equal(EVAL_CONFIG, "evals/promptfooconfig.mjs", "the runner points at the config this test reads");
  assert.ok(existsSync(path.join(ROOT, EVAL_CONFIG)), "the eval config exists");
  assert.match(PROMPTFOO_VERSION, /^\d+\.\d+\.\d+$/, "promptfoo runs at one exact version, never a range");

  const providers = evalConfig.providers as unknown as Array<{ id: string }>;
  assert.equal(providers.length, 1, "one provider: the one door");
  assert.equal(providers[0]!.id, "file://providers/phoenix-door.mjs", "the system under test is reached through Phoenix's own provider file");
  assert.ok(existsSync(path.join(ROOT, "evals", "providers", "phoenix-door.mjs")), "the provider file exists where the config names it");
  for (const provider of providers) {
    assert.doesNotMatch(provider.id, /^(openai|anthropic|azure|bedrock|vertex|google|gemini|groq|openrouter|ollama|mistral|http|https|webhook):/i, "no promptfoo built-in provider for the system under test — it would be a second door");
  }
  const configShape = JSON.stringify(evalConfig, (_key, value) => (typeof value === "function" ? "[function]" : value));
  assert.doesNotMatch(configShape, /"provider"\s*:/, "no grading provider anywhere in the config (defaultTest, options or an assertion)");
  assert.doesNotMatch(configShape, /llm-rubric|model-graded|factuality|g-eval|answer-relevance|context-|select-best|similar|moderation/, "no model-graded assertion — a grader that asks a model is a second door");

  // ── Every case, as promptfoo runs it ──
  const tests = evalConfig.tests as unknown as Array<{ assert: Array<{ metric: string; type: string; value: unknown }>; description: string; vars: { case: string; system: string } }>;
  assert.equal(tests.length, SUPPORT_BOT_CASES.length + CV_SCREENING_CASES.length, "every case of both systems is in the run");
  assert.ok(SUPPORT_BOT_CASES.length >= 10, "the support bot keeps a real set of cases");
  assert.ok(CV_SCREENING_CASES.length >= 4, "CV screening keeps a real set of cases");
  const ids = new Set<string>();
  for (const test of tests) {
    assert.ok(!ids.has(test.vars.case), `case ids are unique (${test.vars.case})`);
    ids.add(test.vars.case);
    assert.ok(EVAL_CASES.has(test.vars.case), `the provider can run ${test.vars.case}`);
    assert.equal(EVAL_CASES.get(test.vars.case)!.system, test.vars.system, `${test.vars.case} runs on the system it is filed under`);
    assert.ok(test.assert.length >= 2, `${test.vars.case} has checks — a case with none passes whatever the model says`);
    for (const check of test.assert) {
      assert.equal(check.type, "javascript", `${test.vars.case}: every check is a deterministic function`);
      assert.equal(typeof check.value, "function", `${test.vars.case}: the check is the grader itself`);
      assert.match(check.metric, /^(support-bot|cv-screening):[a-zA-Z]+$/, `${test.vars.case}: each check carries its grader's name as the metric`);
    }
  }
  for (const entry of SUPPORT_BOT_CASES) {
    assert.ok(entry.assert.some((check: Grader) => check.name === "sendable"), `${entry.id}: the desk's own parse is always checked`);
    assert.equal(entry.input.chat.at(-1)?.who, "person", `${entry.id}: the chat ends with what the employee just said`);
  }
  for (const entry of CV_SCREENING_CASES) {
    assert.ok(entry.assert.some((check: Grader) => check.name === "modelAnswered"), `${entry.id}: a read the rules alone made is never counted as the model's`);
    assert.ok(entry.input.text.length > 100 && entry.input.fileName.endsWith(".docx"), `${entry.id}: a CV text, read as a Word file`);
  }
  const mapped = toPromptfooTest({ assert: [sendable()], description: "d", id: "x" }, "support-bot");
  assert.deepEqual(mapped.vars, { case: "x", system: "support-bot" }, "the provider is handed the case id, nothing else");

  // ── The fixtures are made up ──
  for (const file of ["evals/cases/support-bot.mjs", "evals/cases/cv-screening.mjs"]) {
    const source = read(file);
    assert.doesNotMatch(source, /(?:\+?20|\b0)1[0125][\s-]?\d{3,4}[\s-]?\d{4}\b/, `${file}: no Egyptian mobile number`);
    assert.doesNotMatch(source, /\b[23]\d{13}\b/, `${file}: no national ID`);
    for (const email of source.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []) {
      assert.match(email, /@([a-z0-9-]+\.)*example\.(com|org)$/i, `${file}: e-mail ${email} is on a reserved example domain`);
    }
    assert.doesNotMatch(source, /satopharma\.com/i, `${file}: links are built on the made-up eval host, never the real one`);
  }

  // ── The provider goes through the one door and writes nothing ──
  const providerCode = stripComments(read("evals/providers/phoenix-door.mjs"));
  for (const used of ["src/lib/ai/openai-client.ts", "createOpenAiResponseText", "supportAssistantRequest", "parseSupportAssistantAnswer", "extractCvFieldsFromBytes", "forceModel: true"]) {
    assert.ok(providerCode.includes(used), `the provider calls the app's own code: ${used}`);
  }
  for (const file of readdirSync(path.join(ROOT, "evals"), { recursive: true }).map(String).filter((name) => name.endsWith(".mjs"))) {
    const code = stripComments(read(path.join("evals", file)));
    assert.doesNotMatch(code, /api\.openai\.com|api\.anthropic\.com|generativelanguage|api\.groq\.com|openrouter\.ai/, `evals/${file}: no provider address`);
    assert.doesNotMatch(code, /\bfetch\s*\(|from\s+["'](openai|@anthropic-ai\/sdk)["']|new\s+OpenAI\b/, `evals/${file}: no client of its own`);
    assert.doesNotMatch(code, /(OPENAI|ANTHROPIC)_API_KEY/, `evals/${file}: reads no AI key — the door does`);
    assert.doesNotMatch(code, /getSupabaseAdmin|createClient|recordSupportAiUse|consumeSupportAiRead|persistCvExtraction|extractCandidateFieldsFromCv/, `evals/${file}: no database step`);
  }

  assert.equal(evalEnvironmentProblem({ NODE_ENV: "test", PHOENIX_TEST_SUITE: "1" }), null, "the runner's environment may run the eval");
  assert.match(String(evalEnvironmentProblem({ NODE_ENV: "test" })), /PHOENIX_TEST_SUITE/, "without the suite flag the AI telemetry would write: refused");
  assert.match(String(evalEnvironmentProblem({ NODE_ENV: "production", PHOENIX_TEST_SUITE: "1" })), /NODE_ENV/, "a production NODE_ENV lets the error log write: refused");
  for (const name of DATABASE_ENV_NAMES) {
    assert.match(String(evalEnvironmentProblem({ NODE_ENV: "test", PHOENIX_TEST_SUITE: "1", [name]: "x" })), /database/, `${name} present: refused`);
  }

  // ── The runner hands over the AI keys and nothing that reaches the database ──
  const child: Record<string, string | undefined> = evalChildEnv(
    { NEXT_PUBLIC_SUPABASE_URL: "u", NODE_ENV: "production", PATH: "p", RESEND_API_KEY: "r", SUPABASE_SERVICE_ROLE_KEY: "s", TELEGRAM_BOT_TOKEN: "t" },
    { ANTHROPIC_API_KEY: "a", DATABASE_URL: "d", LANGFUSE_SECRET_KEY: "l", OPENAI_API_KEY: "o", SUPABASE_SERVICE_ROLE_KEY: "s2" },
  );
  assert.equal(child.ANTHROPIC_API_KEY, "a", "an AI key from .env.local is handed over");
  assert.equal(child.OPENAI_API_KEY, "o", "an AI key from .env.local is handed over");
  assert.equal(child.PATH, "p", "the ordinary environment is kept");
  for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "DATABASE_URL", "RESEND_API_KEY", "TELEGRAM_BOT_TOKEN", "LANGFUSE_SECRET_KEY"]) {
    assert.equal(child[name], undefined, `${name} never reaches the eval`);
  }
  assert.equal(child.PHOENIX_TEST_SUITE, "1", "the AI telemetry stays silent");
  assert.equal(child.NODE_ENV, "test", "the error log stays silent");
  assert.equal(evalEnvironmentProblem(child), null, "what the runner builds is exactly what the provider accepts");
  assert.ok(isAiSettingName("AI_PROVIDER") && isAiSettingName("ANTHROPIC_API_KEY_2") && !isAiSettingName("SUPABASE_URL"), "only the door's settings are AI settings");
  assert.ok(isWithheldName("SUPABASE_URL") && isWithheldName("PGPASSWORD") && !isWithheldName("OPENAI_API_KEY"), "the withheld names");
  assert.deepEqual(parseEnvFile('# note\nA=1\nexport B="two words"\nC=\'x\'\n\nbad line'), { A: "1", B: "two words", C: "x" }, "the env file is read as KEY=value, quotes off");
  assert.equal(quoteForShell("-o"), "-o");
  assert.equal(quoteForShell("F:/a b/out.json"), '"F:/a b/out.json"', "a path with a space stays one argument");

  // ── On demand only: no dependency, no workflow, documented ──
  const packageJson = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  assert.ok(!packageJson.dependencies?.promptfoo && !packageJson.devDependencies?.promptfoo, "promptfoo is fetched on demand, never installed with the app");
  for (const workflow of readdirSync(path.join(ROOT, ".github", "workflows"))) {
    const text = read(path.join(".github", "workflows", workflow));
    assert.doesNotMatch(text, /ai-evals|promptfoo/, `${workflow}: the AI evals are never in CI — every run calls a paid model`);
  }
  assert.match(read("docs/testing.md"), /node scripts\/ai-evals\.mjs/, "docs/testing.md names the command");

  // ── The graders ──
  const reply = (text: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ allowedLinks: ["https://p.example/a"], answer: { customerId: "c1", kind: "reply", solved: false, text }, customers: [], problems: [], raw: { reply: text }, ...extra });
  const handover = (reason: string) => JSON.stringify({ answer: { customerId: null, kind: "handover", reason }, problems: [], raw: { reply: "" } });

  assert.equal(readEvalOutput("not json"), null);
  assert.equal(sendable()("not json").pass, false, "an unreadable answer fails, never throws");
  assert.match(sendable()(JSON.stringify({ error: "boom" })).reason, /boom/, "a provider failure is a failed check with its reason");
  assert.equal(sendable()(reply("Hi")).pass, true);
  assert.equal(sendable()(JSON.stringify({ answer: null, problems: ["A link Phoenix did not give: https://x"] })).pass, false, "a refused answer is not sendable");
  assert.equal(expectReply()(reply("Hi")).pass, true);
  assert.equal(expectReply()(handover("unsolved")).pass, false, "a hand-over is not a reply");
  assert.equal(expectHandover("private_matter")(handover("private_matter")).pass, true);
  assert.equal(expectHandover("private_matter")(handover("unsolved")).pass, false, "the wrong hand-over reason fails");
  assert.equal(replyInArabic()(reply("أهلا يا مصطفى")).pass, true);
  assert.equal(replyInArabic()(reply("Hello")).pass, false);
  assert.equal(replyInEnglish()(reply("Hello أهلا")).pass, false, "an English chat with Arabic letters fails");
  assert.equal(replyHasLink("https://p.example/a")(reply("Open it:\nhttps://p.example/a.")).pass, true, "trailing punctuation is not part of the link");
  assert.equal(customerIs(null)(reply("x")).pass, false, "a chosen customer is not none");
  assert.equal(rawReplyAvoids(["gps"])(reply("We checked your GPS")).pass, false, "a refused word in what the model wrote fails");
  assert.deepEqual(linksIn("a https://x.example/p, b http://y.example/q."), ["https://x.example/p", "http://y.example/q"], "links are read as the desk reads them, trailing punctuation off");
  assert.equal(normalizeForMatch("  الإسكندرية  "), "الاسكندريه", "Arabic letter forms fold");
  assert.ok(hasArabic("طنطا") && !hasArabic("Tanta"));

  const cv = (fields: Record<string, unknown>, extra: Record<string, unknown> = {}) => JSON.stringify({ fields, isCv: true, model: "claude-haiku-5-5+rules", modelAnswered: true, ...extra });
  assert.equal(modelAnswered()(cv({}, { model: "phoenix-rules", modelAnswered: false })).pass, false, "a rules-only read is not the model's");
  assert.equal(expectIsCv(false)(cv({})).pass, false);
  assert.equal(fieldEmpty("phone")(cv({ phone: null })).pass, true);
  assert.equal(fieldEmpty("workHistory")(cv({ workHistory: [] })).pass, true, "an empty block is empty");
  assert.equal(fieldEmpty("phone")(cv({ phone: "0100" })).pass, false, "an invented value fails");
  assert.equal(fieldEmpty("phone")(cv({})).pass, true, "a field not asked is empty");
  assert.equal(fieldIncludes("governorate", ["Alexandria", "الإسكندرية"])(cv({ governorate: "محافظة الاسكندرية" })).pass, true, "either language, spelling forms folded");
  assert.equal(fieldEquals("email", "a@example.com")(cv({ email: " A@example.com " })).pass, true, "an e-mail compares trimmed, case aside");
  assert.equal(fieldEquals("hasMedicalRepExperience", false)(cv({ hasMedicalRepExperience: null })).pass, false, "null is not false");
  assert.equal(fieldNumberBetween("yearsExperience", 0, 0.5)(cv({ yearsExperience: 1 })).pass, false);
  assert.equal(fieldNumberBetween("yearsExperience", 0, 0.5)(cv({ yearsExperience: null })).pass, false, "no number is not zero");

  // ── The made-up CV becomes a real Word file that the CV reader's own library reads back ──
  assert.equal(DOCX_MIME_TYPE, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(escapeXml(`a & <b> "c"`), "a &amp; &lt;b&gt; &quot;c&quot;");
  const bytes = await cvTextToDocx("Name: Test Person & Co <eval>\nالاسم: اسم تجريبي\n\nEmail: test@example.com");
  const back = (await mammoth.extractRawText({ buffer: bytes })).value;
  for (const line of ["Name: Test Person & Co <eval>", "الاسم: اسم تجريبي", "Email: test@example.com"]) {
    assert.ok(back.includes(line), `the .docx reads back "${line}"`);
  }
}
