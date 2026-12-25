'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const WebSocket = require('ws');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const MAX_PLAYERS = 10;
const rooms = new Map();
const COLORS = ['red', 'yellow', 'green', 'blue'];
const COLOR_NAMES = { red: 'Rot', yellow: 'Gelb', green: 'Grün', blue: 'Blau' };
const SYMBOLS = { skip: 'Aussetzen', reverse: 'Richtungswechsel', draw2: '+2', wild: 'Farbwahl', draw4: '+4' };

function send(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function cleanName(value) {
  return String(value || 'Spieler').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 24) || 'Spieler';
}
function roomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join(''); }
  while (rooms.has(code));
  return code;
}
function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
function newCard(color, value) { return { id: crypto.randomUUID(), color, value }; }
function makeDeck(requiredCards) {
  const count = Math.max(1, Math.ceil((requiredCards + 24) / 108));
  const deck = [];
  for (let copy = 0; copy < count; copy++) {
    for (const color of COLORS) {
      deck.push(newCard(color, '0'));
      for (let n = 1; n <= 9; n++) deck.push(newCard(color, String(n)), newCard(color, String(n)));
      for (const value of ['skip', 'reverse', 'draw2']) deck.push(newCard(color, value), newCard(color, value));
    }
    for (let i = 0; i < 4; i++) deck.push(newCard('wild', 'wild'), newCard('wild', 'draw4'));
  }
  return shuffle(deck);
}
function recycle(game) {
  if (game.drawPile.length > 0) return;
  if (game.discardPile.length > 1) {
    const top = game.discardPile.pop();
    game.drawPile = shuffle(game.discardPile.concat(game.drawPile));
    game.discardPile = [top];
  }
}
function drawOne(game) {
  recycle(game);
  return game.drawPile.pop() || null;
}
function drawMany(game, amount) {
  const cards = [];
  for (let i = 0; i < amount; i++) {
    const card = drawOne(game);
    if (card) cards.push(card);
  }
  return cards;
}
function topCard(game) { return game.discardPile[game.discardPile.length - 1]; }
function playable(game, card) {
  const top = topCard(game);
  return !!card && (card.color === 'wild' || card.color === game.activeColor || card.value === top.value);
}
function hasPlayable(game, player) { return player.hand.some(card => playable(game, card)); }
function nextIndex(game, steps = 1) {
  const length = game.players.length;
  game.currentIndex = (game.currentIndex + game.direction * steps + length * 10) % length;
  game.drawnCardId = null;
  game.phase = game.mode === 'packet' && !hasPlayable(game, game.players[game.currentIndex]) ? 'mustReplace' : 'play';
}
function returnHandToDeck(game, player) {
  if (player.hand.length) {
    game.drawPile = shuffle(game.drawPile.concat(player.hand));
    player.hand = [];
  }
}
function publicRoom(room) {
  return {
    id: room.id,
    hostId: room.hostId,
    hostName: room.players.find(p => p.id === room.hostId)?.name || 'Spielleiter',
    players: room.players.map(p => ({ id: p.id, name: p.name })),
    playerCount: room.players.length,
    maxPlayers: MAX_PLAYERS,
    mode: room.mode,
    packetSize: room.packetSize,
    status: room.game ? room.game.status : 'waiting'
  };
}
function openRooms() {
  return [...rooms.values()]
    .filter(room => !room.game && room.players.length < MAX_PLAYERS)
    .map(publicRoom)
    .sort((a, b) => a.id.localeCompare(b.id));
}
function broadcastRoomLists() {
  const payload = { type: 'rooms', rooms: openRooms() };
  for (const client of wss.clients) send(client, payload);
}
function sendRoomInfo(room) {
  for (const player of room.players) {
    send(player.ws, { type: 'room', room: publicRoom(room), youId: player.id, isHost: player.id === room.hostId });
  }
  broadcastRoomLists();
}
function publicGame(game, viewerId) {
  const current = game.players[game.currentIndex];
  return {
    status: game.status,
    mode: game.mode,
    packetSize: game.packetSize,
    players: game.players.map((p, index) => ({
      id: p.id, name: p.name, cardCount: p.hand.length,
      isCurrent: index === game.currentIndex,
      unoPending: game.unoPending === p.id
    })),
    currentPlayerId: current?.id || null,
    drawCount: game.drawPile.length,
    topCard: topCard(game),
    activeColor: game.activeColor,
    direction: game.direction,
    phase: game.phase,
    drawnCardId: game.drawnCardId,
    unoPending: game.unoPending,
    unoPendingName: game.players.find(p => p.id === game.unoPending)?.name || null,
    message: game.message,
    winnerId: game.winnerId || null,
    winnerName: game.winnerName || null,
    turnHistory: viewerId && viewerId === current?.id ? (game.currentTurnHistory || []).map(item => ({
      playerId: item.playerId, playerName: item.playerName,
      card: { color: item.card.color, value: item.card.value },
      chosenColor: item.chosenColor, turnNo: item.turnNo
    })) : [],
    recentPlays: (game.recentPlays || []).slice(-2).map(item => ({
      playerId: item.playerId, playerName: item.playerName,
      card: { color: item.card.color, value: item.card.value },
      chosenColor: item.chosenColor, turnNo: item.turnNo
    }))
  };
}
function broadcastGame(room) {
  if (!room.game) return;
  for (const player of room.players) {
    const state = publicGame(room.game, player.id);
    send(player.ws, {
      type: 'game', state,
      hand: room.game.players.find(p => p.id === player.id)?.hand || [],
      youId: player.id,
      isHost: player.id === room.hostId
    });
  }
}
function broadcastMessage(room, text) {
  if (!room.game) return;
  room.game.message = text;
  broadcastGame(room);
}
function clearUnoTimer(game) {
  if (game.unoTimer) clearTimeout(game.unoTimer);
  game.unoTimer = null;
}
function updateCurrentTurnHistory(game) {
  const current = game.players[game.currentIndex];
  if (!current) { game.currentTurnHistory = []; return; }
  const cursor = game.historyCursors?.[current.id] ?? 0;
  game.currentTurnHistory = (game.playEvents || []).slice(cursor);
  if (!game.historyCursors) game.historyCursors = {};
  game.historyCursors[current.id] = (game.playEvents || []).length;
}
function advanceTurn(game, steps = 1) {
  nextIndex(game, steps);
  updateCurrentTurnHistory(game);
}
function startGame(room) {
  const mode = room.mode;
  const count = mode === 'classic' ? 7 : room.packetSize;
  const deck = makeDeck(room.players.length * count);
  const players = room.players.map(p => ({ id: p.id, name: p.name, hand: [], uno: true }));
  const game = {
    status: 'playing', mode, packetSize: room.packetSize, players,
    drawPile: deck, discardPile: [], currentIndex: 0, direction: 1,
    activeColor: null, phase: 'play', drawnCardId: null,
    unoPending: null, unoTimer: null, message: 'Das Spiel beginnt!', recentPlays: [],
    playEvents: [], historyCursors: Object.fromEntries(players.map(player => [player.id, 0])), currentTurnHistory: []
  };
  for (const player of players) player.hand = drawMany(game, count);
  let starter = drawOne(game);
  while (starter && starter.color === 'wild') { game.drawPile.unshift(starter); starter = drawOne(game); }
  if (!starter) starter = newCard('red', '0');
  game.discardPile.push(starter);
  game.activeColor = starter.color;
  if (mode === 'packet' && !hasPlayable(game, players[0])) game.phase = 'mustReplace';
  room.game = game;
  broadcastGame(room);
  broadcastRoomLists();
}
function applyPenaltyForMissedUno(room, playerId) {
  const game = room.game;
  if (!game || game.unoPending !== playerId || game.status !== 'playing') return;
  clearUnoTimer(game);
  game.unoPending = null;
  const player = game.players.find(p => p.id === playerId);
  if (!player) return;
  if (game.mode === 'packet') {
    returnHandToDeck(game, player);
    player.hand = drawMany(game, game.packetSize);
    game.message = `${player.name} hat UNO nicht gerufen und muss das Paket tauschen.`;
  } else {
    player.hand.push(...drawMany(game, 2));
    game.message = `${player.name} hat UNO nicht rechtzeitig gerufen und zieht 2 Karten.`;
  }
  broadcastGame(room);
}
function currentPlayer(game, playerId) {
  return game.players[game.currentIndex]?.id === playerId;
}
function requireRoomPlayer(ws, room) {
  return room.players.find(p => p.ws === ws) || null;
}
function handleAction(ws, message) {
  const room = rooms.get(ws.roomId);
  if (!room) return send(ws, { type: 'error', message: 'Der Spielraum existiert nicht mehr.' });
  const player = requireRoomPlayer(ws, room);
  if (!player) return send(ws, { type: 'error', message: 'Du bist nicht mehr in diesem Raum.' });

  if (message.type === 'leave') {
    removePlayer(room, player.id, 'Ein Spieler hat den Raum verlassen.');
    ws.roomId = null;
    send(ws, { type: 'left' });
    return;
  }
  if (message.type === 'start') {
    if (player.id !== room.hostId) return send(ws, { type: 'error', message: 'Nur der Host kann das Spiel starten.' });
    if (room.game) return send(ws, { type: 'error', message: 'Das Spiel läuft bereits.' });
    if (room.players.length < 2) return send(ws, { type: 'error', message: 'Mindestens zwei Spieler werden benötigt.' });
    startGame(room);
    return;
  }
  if (message.type === 'refresh') { send(ws, { type: 'rooms', rooms: openRooms() }); return; }
  if (message.type === 'uno') {
    const game = room.game;
    if (!game || game.unoPending !== player.id) return send(ws, { type: 'error', message: 'Gerade gibt es für dich keinen offenen UNO-Ruf.' });
    clearUnoTimer(game);
    game.unoPending = null;
    game.message = `${player.name} hat UNO gerufen!`;
    broadcastGame(room);
    return;
  }

  const game = room.game;
  if (!game || game.status !== 'playing') return send(ws, { type: 'error', message: 'Das Spiel läuft noch nicht.' });
  if (game.unoPending) return send(ws, { type: 'error', message: 'Erst muss der offene UNO-Ruf bestätigt werden.' });
  if (!currentPlayer(game, player.id)) return send(ws, { type: 'error', message: 'Du bist gerade nicht an der Reihe.' });
  const handOwner = game.players.find(p => p.id === player.id);

  if (message.type === 'play') {
    if (game.phase === 'mustReplace') return send(ws, { type: 'error', message: 'Du musst zuerst dein Paket tauschen.' });
    const index = handOwner.hand.findIndex(card => card.id === message.cardId);
    if (index < 0) return send(ws, { type: 'error', message: 'Diese Karte gehört nicht zu deiner Hand.' });
    const card = handOwner.hand[index];
    if (!playable(game, card)) return send(ws, { type: 'error', message: 'Diese Karte passt nicht auf den Ablagestapel.' });
    if (game.phase === 'drawnPlayable' && card.id !== game.drawnCardId) return send(ws, { type: 'error', message: 'Nach dem Ziehen darfst du nur die gerade gezogene Karte legen.' });
    if (card.color === 'wild' && !COLORS.includes(message.color)) return send(ws, { type: 'error', message: 'Bitte wähle eine gültige Farbe.' });

    handOwner.hand.splice(index, 1);
    game.discardPile.push(card);
    game.activeColor = card.color === 'wild' ? message.color : card.color;
    game.drawnCardId = null;
    game.phase = 'play';
    const playEvent = {
      playerId: player.id, playerName: player.name,
      card: { color: card.color, value: card.value },
      chosenColor: game.activeColor, turnNo: (game.turnNo || 0) + 1
    };
    game.recentPlays.push(playEvent);
    game.recentPlays = game.recentPlays.slice(-2);
    game.playEvents.push(playEvent);
    game.turnNo = (game.turnNo || 0) + 1;
    game.message = `${player.name} legt ${card.color === 'wild' ? SYMBOLS[card.value] : `${COLOR_NAMES[card.color]} ${SYMBOLS[card.value] || card.value}`}.`;

    if (handOwner.hand.length === 0) {
      game.status = 'finished';
      game.winnerId = player.id;
      game.winnerName = player.name;
      game.message = `${player.name} hat gewonnen!`;
      clearUnoTimer(game);
      game.unoPending = null;
      broadcastGame(room);
      broadcastRoomLists();
      return;
    }

    let steps = 1;
    if (card.value === 'skip') steps = 2;
    else if (card.value === 'reverse') {
      game.direction *= -1;
      steps = game.players.length === 2 ? 2 : 1;
    } else if (card.value === 'draw2' || card.value === 'draw4') {
      const targetIndex = (game.currentIndex + game.direction + game.players.length) % game.players.length;
      const target = game.players[targetIndex];
      const amount = card.value === 'draw2' ? 2 : 4;
      if (game.mode === 'packet') {
        game.currentIndex = targetIndex;
        game.phase = 'mustReplace';
        game.drawnCardId = null;
        updateCurrentTurnHistory(game);
        game.message += ` ${target.name} muss sein Paket tauschen.`;
      } else {
        target.hand.push(...drawMany(game, amount));
        steps = 2;
        game.message += ` ${target.name} zieht ${amount} Karten.`;
      }
    }
    if (!(game.mode === 'packet' && (card.value === 'draw2' || card.value === 'draw4'))) advanceTurn(game, steps);

    if (handOwner.hand.length === 1) {
      game.unoPending = player.id;
      game.message += ` ${player.name} muss UNO rufen!`;
      game.unoTimer = setTimeout(() => applyPenaltyForMissedUno(room, player.id), 4500);
    }
    broadcastGame(room);
    return;
  }

  if (message.type === 'draw') {
    if (game.mode !== 'classic') return send(ws, { type: 'error', message: 'Im Paket-Modus wird nicht einzeln gezogen.' });
    if (game.phase !== 'play') return send(ws, { type: 'error', message: 'Du kannst gerade keine Karte ziehen.' });
    if (hasPlayable(game, handOwner)) return send(ws, { type: 'error', message: 'Du hast eine passende Karte und kannst sie legen.' });
    const card = drawOne(game);
    if (!card) { advanceTurn(game); game.message = 'Der Nachziehstapel ist leer. Der Zug geht weiter.'; }
    else {
      handOwner.hand.push(card);
      game.drawnCardId = card.id;
      game.phase = playable(game, card) ? 'drawnPlayable' : 'drawnDead';
      game.message = playable(game, card) ? `${player.name} hat eine passende Karte gezogen und darf sie legen oder passen.` : `${player.name} zieht eine Karte und setzt aus.`;
    }
    broadcastGame(room);
    return;
  }

  if (message.type === 'pass') {
    if (game.mode !== 'classic' || !['drawnPlayable', 'drawnDead'].includes(game.phase)) return send(ws, { type: 'error', message: 'Du kannst deinen Zug gerade nicht beenden.' });
    advanceTurn(game);
    game.message = `${player.name} beendet den Zug.`;
    broadcastGame(room);
    return;
  }

  if (message.type === 'replace') {
    if (game.mode !== 'packet' || game.phase !== 'mustReplace') return send(ws, { type: 'error', message: 'Du musst dein Paket gerade nicht tauschen.' });
    const wasForced = game.message.includes('muss sein Paket tauschen');
    returnHandToDeck(game, handOwner);
    handOwner.hand = drawMany(game, game.packetSize);
    if (wasForced) {
      advanceTurn(game);
      game.message = `${player.name} hat sein Paket zurückgelegt und ein neues gezogen. Der Zug ist ausgesetzt.`;
    } else {
      advanceTurn(game);
      game.message = `${player.name} konnte nichts legen, tauscht sein ganzes Paket und setzt aus.`;
    }
    broadcastGame(room);
    return;
  }
}

