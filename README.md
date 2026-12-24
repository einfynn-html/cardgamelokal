# Cardgamelokal – UNO Battle

UNO im Browser mit drei Spielarten:

- Gegen Computergegner
- Lokal auf einem Gerät mit verdeckter Kartenübergabe
- Online-Multiplayer mit Lobby, Raum-Suche und privaten Kartenhänden

Alle Dateien für GitHub Pages und den WLAN-Server liegen im Hauptverzeichnis. Lege keine Unterordner an.

## Android-Handy als WLAN-Host

Das Android-Handy kann den Spielserver selbst ausführen. Dafür wird kein Render- oder anderer externer Server benötigt.

1. Lade die aktuellen Projektdateien direkt in das Hauptverzeichnis von [einfynn-html/cardgamelokal](https://github.com/einfynn-html/cardgamelokal) hoch und committe sie. Dazu gehören mindestens `index.html`, `server.js`, `online-client.js`, `package.json` und `server-config.js`.
2. Installiere [Termux über F-Droid](https://f-droid.org/packages/com.termux/) und öffne die App.
3. Führe die folgenden Befehle in Termux aus:

```sh
pkg update && pkg upgrade -y
pkg install git nodejs-lts npm -y
git clone https://github.com/einfynn-html/cardgamelokal.git
cd cardgamelokal
npm install
npm start
```

4. Termux zeigt nach dem Start die Host-Adresse an, zum Beispiel `http://192.168.1.25:3000`. Verwende die tatsächlich angezeigte Adresse – die Beispiel-IP ist nicht für jedes WLAN gleich.
5. Öffne diese Adresse auf dem Host-Handy und teile sie mit allen Mitspielern. Android, iPhone, Tablets und PCs können über ihren Browser beitreten.

**Wichtig:** Alle Geräte müssen im selben WLAN sein. Für die laufende Runde die lokale Host-Adresse `http://…:3000` verwenden, nicht den GitHub-Pages-Link. Der lokale Server liefert die Webseite und die WebSocket-Verbindung gemeinsam aus.

### Spätere Starts

Wenn du das Repository schon heruntergeladen hast, brauchst du `git clone` nicht erneut. Öffne Termux und starte den Server so:

```sh
cd ~/cardgamelokal
npm start
```

### Projekt aktualisieren

Nachdem du neue Dateien nach GitHub hochgeladen hast:

```sh
cd ~/cardgamelokal
git pull
npm install
npm start
```

### Tipps bei Verbindungsproblemen

- Termux während der Runde geöffnet lassen und den Server nicht mit `Ctrl+C` beenden.
- Stelle bei Bedarf die Akku-Nutzung für Termux auf „uneingeschränkt“, damit Android die App nicht beendet.
- Gast-WLANs oder Router mit Geräte-/Client-Isolation können Verbindungen zwischen Geräten blockieren.
- Wenn sich die WLAN-IP des Hosts ändert, müssen alle Mitspieler die neue Adresse öffnen.
- Räume und laufende Spiele liegen im Arbeitsspeicher. Wenn der Server beendet wird, werden sie beendet.

## Was macht der Server?

Der Node.js-Server verwaltet Räume, Spielzüge und Kartenstapel. An jeden Browser wird nur die eigene Kartenhand geschickt; von den anderen Spielern wird nur die Kartenanzahl übertragen. Die Lobby wird automatisch aktualisiert. Ein Raum kann bis zu 10 Spieler aufnehmen.

## Lokal am Computer testen

Benötigt wird Node.js 20 oder neuer:

```sh
npm install
npm start
```

Öffne danach `http://localhost:3000`. Andere Geräte im selben WLAN können die vom Server ausgegebene LAN-Adresse öffnen.

## GitHub Pages

GitHub Pages kann die Webseite veröffentlichen, aber keinen Node.js- oder WebSocket-Server ausführen. Die GitHub-Pages-Adresse ist deshalb nicht die Host-Adresse für eine WLAN-Spielrunde. Für WLAN-Multiplayer muss das Android-Handy `server.js` über Termux starten; alle Geräte öffnen anschließend die lokale Host-Adresse.
