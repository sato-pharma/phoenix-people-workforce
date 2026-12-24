set -e
# The seven pharmacies saved with zeros as their code (owner, 24 Dec 2026: "Save all proven codes"). Dry run unless MODE=apply.
MODE=dry
D=~/phoenix/scratch-zero-codes
R=~/phoenix/phoenix-workforce
mkdir -p "$D"
cat > "$D/save.ts" <<'EOF'
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { filePharmacyDetails } from "@/lib/phoenix-crm/server/pharmacy-details";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
const APPLY = process.env.MODE === "apply"; const db = getSupabaseAdmin(); const SEAT = "SEAT-PED-REP-AB2";
if (!String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL).includes("ozucdzovmcqvepbozvqf")) throw new Error("not production");
const T = "phoenix_crm_pharmacy_codes"; const q = (v: any) => `'${String(v).replace(/'/g, "''")}'`;
const shops: Array<[string, string, number, string, string]> = [
  ["النيل", "63af23c2-69ca-4ef9-85d5-899284cb8484", 179, "1507895", "356342"],
  ["د/سحر", "48da284e-3d8f-4250-af15-9ca26872538e", 177, "1527683", "357808"],
  ["الدواء", "3776850d-d174-40d4-9078-682a4be0f8b6", 171, "1559071", "358544"],
  ["الشيبينى", "b71f2fc7-ef78-406b-81e3-b6b62369b81b", 113, "1501561", "356131"],
  ["عبد السلام خاطر", "90f53713-554c-4ab2-933c-0f35735b221f", 117, "1553093", "443953"],
  ["محمد صباح", "bcb0cbe3-7465-4aba-91cb-832e76c7416a", 194, "1549456", "444258"],
  ["ابرهيم عبد الغنى", "98cd54d8-93cb-4792-81fe-a36a5528c6f5", 180, "1557088", "408432"],
];
const undo = ["begin;"]; const plan: any[] = [];
for (const [name, id, rowId, ps, is] of shops) {
  const { data, error } = await db.from(T).select("*").eq("crm_customer_id", id); if (error) throw error;
  if (data!.length !== 1 || Number(data![0].id) !== rowId || !/^0+$/.test(data![0].code)) throw new Error(`${name}: not the one zero code expected: ${JSON.stringify(data)}`);
  const who = await db.from("phoenix_crm_customers").select("name, seat_id, list_type, is_test").eq("id", id).single(); if (who.error) throw who.error;
  if (who.data.name !== name || who.data.seat_id !== SEAT || who.data.list_type !== "Pharmacy" || who.data.is_test) throw new Error(`${name}: another pharmacy: ${JSON.stringify(who.data)}`);
  const kind = data![0].distributor as string; const mine = kind === "ibn_sina" ? is : ps; const other = kind === "ibn_sina" ? { distributor: "pharma_overseas", code: ps } : { distributor: "ibn_sina", code: is };
  for (const [d, c] of [["pharma_overseas", ps], ["ibn_sina", is]]) { const held = await db.from(T).select("crm_customer_id").eq("distributor", d).eq("code_key", pharmacyCodeKey(c)); if (held.error) throw held.error; if (held.data!.length) throw new Error(`${name}: ${d} ${c} is on another pharmacy`); }
  undo.push(`update public.${T} set code=${q(data![0].code)}, code_key=${q(data![0].code_key)}, reported_by_hr_id=${q(data![0].reported_by_hr_id)} where id=${rowId}; -- ${name}`, `delete from public.${T} where crm_customer_id=${q(id)} and distributor=${q(other.distributor)} and code=${q(other.code)} and reported_by_hr_id='B-10';`);
  plan.push({ name, id, rowId, was: data![0].code, kind, mine, other }); console.log(`PLAN ${name}: ${kind} ${data![0].code} -> ${mine}, adds ${other.distributor} ${other.code}`);
}
undo.push("commit;"); for (const l of undo) console.log("UNDO " + l);
if (!APPLY) { console.log("DRY RUN: nothing written"); process.exit(0); }
for (const p of plan) {
  const { data, error } = await db.from(T).update({ code: p.mine, code_key: pharmacyCodeKey(p.mine), reported_by_hr_id: "B-10" }).eq("id", p.rowId).eq("code", p.was).select("id"); if (error) throw error; if (data!.length !== 1) throw new Error(`${p.name}: the zero code was not corrected`);
  const done = await filePharmacyDetails({ seatId: SEAT, actorHrId: "B-10", isTest: false, customerId: p.id, source: "add_pharmacy", codes: [{ ...p.other, codeKey: pharmacyCodeKey(p.other.code) }] as any, pin: null });
  console.log(`SAVED ${p.name}: ${p.kind} ${p.mine} corrected, ${done.codesAdded} code added, pin moved ${done.pinned}`);
}
process.exit(0);
EOF
cd "$R"; git log -1 --format='%h' >&2
MODE=$MODE node scripts/run-ts.mjs --env "$D/save.ts" || { rm -rf "$D"; exit 1; }
rm -rf "$D"
