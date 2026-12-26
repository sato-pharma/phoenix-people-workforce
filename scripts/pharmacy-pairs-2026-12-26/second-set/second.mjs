// The thin "one pharmacy" pairs nobody has read twice, cut into parts for a second reader who does not see the first answer.
import fs from "node:fs"; import { pairs, line } from "./sheet.mjs";
const here = (f) => new URL(f, import.meta.url); const ids = new Set(JSON.parse(fs.readFileSync(here("shown-3.json"), "utf8"))); const parts = Number(process.argv[2]);
const list = pairs.filter((p) => ids.has(p.id)).sort((a, b) => (a.brickId < b.brickId ? -1 : a.brickId > b.brickId ? 1 : 0) || a.id - b.id); const size = Math.ceil(list.length / parts);
for (let i = 0; i < parts; i += 1) fs.writeFileSync(here(`again-${String(i + 1).padStart(2, "0")}.txt`), list.slice(i * size, (i + 1) * size).map(line).join("\n\n")); console.log(list.length, "pairs in", parts, "parts of", size);
