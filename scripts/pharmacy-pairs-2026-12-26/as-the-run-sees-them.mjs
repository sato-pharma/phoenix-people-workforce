// The 9,805 read pairs in the shape the nightly run builds them (src/lib/pharmacy-register/pair-witnesses.ts), for training.
import fs from "node:fs";
const [S, K] = [process.argv[2] + "/", process.argv[3] + "/"]; const R = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const read = new Map(R(K + "read-pairs.json").map((p) => [p.id, p])); const q = new Map();
for (const d of ["pairs", "pairs2"]) for (const x of R(S + d + "/data.json").questions) q.set(x.id, x);
const seen = new Set(), out = [];
for (const d of ["pairs", "pairs2"]) for (const p of R(S + d + "/pairs.json")) {
  const r = read.get(p.id); if (!r || seen.has(p.id)) continue; seen.add(p.id); const x = q.get(p.id);
  const at = (name, address) => (clean(address) === clean(name) ? "" : clean(address));
  const side = (s, own) => ({ name: clean(s.name), address: at(s.name, s.address), otherAddresses: own.group.map((g) => at(g.name, g.address)), brickId: s.brickId, tied: own.group.length });
  out.push({ id: p.id, left: p.l.key, right: p.r.key, brickId: r.brickId, one: r.one, pair: { ...r.pair, google: null, left: side(x.left_shop, p.l), right: side(x.right_shop, p.r) } });
}
fs.writeFileSync(K + "read-pairs-for-training.json", JSON.stringify(out)); console.log(out.length);