function removePlayer(room, playerId, reason) {
  const index = room.players.findIndex(p => p.id === playerId);
  if (index < 0) return;
  const [removed] = room.players.splice(index, 1);
  if (room.game) {
    const game = room.game;
    if (game.unoPending === playerId) { clearUnoTimer(game); game.unoPending = null; }
    const gameIndex = game.players.findIndex(p => p.id === playerId);
    if (gameIndex >= 0) {
      const wasCurrent = gameIndex === game.currentIndex;
      game.players.splice(gameIndex, 1);
      if (game.players.length <= 1) {
        game.status = 'finished';
        game.winnerId = game.players[0]?.id || null;
        game.winnerName = game.players[0]?.name || 'Niemand';
        game.message = game.players.length ? `${game.winnerName} gewinnt, weil alle anderen den Raum verlassen haben.` : 'Das Spiel wurde beendet.';
      } else {
        if (gameIndex < game.currentIndex) game.currentIndex--;
        if (game.currentIndex >= game.players.length) game.currentIndex = 0;
        if (wasCurrent) {
          updateCurrentTurnHistory(game);
          game.phase = game.mode === 'packet' && !hasPlayable(game, game.players[game.currentIndex]) ? 'mustReplace' : 'play';
          game.drawnCardId = null;
        }
        game.message = `${removed.name} hat den Raum verlassen. ${reason || ''}`.trim();
      }
    }
  }
  if (room.players.length === 0) rooms.delete(room.id);
  else {
    if (room.hostId === playerId) room.hostId = room.players[0].id;
    if (room.game) broadcastGame(room); else sendRoomInfo(room);
  }
  broadcastRoomLists();
}

