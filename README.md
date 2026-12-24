# Cardgamelokal – UNO Battle

UNO im Browser mit drei Spielarten:

- Gegen Computergegner
- Lokal auf einem Gerät mit verdeckter Kartenübergabe
- Online-Multiplayer mit offener Lobby, Raum-Suche und privaten Kartenhänden

## So funktioniert der Online-Modus

Die HTML-Seite wird zusammen mit einem kleinen Node.js-Server betrieben. Der Server verwaltet offene Räume, Spieler, Kartenstapel und Spielzüge. An jeden Browser wird nur die eigene Kartenhand geschickt; von den anderen Spielern wird nur die Kartenanzahl übertragen.

Die Lobby zeigt offene Räume automatisch an und aktualisiert die Liste alle fünf Sekunden. Ein Raum kann bis zu 10 Spieler aufnehmen. Klassisches UNO und der Paket-Modus sind verfügbar.

**Hinweis:** Wenn das Projekt öffentlich gehostet wird, ist die Lobby über das Internet erreichbar und nicht ausschließlich auf das gleiche WLAN beschränkt. GitHub speichert den Quellcode; GitHub Pages allein kann den WebSocket-Spielserver nicht ausführen.

## Veröffentlichung mit GitHub und Render

1. Erstelle auf GitHub ein Repository mit dem Namen **Cardgamelokal**.
2. Lade alle Dateien und Ordner aus diesem Projekt in das Hauptverzeichnis des Repositorys hoch: `index.html`, `online-client.js`, `server.js`, `package.json` und `render.yaml`.
3. Öffne [Render](https://render.com/) und verbinde dein GitHub-Konto.
4. Wähle **New → Blueprint** und wähle das Repository **Cardgamelokal**. Render liest die Einstellungen aus `render.yaml`.
5. Warte, bis der Dienst bereit ist. Öffne die erzeugte `https://…onrender.com`-Adresse.
6. Teile genau diesen Link mit den anderen Spielern. Alle öffnen ihn, tragen einen Namen ein und wählen **Online – Lobby & Multiplayer**.

Der Render-Dienst liefert sowohl die Webseite als auch die WebSocket-Verbindung aus. Daher müssen keine getrennten Website- und Serveradressen eingetragen werden.

### Lokaler Test auf dem eigenen Computer

Benötigt wird Node.js 20 oder neuer.

```bash
npm install
npm start
```

Danach `http://localhost:3000` im Browser öffnen. Für Geräte im selben Heimnetz kann der Host die lokale IPv4-Adresse seines Computers verwenden, zum Beispiel `http://192.168.178.25:3000` (die tatsächliche Adresse ist je nach Netzwerk anders). Der Computer muss während des Spiels eingeschaltet bleiben und die Firewall muss eingehende Verbindungen auf Port 3000 erlauben.

## Technische Hinweise

- Räume und laufende Spiele liegen im Arbeitsspeicher des Servers. Bei einem Server-Neustart werden sie beendet.
- Für die Lobby sollte nur eine Server-Instanz betrieben werden, damit alle Spieler dieselbe Raumliste sehen.
- Die Kartenhände werden nur dem jeweiligen Spieler übertragen. Der Server prüft Spielzüge, Zugreihenfolge und gültige Karten.
- Der Online-Modus benötigt eine WebSocket-Verbindung. Eine offline per Doppelklick geöffnete HTML-Datei unterstützt weiterhin die lokalen Modi, aber keine Online-Lobby.
