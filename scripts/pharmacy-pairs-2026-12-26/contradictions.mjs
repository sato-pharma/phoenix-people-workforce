// Off the copy: which pairs read as TWO pharmacies would end up as one after the list is linked? And how big do the joined pharmacies get?
import fs from "node:fs"; const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), "utf8"));
const reg = read("register-before-2.json"), list = read("one-pharmacy-2.json"), said = [...read("all-verdicts.json"), ...read("all-verdicts-2.json")];
const own = new Map(), set = new Map(), info = new Map(); for (const c of reg.codes) { const k = `${c.company}|${c.code_key}`; own.set(k, c.pharmacy_id); info.set(k, `${c.sheet_name} @ ${c.sheet_address ?? "-"}`); set.set(c.pharmacy_id, (set.get(c.pharmacy_id) ?? new Set()).add(k)); }
for (const q of reg.questions) for (const s of [q.left_shop, q.right_shop]) { const k = `${s.company}|${s.codeKey}`; if (!info.has(k)) info.set(k, `${s.name ?? ""} @ ${s.address ?? "-"}`); }
const get = (k) => own.get(k) ?? k; const touched = new Set(); let fresh = 0, joined = 0, codes = 0;
for (const p of list) { const A = get(p.left), B = get(p.right); if (A === B) continue; const x = set.get(A), y = set.get(B); if (!x && !y) fresh += 1; else if (x && y) joined += 1; else codes += 1; const all = new Set([...(x ?? [p.left]), ...(y ?? [p.right])]); for (const k of all) own.set(k, A); set.set(A, all); set.delete(B); touched.add(A); }
const live = [...touched].filter((t) => set.has(t)); console.log({ pharmaciesTouched: live.length, newPharmacies: fresh, codeAdded: codes, twoBecomeOne: joined, biggest: Math.max(...live.map((t) => set.get(t).size)) });
const bad = said.filter((p) => p.verdict === "D" && own.has(p.left) && own.get(p.left) === own.get(p.right)); console.log("read as two, ends as one:", bad.length);
for (const p of bad) console.log(`#${p.id}\n A ${p.left} ${info.get(p.left)}\n B ${p.right} ${info.get(p.right)}\n all: ${[...set.get(own.get(p.left))].map((k) => `${k} ${info.get(k)}`).join(" ; ")}`);
