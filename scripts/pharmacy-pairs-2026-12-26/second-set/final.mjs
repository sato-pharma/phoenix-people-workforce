import fs from "node:fs"; import { pairs, line } from "./sheet.mjs"; import { verdict } from "./compare.mjs";
const here = (f) => new URL(f, import.meta.url);
export const over = new Map(fs.readFileSync(here("override.txt"), "utf8").trim().split(/\r?\n/).filter(Boolean).map((l) => l.trim().split(" ")).map(([i, v]) => [+i, v]));
export const say = (p) => over.get(p.id) ?? verdict.get(p.id);
const node = (s) => s.pharmacyId ?? s.key;
export function join(list) {
  const up = new Map(), codes = new Map(), root = (k) => { while (up.has(k) && up.get(k) !== k) k = up.get(k); return k; };
  for (const p of list) for (const s of [p.l, p.r]) codes.set(node(s), new Set([s.key, ...s.group.map((g) => g.key)]));
  const kept = [], twice = [];
  // The best pair of a shop goes first: an address on both sides, then the likelihood, then the older question.
  const rank = (p) => (p.l.addresses.length && p.r.addresses.length ? 1 : 0) + (/same address/.test(p.reason) ? 1 : 0);
  for (const p of [...list].sort((a, b) => rank(b) - rank(a) || b.likelihood - a.likelihood || a.id - b.id)) {
    const [a, b] = [root(node(p.l)), root(node(p.r))];
    if (a === b) { kept.push(p); continue; }
    const A = codes.get(a), B = codes.get(b), c = (s) => [...s].map((k) => k.split("|")[0]);
    if (c(A).some((x) => c(B).includes(x))) { twice.push(p); continue; }
    up.set(b, a); codes.set(a, new Set([...A, ...B])); kept.push(p);
  }
  return { kept, twice, root: (s) => root(node(s)), codes };
}
if (process.argv[2] === "check") {
  const S = pairs.filter((p) => say(p) === "S"); const { kept, twice, root } = join(S);
  const read = new Set([1, 2, 3, 4].flatMap((n) => JSON.parse(fs.readFileSync(here(`thin-${n}.json`), "utf8"))).concat(JSON.parse(fs.readFileSync(here("sample.json"), "utf8"))));
  const fresh = (n) => /جديد|حديث|\(\s*ج\s*\)|(^|[\s\-–])ج(?=[\s\-–]|$)|\s2(\s|$)|^2\s/.test(n);
  const same = (r, s) => r.company === s.company;
  const odd = S.filter((p) => !read.has(p.id) && fresh(p.l.name) !== fresh(p.r.name) && p.rivals.some((r) => (same(r, p.l) && fresh(r.name) === fresh(p.r.name)) || (same(r, p.r) && fresh(r.name) === fresh(p.l.name))));
  const against = pairs.filter((p) => say(p) === "D" && root(p.l) === root(p.r));
  console.log({ S: S.length, kept: kept.length, enteredTwice: twice.length, oldNew: odd.length, joinedThoughReadAsTwo: against.length });
  console.log("=== OLD/NEW\n" + odd.map(line).join("\n")); console.log("=== CONTRADICTION\n" + against.map(line).join("\n"));
}
