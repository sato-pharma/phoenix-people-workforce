/**
 * Phoenix CRM — the light copies of the photos taken before 26 Dec 2026 (server/small-photos.ts).
 *
 * New photos get theirs from the night's pass, or the first time a list draws them. This makes the rest in one
 * go, the places in use first, so the first person to open a long list does not wait for them. It only adds
 * files to the copies' own bucket: no photo and no record is changed, and a run cut short is simply run again.
 *
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-small-photos.ts            counts, makes nothing
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-small-photos.ts --apply    makes them
 */

import { readEveryPage } from "@/lib/phoenix-crm/server/paged-read";
import { downloadPhoto } from "@/lib/phoenix-crm/server/photos";
import { saveSmallPhoto } from "@/lib/phoenix-crm/server/small-photos";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

refuseUnknownFlags({ entry: import.meta.url, known: ["--apply"], name: "phoenix-crm-small-photos" });

const AT_ONCE = 6;
const apply = process.argv.includes("--apply");
const supabase = getSupabaseAdmin();

/** The copies already made, page by page in name order. */
async function copiesMade(): Promise<Set<string>> {
  const made = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const page: { data: unknown; error: unknown } = await supabase.rpc("phx_storage_objects_for_offsite_copy", {
      p_after_bucket: after === null ? null : "phoenix-crm-photos-small",
      p_after_name: after,
      p_buckets: ["phoenix-crm-photos-small"],
      p_limit: 1000,
    });
    if (page.error) throw page.error;
    const rows = (page.data ?? []) as { name: string }[];
    for (const row of rows) made.add(row.name);
    if (rows.length < 1000) return made;
    after = rows.at(-1)!.name;
  }
}

async function photoPaths(): Promise<string[]> {
  const read = await readEveryPage<{ photo_path: string | null; status: string }>(
    () => supabase.from("phoenix_crm_places").select("id, photo_path, status").eq("is_test", false).not("photo_path", "is", null).order("id"),
    { maxRows: 100_000, what: "The places with a photo", whenFull: "refuse" },
  );
  if (read.error) throw read.error;
  const inUse = read.rows.filter((row) => row.status === "active");
  const before = read.rows.filter((row) => row.status !== "active");
  return [...new Set([...inUse, ...before].map((row) => row.photo_path!))];
}

const [made, paths] = await Promise.all([copiesMade(), photoPaths()]);
const wanted = paths.filter((path) => !made.has(path));
console.log(`${paths.length} place photos, ${made.size} copies made already, ${wanted.length} to make.`);
if (!apply) {
  console.log("Nothing was made. Add --apply to make them.");
} else {
  let done = 0;
  let failed = 0;
  await mapWithConcurrency(wanted, AT_ONCE, async (path) => {
    const bytes = await downloadPhoto(path).catch(() => null);
    if (bytes && (await saveSmallPhoto(path, bytes))) done += 1;
    else failed += 1;
    if ((done + failed) % 500 === 0) console.log(`${done + failed} of ${wanted.length}, ${failed} failed`);
  });
  console.log(`Made ${done}, failed ${failed}.`);
}
