# Tongariro Ranger Track

Eine kleine, so realistisch wie mögliche Welt im Tongariro-Nationalpark (Neuseeland) – im Browser, für bis zu 4 Spieler.

- **Neue Version (WebGPU):** `public/index.html` + `public/gpu/*` – 8 × 8 km Gelände mit Ngāuruhoe, Tongariro, Ruapehu, Emerald Lakes, Blue Lake, Sonnenuntergang, Wolken, Tussock, Wegpfosten.
- **Klassische Version (WebGL):** `public/classic.html` – wird automatisch genutzt, wenn der Browser kein WebGPU kann.
- **Mehrspieler-Server:** `server.js` (Node, WebSocket) liefert `public/` aus und verteilt die Positionen.
- **Welt-Generator:** `tools/gen-world.mjs` erzeugt `public/data/` (Höhenfeld mit Erosion, Masken, Orte). Nur neu ausführen, wenn sich die Landschaft ändern soll.
- **Serverbetrieb:** siehe `DEPLOY.md`.

Lokal starten: `npm install && npm start` → http://localhost:3000 (Passwort: GMF)
