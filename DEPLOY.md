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

## Lokal testen
```bash
npm install && npm start      # http://localhost:3000, in 2–4 Tabs öffnen
```
Ohne Server (Datei direkt oder anderer Webserver) läuft die Welt weiter als Einzelspieler.
