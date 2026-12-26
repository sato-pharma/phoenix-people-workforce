// Every pair called one pharmacy that only ONE reader has seen, cut into parts for a second blind reader.
import fs from "node:fs"; import { pairs, line } from "./sheet.mjs"; import { verdict } from "./compare.mjs"; import { over } from "./final.mjs";
const here = (f) => new URL(f, import.meta.url); const json = (f) => (fs.existsSync(here(f)) ? JSON.parse(fs.readFileSync(here(f), "utf8")) : []);
const seen = new Set([1, 2, 3, 4].flatMap((n) => json(`shown-${n}.json`)));
const list = pairs.filter((p) => (over.get(p.id) ?? verdict.get(p.id)) === "S" && !seen.has(p.id)).sort((a, b) => (a.brickId < b.brickId ? -1 : a.brickId > b.brickId ? 1 : 0) || a.id - b.id);
fs.writeFileSync(here("once.json"), JSON.stringify(list.map((p) => p.id))); const parts = 3, size = Math.ceil(list.length / parts);
for (let i = 0; i < parts; i += 1) { const t = list.slice(i * size, (i + 1) * size).map(line).join("\n\n"); fs.writeFileSync(here(`again-0${i + 7}.txt`), t); console.log(`again-0${i + 7}`, list.slice(i * size, (i + 1) * size).length, t.length); }
