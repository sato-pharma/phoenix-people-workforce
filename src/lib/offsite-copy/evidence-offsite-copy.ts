import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { listR2Objects, putR2Object, R2_ENV_NAMES, readR2Config, type R2Config } from "@/lib/offsite-copy/r2";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { plural } from "@/lib/format/plural";

/**
 * THE OFF-SITE COPY OF THE EVIDENCE FILES (owner, 14 Dec 2026: "Cloudflare R2. An off-site copy of the
 * evidence photos. The Drive backup covers only the database and the code").
 *
 * Every hour, on the worker, this lists the evidence buckets in Supabase Storage, lists what the R2 bucket
 * already holds, and copies the files R2 lacks — oldest first, until the run's time is spent. The copy is
 * keyed `<bucket>/<path>`, exactly as stored, so a restore is a straight copy back.
 *
 * 🔴 It NEVER deletes in R2, and never writes a key R2 already holds (`offsiteTargetKey`). A photo deleted,
 * overwritten or lost in Supabase stays off-site: that is what an off-site copy is for. It stores the files as they are (the R2 bucket is private; its key lives only
 * on the worker), and it copies only the buckets below — evidence, not WhatsApp media, CVs or error shots.
 */

/** The buckets that hold evidence: the field photos, trips, marketing, direct orders and licences. */
export const EVIDENCE_BUCKETS = [
  "phoenix-crm-photos",
  "phoenix-field-camera",
  "outstation-evidence",
  "marketing-evidence",
  "marketing-finance-evidence",
  "direct-order-evidence",
  "direct-order-invoices",
  "pharmacy-licenses",
] as const;

/** A run stops STARTING files after this, so it ends inside the route's 300-second limit. */
export const COPY_BUDGET_MS = 230_000;
/** Files copied at once. */
export const COPY_CONCURRENCY = 4;
/** A file still not off-site this long after it was stored means the copy is falling behind. */
export const FALLING_BEHIND_HOURS = 48;

export type SourceFile = { bucket: string; name: string; size: number; mimetype: string | null; createdAt: string };

export type CopyFailure = { key: string; reason: string };

export type EvidenceCopyRead =
  | { kind: "not_configured"; missing: string[] }
  | {
      kind: "ran";
      sourceFiles: number;
      sourceBytes: number;
      alreadyOffsite: number;
      copied: number;
      copiedBytes: number;
      failed: CopyFailure[];
      left: number;
      oldestLeftCreatedAt: string | null;
    };

export type EvidenceCopyVerdict = { outcome: "success" | "fail"; detail: string };

export const offsiteKey = (file: Pick<SourceFile, "bucket" | "name">) => `${file.bucket}/${file.name}`;

/**
 * Where a file goes off-site, or null when R2 already holds it.
 *
 * 🔴 A KEY R2 HOLDS IS NEVER WRITTEN AGAIN. A file whose size differs from the copy R2 holds has been
 * REPLACED in Supabase since it was copied, and it used to be uploaded to the same key, which
 * overwrote the first copy: the original of a re-uploaded, tampered or truncated photo then existed
 * nowhere, which is the one thing this copy is for. The replacement now goes BESIDE the first copy,
 * under `<key>.replaced-<its size>`, and the first copy stays as it was. A size of 0 or less is
 * unknown on either side and is never compared.
 */
export function offsiteTargetKey(file: SourceFile, offsite: ReadonlyMap<string, number>): string | null {
  const key = offsiteKey(file);
  const held = offsite.get(key);
  if (held === undefined) return key;
  if (!(held > 0 && file.size > 0 && held !== file.size)) return null;
  const replacedKey = `${key}.replaced-${file.size}`;
  return offsite.has(replacedKey) ? null : replacedKey;
}

/** The files R2 does not hold yet (a replaced file counts until its own copy is there), oldest first. */
export function filesToCopy(source: readonly SourceFile[], offsite: ReadonlyMap<string, number>): SourceFile[] {
  return source
    .filter((file) => offsiteTargetKey(file, offsite) !== null)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : offsiteKey(a) < offsiteKey(b) ? -1 : 1));
}

