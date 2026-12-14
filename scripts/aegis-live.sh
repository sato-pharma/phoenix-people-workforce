#!/usr/bin/env bash
# Read live AEGIS (Railway project aegis, service web, /data/aegis.db) — READ-ONLY.
# Usage: bash ~/.claude/scripts/aegis-live.sh "SELECT hr_id, name FROM users LIMIT 5"
# The database is opened with readOnly:true, so this can never change a record.
# A change goes through AEGIS's own src/lib functions (audited, with a reason), never through this file.
# Key: ~/.ssh/railway_phoenix_ed25519 (registered on the Railway account; id_ed25519 has a passphrase and fails unattended).
set -euo pipefail
sql="${1:?give a SELECT}"
b64=$(printf '%s' "$sql" | base64 -w0)
/usr/bin/ssh -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new \
  -i ~/.ssh/railway_phoenix_ed25519 a8b13d44-be3e-4b1d-bb21-95f11130f897@ssh.railway.com "bash -s" <<EOF
cd /app
node -e '
const {DatabaseSync}=require("node:sqlite");
const db=new DatabaseSync("/data/aegis.db",{readOnly:true});
const sql=Buffer.from("$b64","base64").toString();
const rows=db.prepare(sql).all();
console.table(rows);
console.log(rows.length+" rows");
'
EOF
