import { readFileSync, writeFileSync } from "node:fs";
const rows = JSON.parse(readFileSync("sign-phones.json", "utf8"));
const key = (p) => String(p ?? "").replace(/[^0-9]/g, "").slice(-10);
const dist = (a, b) => a.length === b.length ? [...a].filter((c, i) => c !== b[i]).length : 99;
const out = []; let typed = 0, same = 0, landline = 0;
for (const r of rows) {
  const p = key(r.phone); if (!p) continue;
  const n = [...new Set(r.his.flatMap((b) => b.n))]; if (!n.length) continue;
  if (!/^1[0125]\d{8}$/.test(p)) { landline++; continue; }
  typed++;
  if (n.some((x) => key(x) === p)) { same++; continue; }
  const near = Math.min(...n.map((x) => dist(key(x), p)));
  out.push({ ...r, sign: n, near, elsewhereInPhoto: r.all.some((x) => key(x) === p) });
}
writeFileSync("wrong63/list.json", JSON.stringify(out));
console.log({ typed, same, landline, differ: out.length, near: out.filter((r) => r.near <= 2).length, doctors: new Set(out.map((r) => r.customer)).size, elsewhere: out.filter((r) => r.elsewhereInPhoto).length, bySource: out.reduce((m, r) => ((m[r.source] = (m[r.source] ?? 0) + 1), m), {}), strong: out.filter((r) => r.strong).length });
for (const [i, r] of out.sort((a, b) => a.near - b.near).entries()) console.log(i, r.name, "|", r.line, "| typed", r.phone, "| sign", r.sign.join(" "), "| d", r.near, "|", r.his.filter(b => b.n.length).map((b) => b.leg + (b.people.length > 1 ? "·" + b.people.length + "p" : "")).join(","), r.elsewhereInPhoto ? "ELSEWHERE" : "");
writeFileSync("wrong63/list.json", JSON.stringify(out));
