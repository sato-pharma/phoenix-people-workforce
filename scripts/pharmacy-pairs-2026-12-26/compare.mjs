import fs from "node:fs";
const dir = new URL("./", import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir), "utf8").trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((x) => x.length >= 2);
export const verdict = new Map(); export const problems = [];
for (const f of fs.readdirSync(dir).filter((f) => /^verdict-\d\d\.txt$/.test(f)).sort()) {
  const want = [...fs.readFileSync(new URL(f.replace("verdict", "read"), dir), "utf8").matchAll(/^#(\d+)/gm)].map((m) => +m[1]);
  const got = new Map(read(f).map(([i, v]) => [+i, v]));
  const missing = want.filter((i) => !got.has(i)), extra = [...got.keys()].filter((i) => !want.includes(i)), odd = [...got].filter(([, v]) => !/^[SLDU]$/.test(v));
  if (missing.length || extra.length || odd.length) problems.push({ f, missing, extra, odd });
  for (const [i, v] of got) verdict.set(i, v);
}
export const mine = new Map(["mine.txt", "mine2.txt"].flatMap((f) => read(f)).map(([i, v]) => [+i, v]));
