set -e
# Second half of maher-code-job.sh: the line dropped after the Ibn Sina code. Adds Pharma Overseas 1545190 only if it is not there.
D=~/phoenix/scratch-maher-finish
R=~/phoenix/phoenix-workforce
mkdir -p "$D"
cat > "$D/save.ts" <<'EOF'
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { filePharmacyDetails } from "@/lib/phoenix-crm/server/pharmacy-details";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
const db = getSupabaseAdmin(); const ID = "33c3614c-9c4b-4ced-a928-658049f35707"; const T = "phoenix_crm_pharmacy_codes";
if (!String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL).includes("ozucdzovmcqvepbozvqf")) throw new Error("not production");
const read = async () => { const r = await db.from(T).select("id, crm_customer_id, distributor, code, reported_by_hr_id").or(`crm_customer_id.eq.${ID},code_key.eq.1545190,code_key.eq.435536`); if (r.error) throw r.error; return r.data!; };
const now = await read(); if (now.some((r) => r.crm_customer_id !== ID)) throw new Error("a code is on another pharmacy: " + JSON.stringify(now));
if (!now.some((r) => r.distributor === "ibn_sina" && r.code === "435536")) throw new Error("the Ibn Sina code is not there: " + JSON.stringify(now));
if (now.some((r) => r.distributor === "pharma_overseas")) console.log("ALREADY THERE"); else { const done = await filePharmacyDetails({ seatId: "SEAT-PED-REP-AB2", actorHrId: "B-10", isTest: false, customerId: ID, source: "add_pharmacy", codes: [{ distributor: "pharma_overseas", code: "1545190", codeKey: pharmacyCodeKey("1545190") }] as any, pin: null }); console.log("ADDED " + JSON.stringify(done)); }
console.log("NOW " + JSON.stringify(await read())); process.exit(0);
EOF
cd "$R"; node scripts/run-ts.mjs --env "$D/save.ts" || { rm -rf "$D"; exit 1; }
rm -rf "$D"