const server = http.createServer((req, res) => {
  const urlPath = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;
  if (urlPath === '/health') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }
  let file = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
  const full = path.resolve(ROOT, file);
  if (!full.startsWith(ROOT + path.sep) && full !== path.join(ROOT, 'index.html')) {
    res.writeHead(403); return res.end('Forbidden');
  }
  const ext = path.extname(full).toLowerCase();
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
  fs.readFile(full, (error, content) => {
    if (error) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Datei nicht gefunden'); }
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(content);
  });
});
const wss = new WebSocket.Server({ server, maxPayload: 16 * 1024 });

wss.on('connection', ws => {
  ws.playerId = crypto.randomUUID();
  ws.playerName = 'Spieler';
  ws.roomId = null;
  send(ws, { type: 'connected', playerId: ws.playerId });
  ws.on('message', raw => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return send(ws, { type: 'error', message: 'Ungültige Nachricht.' }); }
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'hello') {
      ws.playerName = cleanName(message.name);
      send(ws, { type: 'welcome', playerId: ws.playerId, rooms: openRooms() });
      return;
    }
    if (message.type === 'create') {
      if (ws.roomId) return send(ws, { type: 'error', message: 'Du bist bereits in einem Raum.' });
      const room = {
        id: roomCode(), hostId: ws.playerId,
        mode: message.mode === 'packet' ? 'packet' : 'classic',
        packetSize: Math.max(1, Math.min(10, Number(message.packetSize) || 5)),
        players: [{ id: ws.playerId, name: ws.playerName, ws }], game: null
      };
      rooms.set(room.id, room); ws.roomId = room.id;
      sendRoomInfo(room);
      return;
    }
    if (message.type === 'join') {
      if (ws.roomId) return send(ws, { type: 'error', message: 'Du bist bereits in einem Raum.' });
      const room = rooms.get(String(message.roomId || '').toUpperCase());
      if (!room || room.game || room.players.length >= MAX_PLAYERS) return send(ws, { type: 'error', message: 'Dieser Raum ist nicht mehr verfügbar.' });
      room.players.push({ id: ws.playerId, name: ws.playerName, ws }); ws.roomId = room.id;
      sendRoomInfo(room);
      return;
    }
    if (message.type === 'refresh' && !ws.roomId) return send(ws, { type: 'rooms', rooms: openRooms() });
    if (ws.roomId) handleAction(ws, message);
    else send(ws, { type: 'error', message: 'Bitte tritt zuerst einem Spielraum bei.' });
  });
  ws.on('close', () => {
    const room = rooms.get(ws.roomId);
    if (room) removePlayer(room, ws.playerId, 'Die Verbindung wurde getrennt.');
  });
});

function getLanIPv4Addresses() {
  const interfaces = Object.values(os.networkInterfaces()).flat().filter(Boolean);
  return [...new Set(interfaces
    .filter(info => info.family === 'IPv4' && !info.internal)
    .map(info => info.address))];
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('=======================================');
  console.log('  CARDGAMELOKAL – WLAN-SPIELSERVER');
  console.log('=======================================');
  console.log(`Auf dem Host-Handy: http://127.0.0.1:${PORT}`);
  const addresses = getLanIPv4Addresses();
  if (addresses.length) {
    console.log('Diese Adresse(n) im Browser auf ALLEN Geräten öffnen:');
    for (const address of addresses) console.log(`  http://${address}:${PORT}`);
  } else {
    console.log('Noch keine WLAN-IP gefunden. Verbinde das Handy mit dem WLAN und prüfe die Netzwerkadresse.');
  }
  console.log('Server läuft. Termux geöffnet lassen.');
  console.log('');
});
