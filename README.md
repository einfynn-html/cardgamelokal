# Cardgamelokal – UNO Battle

Dieses Projekt ist absichtlich **flach aufgebaut**: Alle Dateien liegen direkt im Hauptverzeichnis des GitHub-Repositorys. Es gibt keine Unterordner.

## Dateien

- `index.html` – Spieloberfläche und lokale Spielmodi
- `online-client.js` – Lobby und Online-Spiel im Browser
- `server-config.js` – Adresse des Multiplayer-Servers (bei GitHub Pages optional ausfüllen)
- `server.js` – Node.js-Server mit WebSocket-Multiplayer
- `package.json` – Server-Abhängigkeiten und Startbefehle
- `render.yaml` – Render-Hosting-Konfiguration

## Direkt in GitHub hochladen

1. Öffne dein Repository `cardgamelokal`.
2. Entpacke das ZIP auf deinem Computer.
3. Markiere **alle Dateien innerhalb des entpackten Pakets** und lade sie direkt in das Hauptverzeichnis des Repositorys hoch. Lade nicht den übergeordneten Ordner `Cardgamelokal` hoch.
4. Committe die Dateien.
5. Aktiviere bei Bedarf GitHub Pages unter **Settings → Pages → Deploy from a branch → main → /(root)**.

Die Webseite ist dann unter deiner GitHub-Pages-Adresse erreichbar. Klassischer Modus, Bot-Modus und lokales Spielen laufen statisch im Browser.

## Online-Multiplayer aktivieren

GitHub Pages kann nur statische Dateien ausliefern und keinen Node.js-/WebSocket-Server betreiben. Für die Online-Lobby wird zusätzlich ein Server benötigt.

### Variante A: Render betreibt Webseite und Server gemeinsam

1. Erstelle auf [Render](https://render.com/) einen Account und verbinde GitHub.
2. Wähle **New → Blueprint** und das Repository `cardgamelokal`.
3. Render liest `render.yaml`, installiert `ws` und startet `server.js`.
4. Öffne die von Render bereitgestellte `https://…onrender.com`-Adresse. Teile diesen Link mit den Mitspielern.
5. `server-config.js` bleibt leer.

### Variante B: GitHub-Pages-Link behalten und Render nur als Spielserver nutzen

1. Deploye das Repository auf Render wie oben.
2. Kopiere die öffentliche Render-Adresse, zum Beispiel `https://dein-dienst.onrender.com`.
3. Öffne `server-config.js` und trage die echte Adresse ein:

   ```js
   window.CARDGAME_SERVER_URL = 'https://dein-dienst.onrender.com';
   ```

4. Committe die Änderung. GitHub Pages lädt die Lobby dann von deiner GitHub-Pages-Seite und verbindet die WebSocket-Spiele mit Render.

Die Multiplayer-Lobby ist damit über das Internet erreichbar, nicht nur im selben WLAN. Alle Geräte müssen online sein.

## Lokal testen

Benötigt wird Node.js 20 oder neuer. Im Hauptverzeichnis ausführen:

```bash
npm install
npm start
```

Danach `http://localhost:3000` öffnen. Andere Geräte im selben WLAN können die lokale IPv4-Adresse des Computers mit Port `3000` öffnen, sofern die Firewall Verbindungen zulässt.

## Hinweise

- Der Server verwaltet Räume und Spielzüge. Jeder Browser erhält nur die eigene Kartenhand.
- Räume und Spiele liegen im Arbeitsspeicher; bei einem Server-Neustart werden laufende Räume beendet.
- Für eine gemeinsame Lobby sollte nur eine Server-Instanz laufen.
