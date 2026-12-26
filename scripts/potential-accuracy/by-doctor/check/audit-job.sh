set -e
D=~/phoenix/scratch-accuracy-audit
R=~/phoenix/phoenix-workforce
mkdir -p "$D"
sed -E 's/^(async function (readFamilies|readPublished|companyBasis|figuresOf)\b)/export \1/' "$R/src/lib/phoenix-crm/server/potential-sales.ts" > "$D/ps-open.ts"
grep -c '^export async function \(readFamilies\|readPublished\|companyBasis\|figuresOf\)' "$D/ps-open.ts" >&2
cat > "$D/read.ts" <<'EOF'
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { createAccessContext } from "@/lib/auth/permissions";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadPotentialBoard } from "@/lib/phoenix-crm/server/customer-potential-board";
import { monthsOfHalf, potentialSalesLineCode } from "@/lib/phoenix-crm/potential-sales-rules";
import { companyBasis, readFamilies, readPublished, figuresOf } from "./ps-open.ts";

const db = getSupabaseAdmin();
const login = await db.from("app_auth_users").select("login_id, hr_id, role").eq("hr_id", "B-10").eq("is_active", true);
if (login.error) throw login.error;
if ((login.data ?? []).length !== 1) throw new Error("expected one login, found " + (login.data ?? []).length);
const row = login.data![0] as { login_id: string; hr_id: string; role: string };
const viewer = await resolvePhoenixCrmViewer(createAccessContext({ hrId: row.hr_id, loginId: row.login_id, role: row.role, source: "session" }));
const board = await loadPotentialBoard(viewer);
const territories = board.territories.filter((place) => potentialSalesLineCode(place.lineName));
const seats = new Map(territories.map((place) => [place.seatId, place]));
const [basis, families, published] = await Promise.all([companyBasis(), readFamilies(), readPublished(viewer.cairoToday)]);
const months = monthsOfHalf("2026-H2");
const byId = new Map(basis.customers.map((customer) => [customer.customerId, customer]));
const wanted = new Set<string>();
const zeroOnly: Record<string, number> = {};
for (const customerRow of basis.customerRows) {
  const customer = byId.get(String(customerRow.id));
  const place = seats.get(String(customerRow.seat_id));
  if (!customer || !place) continue;
  if (!Object.values(customer.potential).some((rx) => rx > 0)) { zeroOnly[place.seatId] = (zeroOnly[place.seatId] ?? 0) + 1; continue; }
  Object.assign(customer, { customerName: String(customerRow.name ?? ""), lineCode: potentialSalesLineCode(place.lineName), lineName: place.lineName, areaName: place.areaName, repName: place.repName, teamId: place.teamId });
  wanted.add(customer.customerId);
}
const ask = { links: basis.links, customers: basis.customers, wanted, months, published, families };
const { all } = await figuresOf({ ...ask, office: false });
const { all: withOffice } = await figuresOf({ ...ask, office: true });
const officeOf = new Map(withOffice.map((customer) => [customer.customerId, customer.products]));
const officeShops = new Map(withOffice.map((customer) => [customer.customerId, customer.pharmacies]));
const shopsOf = (list: any[]) => list.map((p) => ({ key: p.key, name: p.name, coded: p.hasCode, waiting: p.waiting, shared: p.sharedWith, months: Object.fromEntries(Object.entries(p.months).map(([k, v]: any) => [k, v.boxes])) }));
const boxes = (products: any[]) => products.map((p) => ({ family: p.family, rx: p.rx, months: Object.fromEntries(Object.entries(p.months).map(([k, v]: any) => [k, v.boxes])) }));
const out = {
  readAt: new Date().toISOString(), cairoToday: viewer.cairoToday, months, published: [...published].sort(),
  territories: territories.map((place: any) => ({ line: potentialSalesLineCode(place.lineName), seatId: place.seatId, teamId: place.teamId, teamName: place.teamName, repName: place.repName, areaName: place.areaName, teamManager: place.teamManager, customers: place.customers, filled: place.filled, zeroOnly: zeroOnly[place.seatId] ?? 0 })),
  customers: all.map((c) => ({ id: c.customerId, name: c.customerName, seatId: c.seatId, closed: c.months.filter((m) => m.closed).map((m) => m.period), potential: byId.get(c.customerId)!.potential, products: boxes(c.products), office: boxes(officeOf.get(c.customerId) ?? []), codes: c.pharmacies.filter((p) => p.hasCode).length, pharmacies: c.pharmacies.length, shared: c.pharmacies.filter((p) => p.sharedWith > 0).length, phs: shopsOf(c.pharmacies), phsOffice: shopsOf(officeShops.get(c.customerId) ?? []) })),
};
Object.assign(out, { audit: { links: basis.links.map((l: any) => [l.customerId, l.pharmacyKey, l.pairs.map((p: any) => [p.distributorCode, p.codeKey, p.brickId])]), potentials: basis.customers.map((c: any) => [c.customerId, c.potential]), families: [...families] } });
const text = JSON.stringify(out).replace(/[^\x20-\x7e]/g, (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
const { writeFileSync } = await import("node:fs");
writeFileSync(process.env.HOME + "/phoenix/scratch-accuracy-audit/out.json", text);
console.error("customers " + out.customers.length + " bytes " + text.length);
process.exit(0);
EOF
cd "$R"
git log -1 --format='%h %s' >&2
free -m | sed -n 2p >&2
node scripts/run-ts.mjs --env "$D/read.ts"
gzip -c "$D/out.json" | base64 -w 76
rm -rf "$D"
