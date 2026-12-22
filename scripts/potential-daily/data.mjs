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

// One page, asked again when the connection drops or the server is briefly unavailable (22 Dec 2026: one drop used to
// stop the whole run). Reads only, so asking twice changes nothing. A real refusal (bad key, bad query) is never retried.
const WAITS = [2, 5, 10, 20];
async function readPage(path, from) {
  const table = path.split("?")[0];
  for (let attempt = 0; ; attempt++) {
    let why;
    try {
      const res = await fetch(`${BASE}/rest/v1/${path}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Range: `${from}-${from + 999}` }, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return await res.json();
      why = `${res.status} ${(await res.text()).slice(0, 300)}`;
      if (res.status < 500 && res.status !== 408 && res.status !== 429) attempt = Infinity;
    } catch (e) {
      why = e.cause?.code ?? e.cause?.message ?? e.message;
    }
    if (attempt >= WAITS.length) throw new Error(attempt === Infinity ? `${table}: ${why}` : `${table}: production could not be read after ${WAITS.length + 1} tries (${why})`);
    console.error(`${table}: ${why}; trying again in ${WAITS[attempt]}s`);
    await new Promise((r) => setTimeout(r, WAITS[attempt] * 1000));
  }
}

// Paged to the last row: production answers at most 1,000 rows at a time.
async function all(path) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = await readPage(path, from);
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
const key = (v) => String(v ?? "").trim().toUpperCase();
export const cairoDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d);

export const dayBefore = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const dayOf = (at) => (at ? cairoDay(new Date(at)) : null);
// What was added YESTERDAY, the dashboard's own rule (src/lib/phoenix-crm/potential-progress-rules.ts): a pharmacy counts on
// linked_at, a figure on entered_at, and a customer ONCE, on the day of the first figure or the first linked pharmacy.
const nothingAdded = () => ({ links: 0, waiting: 0, linked: 0, filled: 0, entries: 0, rx: {} });

export async function load() {
  const [seats, rollout, customers, potentials, people, products, links, dms] = await Promise.all([
    all("au_v_org_tree?select=seat_id,parent_seat_id,seat_tier,line_code,line_name,area_name,region_name,occupant_hr_id,is_other_pseudo_dm&seat_tier=eq.REP&order=seat_id,occupant_hr_id"),
    all("phoenix_crm_line_rollout?select=line_code,opens_on&order=line_code"),
    all("phoenix_crm_customers?select=id,seat_id&list_type=eq.PM&status=eq.active&is_test=eq.false&order=id"),
    all("phoenix_crm_customer_potentials?select=id,customer_id,seat_id,product_family,rx_per_month,entered_at&is_test=eq.false&order=id"),
    all("employees?select=hr_id,full_name,nickname&order=hr_id"),
    all("source_of_sales_products?select=product_code,family,line&active=eq.true&order=product_code"),
    all("phoenix_crm_customer_pharmacy_links?select=id,customer_id,seat_id,direct_order,sato_code,origin,linked_at&is_test=eq.false&removed_at=is.null&order=id"),
    // The DM seat above each rep seat: the sheet groups its reps under it (owner, 17 Dec 2026). An acting DM counts as the DM.
    all("au_v_org_tree?select=seat_id,seat_tier,region_name,occupant_hr_id&seat_tier=in.(DM,ACTING_DM)&order=seat_id,occupant_hr_id"),
  ]);
  // --today counts what was added TODAY so far, for an evening update; the 09:00 run counts yesterday.
  const today = cairoDay(), yesterday = process.argv.includes("--today") ? today : dayBefore(today);
  const open = new Set(rollout.filter((r) => r.opens_on && r.opens_on <= today).map((r) => r.line_code));
  const nameOf = new Map(people.map((p) => [key(p.hr_id), { full: p.full_name?.trim(), nick: p.nickname?.trim() }]));
  const dmMap = new Map();
  for (const m of dms) {
    const held = dmMap.get(m.seat_id) ?? { seat: m.seat_id, region: m.region_name ?? "", acting: m.seat_tier === "ACTING_DM", people: [] };
    if (m.occupant_hr_id) held.people.push({ hr: key(m.occupant_hr_id), ...nameOf.get(key(m.occupant_hr_id)) });
    dmMap.set(m.seat_id, held);
  }
  const seatMap = new Map();
  for (const s of seats) {
    if (s.is_other_pseudo_dm || !open.has(s.line_code)) continue;
    const held = seatMap.get(s.seat_id) ?? { ...s, people: [], customers: new Set(), filled: new Set(), linked: new Set(), linkCount: new Map(), bySystem: 0, byHand: 0, links: 0, waiting: 0, rx: {}, added: nothingAdded(), firstFigure: new Map(), firstLink: new Map(), lastDay: null };
    if (s.occupant_hr_id) held.people.push(key(s.occupant_hr_id));
    seatMap.set(s.seat_id, held);
  }
  for (const c of customers) seatMap.get(c.seat_id)?.customers.add(c.id);
  for (const p of potentials) {
    const s = seatMap.get(p.seat_id);
    if (!s?.customers.has(p.customer_id)) continue;
    s.filled.add(p.customer_id);
    s.rx[p.product_family] = (s.rx[p.product_family] ?? 0) + Number(p.rx_per_month ?? 0);
    const day = dayOf(p.entered_at);
    if (day && !(s.lastDay >= day)) s.lastDay = day;
    if (day && !(s.firstFigure.get(p.customer_id) <= day)) s.firstFigure.set(p.customer_id, day);
    if (day !== yesterday) continue;
    s.added.entries += 1;
    s.added.rx[p.product_family] = (s.added.rx[p.product_family] ?? 0) + Number(p.rx_per_month ?? 0);
  }
  // A direct-order pharmacy still waiting for its Sato code is NOT linked (the app's own isPharmacyLinked rule).
  for (const l of links) {
    const s = seatMap.get(l.seat_id);
    if (!s?.customers.has(l.customer_id)) continue;
    const day = dayOf(l.linked_at);
    // The last day he linked a pharmacy (waiting ones too) or filled a figure: a stall is read from it.
    if (day && !(s.lastDay >= day)) s.lastDay = day;
    // Chosen from the system's list or added by hand (the app's own isAddedByHand rule): the waiting ones are in it too.
    if (l.origin === "manual") s.byHand += 1; else s.bySystem += 1;
    if (l.direct_order && !l.sato_code?.trim()) { s.waiting += 1; if (day === yesterday) s.added.waiting += 1; continue; }
    s.linked.add(l.customer_id);
    s.linkCount.set(l.customer_id, (s.linkCount.get(l.customer_id) ?? 0) + 1);
    s.links += 1;
    if (day === yesterday) s.added.links += 1;
    if (day && !(s.firstLink.get(l.customer_id) <= day)) s.firstLink.set(l.customer_id, day);
  }
  // Each customer's stage, the app's own potentialStage (src/lib/phoenix-crm/potential-dashboard-rules.ts): filled; else
  // "ready" with PHARMACY_LINKS_MIN (2) or more LINKED pharmacies — he can fill it now; else he still needs pharmacies.
  const LINKS_MIN = 2;
  for (const s of seatMap.values()) {
    s.added.filled = [...s.firstFigure.values()].filter((day) => day === yesterday).length;
    s.added.linked = [...s.firstLink.values()].filter((day) => day === yesterday).length;
    s.ready = [...s.customers].filter((c) => !s.filled.has(c) && (s.linkCount.get(c) ?? 0) >= LINKS_MIN).length;
    s.needs = s.customers.size - s.filled.size - s.ready;
  }
  const lines = {};
  for (const s of seatMap.values()) {
    const line = (lines[s.line_code] ??= { code: s.line_code, name: s.line_name, seats: [], products: [...new Set(products.filter((p) => p.line === s.line_name).map((p) => p.family))].sort() });
    line.seats.push({ seat: s.seat_id, dm: dmMap.get(s.parent_seat_id) ?? { seat: s.parent_seat_id ?? "none", region: s.region_name ?? "", acting: false, people: [] }, region: s.region_name, area: s.area_name, people: s.people.map((h) => ({ hr: h, ...nameOf.get(h) })), customers: s.customers.size, filled: s.filled.size, ready: s.ready, needs: s.needs, linked: s.linked.size, links: s.links, waiting: s.waiting, bySystem: s.bySystem, byHand: s.byHand, rx: s.rx, added: s.added, lastDay: s.lastDay });
  }
  return { today, yesterday, lines };
}
if (process.argv[1]?.endsWith("data.mjs")) {
  const d = await load();
  for (const l of Object.values(d.lines)) {
    console.log(`\n## ${l.name} [${l.code}] products=${l.products.join(",")} seats=${l.seats.length}`);
    for (const s of l.seats) console.log([s.seat, s.region, s.area, s.people.map((p) => `${p.hr}:${p.full}${p.nick ? ` (${p.nick})` : ""}`).join(" + ") || "VACANT", s.customers, s.filled, JSON.stringify(s.rx)].join(" | "));
  }
}