const gigabytes = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GB`;

/** The heartbeat's word on one run. */
export function judgeEvidenceCopy(read: EvidenceCopyRead, nowMs: number): EvidenceCopyVerdict {
  if (read.kind === "not_configured") {
    return {
      outcome: "fail",
      detail: `No off-site copy yet: Cloudflare R2 is not set up on the worker (missing ${read.missing.join(", ")}).`,
    };
  }
  const held = read.alreadyOffsite + read.copied;
  const summary =
    `${held} of ${read.sourceFiles} evidence files are off-site in Cloudflare R2 (${gigabytes(read.sourceBytes)} in Supabase); ` +
    `${read.copied} copied this run (${gigabytes(read.copiedBytes)}), ${read.left} still to copy.`;
  if (read.failed.length > 0) {
    const first = read.failed[0];
    return { outcome: "fail", detail: `${read.failed.length} ${plural(read.failed.length, "file")} could not be copied — first ${first.key}: ${first.reason}. ${summary}` };
  }
  if (read.oldestLeftCreatedAt) {
    const ageHours = (nowMs - Date.parse(read.oldestLeftCreatedAt)) / 3_600_000;
    // The first fill starts with every file "old", so a run that is still copying is catching up, never
    // behind. Behind is a run that copied nothing while a file has waited past the limit.
    if (ageHours > FALLING_BEHIND_HOURS && read.copied === 0) {
      return { outcome: "fail", detail: `The copy is falling behind: a file stored ${Math.round(ageHours)} hours ago is still not off-site. ${summary}` };
    }
  }
  return { outcome: "success", detail: summary };
}

/** Every evidence file Supabase lists, a page at a time. */
async function listSourceFiles(): Promise<SourceFile[]> {
  const admin = getSupabaseAdmin();
  const files: SourceFile[] = [];
  let after: { bucket: string; name: string } | null = null;
  for (let page = 0; page < 1_000; page += 1) {
    const { data, error } = await admin.rpc("phx_storage_objects_for_offsite_copy", {
      p_after_bucket: after?.bucket ?? null,
      p_after_name: after?.name ?? null,
      p_buckets: [...EVIDENCE_BUCKETS],
      p_limit: 5000,
    });
    if (error) throw new Error(`Supabase Storage could not be listed: ${error.message}`);
    const rows = (data ?? []) as Array<{ bucket_id: string; name: string; size: number | string | null; mimetype: string | null; created_at: string }>;
    for (const row of rows) {
      files.push({ bucket: row.bucket_id, createdAt: row.created_at, mimetype: row.mimetype, name: row.name, size: Number(row.size ?? 0) });
    }
    if (rows.length < 5000) return files;
    const last = rows[rows.length - 1];
    after = { bucket: last.bucket_id, name: last.name };
  }
  throw new Error("Supabase Storage listing did not end after 1,000 pages");
}

async function copyOne(config: R2Config, file: SourceFile, targetKey: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin().storage.from(file.bucket).download(file.name);
  if (error || !data) throw new Error(`Supabase could not hand the file back (${error?.message ?? "no data"})`);
  const body = new Uint8Array(await data.arrayBuffer());
  await putR2Object(config, targetKey, body, file.mimetype ?? (data.type || null));
  return body.byteLength;
}

/**
 * Copies the pending files a few at a time until the budget is spent.
 *
 * 🔴 THE SIZE IS AWAITED INTO ITS OWN CONSTANT BEFORE IT IS ADDED. `total += await copy(file)` reads `total`
 * BEFORE the await, so with four copies in flight each one writes back a stale total plus its own file and
 * the others' sizes are lost: the first run on 15 Dec 2026 reported 0.08 GB copied while R2 held 0.35 GB.
 */
export async function copyPending(
  pending: SourceFile[],
  copy: (file: SourceFile) => Promise<number>,
  options: { budgetMs: number; concurrency: number; started: number },
): Promise<{ copied: number; copiedBytes: number; failed: CopyFailure[]; done: Set<string> }> {
  let copied = 0;
  let copiedBytes = 0;
  const failed: CopyFailure[] = [];
  const done = new Set<string>();
  let next = 0;
  const worker = async () => {
    while (next < pending.length && Date.now() - options.started < options.budgetMs) {
      const file = pending[next];
      next += 1;
      try {
        const bytes = await copy(file);
        copiedBytes += bytes;
        copied += 1;
      } catch (error) {
        failed.push({ key: offsiteKey(file), reason: describeThrown(error) });
      }
      done.add(offsiteKey(file));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, options.concurrency) }, worker));
  return { copied, copiedBytes, failed, done };
}

/** One run: list both sides, copy what R2 lacks until the budget is spent. */
export async function runEvidenceOffsiteCopy(options: { budgetMs?: number; concurrency?: number; dryRun?: boolean } = {}): Promise<EvidenceCopyRead> {
  const config = readR2Config();
  if (!config) return { kind: "not_configured", missing: R2_ENV_NAMES.filter((name) => !process.env[name]?.trim()) };

  const started = Date.now();
  const budgetMs = options.budgetMs ?? COPY_BUDGET_MS;
  const source = await listSourceFiles();
  const offsite = await listR2Objects(config, "");
  const pending = filesToCopy(source, offsite);
  const sourceBytes = source.reduce((sum, file) => sum + Math.max(file.size, 0), 0);

  const run = options.dryRun
    ? { copied: 0, copiedBytes: 0, failed: [] as CopyFailure[], done: new Set<string>() }
    : await copyPending(pending, (file) => copyOne(config, file, offsiteTargetKey(file, offsite) ?? offsiteKey(file)), {
        budgetMs,
        concurrency: options.concurrency ?? COPY_CONCURRENCY,
        started,
      });
  const { copied, copiedBytes, failed, done } = run;
  const left = pending.filter((file) => !done.has(offsiteKey(file)));
  return {
    alreadyOffsite: source.length - pending.length,
    copied,
    copiedBytes,
    failed,
    kind: "ran",
    left: left.length,
    oldestLeftCreatedAt: left[0]?.createdAt ?? null,
    sourceBytes,
    sourceFiles: source.length,
  };
}
