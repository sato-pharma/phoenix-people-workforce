import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  copyPending,
  EVIDENCE_BUCKETS,
  FALLING_BEHIND_HOURS,
  filesToCopy,
  judgeEvidenceCopy,
  offsiteKey,
  offsiteTargetKey,
  type SourceFile,
} from "../src/lib/offsite-copy/evidence-offsite-copy.ts";
import { encodeKeyPath, readR2Config, signR2Request } from "../src/lib/offsite-copy/r2.ts";
import { JOBS, WORKER } from "../scripts/cronjob-sync.mjs";
import {
  BUCKET,
  LOCATION_HINT,
  WORKER_SERVICE,
  pickAccount,
  r2BucketResource,
  s3CredentialsFromToken,
  workerVariables,
} from "../scripts/setup-r2-evidence-copy.mjs";
import { stripComments } from "./support/comment-strip.ts";

// The off-site copy of the evidence files in Cloudflare R2 (owner, 14 Dec 2026).
export async function runEvidenceOffsiteCopyTests() {
  signingMatchesAwsWorkedExamples();
  planCopiesOnlyWhatR2Lacks();
  verdictSaysWhatIsWrong();
  routeAndScheduleAreWiredToTheWorker();
  setupScriptMakesWhatTheWorkerReads();
  await copiedSizeCountsEveryFileWithFourInFlight();
}

/** AWS's own published Signature Version 4 examples for S3 — if these match, R2 accepts the signature. */
function signingMatchesAwsWorkedExamples() {
  const config = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
  const now = new Date("2013-05-24T00:00:00Z");
  const empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const getObject = signR2Request({
    config,
    extraHeaders: { range: "bytes=0-9" },
    host: "examplebucket.s3.amazonaws.com",
    method: "GET",
    now,
    path: "/test.txt",
    payloadHash: empty,
    region: "us-east-1",
  });
  assert.match(
    getObject.headers.authorization,
    /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/,
    "the GET Object example signs exactly as AWS documents it",
  );
  const list = signR2Request({
    config,
    host: "examplebucket.s3.amazonaws.com",
    method: "GET",
    now,
    path: "/",
    payloadHash: empty,
    query: { "max-keys": "2", prefix: "J" },
    region: "us-east-1",
  });
  assert.match(list.headers.authorization, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/, "and so does the list example, query sorted");
  assert.equal(list.url, "https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J");
  assert.equal(list.headers.host, undefined, "fetch sets the host itself");

  assert.equal(encodeKeyPath("phoenix-crm-photos/rep 1/صورة (1).jpg"), "phoenix-crm-photos/rep%201/%D8%B5%D9%88%D8%B1%D8%A9%20%281%29.jpg", "every segment encoded, slashes kept");

  assert.equal(readR2Config({ R2_ACCESS_KEY_ID: "a", R2_ACCOUNT_ID: "b", R2_SECRET_ACCESS_KEY: "c" }), null, "three of four settings is not set up");
  assert.deepEqual(readR2Config({ R2_ACCESS_KEY_ID: " a ", R2_ACCOUNT_ID: "b", R2_EVIDENCE_BUCKET: "d", R2_SECRET_ACCESS_KEY: "c" }), {
    accessKeyId: "a",
    accountId: "b",
    bucket: "d",
    secretAccessKey: "c",
  });
}

