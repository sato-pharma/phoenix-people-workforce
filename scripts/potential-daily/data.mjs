// Customer potential per rep, read LIVE from production with the same rules as the app's own board
// (src/lib/phoenix-crm/server/customer-potential-board.ts): PM customers, status active (= validated), no test
// rows, REP seats of open lines. Read-only. Refuses to run against anything but production.
import { readFileSync } from "node:fs";
const PRIMARY = "F:/Phoenix Workforce/phoenix-workforce";
const PROD_REF = "ozucdzovmcqvepbozvqf";
const env = {};
for (const line of readFileSync(`${PRIMARY}/.env.local`, "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const BASE = env.NEXT_PUBLIC_SUPABASE_URL, KEY = env.SUPABASE_SERVICE_ROLE_KEY;
if (!BASE?.includes(PROD_REF) || !KEY) throw new Error(".env.local does not name production");

// Paged to the last row: production answers at most 1,000 rows at a time.
async function all(path) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${BASE}/rest/v1/${path}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Range: `${from}-${from + 999}` } });
    if (!res.ok) throw new Error(`${path.split("?")[0]}: ${res.status} ${await res.text()}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
const key = (v) => String(v ?? "").trim().toUpperCase();
export const cairoDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d);

export async function load() {
  const [seats, rollout, customers, potentials, people, products, links] = await Promise.all([
    all("au_v_org_tree?select=seat_id,seat_tier,line_code,line_name,area_name,region_name,occupant_hr_id,is_other_pseudo_dm&seat_tier=eq.REP&order=seat_id,occupant_hr_id"),
    all("phoenix_crm_line_rollout?select=line_code,opens_on&order=line_code"),
    all("phoenix_crm_customers?select=id,seat_id&list_type=eq.PM&status=eq.active&is_test=eq.false&order=id"),
    all("phoenix_crm_customer_potentials?select=id,customer_id,seat_id,product_family,rx_per_month&is_test=eq.false&order=id"),
    all("employees?select=hr_id,full_name,nickname&order=hr_id"),
    all("source_of_sales_products?select=product_code,family,line&active=eq.true&order=product_code"),
    all("phoenix_crm_customer_pharmacy_links?select=id,customer_id,seat_id,direct_order,sato_code&is_test=eq.false&removed_at=is.null&order=id"),
  ]);
  const today = cairoDay();
  const open = new Set(rollout.filter((r) => r.opens_on && r.opens_on <= today).map((r) => r.line_code));
  const nameOf = new Map(people.map((p) => [key(p.hr_id), { full: p.full_name?.trim(), nick: p.nickname?.trim() }]));
  const seatMap = new Map();
  for (const s of seats) {
    if (s.is_other_pseudo_dm || !open.has(s.line_code)) continue;
    const held = seatMap.get(s.seat_id) ?? { ...s, people: [], customers: new Set(), filled: new Set(), linked: new Set(), rx: {} };
    if (s.occupant_hr_id) held.people.push(key(s.occupant_hr_id));
    seatMap.set(s.seat_id, held);
  }
  for (const c of customers) seatMap.get(c.seat_id)?.customers.add(c.id);
  for (const p of potentials) {
    const s = seatMap.get(p.seat_id);
    if (!s?.customers.has(p.customer_id)) continue;
    s.filled.add(p.customer_id);
    s.rx[p.product_family] = (s.rx[p.product_family] ?? 0) + Number(p.rx_per_month ?? 0);
  }
  // A direct-order pharmacy still waiting for its Sato code is NOT linked (the app's own isPharmacyLinked rule).
  for (const l of links) {
    const s = seatMap.get(l.seat_id);
    if (s?.customers.has(l.customer_id) && (!l.direct_order || l.sato_code?.trim())) s.linked.add(l.customer_id);
  }
  const lines = {};
  for (const s of seatMap.values()) {
    const line = (lines[s.line_code] ??= { code: s.line_code, name: s.line_name, seats: [], products: [...new Set(products.filter((p) => p.line === s.line_name).map((p) => p.family))].sort() });
    line.seats.push({ seat: s.seat_id, region: s.region_name, area: s.area_name, people: s.people.map((h) => ({ hr: h, ...nameOf.get(h) })), customers: s.customers.size, filled: s.filled.size, linked: s.linked.size, rx: s.rx });
  }
  return { today, lines };
}
if (process.argv[1]?.endsWith("data.mjs")) {
  const d = await load();
  for (const l of Object.values(d.lines)) {
    console.log(`\n## ${l.name} [${l.code}] products=${l.products.join(",")} seats=${l.seats.length}`);
    for (const s of l.seats) console.log([s.seat, s.region, s.area, s.people.map((p) => `${p.hr}:${p.full}${p.nick ? ` (${p.nick})` : ""}`).join(" + ") || "VACANT", s.customers, s.filled, JSON.stringify(s.rx)].join(" | "));
  }
}
