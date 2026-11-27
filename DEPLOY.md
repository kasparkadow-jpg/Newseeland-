# Aotearoa auf dem STRATO VPS (bis zu 4 Spieler)

Der Server (`server.js`) liefert `public/` aus und verteilt per WebSocket die Positionen.
Er braucht kaum Leistung: ein Linux S reicht problemlos.

## 1. Einmalig auf dem VPS (als root, Ubuntu/Debian)

```bash
apt update && apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs
useradd --system --home /opt/newseeland --shell /usr/sbin/nologin newseeland
git clone -b claude/relaxed-euler-9xtw6b https://github.com/kasparkadow-jpg/Newseeland-.git /opt/newseeland
cd /opt/newseeland && npm ci --omit=dev && chown -R newseeland: /opt/newseeland
cp deploy/newseeland.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now newseeland
curl localhost:3000/health     # -> ok
```

(Repo privat? Dann einen Deploy-Key oder Token nutzen, oder per `scp`/`rsync` kopieren.)

## 2a. Schnell, ohne Domain (HTTP)

Port 3000 in der Firewall freigeben (STRATO-Kundenbereich → Server → Firewall, und ggf. `ufw allow 3000/tcp`).
Spielen unter `http://<VPS-IP>:3000`.
Hinweis: Browser erlauben manche Funktionen nur über HTTPS; Welt und Mehrspieler laufen aber auch so.

## 2b. Mit Domain und HTTPS (empfohlen)

```bash
apt install -y caddy
# deploy/Caddyfile nach /etc/caddy/Caddyfile kopieren, Domain eintragen
systemctl reload caddy
ufw allow 80,443/tcp
```
Dann `https://welt.example.de` – der Client nutzt automatisch `wss://`.

## Update einspielen
```bash
cd /opt/newseeland && git pull && npm ci --omit=dev && systemctl restart newseeland
```
Logs: `journalctl -u newseeland -f`

## Lokal testen
```bash
npm install && npm start      # http://localhost:3000, in 2–4 Tabs öffnen
```
Ohne Server (Datei direkt oder anderer Webserver) läuft die Welt weiter als Einzelspieler.
