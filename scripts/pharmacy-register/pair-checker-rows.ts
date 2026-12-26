/**
 * The pairs that were read one by one, as the checker sees them: one line of numbers to a pair, for `train-pair-checker.py`.
 *
 *   node scripts/run-ts.mjs scripts/pharmacy-register/pair-checker-rows.ts <read pairs.json> <places.json> <rows.json>
 *
 * The first is a list of {brickId, one, pair} where `pair` is a CheckerPair and `one` is what the reading ended in; the
 * second comes from `ask-google-for-read-pairs.ts`. They name real pharmacies, so neither is ever put in this repository.
 * It reads and writes no database.
 */
import { readFileSync, writeFileSync } from "node:fs";

import { googleSays, googleWords } from "@/lib/pharmacy-register/google-places";
import { pairFeatures, type CheckerPair } from "@/lib/pharmacy-register/pair-checker";
import { refuseUnknownFlags } from "../lib/refuse-arguments.mjs";

refuseUnknownFlags({ name: "pair-checker-rows", entry: import.meta.url, known: [] });

const [from, asked, to] = process.argv.slice(2);
if (!from || !asked || !to) throw new Error("Give the read pairs, Google's answers and the file to write.");
const read = JSON.parse(readFileSync(from, "utf8")) as Array<{ brickId: string; one: boolean; pair: CheckerPair }>;
const places = JSON.parse(readFileSync(asked, "utf8")) as Record<string, string[]>;
const bricks = JSON.parse(readFileSync(`${asked}.bricks.json`, "utf8")) as Record<string, string>;
const said = new Map<string, number>();
const rows = read.map(({ brickId, one, pair }) => {
  const [left, right] = [pair.left, pair.right].map((side) => googleWords(side, bricks[side.brickId] ?? ""));
  const google = googleSays(places[left], places[right]);
  const key = `${google ?? "not asked"}, ${one ? "one pharmacy" : "not proven"}`;
  said.set(key, (said.get(key) ?? 0) + 1);
  return { brickId, one, features: pairFeatures({ ...pair, google }) };
});
writeFileSync(to, JSON.stringify(rows));
console.log(`${read.length} pairs, ${read.filter(({ one }) => one).length} of them one pharmacy`);
console.log(Object.fromEntries([...said].sort()));
