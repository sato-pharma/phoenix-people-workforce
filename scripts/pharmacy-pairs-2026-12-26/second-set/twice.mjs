// A random look at the thin pairs both readers accepted.
import fs from "node:fs"; import { pairs, line } from "./sheet.mjs"; import { verdict } from "./compare.mjs"; import { over } from "./final.mjs";
const need = new Set(JSON.parse(fs.readFileSync(new URL("shown-3.json", import.meta.url), "utf8")));
const second = new Map([1,2,3,4,5,6].flatMap((n) => fs.readFileSync(new URL(`second-0${n}.txt`, import.meta.url), "utf8").trim().split(/\r?\n/).map((l) => l.split(/\s+/)).map(([i, v]) => [+i, v])));
const list = pairs.filter((p) => need.has(p.id) && (over.get(p.id) ?? verdict.get(p.id)) === "S" && second.get(p.id) === "S");
let s = 4242; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
console.log(list.length); console.log(list.map((p) => [rnd(), p]).sort((a, b) => a[0] - b[0]).slice(0, 80).map((x) => line(x[1])).join("\n"));