function planCopiesOnlyWhatR2Lacks() {
  const file = (name: string, size: number, createdAt: string): SourceFile => ({ bucket: "phoenix-crm-photos", createdAt, mimetype: "image/jpeg", name, size });
  const source = [
    file("new.jpg", 100, "2026-12-14T10:00:00Z"),
    file("held.jpg", 200, "2026-12-01T10:00:00Z"),
    file("changed.jpg", 300, "2026-12-02T10:00:00Z"),
    file("unknown-size.jpg", 0, "2026-12-03T10:00:00Z"),
    file("oldest-new.jpg", 50, "2026-11-01T10:00:00Z"),
  ];
  const offsite = new Map([
    ["phoenix-crm-photos/held.jpg", 200],
    ["phoenix-crm-photos/changed.jpg", 299],
    ["phoenix-crm-photos/unknown-size.jpg", 77],
    ["phoenix-crm-photos/deleted-in-supabase.jpg", 10],
  ]);
  assert.deepEqual(
    filesToCopy(source, offsite).map(offsiteKey),
    ["phoenix-crm-photos/oldest-new.jpg", "phoenix-crm-photos/changed.jpg", "phoenix-crm-photos/new.jpg"],
    "missing and resized files are copied oldest first; a held file is not; an unknown size is never compared",
  );

  // A KEY R2 HOLDS IS NEVER WRITTEN AGAIN: the replaced file goes beside the first copy, never over it.
  const [, held, changed] = source;
  assert.equal(offsiteTargetKey(source[0], offsite), "phoenix-crm-photos/new.jpg", "a file R2 lacks goes to its own key");
  assert.equal(offsiteTargetKey(held, offsite), null, "a held file is not copied");
  assert.equal(
    offsiteTargetKey(changed, offsite),
    "phoenix-crm-photos/changed.jpg.replaced-300",
    "HEADLINE: a file replaced in Supabase is copied BESIDE the first copy — the original off-site is never overwritten",
  );
  const afterTheCopy = new Map([...offsite, ["phoenix-crm-photos/changed.jpg.replaced-300", 300]]);
  assert.equal(offsiteTargetKey(changed, afterTheCopy), null, "and once that copy is there it is not copied every hour");
  assert.ok(!filesToCopy(source, afterTheCopy).includes(changed), "so the plan no longer lists it");

  for (const bucket of ["phoenix-crm-photos", "outstation-evidence", "marketing-evidence", "direct-order-evidence", "pharmacy-licenses"]) {
    assert.ok((EVIDENCE_BUCKETS as readonly string[]).includes(bucket), `${bucket} is evidence and is copied`);
  }
  for (const bucket of ["whatsapp-videos", "whatsapp-inbox-media", "recruitment-files", "user-error-screens", "employee-cvs"]) {
    assert.ok(!(EVIDENCE_BUCKETS as readonly string[]).includes(bucket), `${bucket} is not evidence and is not copied`);
  }

  // Never a delete: the copy outlives a photo deleted or lost in Supabase.
  for (const path of ["src/lib/offsite-copy/r2.ts", "src/lib/offsite-copy/evidence-offsite-copy.ts", "app/api/cron/evidence-offsite-copy/route.ts"]) {
    const code = stripComments(readFileSync(path, "utf8"));
    assert.doesNotMatch(code, /"DELETE"|\.remove\(|DeleteObject/, `${path} deletes nothing, in R2 or in Supabase`);
  }
}

function verdictSaysWhatIsWrong() {
  const now = Date.parse("2026-12-14T12:00:00Z");
  const notSet = judgeEvidenceCopy({ kind: "not_configured", missing: ["R2_ACCOUNT_ID", "R2_EVIDENCE_BUCKET"] }, now);
  assert.equal(notSet.outcome, "fail", "no off-site copy is a failure, never a quiet success");
  assert.match(notSet.detail, /not set up.*R2_ACCOUNT_ID, R2_EVIDENCE_BUCKET/);

  const base = { alreadyOffsite: 900, copied: 100, copiedBytes: 1024 ** 3, failed: [], kind: "ran" as const, left: 0, oldestLeftCreatedAt: null, sourceBytes: 4 * 1024 ** 3, sourceFiles: 1000 };
  const clean = judgeEvidenceCopy(base, now);
  assert.equal(clean.outcome, "success");
  assert.match(clean.detail, /1000 of 1000 evidence files are off-site/);

  const broke = judgeEvidenceCopy({ ...base, failed: [{ key: "phoenix-crm-photos/a.jpg", reason: "R2 put answered 403: AccessDenied" }] }, now);
  assert.equal(broke.outcome, "fail");
  assert.match(broke.detail, /1 file\(s\) could not be copied — first phoenix-crm-photos\/a\.jpg: R2 put answered 403/);

  const old = new Date(now - (FALLING_BEHIND_HOURS + 5) * 3_600_000).toISOString();
  assert.equal(judgeEvidenceCopy({ ...base, left: 9000, oldestLeftCreatedAt: old }, now).outcome, "success", "the first fill is catching up while it copies");
  const stuck = judgeEvidenceCopy({ ...base, copied: 0, left: 3, oldestLeftCreatedAt: old }, now);
  assert.equal(stuck.outcome, "fail", "a run that copies nothing while a file waits past the limit is behind");
  assert.match(stuck.detail, /falling behind/);
}

function routeAndScheduleAreWiredToTheWorker() {
  const route = readFileSync("app/api/cron/evidence-offsite-copy/route.ts", "utf8");
  const body = route.slice(route.indexOf("export async function GET"));
  const auth = body.indexOf("if (denied) return denied;");
  const refusal = body.indexOf('refuseOnPageServer("cron/evidence-offsite-copy")');
  assert.ok(auth > -1 && refusal > auth && refusal < body.indexOf("try {"), "the page server refuses it, right after the cron bearer check");

  const job = (JOBS as unknown as Record<string, { base?: string; path: string; schedule: { minutes: number[] } }>)["evidence-offsite-copy"];
  assert.ok(job, "cron-job.org declares it");
  assert.equal(job.base, WORKER, "it runs on the worker, never the page server");
  assert.equal(job.path, "/api/cron/evidence-offsite-copy");
  assert.deepEqual(job.schedule.minutes, [23]);
}

/** The one-command setup (owner, 14 Dec 2026: "automate this"): what it makes is exactly what the job reads. */
function setupScriptMakesWhatTheWorkerReads() {
  // R2's documented S3 pair: access key = token id, secret = SHA-256 hex of the token value.
  assert.deepEqual(s3CredentialsFromToken({ id: "tok123", value: "abc" }), {
    accessKeyId: "tok123",
    secretAccessKey: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  });
  assert.throws(() => s3CredentialsFromToken({ id: "tok123" }), /no id or value/);
  assert.equal(r2BucketResource("acc1", "phoenix-evidence"), "com.cloudflare.edge.r2.bucket.acc1_default_phoenix-evidence");

  assert.equal(pickAccount([{ id: "a", name: "Sato" }]).id, "a");
  assert.throws(() => pickAccount([]), /no Cloudflare account/);
  assert.throws(() => pickAccount([{ id: "a", name: "A" }, { id: "b", name: "B" }]), /--account/);
  assert.equal(pickAccount([{ id: "a", name: "A" }, { id: "b", name: "B" }], "b").id, "b");

  const vars = workerVariables({ accountId: "acc", accessKeyId: "id", secretAccessKey: "secret", bucket: BUCKET });
  assert.deepEqual(vars.map(([name]) => name), ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_EVIDENCE_BUCKET"], "it sets exactly what readR2Config reads");
  const config = readR2Config(Object.fromEntries(vars));
  assert.deepEqual(config, { accountId: "acc", accessKeyId: "id", secretAccessKey: "secret", bucket: BUCKET });

  assert.equal(LOCATION_HINT, "weur", "the copy stays in Europe");
  assert.equal(WORKER_SERVICE, "phoenix-workforce-worker", "the settings go on the worker, where the job runs");

  const source = stripComments(readFileSync("scripts/setup-r2-evidence-copy.mjs", "utf8"));
  assert.ok(source.includes('"--stdin"'), "every value reaches Railway through stdin, never the command line");
  assert.ok(!/cf-r2-jurisdiction|"eu"/.test(source), "never the eu jurisdiction, whose host r2.ts does not speak");
  const printed = [...source.matchAll(/(?:console\.(?:log|error)|stop)\(([^;]*)\);/g)].map((m) => m[1]).join("\n");
  const interpolated = [...printed.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(interpolated.length > 5, "the printed lines were found");
  for (const expression of interpolated) {
    assert.ok(!/secretAccessKey|accessKeyId|\bkey\b|\bvalue\b|token\.result|config/.test(expression), `no key is ever printed: ${expression}`);
  }
  assert.ok(!/DELETE", `\/accounts\/[^`]*\/r2\/buckets/.test(source), "it never deletes a bucket");
}

/**
 * The run's "copied" size is the sum of EVERY file copied, with four copies in flight at once. The first live
 * run (15 Dec 2026) reported 0.08 GB while R2 held 0.35 GB: `total += await copy(file)` read the total before
 * the await, so the copies running beside it were overwritten.
 */
async function copiedSizeCountsEveryFileWithFourInFlight() {
  const files: SourceFile[] = Array.from({ length: 20 }, (_, i) => ({
    bucket: "phoenix-crm-photos",
    createdAt: `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
    mimetype: "image/jpeg",
    name: `visit/${i}.jpg`,
    size: 1000 + i,
  }));
  const failing = new Set(["visit/7.jpg"]);
  const copy = async (file: SourceFile) => {
    await new Promise((resolve) => setTimeout(resolve, 1 + (Number(file.name.match(/\d+/)?.[0]) % 3)));
    if (failing.has(file.name)) throw new Error("R2 refused it");
    return file.size;
  };
  const run = await copyPending(files, copy, { budgetMs: 60_000, concurrency: 4, started: Date.now() });
  const expected = files.filter((f) => !failing.has(f.name)).reduce((sum, f) => sum + f.size, 0);
  assert.equal(run.copied, 19, "every file but the refused one is counted");
  assert.equal(run.copiedBytes, expected, "the copied size is the sum of every copied file, not a quarter of it");
  assert.equal(run.failed.length, 1);
  assert.equal(run.failed[0].key, "phoenix-crm-photos/visit/7.jpg");
  assert.equal(run.done.size, 20, "a refused file is done for this run too, so it is not tried twice in one run");

  const spent = await copyPending(files, copy, { budgetMs: 0, concurrency: 4, started: Date.now() });
  assert.equal(spent.copied, 0, "a spent budget copies nothing");
}
