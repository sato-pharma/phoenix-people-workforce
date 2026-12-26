// The "one pharmacy" verdicts that need a second reading, not shown before. node next.mjs <round>
import fs from "node:fs"; import { pairs, line } from "./sheet.mjs"; import { verdict, mine, problems } from "./compare.mjs"; import { join, over } from "./final.mjs";
const here = (f) => new URL(f, import.meta.url); const round = process.argv[2];
const count = {}; for (const v of verdict.values()) count[v] = (count[v] ?? 0) + 1; console.log("read", verdict.size, "of", pairs.length, count, "problems", JSON.stringify(problems).slice(0, 400));
const table = {}, off = []; for (const [id, m] of mine) { const v = verdict.get(id); if (!v) continue; table[`mine ${m} / reader ${v}`] = (table[`mine ${m} / reader ${v}`] ?? 0) + 1; if (m !== "S" && v === "S") off.push(id); } console.log(table, "reader S where I did not:", off.join(" "));
const seen = new Set(fs.readdirSync(here("./")).filter((f) => /^shown-\d+\.json$/.test(f) && f !== `shown-${round}.json`).flatMap((f) => JSON.parse(fs.readFileSync(here(f), "utf8"))));
const S = pairs.filter((p) => (over.get(p.id) ?? verdict.get(p.id)) === "S"); const { twice } = join(S); const clash = new Set(twice.map((p) => p.id));
const fresh = (n) => /جديد|حديث|كبر|\(\s*ج\s*\)|(^|[\s\-–])ج(?=[\s\-–]|$)|\s2(\s|$)|^2\s/.test(n);
const thin = (p) => { const same = /same address|recorded by a person/.test(p.reason), two = p.l.brickId !== p.r.brickId, blank = !p.l.addresses.length || !p.r.addresses.length;
  return clash.has(p.id) || off.includes(p.id) || blank || /differ/.test(p.reason) || (/house number/.test(p.reason)) || (two && !same) || (p.rivals.length && !same) || (p.elsewhere >= 4 && /no address/.test(p.reason)) || fresh(p.l.name) !== fresh(p.r.name) || /another order|inside the other/.test(p.reason); };
const list = S.filter((p) => !seen.has(p.id) && thin(p)); fs.writeFileSync(here(`shown-${round}.json`), JSON.stringify(list.map((p) => p.id)));
fs.writeFileSync(here(`show-${round}.txt`), list.map(line).join("\n")); console.log("S", S.length, "clash", clash.size, "to re-read now", list.length, "letters", list.map(line).join("\n").length);
