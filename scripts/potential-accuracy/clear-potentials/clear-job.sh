set -e
# Clears named potentials so their reps can enter them again (owner, 24 Dec 2026: "Clear the 32"). Dry run unless MODE=apply. list.json = [customer id, product family, rx].
MODE=dry
D=~/phoenix/scratch-clear
R=~/phoenix/phoenix-workforce
mkdir -p "$D"
cat > "$D/list.json" <<'EOL'
[["1c1a7b31-02d0-4158-bdac-aeb9781fa1cb","Royafloxacin",200],["04f42b10-1735-48fc-ba49-439b4875a723","Royafloxacin",200],["8d66025d-28bc-42f3-b05e-7537650f40d5","Royafloxacin",200],["ebbc8f2f-9875-4368-bff8-4aae1e885922","Royafloxacin",100],["cc546e9d-1095-4d09-a451-7fd72350f892","Royafloxacin",100],["ee6102b7-4b1d-4fe9-a53c-0807deca9fdf","Royafloxacin",100],["29e6bd70-9133-46e0-8438-8c921b91e241","Saginko",60],["5db485b6-ff2a-4798-9f52-6e786a8df5e9","Saginko",60],["052e5db0-fcce-421a-b32e-de3e0e6e70d6","Royafloxacin",60],["ba0b12a3-740e-4124-bd0b-b11b5f92f15b","Saginko",52],["16d54560-bba9-4254-81e2-8147d98ed909","Rispadex",200],["e79807d0-fd27-470d-8fa8-bfb412d53426","Tebofortin",150],["3e46f8ec-31bf-4e91-aa09-b1b6bd975497","Dolabactin",120],["4fbdfb6d-532f-43fb-b11d-753ce30682bf","Tebofortin",150],["74d406de-0026-4a47-aab5-2141616921a4","Tebofortin",100],["55423364-54e4-4650-b354-5147a8f5cff7","Tebofortin",100],["ae9a5453-27cb-446e-8fe2-e6878dfc9ae8","Tebofortin",100],["d73f3bd0-ea8f-4871-978f-bea464fff15f","Tebofortin",100],["975abe96-1755-430f-b72d-2472b4baad47","Tebofortin",100],["17c64c33-ae53-4ed1-8743-f8e7b9663f26","Tebofortin",100],["6770bb0a-1f42-4d89-b34a-4bd006869423","Tebofortin",100],["425fee94-a611-4e1c-a2fe-243129ae0a79","Lacto Advanced",500],["c5cfad99-4a8f-4165-82a7-1c2b6ff8df15","Lacto Advanced",500],["1443e4a5-272a-4d0f-b8b0-c3ee187febab","Lacto Advanced",240],["cf779393-d029-4a02-bd8e-558f6cec8961","Lacto Advanced",200],["7c784b68-b65f-4200-811a-037b197aaacb","Ivyronc",150],["36c9d89a-ed2b-4d65-abc7-fe97c79db3ad","Ivyronc",100],["0c1ee138-ab4d-4c8f-af23-de777b62d8ef","Lacto Advanced",100],["84787793-aa33-4869-a149-2f81c6f797b7","Guamusin",100],["d57e5306-6a42-4380-8c2a-9c869dc81690","Ivyronc",100],["24171548-3934-4730-a169-8621580b77ca","Ivyronc",100],["8520c1eb-4c4b-48bf-9784-93059553b5e0","Ivyronc",100]]
EOL
cat > "$D/clear.ts" <<'EOF'
import { readFileSync } from "node:fs";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { createAccessContext } from "@/lib/auth/permissions";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { administerCustomerPotential } from "@/lib/phoenix-crm/server/customer-potential";
const APPLY = process.env.MODE === "apply"; const db = getSupabaseAdmin(); const T = "phoenix_crm_customer_potentials";
if (!String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL).includes("ozucdzovmcqvepbozvqf")) throw new Error("not production");
const list = JSON.parse(readFileSync(process.env.LIST!, "utf8")) as Array<[string, string, number]>; const WANT = Number(process.env.WANT);
if (list.length !== WANT) throw new Error(`expected ${WANT}, the list holds ${list.length}`);
const ids = [...new Set(list.map((l) => l[0]))];
const pots = await db.from(T).select("*").in("customer_id", ids); if (pots.error) throw pots.error;
const cust = await db.from("phoenix_crm_customers").select("id, name, seat_id, status, is_test, list_type").in("id", ids); if (cust.error) throw cust.error; const byId = new Map(cust.data!.map((c: any) => [c.id, c]));
const plan = list.map(([id, fam, rx]) => { const c: any = byId.get(id); const p: any = pots.data!.filter((x: any) => x.customer_id === id && x.product_family === fam); if (!c || c.status !== "active" || c.is_test) throw new Error("not an active real customer: " + id); if (p.length !== 1 || p[0].rx_per_month !== rx || p[0].is_test) throw new Error(`${c.name} ${fam}: expected ${rx}, found ${JSON.stringify(p.map((x: any) => x.rx_per_month))}`); return { c, p: p[0], left: pots.data!.filter((x: any) => x.customer_id === id && x.product_family !== fam).length }; });
const q = (v: any) => (v === null || v === undefined ? "null" : typeof v === "number" || typeof v === "boolean" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const cols = Object.keys(plan[0].p); console.log("UNDO begin;"); for (const x of plan) console.log(`UNDO insert into public.${T} (${cols.join(", ")}) values (${cols.map((k) => q(x.p[k])).join(", ")}) on conflict do nothing; -- ${x.c.name}`); console.log("UNDO commit;");
for (const x of plan) console.log(`PLAN ${x.c.seat_id} ${x.c.name} ${x.p.product_family} ${x.p.rx_per_month} | other products saved: ${x.left}`);
const login = await db.from("app_auth_users").select("login_id, hr_id, role").eq("hr_id", "B-10").eq("is_active", true); if (login.error) throw login.error; if (login.data!.length !== 1) throw new Error("one login expected"); const row: any = login.data![0];
const viewer = await resolvePhoenixCrmViewer(createAccessContext({ hrId: row.hr_id, loginId: row.login_id, role: row.role, source: "session" }));
if (!APPLY) { console.log(`DRY RUN: ${plan.length} would be cleared, nothing written`); process.exit(0); }
let done = 0; for (const x of plan) { const r = await administerCustomerPotential(viewer, { seatId: x.c.seat_id, test: false, customerId: x.c.id, action: "clear_potential", family: x.p.product_family }); if (r.done !== "cleared") throw new Error(`${x.c.name}: ${r.done}`); done++; }
const after = await db.from(T).select("customer_id, product_family").in("customer_id", ids); if (after.error) throw after.error;
const still = list.filter(([id, fam]) => after.data!.some((x: any) => x.customer_id === id && x.product_family === fam)).length;
console.log(`CLEARED ${done}, still saved ${still}, other products kept ${after.data!.length} of ${pots.data!.length - list.length}`); process.exit(0);
EOF
cd "$R"; MODE=$MODE WANT=32 LIST="$D/list.json" node scripts/run-ts.mjs --env "$D/clear.ts" || { rm -rf "$D"; exit 1; }
rm -rf "$D"
