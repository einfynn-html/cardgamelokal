(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const COLORS = ['red', 'yellow', 'green', 'blue'];
  const COLOR_NAMES = { red: 'Rot', yellow: 'Gelb', green: 'Grün', blue: 'Blau' };
  const SYMBOLS = { skip: '⊘', reverse: '⇄', draw2: '+2', wild: '★', draw4: '+4' };
  let socket = null;
  let myId = null;
  let currentRoom = null;
  let currentGame = null;
  let myHand = [];
  let myHostStatus = false;
  let chosenWildCard = null;
  let refreshTimer = null;
  let lastRenderedTopCardId = null;
  let lastRevealTopCardId = null;
  let selectedOnlineCardId = null;
  let selectedOnlineCardAt = 0;
  let selectedOnlineCardTimer = null;

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function setStatus(text, error = false) {
    const el = $('onlineStatus');
    el.textContent = text;
    el.classList.toggle('online-status-error', error);
  }
  function send(data) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setStatus('Keine Verbindung zum Spielserver. Öffne den veröffentlichten Spiel-Link.', true);
      return false;
    }
    socket.send(JSON.stringify(data));
    return true;
  }
  function showOnlinePage() {
    $('setup').style.display = 'none';
    $('game').style.display = 'none';
    $('onlinePage').style.display = 'block';
    $('onlineLobbyView').style.display = 'block';
    $('onlineGameView').style.display = 'none';
    $('onlineJoinedRoom').style.display = 'none';
  }
  function connect() {
    if (location.protocol === 'file:') {
      setStatus('Diese Datei wurde direkt geöffnet. Öffne die lokale WLAN-Adresse des Host-Handys im Browser.', true);
      return;
    }
    if (location.hostname.endsWith('github.io') && !String(window.CARDGAME_SERVER_URL || '').trim()) {
      setStatus('WLAN-Spiel: GitHub Pages stellt keinen Spielserver bereit. Öffne stattdessen die lokale Adresse des Host-Handys, zum Beispiel http://192.168.1.25:3000.', true);
      const roomList = $('onlineRoomList');
      if (roomList) roomList.innerHTML = '<div class="online-empty">Der Host muss den Server auf Android starten. Danach öffnen alle Spieler – Android und iPhone – dieselbe WLAN-Adresse des Hosts (http://HOST-IP:3000). Die GitHub-Seite ist nur zum Veröffentlichen der Dateien da.</div>';
      return;
    }
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      if (socket.readyState === WebSocket.OPEN) send({ type: 'refresh' });
      return;
    }
    // Optional external backend URL (needed when the page is on GitHub Pages).
    // On Render, leave CARDGAME_SERVER_URL empty to use the same origin.
    let backend;
    try { backend = new URL(window.CARDGAME_SERVER_URL || location.origin, location.href); }
    catch { setStatus('Die Server-Adresse in server-config.js ist ungültig.', true); return; }
    const protocol = backend.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${protocol}//${backend.host}`);
    setStatus('Verbinde mit dem Spielserver …');
    socket.addEventListener('open', () => {
      setStatus('Verbunden · Suche offene Spielräume …');
      const name = $('onlineName').value.trim() || 'Spieler';
      send({ type: 'hello', name });
      if (refreshTimer) clearInterval(refreshTimer);
      refreshTimer = setInterval(() => {
        if (socket && socket.readyState === WebSocket.OPEN && !currentRoom) send({ type: 'refresh' });
      }, 5000);
    });
    socket.addEventListener('message', event => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      handleMessage(data);
    });
    socket.addEventListener('error', () => setStatus('Verbindung fehlgeschlagen. Prüfe, ob der Server online ist.', true));
    socket.addEventListener('close', () => {
      if (refreshTimer) clearInterval(refreshTimer);
      setStatus('Verbindung getrennt. Lade die Seite neu, um dich erneut zu verbinden.', true);
    });
  }
  function handleMessage(data) {
    if (data.type === 'connected') myId = data.playerId;
    else if (data.type === 'welcome') {
      myId = data.playerId;
      setStatus('Verbunden · Offene Räume werden automatisch gesucht.');
      renderRooms(data.rooms || []);
    } else if (data.type === 'rooms') {
      renderRooms(data.rooms || []);
    } else if (data.type === 'room') {
      currentRoom = data.room;
      myId = data.youId || myId;
      myHostStatus = !!data.isHost;
      renderRoom();
    } else if (data.type === 'game') {
      const incomingTopId = data.state && data.state.topCard && data.state.topCard.id;
      const previousTopId = currentGame && currentGame.topCard ? currentGame.topCard.id : lastRevealTopCardId;
      let revealPayload = null;
      if (incomingTopId && previousTopId && previousTopId !== incomingTopId && data.state.status !== 'finished') {
        animateOnlineCardToDiscard(incomingTopId, data.state.topCard);
        selectedOnlineCardId=null;selectedOnlineCardAt=0;clearTimeout(selectedOnlineCardTimer);
        const recent = data.state.recentPlays || [];
        const latest = recent[recent.length - 1];
        if (latest) {
          const nextPlayer = (data.state.players || []).find(p => p.id === data.state.currentPlayerId);
          revealPayload = { play: latest, nextName: nextPlayer ? nextPlayer.name : '' };
        }
      }
      if (incomingTopId) lastRevealTopCardId = incomingTopId;
      currentGame = data.state;
      myHand = data.hand || [];
      myId = data.youId || myId;
      myHostStatus = !!data.isHost;
      renderGame();
      // Die große Vorschau erscheint nur auf dem Gerät der Person, deren Zug jetzt beginnt.
      // Alle anderen sehen weiterhin die normale offene Ablagekarte auf dem Spieltisch.
      const viewerId = data.youId || myId;
      const isNextPlayerDevice = !!viewerId && data.state.currentPlayerId === viewerId;
      if (revealPayload && isNextPlayerDevice) {
        // Erst die Fluganimation der abgelegten Karte, danach die große Zug-Zusammenfassung.
        window.setTimeout(() => {
          if (currentRoom && currentGame && currentGame.status !== 'finished' &&
              currentGame.currentPlayerId === myId && typeof window.showCardTurnReveal === 'function') {
            window.showCardTurnReveal(revealPayload.play, revealPayload.nextName, () => {
              if ($('onlineMessage')) $('onlineMessage').textContent = 'Du bist dran!';
            });
          }
        }, 560);
      }
    } else if (data.type === 'error') {
      setStatus(data.message || 'Ein Fehler ist aufgetreten.', true);
      $('onlineMessage').textContent = data.message || 'Ein Fehler ist aufgetreten.';
    } else if (data.type === 'left') {
      currentRoom = null;
      currentGame = null;
      myHand = [];
      lastRenderedTopCardId = null;
      lastRevealTopCardId = null;
      $('onlineGameView').style.display = 'none';
      $('onlineLobbyView').style.display = 'block';
      $('onlineJoinedRoom').style.display = 'none';
      $('createRoomBtn').disabled = false;
      setStatus('Du bist wieder in der Lobby.');
      send({ type: 'refresh' });
    }
  }
  function modeLabel(mode, packetSize) {
    return mode === 'packet' ? `Paket-Modus · ${packetSize} Karten` : 'Klassisches UNO';
  }
  function renderRooms(rooms) {
    if (currentRoom) return;
    $('createRoomBtn').disabled = false;
    const container = $('onlineRoomList');
    if (!rooms.length) {
      container.innerHTML = '<div class="online-empty">Noch keine offenen Räume. Erstelle einen neuen Raum und lade andere mit demselben Link ein.</div>';
      return;
    }
    container.innerHTML = rooms.map(room => `
      <article class="online-room-card">
        <div><strong>Raum ${escapeHTML(room.id)}</strong><br><small>${escapeHTML(room.hostName)} · ${room.playerCount}/${room.maxPlayers} Spieler</small></div>
        <small>${escapeHTML(modeLabel(room.mode, room.packetSize))}</small>
        <button class="primary" data-join-room="${escapeHTML(room.id)}">Beitreten →</button>
      </article>`).join('');
    container.querySelectorAll('[data-join-room]').forEach(button => {
      button.addEventListener('click', () => send({ type: 'join', roomId: button.dataset.joinRoom }));
    });
  }
  function renderRoom() {
    if (!currentRoom) return;
    $('onlineLobbyView').style.display = 'block';
    $('onlineGameView').style.display = 'none';
    $('onlineJoinedRoom').style.display = 'block';
    $('joinedRoomTitle').textContent = `Raum ${currentRoom.id}`;
    $('joinedRoomCode').textContent = currentRoom.id;
    $('joinedRoomInfo').textContent = `${currentRoom.players.length}/10 Spieler · ${modeLabel(currentRoom.mode, currentRoom.packetSize)}`;
    $('joinedPlayers').innerHTML = currentRoom.players.map(p => `<span class="joined-player ${p.id === currentRoom.hostId ? 'host' : ''}">${escapeHTML(p.name)}</span>`).join('');
    $('startOnlineGameBtn').style.display = myHostStatus ? 'inline-block' : 'none';
    $('startOnlineGameBtn').disabled = currentRoom.players.length < 2;
    $('onlineCreateInfo').textContent = 'Du bist bereits in einem Raum.';
    $('createRoomBtn').disabled = true;
    setStatus(myHostStatus ? 'Du bist Host. Starte das Spiel, sobald mindestens zwei Personen im Raum sind.' : 'Du bist beigetreten. Warte, bis der Host das Spiel startet.');
  }
  function isPlayable(card) {
    if (!currentGame || !currentGame.topCard) return false;
    return card.color === 'wild' || card.color === currentGame.activeColor || card.value === currentGame.topCard.value;
  }
  function cardLabel(card) { return SYMBOLS[card.value] || card.value; }
  function cardMarkup(card, index, enabled) {
    const color = card.color === 'wild' ? 'wild' : card.color;
    const label = escapeHTML(cardLabel(card));
    return `<div class="card ${color} ${enabled ? '' : 'disabled'}" data-online-card="${escapeHTML(card.id)}" role="button" tabindex="${enabled ? '0' : '-1'}" aria-label="${escapeHTML(COLOR_NAMES[card.color] || 'Farbwahl')} ${label}" style="--deal-delay:${Math.min(index * 30, 330)}ms"><span class="corner tl">${label}</span><span class="value">${label}</span><span class="corner br">${label}</span></div>`;
  }
  function renderOnlineHistory(items, isMine) {
    const list=$('onlineRecentPlays'),counter=$('onlineHistoryCounter');if(!list||!counter)return;
    const shown=Array.isArray(items)?items:[];counter.textContent=`${shown.length} Karten`;
    const signature=JSON.stringify(shown.map(entry=>[entry.playerName,entry.card?.color,entry.card?.value,entry.chosenColor,entry.turnNo]));
    if(list.dataset.historySignature===signature)return;list.dataset.historySignature=signature;
    if(!shown.length){list.innerHTML=`<div class="history-empty">${isMine?'Seit deinem letzten Zug wurde noch keine Karte gelegt.':'Die Übersicht erscheint, wenn du wieder dran bist.'}</div>`;return;}
    list.innerHTML=shown.map((entry,index)=>{
      const card=entry.card||{},color=['red','yellow','green','blue','wild'].includes(card.color)?card.color:'wild';
      const label=escapeHTML(cardLabel(card));
      const chosen=card.color==='wild'&&entry.chosenColor?` · gewählt: ${COLOR_NAMES[entry.chosenColor]||entry.chosenColor}`:'';
      return `<article class="history-item ${index===shown.length-1?'latest':''}"><div class="history-meta"><span class="history-position">KARTE ${index+1}</span><strong class="history-player">${escapeHTML(entry.playerName||'Spieler')}</strong><span class="history-detail">${escapeHTML((COLOR_NAMES[card.color]||'Farbwahl')+chosen)}</span></div><div class="card history-card ${color}" aria-label="${label}"><span class="corner tl">${label}</span><span class="value">${label}</span><span class="corner br">${label}</span></div></article>`;
    }).join('');
  }
  function animateOnlineCardToDiscard(cardId, cardData) {
    if (!cardId || document.body.classList.contains('animations-off') ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const source=[...document.querySelectorAll('[data-online-card]')].find(el=>el.dataset.onlineCard===cardId);
    const target=$('onlineTopCard');
    if(!target)return;
    // Auf dem Gerät des Spielers startet die Animation von seiner Hand.
    // Auf den anderen Geräten fliegt eine sichtbare Kartenkopie vom aktiven Spieler los.
    let ghost,origin;
    if(source){
      origin=source.getBoundingClientRect();
      ghost=source.cloneNode(true);
    }else{
      const active=document.querySelector('#onlineOpponents .online-opponent.active') || $('onlineBoard') || $('onlineHand');
      if(!active)return;
      origin=active.getBoundingClientRect();
      const card=cardData||{};
      const color=['red','yellow','green','blue','wild'].includes(card.color)?card.color:'wild';
      const label=escapeHTML(cardLabel(card));
      ghost=document.createElement('div');
      ghost.className=`card ${color}`;
      ghost.innerHTML=`<span class="corner tl">${label}</span><span class="value">${label}</span><span class="corner br">${label}</span>`;
    }
    const to=target.getBoundingClientRect();
    ghost.classList.remove('is-selected');ghost.classList.add('card-flight');ghost.removeAttribute('data-online-card');ghost.removeAttribute('role');ghost.removeAttribute('tabindex');
    ghost.style.left=origin.left+'px';ghost.style.top=origin.top+'px';
    ghost.style.width=origin.width+'px';ghost.style.height=origin.height+'px';
    ghost.style.setProperty('--flight-x',(to.left+to.width/2-origin.left-origin.width/2)+'px');
    ghost.style.setProperty('--flight-y',(to.top+to.height/2-origin.top-origin.height/2)+'px');
    document.body.appendChild(ghost);
    window.setTimeout(()=>ghost.remove(),1000);
  }
  function handleOnlineCardTap(el, canPlayTurn, phaseCanPlay) {
    if(!canPlayTurn||!phaseCanPlay)return;
    const id=el.dataset.onlineCard;
    const card=myHand.find(c=>c.id===id);
    if(!card||!isPlayable(card)||(currentGame.phase==='drawnPlayable'&&card.id!==currentGame.drawnCardId))return;
    const now=Date.now();
    if(selectedOnlineCardId===id && now-selectedOnlineCardAt<900){
      clearTimeout(selectedOnlineCardTimer);selectedOnlineCardId=null;selectedOnlineCardAt=0;
      $('onlineHand').querySelectorAll('.is-selected').forEach(node=>node.classList.remove('is-selected'));
      if(card.color==='wild'){
        chosenWildCard=card.id;
        $('onlineColorOverlay').style.display='flex';
      }else send({type:'play',cardId:card.id});
      $('onlineMessage').textContent='Karte wird gespielt …';
      return;
    }
    selectedOnlineCardId=id;selectedOnlineCardAt=now;
    $('onlineHand').querySelectorAll('.is-selected').forEach(node=>node.classList.remove('is-selected'));
    el.classList.add('is-selected');
    $('onlineMessage').textContent='Karte ausgewählt – tippe dieselbe Karte noch einmal, um sie zu legen.';
    clearTimeout(selectedOnlineCardTimer);
    selectedOnlineCardTimer=setTimeout(()=>{
      if(selectedOnlineCardId===id){selectedOnlineCardId=null;const stillThere=[...document.querySelectorAll('[data-online-card]')].find(node=>node.dataset.onlineCard===id);if(stillThere)stillThere.classList.remove('is-selected');}
    },1100);
  }

  function renderGame() {
    if (!currentGame) return;
    $('onlineLobbyView').style.display = 'none';
    $('onlineGameView').style.display = 'block';
    const state = currentGame;
    const mine = state.currentPlayerId === myId;
    const pendingUno = state.unoPending === myId;
    const currentPlayer = state.players.find(p => p.id === state.currentPlayerId);
    $('onlineGameTitle').textContent = `UNO Online · Raum ${currentRoom ? currentRoom.id : ''}`;
    if (state.status === 'finished') {
      $('onlineTurnStatus').textContent = `${state.winnerName || 'Ein Spieler'} hat gewonnen!`;
    } else if (state.unoPendingName) {
      $('onlineTurnStatus').textContent = `${state.unoPendingName} muss UNO rufen.`;
    } else {
      $('onlineTurnStatus').textContent = mine ? 'Du bist dran!' : `${currentPlayer ? currentPlayer.name : 'Ein Spieler'} ist dran …`;
    }
    $('onlineOpponents').innerHTML = state.players.filter(p => p.id !== myId).map(p => `
      <div class="online-opponent ${p.isCurrent ? 'active' : ''}"><strong>${escapeHTML(p.name)}</strong><small>${p.cardCount} Karten${p.unoPending ? ' · UNO!' : ''}</small></div>`).join('');
    $('onlineDeckCount').textContent = `${state.drawCount} Karten`;
    renderOnlineHistory(mine ? (state.turnHistory || []) : [], mine);
    if (state.topCard) {
      const label = escapeHTML(cardLabel(state.topCard));
      const topChanged = !!lastRenderedTopCardId && lastRenderedTopCardId !== state.topCard.id;
      $('onlineTopCard').className = `card ${state.topCard.color === 'wild' ? 'wild' : state.topCard.color}${topChanged ? ' played-anim' : ''}`;
      lastRenderedTopCardId = state.topCard.id;
      $('onlineTopCard').innerHTML = `<span class="corner tl">${label}</span><span class="value">${label}</span><span class="corner br">${label}</span>`;
    }
    $('onlineColorLabel').textContent = `Farbe: ${COLOR_NAMES[state.activeColor] || 'Rot'}`;
    $('onlineMessage').textContent = state.message || '';
    $('onlineHandCount').textContent = (state.mode === 'packet' ? `${myHand.length}/${state.packetSize} Karten im Paket` : `${myHand.length} Karten auf der Hand`) + ' · Karte zweimal tippen zum Spielen';

    const canPlayTurn = mine && state.status === 'playing' && !state.unoPending;
    const legalCards = myHand.filter(isPlayable);
    const phaseCanPlay = state.phase === 'play' || state.phase === 'drawnPlayable';
    const hand = $('onlineHand');
    if (!myHand.length) hand.innerHTML = '<div class="online-hand-empty">Keine Karten mehr.</div>';
    else {
      hand.innerHTML = myHand.map((card, index) => {
        const valid = isPlayable(card) && (state.phase !== 'drawnPlayable' || card.id === state.drawnCardId);
        return cardMarkup(card, index, canPlayTurn && phaseCanPlay && valid);
      }).join('');
      hand.querySelectorAll('[data-online-card]').forEach(el => {
        const action = () => handleOnlineCardTap(el, canPlayTurn, phaseCanPlay);
        el.addEventListener('click', action);
        el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(); } });
      });
    }
    const drawAllowed = canPlayTurn && state.mode === 'classic' && state.phase === 'play' && legalCards.length === 0;
    $('onlineDrawBtn').disabled = !drawAllowed;
    $('onlineDrawBtn').style.opacity = drawAllowed ? '1' : '.45';
    $('onlinePassBtn').style.display = canPlayTurn && state.mode === 'classic' && ['drawnPlayable', 'drawnDead'].includes(state.phase) ? 'inline-block' : 'none';
    $('onlineReplaceBtn').style.display = canPlayTurn && state.mode === 'packet' && state.phase === 'mustReplace' ? 'inline-block' : 'none';
    $('onlineUnoBtn').style.display = pendingUno ? 'inline-block' : 'none';
    if (state.status === 'finished') {
      $('onlineDrawBtn').disabled = true;
      $('onlinePassBtn').style.display = 'none';
      $('onlineReplaceBtn').style.display = 'none';
      $('onlineUnoBtn').style.display = 'none';
    }
  }

  window.startOnlineLobby = function startOnlineLobby() {
    showOnlinePage();
    $('createRoomBtn').disabled = false;
    $('onlineCreateInfo').textContent = 'Dein Name und die ausgewählten Spielregeln werden übernommen.';
    connect();
  };

  $('createRoomBtn').addEventListener('click', () => {
    const mode = $('modeSelect').value === 'packet' ? 'packet' : 'classic';
    const packetSize = Math.max(1, Math.min(10, Number($('packetSize').value) || 5));
    send({ type: 'create', mode, packetSize });
  });
  $('refreshRoomsBtn').addEventListener('click', () => send({ type: 'refresh' }));
  $('startOnlineGameBtn').addEventListener('click', () => send({ type: 'start' }));
  $('leaveRoomBtn').addEventListener('click', () => send({ type: 'leave' }));
  $('onlineLeaveGameBtn').addEventListener('click', () => send({ type: 'leave' }));
  $('onlineBackBtn').addEventListener('click', () => {
    if (currentRoom) send({ type: 'leave' });
    currentRoom = null; currentGame = null; myHand = [];
    selectedOnlineCardId=null;selectedOnlineCardAt=0;clearTimeout(selectedOnlineCardTimer);
    if (socket) socket.close();
    $('onlinePage').style.display = 'none';
    $('setup').style.display = 'block';
  });
  function pulseOnlineDeck() {
    const deck=$('onlineDrawBtn');if(!deck)return;deck.classList.remove('draw-anim');void deck.offsetWidth;deck.classList.add('draw-anim');
  }
  $('onlineDrawBtn').addEventListener('click', () => { pulseOnlineDeck(); send({ type: 'draw' }); });
  $('onlinePassBtn').addEventListener('click', () => send({ type: 'pass' }));
  $('onlineReplaceBtn').addEventListener('click', () => { pulseOnlineDeck(); send({ type: 'replace' }); });
  $('onlineUnoBtn').addEventListener('click', () => send({ type: 'uno' }));
  document.querySelectorAll('[data-online-color]').forEach(button => {
    button.addEventListener('click', () => {
      if (!chosenWildCard) return;
      send({ type: 'play', cardId: chosenWildCard, color: button.dataset.onlineColor });
      chosenWildCard = null;selectedOnlineCardId=null;selectedOnlineCardAt=0;
      $('onlineColorOverlay').style.display = 'none';
    });
  });
  window.addEventListener('beforeunload', () => { if (socket) socket.close(); });
})();
