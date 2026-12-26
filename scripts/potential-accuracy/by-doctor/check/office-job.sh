set -e
D=~/phoenix/scratch-accuracy-office
R=~/phoenix/phoenix-workforce
mkdir -p "$D"
sed -E 's/^const loadOfficeMonth\b/export const loadOfficeMonth/' "$R/src/lib/phoenix-crm/server/potential-sales.ts" > "$D/ps-open.ts"
cat > "$D/read.ts" <<'EOT'
import { loadOfficeMonth } from "./ps-open.ts";
import { writeFileSync } from "node:fs";
const out: any = {};
for (const m of ["2026-07","2026-08","2026-09","2026-10","2026-11"]) out[m] = await loadOfficeMonth("CNS", m);
writeFileSync(process.env.HOME + "/phoenix/scratch-accuracy-office/out.json", JSON.stringify(out));
process.exit(0);
EOT
cd "$R"
node scripts/run-ts.mjs --env "$D/read.ts" >&2
gzip -c "$D/out.json" | base64 -w 76
rm -rf "$D"
