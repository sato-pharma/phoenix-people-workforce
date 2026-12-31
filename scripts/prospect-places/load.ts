/**
 * Loads the Prospection map from the file `read-overture.py` wrote: sorts it by `src/lib/prospection/open-places.ts`,
 * writes it, then removes every row this run did not write, so the table is always one whole release, sorted one way.
 *
 *     node scripts/run-ts.mjs --env scripts/prospect-places/load.ts <places.json> <release>            a dry run
 *     node scripts/run-ts.mjs --env scripts/prospect-places/load.ts <places.json> <release> --apply    writes
 *
 * It writes the database the environment names and says which one first (`--env` is `.env.local`, which is PRODUCTION).
 * Nothing in the table is a Phoenix customer.
 */
import { readFileSync } from "node:fs";

import { sortOpenPlaces, type OpenPlaceRow, type ProvenAnswers } from "@/lib/prospection/open-places";
import { isUnproven } from "@/lib/prospection/rules";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { refuseUnknownFlags } from "../lib/refuse-arguments.mjs";

refuseUnknownFlags({ entry: import.meta.url, known: ["--apply"], name: "prospect-places/load" });

/** A release this much smaller than what is loaded is a broken file, not a smaller country. */
const LEAST_SHARE_OF_BEFORE = 0.7;
const PAGE = 500;

const [file, release] = process.argv.slice(2).filter((argument) => !argument.startsWith("--"));
if (!file || !/^\d{4}-\d{2}-\d{2}(\.\d+)?$/.test(release ?? "")) throw new Error("usage: load.ts <places.json> <release, such as 2026-12-16.0> [--apply]");

const proven = JSON.parse(readFileSync(new URL("./proven-specialities.json", import.meta.url), "utf8")) as ProvenAnswers;
const places = sortOpenPlaces(JSON.parse(readFileSync(file, "utf8")) as OpenPlaceRow[], proven);
const count = (kind: string) => places.filter((place) => place.kind === kind).length;
console.log(`${places.length} places: ${count("hospital")} hospitals, ${count("clinic")} clinics, ${count("doctor")} doctors; ${places.filter((place) => place.phone).length} with a phone`);
const unproven = places.filter(isUnproven);
console.log(`${unproven.length} doctors have no proven speciality and never reach the page: look them up and add them to proven-specialities.json`);

const database = getSupabaseAdmin();
const before = await database.from("prospect_places").select("id", { count: "exact", head: true });
if (before.error) throw before.error;
console.log(`database ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname.split(".")[0]}, ${before.count ?? 0} places in it now`);
if (places.length < (before.count ?? 0) * LEAST_SHARE_OF_BEFORE) throw new Error("This file holds far fewer places than the table does. Nothing was written.");

if (!process.argv.includes("--apply")) {
  console.log("dry run: nothing written. Add --apply to write.");
} else {
  const written = new Date().toISOString();
  for (let at = 0; at < places.length; at += PAGE) {
    const rows = places.slice(at, at + PAGE).map((place) => ({ ...place, release, updated_at: written }));
    const { error } = await database.from("prospect_places").upsert(rows, { onConflict: "id" });
    if (error) throw error;
  }
  const old = await database.from("prospect_places").delete({ count: "exact" }).lt("updated_at", written);
  if (old.error) throw old.error;
  const after = await database.from("prospect_places").select("id", { count: "exact", head: true }).eq("release", release);
  if (after.error) throw after.error;
  console.log(`written: ${after.count} places of ${release}; ${old.count ?? 0} older rows removed`);
}
