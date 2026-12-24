set -e
D=~/phoenix/scratch-codes
R=~/phoenix/phoenix-workforce
mkdir -p "$D"
sed -E 's/^(async function (readFamilies|readPublished|companyBasis|figuresOf)\b)/export \1/' "$R/src/lib/phoenix-crm/server/potential-sales.ts" > "$D/ps-open.ts"
cat > "$D/read.ts" <<'EOF'
import { monthsOfHalf, typedCodePairs } from "@/lib/phoenix-crm/potential-sales-rules";
import { withSameShopCodes } from "@/lib/phoenix-crm/same-shop-rules";
import { loadSameShopGroups } from "@/lib/sales/same-shop-codes";
import { companyBasis, readFamilies, readPublished, figuresOf } from "./ps-open.ts";
const LINE: any = { PED: "pedia", AIF: "anti_infective", CNS: "cns" };
const CODES: any = {
  "63af23c2-69ca-4ef9-85d5-899284cb8484": ["النيل", "1507895", "356342"],
  "48da284e-3d8f-4250-af15-9ca26872538e": ["د/سحر", "1527683", "357808"],
  "3776850d-d174-40d4-9078-682a4be0f8b6": ["الدواء", "1559071", "358544"],
  "b71f2fc7-ef78-406b-81e3-b6b62369b81b": ["الشيبينى", "1501561", "356131"],
  "90f53713-554c-4ab2-933c-0f35735b221f": ["عبد السلام خاطر", "1553093", "443953"],
  "5622114c-7747-4272-98a2-13c0406b9405": ["عبد الشافى", "1552021", "446285"],
  "bcb0cbe3-7465-4aba-91cb-832e76c7416a": ["محمد صباح", "1549456", "444258"],
  "98cd54d8-93cb-4792-81fe-a36a5528c6f5": ["ابرهيم عبد الغنى", "1557088", "408432"],
};
const basis: any = await companyBasis(); const [families, published] = await Promise.all([readFamilies(), readPublished("2026-12-24")]);
const months = monthsOfHalf("2026-H2");
const byId = new Map(basis.customers.map((c: any) => [c.customerId, c])); const on = new Map<string, Set<string>>();
for (const l of basis.links) { const id = String(l.pharmacyKey).replace("crm_pharmacy:", ""); if (CODES[id]) on.set(l.customerId, (on.get(l.customerId) ?? new Set()).add(CODES[id][0])); }
const touched = new Set<string>(); for (const [id] of on) { const c: any = byId.get(id); if (!c) continue; c.lineCode = LINE[String(c.seatId).split("-")[1]] ?? null; if (c.lineCode && Object.values(c.potential).some((x: any) => x > 0)) touched.add(id); }
const links2raw = basis.links.map((l: any) => { const k = CODES[String(l.pharmacyKey).replace("crm_pharmacy:", "")]; return k ? { ...l, pairs: [...l.pairs, ...typedCodePairs("pharma_overseas", k[1]), ...typedCodePairs("ibn_sina", k[2])] } : l; });
const links2 = withSameShopCodes(links2raw, await loadSameShopGroups(links2raw.flatMap((l: any) => l.pairs)));
const run = async (links: any) => (await figuresOf({ links, customers: basis.customers, wanted: touched, months, published, families, office: false } as any)).all;
const before = await run(basis.links), after = await run(links2);
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const sum = (all: any[]) => { const o: any = {}; for (const c of all) { const line = c.lineCode ?? LINE[String(c.seatId).split("-")[1]]; const t = (o[c.seatId] ??= { judged: 0, entries: 0, accurate: 0, sold: {} as any }); if (!c.pharmacies.some((p: any) => p.hasCode)) continue; t.judged++; const closed = c.months.filter((m: any) => m.closed).map((m: any) => m.period); for (const p of c.products) { const s = Math.max(0, mean(closed.map((m: string) => p.months[m]?.boxes ?? 0))); t.entries++; if (s >= p.rx) t.accurate++; t.sold[p.family] = +(((t.sold[p.family] ?? 0) + s)).toFixed(2); } } return o; };
console.error("RESULT " + JSON.stringify({ touched: touched.size, before: sum(before), after: sum(after) }));
const shops: any = {}; for (const c of after as any[]) for (const p of c.pharmacies) { const k = Object.values(CODES).find((x: any) => x[0] === p.name || String(p.key).includes(Object.keys(CODES).find((q) => (CODES as any)[q] === x)!)); if (k) shops[(k as any)[0]] = { months: Object.fromEntries(Object.entries(p.months).map(([m, v]: any) => [m, +(+v.boxes).toFixed(1)])) }; }
console.error("SHOPS " + JSON.stringify(shops));
process.exit(0);
EOF
cd "$R"; node scripts/run-ts.mjs --env "$D/read.ts" 2>&1 | grep -E "RESULT|SHOPS|rror" ; rm -rf "$D"
