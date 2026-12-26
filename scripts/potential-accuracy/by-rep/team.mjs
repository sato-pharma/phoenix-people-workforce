import { readFileSync } from "node:fs";
const S = process.argv[2]; const live = JSON.parse(readFileSync(S + "/live.json", "utf8")); const r = JSON.parse(readFileSync(S + "/score.json", "utf8"));
const tm = new Map(live.territories.map((t) => [t.line + t.seatId.split("-").pop(), JSON.stringify(t.teamManager ?? t.teamName)]));
const g = new Map();
for (const x of r.filter((x) => x.entries)) { const k = x.line + " " + tm.get(x.line + x.seat); (g.get(k) ?? g.set(k, []).get(k)).push(x); }
const out = [...g].map(([k, l]) => ({ k, reps: l.length, svs: l.reduce((a, b) => a + b.svs * b.judged, 0) / l.reduce((a, b) => a + b.judged, 0), ok: l.reduce((a, b) => a + b.ok, 0), e: l.reduce((a, b) => a + b.entries, 0), names: l.map((x) => x.rep.split(" ")[0] + " " + x.svs.toFixed(0)).join(", ") })).sort((a, b) => a.k.split(" ")[0].localeCompare(b.k.split(" ")[0]) || b.svs - a.svs);
for (const o of out) console.log(o.k, "| reps", o.reps, "|", o.svs.toFixed(1), "|", `${o.ok}/${o.e}`, "|", o.names);
