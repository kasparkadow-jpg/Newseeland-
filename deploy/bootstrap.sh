#!/usr/bin/env bash
# Einmal-Setup für den STRATO VPS (Ubuntu 24.04). Als root ausführen:
#   curl -fsSL https://raw.githubusercontent.com/kasparkadow-jpg/Newseeland-/claude/relaxed-euler-9xtw6b/deploy/bootstrap.sh | bash
# Optional: DOMAIN=welt.example.de  (dann HTTPS über Caddy)   BRANCH=main
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Bitte als root ausführen."; exit 1; }
BRANCH="${BRANCH:-claude/relaxed-euler-9xtw6b}"
DOMAIN="${DOMAIN:-}"
REPO_HTTPS="https://github.com/kasparkadow-jpg/Newseeland-.git"
REPO_SSH="git@github.com:kasparkadow-jpg/Newseeland-.git"
APP=/opt/newseeland

echo "== Pakete =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl ca-certificates ufw >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi

echo "== Benutzer =="
id newseeland >/dev/null 2>&1 || useradd --system --create-home --home-dir "$APP" --shell /usr/sbin/nologin newseeland
mkdir -p "$APP"; chown newseeland: "$APP"

echo "== Code holen =="
if [ ! -d "$APP/src/.git" ]; then
  if git ls-remote "$REPO_HTTPS" >/dev/null 2>&1; then
    REMOTE="$REPO_HTTPS"
  else
    echo "Repo ist privat. Ich erzeuge einen Deploy-Key (nur lesen)."
    mkdir -p "$APP/.ssh"; chown newseeland: "$APP/.ssh"; chmod 700 "$APP/.ssh"
    [ -f "$APP/.ssh/id_ed25519" ] || runuser -u newseeland -- ssh-keygen -t ed25519 -N "" -f "$APP/.ssh/id_ed25519" -C "strato-vps" >/dev/null
    ssh-keyscan -t ed25519 github.com > "$APP/.ssh/known_hosts" 2>/dev/null; chown newseeland: "$APP/.ssh/known_hosts"
    echo; echo "Füge diesen Schlüssel auf GitHub hinzu:"
    echo "  Repo -> Settings -> Deploy keys -> Add deploy key (Haken 'Allow write' NICHT setzen)"; echo
    cat "$APP/.ssh/id_ed25519.pub"; echo
    read -rp "Wenn eingetragen: Enter drücken ... " _ </dev/tty
    REMOTE="$REPO_SSH"
  fi
  runuser -u newseeland -- git clone -b "$BRANCH" "$REMOTE" "$APP/src"
fi
# Klon liegt in $APP/src, damit .ssh daneben liegen kann
git config --system --add safe.directory "$APP/src"   # root darf das Repo des Benutzers newseeland lesen
cd "$APP/src"
runuser -u newseeland -- npm ci --omit=dev --silent

echo "== Dienst =="
cat > /etc/systemd/system/newseeland.service <<UNIT
[Unit]
Description=Aotearoa Ranger Track (Mehrspieler)
After=network.target
[Service]
User=newseeland
WorkingDirectory=$APP/src
Environment=PORT=3000
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
[Install]
WantedBy=multi-user.target
UNIT

echo "== Automatische Updates (alle 60 s von GitHub) =="
cat > /usr/local/bin/newseeland-update <<UPD
#!/usr/bin/env bash
set -e
cd $APP/src
runuser -u newseeland -- git fetch -q origin "$BRANCH"
if [ "\$(git rev-parse HEAD)" != "\$(git rev-parse FETCH_HEAD)" ]; then
  runuser -u newseeland -- git reset -q --hard FETCH_HEAD
  runuser -u newseeland -- npm ci --omit=dev --silent
  systemctl restart newseeland
  logger -t newseeland "aktualisiert auf \$(git rev-parse --short HEAD)"
fi
UPD
chmod +x /usr/local/bin/newseeland-update
cat > /etc/systemd/system/newseeland-update.service <<UNIT
[Unit]
Description=Newseeland Update von GitHub
[Service]
Type=oneshot
ExecStart=/usr/local/bin/newseeland-update
UNIT
cat > /etc/systemd/system/newseeland-update.timer <<UNIT
[Unit]
Description=Newseeland Update-Timer
[Timer]
OnBootSec=1min
OnUnitActiveSec=60s
[Install]
WantedBy=timers.target
UNIT

echo "== Firewall =="
ufw allow OpenSSH >/dev/null            # zuerst SSH, damit du dich nicht aussperrst
if [ -n "$DOMAIN" ]; then
  rm -rf /etc/systemd/system/newseeland.service.d    # Node läuft hinter Caddy auf Port 3000, Port 80 gehört Caddy
  systemctl daemon-reload; systemctl restart newseeland   # Node muss Port 80 freigeben, bevor Caddy startet
  sleep 2
  ufw allow 80,443/tcp >/dev/null
  apt-get install -y -qq caddy >/dev/null
  printf '%s {\n\treverse_proxy 127.0.0.1:3000\n}\n' "$DOMAIN" > /etc/caddy/Caddyfile
  systemctl reload caddy || systemctl restart caddy
else
  ufw allow 3000/tcp >/dev/null
fi
ufw --force enable >/dev/null

systemctl daemon-reload
systemctl enable --now newseeland newseeland-update.timer >/dev/null
sleep 2
curl -fs localhost:3000/health && echo
IP=$(curl -fs4 https://ifconfig.me || hostname -I | cut -d' ' -f1)
echo; echo "Fertig. Spielen unter: ${DOMAIN:+https://$DOMAIN}${DOMAIN:-http://$IP:3000}"
echo "Logs: journalctl -u newseeland -f    Updates: journalctl -t newseeland"
