#!/bin/bash
# INSTALLER, run from Git Bash on the main laptop. Puts spare-line-log.py on the spare as the service phoenix-line-log
# (owner, 2026-12-25: "Log the drops" - proof for WE). Safe to run again after a change to the .py.
# Read it:  ssh phoenix-spare phoenix-line-report [days]
# Off:      ssh phoenix-spare "sudo systemctl disable --now phoenix-line-log"      (the log stays)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
tr -d '\r' < "$here/spare-line-log.py" | ssh -o BatchMode=yes phoenix-spare 'cat > /tmp/phoenix-line-log.new && python3 -m py_compile /tmp/phoenix-line-log.new && sudo install -m 755 /tmp/phoenix-line-log.new /usr/local/lib/phoenix-line-log.py'
tr -d '\r' <<'EOF' | ssh -o BatchMode=yes phoenix-spare "sudo bash -s"
set -eu
cat > /etc/systemd/system/phoenix-line-log.service <<'UNIT'
[Unit]
Description=Phoenix: writes down every home internet drop (owner, 2026-12-25)
After=network.target
[Service]
User=phoenix
StateDirectory=phoenix-line
ExecStart=/usr/bin/python3 /usr/local/lib/phoenix-line-log.py watch
Restart=always
RestartSec=20
Nice=10
MemoryMax=80M
[Install]
WantedBy=multi-user.target
UNIT
printf '#!/bin/sh\nexec /usr/bin/python3 /usr/local/lib/phoenix-line-log.py report "$@"\n' > /usr/local/bin/phoenix-line-report
chmod 755 /usr/local/bin/phoenix-line-report
systemctl daemon-reload
systemctl enable phoenix-line-log >/dev/null 2>&1
systemctl restart phoenix-line-log
sleep 2
echo "service: $(systemctl is-active phoenix-line-log), at start-up: $(systemctl is-enabled phoenix-line-log)"
EOF
