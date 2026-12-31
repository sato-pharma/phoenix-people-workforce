/**
 * Asks Google for the address of each side of the pairs that were read one by one, for `pair-checker-rows.ts`. Free: place ids only.
 *
 *   node scripts/run-ts.mjs --env scripts/pharmacy-register/ask-google-for-read-pairs.ts <read pairs.json> <places.json>
 *
 * It reads the brick names from the database and writes nothing there. Run again, it asks only what is not in the file yet.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { googleAddressIds } from "@/lib/google-maps/server";
import { googleWords } from "@/lib/pharmacy-register/google-places";
import type { CheckerPair } from "@/lib/pharmacy-register/pair-checker";
import { loadRegisterTerritories } from "@/lib/pharmacy-register/server/register-reads";
import { refuseUnknownFlags } from "../lib/refuse-arguments.mjs";

refuseUnknownFlags({ name: "ask-google-for-read-pairs", entry: import.meta.url, known: [] });

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error("Give the read pairs and the file to write.");
const { bricks, closedBricks } = await loadRegisterTerritories();
const nameOf = new Map([...closedBricks, ...bricks].map(({ code, name }) => [code, name]));
writeFileSync(`${to}.bricks.json`, JSON.stringify(Object.fromEntries(nameOf)));
const pairs = JSON.parse(readFileSync(from, "utf8")) as Array<{ pair: CheckerPair }>;
const places: Record<string, string[]> = existsSync(to) ? JSON.parse(readFileSync(to, "utf8")) : {};
const waiting = [...new Set(pairs.flatMap(({ pair }) => [pair.left, pair.right].map((side) => googleWords(side, nameOf.get(side.brickId) ?? ""))))].filter((words) => words && !places[words]);
console.log(`${waiting.length} addresses to ask`);

const save = () => writeFileSync(to, JSON.stringify(places));
let [at, asked, refused] = [0, 0, 0];
/** 500 a minute: the key's own limit is 600, and Phoenix asks with the same key. */
const EVERY_MS = 120;
const started = Date.now();
await Promise.all(Array.from({ length: 8 }, async () => {
  while (at < waiting.length) {
    const turn = at++;
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, started + turn * EVERY_MS - Date.now())));
    const found = await googleAddressIds(waiting[turn]);
    if (found) places[waiting[turn]] = found;
    else refused += 1;
    if ((asked += 1) % 1000 === 0) {
      save();
      console.log(`${asked} asked, ${refused} refused, ${Math.round((Date.now() - started) / 1000)} s`);
    }
  }
}));
save();
console.log(`done: ${Object.keys(places).length} addresses, ${refused} refused`);
process.exit(0);
