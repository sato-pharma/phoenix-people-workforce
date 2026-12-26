// Pairs still standing where the name is common and no number is shared: only a street or a town may tie them.
import fs from "node:fs"; import { pairs, line } from "./sheet.mjs"; import { verdict } from "./compare.mjs"; import { over } from "./final.mjs";
const second = new Map([1,2,3,4,5,6].flatMap((n) => fs.readFileSync(new URL(`second-0${n}.txt`, import.meta.url), "utf8").trim().split(/\r?\n/).map((l) => l.split(/\s+/)).map(([i, v]) => [+i, v])));
const list = pairs.filter((p) => (over.get(p.id) ?? verdict.get(p.id)) === "S" && (!second.has(p.id) || second.get(p.id) === "S"));
const lat = (t) => t.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)); const nums = (s) => new Set(s.addresses.concat(s.group.flatMap((g) => g.addresses ?? (g.address ? [g.address] : []))).flatMap((a) => lat(a).match(/\d+/g) ?? []));
const seenByMe = new Set([1, 2, 4].flatMap((n) => JSON.parse(fs.readFileSync(new URL(`shown-${n}.json`, import.meta.url), "utf8"))));
const street = (s) => s.addresses.some((a) => /(^|[\s\-–\/,.@])(ش|شارع|طريق)([\s\/.]|$)|شارع|ش\s/.test(a));
const out = list.filter((p) => p.elsewhere >= 5 && !seenByMe.has(p.id) && street(p.l) && street(p.r) && ![...nums(p.l)].some((n) => nums(p.r).has(n)));
console.log("standing", list.length, "common, a street on both sides, no shared number:", out.length); console.log(out.map((p) => line(p).split("\n").filter((l) => !/rivals/.test(l)).join("\n")).join("\n"));
