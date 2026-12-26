// Linked only when: read as one pharmacy, not dropped by me, and, where the proof is thin, called one by the second reader too (or read by me).
import fs from "node:fs"; import { pairs, line } from "./sheet.mjs"; import { verdict } from "./compare.mjs"; import { join, over } from "./final.mjs";
const here = (f) => new URL(f, import.meta.url); const json = (f) => (fs.existsSync(here(f)) ? JSON.parse(fs.readFileSync(here(f), "utf8")) : []);
const byMe = new Set([...json("shown-1.json"), ...json("shown-2.json"), ...json("shown-4.json"), ...json("shown-5.json")]); const need = new Set([...json("shown-3.json"), ...json("once.json")]);
const second = new Map(fs.readdirSync(here("./")).filter((f) => /^second-\d\d\.txt$/.test(f)).flatMap((f) => fs.readFileSync(here(f), "utf8").trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/)).map(([i, v]) => [+i, v])));
const S = pairs.filter((p) => (over.get(p.id) ?? verdict.get(p.id)) === "S"); const waiting = S.filter((p) => need.has(p.id) && !second.has(p.id));
const agreed = S.filter((p) => !need.has(p.id) || byMe.has(p.id) || second.get(p.id) === "S"); const refused = S.filter((p) => need.has(p.id) && second.has(p.id) && second.get(p.id) !== "S");
const { kept, twice, root } = join(agreed); const against = pairs.filter((p) => (over.get(p.id) ?? verdict.get(p.id)) === "D" && root(p.l) === root(p.r));
console.log({ read: verdict.size, S: S.length, waitingForSecond: waiting.length, secondSaidNo: refused.length, agreed: agreed.length, kept: kept.length, enteredTwice: twice.length, joinedThoughReadAsTwo: against.length });
if (process.argv[2] === "sample") { const once = agreed.filter((p) => !need.has(p.id) && !byMe.has(p.id)); let s = 31337; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; const pick = once.map((p) => [rnd(), p]).sort((a, b) => a[0] - b[0]).slice(0, 60).map((x) => x[1]); console.log("read once only:", once.length); console.log(pick.map(line).join("\n")); }
if (process.argv[2] === "against") console.log(against.map(line).join("\n"));
if (process.argv[2] === "save") { fs.writeFileSync(process.argv[3], JSON.stringify(kept.map((p) => ({ id: p.id, left: p.l.key, right: p.r.key })))); console.log("saved", kept.length); }
