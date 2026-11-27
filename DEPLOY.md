# Aotearoa auf dem STRATO VPS (bis zu 4 Spieler)

Der Server (`server.js`) liefert `public/` aus und verteilt per WebSocket die Positionen.
Er braucht kaum Leistung: ein Linux S reicht problemlos.

## Einrichtung (einmalig, ca. 3 Minuten)

1. STRATO-Kundenbereich → Server → Neuinstallation → **Ubuntu 24.04 LTS** (reines Image, **ohne** Plesk/Panel).
2. Per SSH als root einloggen (Daten stehen im Kundenbereich) und ausführen:

```bash
curl -fsSL https://raw.githubusercontent.com/kasparkadow-jpg/Newseeland-/claude/relaxed-euler-9xtw6b/deploy/bootstrap.sh | bash
# mit eigener Domain (HTTPS): DOMAIN=welt.example.de bash   (A-Record muss auf die VPS-IP zeigen)
```
Ist das Repo privat, zeigt das Skript einen Deploy-Key an, den du bei GitHub unter Settings → Deploy keys einträgst (nur lesen).

3. Fertig. Der Server prüft **jede Minute** GitHub und aktualisiert sich selbst, sobald neuer Code gepusht wurde. Du musst nie wieder hochladen.

Logs: `journalctl -u newseeland -f` · Updates: `journalctl -t newseeland`

## Hinweise zur WebGPU-Version
- Sie braucht einen Browser mit WebGPU (Chrome/Edge, Safari ab iPadOS/macOS 26). Andernfalls wird automatisch `classic.html` geöffnet.
- Die Weltdaten liegen in `public/data/` (ca. 13 MB). Der Server liefert sie komprimiert und mit ETag aus; Änderungen kommen sofort an.
- WebGPU funktioniert nur über **HTTPS** oder `localhost`. Mit der reinen IP (`http://31.70.73.13`) startet automatisch die klassische Version. Für die neue Grafik also eine Domain mit HTTPS einrichten (siehe oben, `DOMAIN=...`).

## Passwort
Die Welt ist durch ein Passwort geschützt (Standard: **GMF**, Groß-/Kleinschreibung egal). Ohne Passwort liefert der Server nur die Anmeldeseite aus – Spiel, Weltdaten und Mehrspieler-Kanal bleiben gesperrt.
Anderes Passwort setzen: `systemctl edit newseeland` und eintragen:
```
[Service]
Environment=GAME_PASSWORD=NeuesPasswort
```
dann `systemctl restart newseeland`. (`GAME_PASSWORD=` leer lassen = kein Passwort.) Lokal: `GAME_PASSWORD=abc npm start`.

## Lokal testen
```bash
npm install && npm start      # http://localhost:3000, in 2–4 Tabs öffnen
```
Ohne Server (Datei direkt oder anderer Webserver) läuft die Welt weiter als Einzelspieler.
