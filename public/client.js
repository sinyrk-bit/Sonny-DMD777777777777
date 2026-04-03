const socket = io();
let state = null;
let prevState = null;
let lastAction = null;
let lastNoticeId = null;
let lastLogCount = 0;

const q = s => document.querySelector(s);
const qa = s => Array.from(document.querySelectorAll(s));
const suitLabel = { sword:"Schwert", map:"Karte", key:"Schlüssel", chest:"Truhe", cannon:"Kanone", anchor:"Anker", hook:"Haken", oracle:"Orakel", kraken:"Krake", mermaid:"Meerjungfrau" };
const artPath = suit => '/assets/cards/' + suit + '.png';
const BANK_LAYOUT = [
  'sword','cannon','oracle','key','mermaid',
  'hook','kraken','map','chest','anchor'
];

function byId(id){ return document.getElementById(id); }

function miniCard(card, extraClass = '', owner = null) {
  const delta = owner ? scoreLossForRemovingTop(owner, card.suit) : 0;
  const tip = owner && delta > 0 ? `Verlust für ${owner.name}: -${delta} Punkte` : `${suitLabel[card.suit]} ${card.value}`;
  const lossBadge = owner && delta > 0 ? `<span class="miniLossBadge">-${delta}</span>` : '';
  return `<div class="mini ${extraClass}" title="${tip}" style="background-image:url(${artPath(card.suit)})">${lossBadge}<span class="miniValue">${card.value}</span></div>`;
}

function stackHTML(cards, extraClass = '', owner = null) {
  return `<div class="stackCards ${extraClass}">${cards.map(c => miniCard(c, '', owner)).join('')}</div>`;
}

function setInvite(id) {
  const url = window.location.origin + '/?room=' + id;
  q('#inviteBox').innerHTML = `Einladungslink: <a href="${url}" target="_blank">${url}</a>`;
}

function showToast(text) {
  if (!text) return;
  const el = q('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 4200);
}

function renderDiscard() {
  q('#discardCount').textContent = state.discardCount;
}

function cardHTML(card, extra = '') {
  return `
    <div class="card" data-cardid="${card.id}" ${extra}>
      <img class="cardBgImg" src="${artPath(card.suit)}" alt="${suitLabel[card.suit]}">
      <div class="cardOverlay">
        <div class="cardTop compactTop"><span class="cardValue">${card.value}</span></div>
        <div class="cardBottom">${suitLabel[card.suit]}</div>
      </div>
    </div>`;
}

function scoreValueForTop(player, suit) {
  const pile = player.bank?.[suit] || [];
  if (!pile.length) return 0;
  return pile[pile.length - 1].value;
}

function scoreLossForRemovingTop(player, suit) {
  const pile = player.bank?.[suit] || [];
  if (!pile.length) return 0;
  const current = pile[pile.length - 1].value;
  const next = pile.length > 1 ? pile[pile.length - 2].value : 0;
  return Math.max(0, current - next);
}

function renderPlayers() {
  if (!state) return;
  const me = state.players.find(p => p.id === state.you);
  const others = state.players.filter(p => p.id !== state.you);

  q('#opponents').innerHTML = others.map(p => {
    const topCards = Object.entries(p.bankTop || {})
      .filter(([, card]) => !!card)
      .map(([suit, card]) => miniCard(card, 'opponentMini', p))
      .join('');
    return `
      <div class="playerCard ${p.index === state.turn && state.state === 'live' ? 'active' : ''}">
        <div class="playerTop">
          <img class="avatar" src="${p.avatar}">
          <div>
            <div class="name">${p.index === state.turn && state.state === 'live' ? '👉 ' : ''}${p.name}</div>
            <div class="small">${p.connected ? 'Verbunden' : 'Offline'}</div>
          </div>
          <div class="score">${p.score}</div>
        </div>
        <div class="bankPreview opponentBankPreview">${topCards || '<div class="small muted">Noch keine Karten</div>'}</div>
      </div>
    `;
  }).join('');

  if (!me) {
    q('#mePanel').innerHTML = '<div class="small">Du bist noch keinem Raum beigetreten.</div>';
    return;
  }

  const bankSlots = BANK_LAYOUT.map(suit => {
    const cards = me.bank?.[suit] || [];
    return `
      <div class="bankStack fixedBankSlot ${cards.length ? 'filled' : 'empty'}" data-suit="${suit}">
        <h4>${suitLabel[suit]}</h4>
        <div class="stackCards myBankStack ${cards.length ? '' : 'emptyStack'}">
          ${cards.length ? cards.map(c => miniCard(c, 'myBankMini')).join('') : '<div class="emptyDash">—</div>'}
        </div>
      </div>`;
  }).join('');

  q('#mePanel').innerHTML = `
    <div class="meHeader">
      <img class="avatar" src="${me.avatar}">
      <div>
        <div class="meName">${me.index === state.turn && state.state === 'live' ? '👉 ' : ''}${me.name}</div>
        <div class="small">Deine Bank • ${me.bankTotalCards} Karten</div>
      </div>
      <button class="tinyBtn" id="openAvatarBtnInline">Avatar</button>
      <div class="meScore">${me.score} Punkte</div>
    </div>
    ${me.trait ? `<div class="trait meTrait compactTrait"><img src="${me.trait.image}" class="traitThumb" alt="${me.trait.name}"><div class="traitText"><b>${me.trait.name}</b><br>${me.trait.description}</div></div>` : `<div class="trait meTrait compactTrait noTrait"><div class="traitText"><b>Kein Trait</b><br>Noch kein Trait gewählt.</div></div>`}
    <div class="myBanks fixedBankGrid">${bankSlots}</div>
  `;
}

function renderChoices() {
  let pendingText = 'Ziehe Karten, aber buste nicht.';
  q('#choices').innerHTML = '';

  if (!state.pending) {
    q('#pendingInfo').innerHTML = pendingText;
    return;
  }

  if (state.pending.type === 'oraclePeek' && state.pending.peek?.length) {
    pendingText = 'Orakel aktiv: Du kannst jetzt ziehen oder banken.';
  }
  if (state.pending.type === 'kraken') {
    pendingText = `Krake aktiv: noch ${state.pending.remaining} weitere Karte(n) ziehen.`;
  }
  if (state.pending.type === 'mapChoice') {
    pendingText = state.pending.options?.length ? 'Wähle 1 Karte aus dem Ablagestapel.' : 'Karte hat aktuell keine Auswahl.';
    q('#choices').innerHTML = `<div class="choiceTitle">Karten-Auswahl</div><div class="choiceGrid">${(state.pending.options || []).map(c => cardHTML(c, `data-action="map" data-card="${c.id}"`)).join('')}</div>`;
  }
  if (state.pending.type === 'hookChoice') {
    pendingText = `Wähle ${state.pending.picksLeft} Karte(n) aus deiner Bank.`;
    q('#choices').innerHTML = `<div class="choiceTitle">Haken-Auswahl</div><div class="choiceGrid">${(state.pending.options || []).map(c => cardHTML(c, `data-action="hook" data-card="${c.id}"`)).join('')}</div>`;
  }
  if (state.pending.type === 'cannonChoice') {
    pendingText = 'Wähle eine Kartenart in der gegnerischen Bank.';
    q('#choices').innerHTML = `<div class="choiceTitle">Kanonen-Ziel</div><div class="choiceGrid">${(state.pending.options || []).map(o => cardHTML(o.card, `data-action="cannon" data-owner="${o.ownerId}" data-suit="${o.suit}"`)).join('')}</div>`;
  }

  q('#pendingInfo').innerHTML = pendingText;
}

function render() {
  if (!state) return;
  q('#roomId').textContent = state.id || '-';
  q('#status').textContent = state.state === 'lobby' ? 'Lobby' : state.state === 'live' ? 'Läuft' : 'Beendet';
  q('#deckCount').textContent = state.deckCount;
  const arenaCount = q('#deckCountArena'); if (arenaCount) arenaCount.textContent = state.deckCount;
  renderDiscard();
  if (state.id) setInvite(state.id);

  renderPlayers();
  q('#playArea').innerHTML = state.playArea.map(c => cardHTML(c)).join('');
  q('#chat').innerHTML = state.chat.map(m => `<p class="chatMsg"><b>${m.name}:</b> ${m.text}</p>`).join('');
  q('#log').innerHTML = state.log.map(m => `<p class="logMsg">${m}</p>`).join('');
  q('#chat').scrollTop = q('#chat').scrollHeight;
  q('#log').scrollTop = q('#log').scrollHeight;
  renderChoices();

  const me = state.players.find(p => p.id === state.you);
  if (me) q('#name').value = me.name;

  const isMyTurn = state.players[state.turn] && state.players[state.turn].id === state.you;
  q('#startBtn').disabled = !(state.hostSocketId === state.you && state.state === 'lobby' && state.players.length >= 2);
  q('#drawBtn').disabled = !(isMyTurn && state.state === 'live' && (!state.pending || state.pending.type === 'kraken' || state.pending.type === 'oraclePeek'));
  q('#bankBtn').disabled = !(isMyTurn && state.state === 'live' && state.playArea.length && !state.pending?.required && !['mapChoice','hookChoice','cannonChoice'].includes(state.pending?.type));

  const deckVisual = q('#deckVisual'); if (deckVisual) deckVisual.onclick = () => { if (!q('#drawBtn').disabled) q('#drawBtn').click(); };
  const latestNotice = state.notifications?.[state.notifications.length - 1];
  if (latestNotice && latestNotice.id !== lastNoticeId) {
    lastNoticeId = latestNotice.id;
    showToast(latestNotice.text);
  }

  if (state.state === 'ended' && state.winner) {
    q('#winScreen').classList.add('show');
    q('#winnerName').textContent = state.winner.name;
    q('#winnerScore').textContent = state.winner.score;
    q('#rank').innerHTML = state.winnerTable.map((r, i) => `<div class="rankRow"><span>#${i + 1} ${r.name}</span><b>${r.score} Punkte</b></div>`).join('');
  } else {
    q('#winScreen').classList.remove('show');
  }

  setTimeout(bindDynamicUI, 0);
}

function bindDynamicUI() {
  const avatarBtn = byId('openAvatarBtnInline');
  if (avatarBtn && byId('openAvatarBtn')) avatarBtn.onclick = byId('openAvatarBtn').onclick;
}

function getName() {
  return q('#name').value.trim() || 'Pirate';
}

function centerOf(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
}

function animateDraw(newCard) {
  const deckEl = byId('deckVisual');
  const playArea = byId('playArea');
  if (!deckEl || !playArea || !newCard) return;
  const from = centerOf(deckEl);
  const to = centerOf(playArea);
  const ghost = document.createElement('div');
  ghost.className = 'animGhostCard drawFlip';
  ghost.innerHTML = `<div class="animCardFace back"><img src="/assets/cards/deck_back.png" alt="Deck"></div><div class="animCardFace front"><img src="${artPath(newCard.suit)}" alt="${suitLabel[newCard.suit]}"><span class="animCardValue">${newCard.value}</span></div>`;
  document.body.appendChild(ghost);
  ghost.style.left = `${from.x - 55}px`;
  ghost.style.top = `${from.y - 80}px`;
  requestAnimationFrame(() => {
    ghost.style.setProperty('--tx', `${to.x - from.x}px`);
    ghost.style.setProperty('--ty', `${to.y - from.y}px`);
    ghost.classList.add('go');
  });
  setTimeout(() => ghost.remove(), 760);
}

function animateBustToDiscard(cards) {
  const discardEl = q('.discardStackIcon');
  const arena = byId('playArea');
  if (!discardEl || !arena || !cards?.length) return;
  const from = centerOf(arena);
  const to = centerOf(discardEl);
  cards.forEach((card, i) => {
    const ghost = document.createElement('div');
    ghost.className = 'swushCard';
    ghost.innerHTML = `<img src="${artPath(card.suit)}" alt="${suitLabel[card.suit]}"><span>${card.value}</span>`;
    document.body.appendChild(ghost);
    ghost.style.left = `${from.x - 48 + (i * 10)}px`;
    ghost.style.top = `${from.y - 66 + (i * 4)}px`;
    setTimeout(() => {
      ghost.style.transform = `translate(${to.x - from.x - i * 4}px, ${to.y - from.y - i * 3}px) scale(.26) rotate(${(i - 2) * 12}deg)`;
      ghost.style.opacity = '0';
    }, 30 + i * 45);
    setTimeout(() => ghost.remove(), 900 + i * 45);
  });
}

function processAnimations(nextState) {
  if (!prevState) return;
  const prevLastLog = prevState.log?.[prevState.log.length - 1] || '';
  const nextLastLog = nextState.log?.[nextState.log.length - 1] || '';

  if (lastAction === 'draw' && nextState.playArea.length > prevState.playArea.length) {
    const newCard = nextState.playArea[nextState.playArea.length - 1];
    animateDraw(newCard);
  }

  if (prevState.playArea?.length && nextState.playArea.length === 0 && /bustet/i.test(nextLastLog) && nextLastLog !== prevLastLog) {
    animateBustToDiscard(prevState.playArea);
  }
}

q('#createBtn').onclick = () => socket.emit('createRoom', { name: getName() });
q('#joinBtn').onclick = () => socket.emit('joinRoom', { roomId: q('#roomCode').value.trim().toUpperCase(), name: getName() });
q('#renameBtn').onclick = () => socket.emit('renamePlayer', { name: getName() });
q('#startBtn').onclick = () => socket.emit('startGame');
q('#drawBtn').onclick = () => { lastAction = 'draw'; q('#sDraw').play().catch(() => {}); socket.emit('drawCard'); };
q('#bankBtn').onclick = () => { lastAction = 'bank'; q('#sBank').play().catch(() => {}); socket.emit('bankCards'); };
q('#sendChatBtn').onclick = () => {
  const text = q('#chatInput').value.trim();
  if (!text) return;
  socket.emit('chat', { text });
  q('#chatInput').value = '';
};

q('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') q('#sendChatBtn').click(); });
q('#name').addEventListener('keydown', e => { if (e.key === 'Enter') q('#renameBtn').click(); });

document.addEventListener('click', e => {
  const card = e.target.closest('.card[data-action]');
  if (card) {
    const action = card.dataset.action;
    if (action === 'map') socket.emit('chooseMap', { cardId: card.dataset.card });
    if (action === 'hook') socket.emit('chooseHook', { cardId: card.dataset.card });
    if (action === 'cannon') socket.emit('chooseCannon', { ownerId: card.dataset.owner, suit: card.dataset.suit });
    return;
  }
  if (e.target.id === 'showTraitsBtn') q('#traitOverlay')?.classList.add('show');
  if (e.target.id === 'closeTraitOverlay' || e.target.id === 'closeTraitOverlayBottom') q('#traitOverlay')?.classList.remove('show');
});

socket.on('state', s => {
  prevState = state ? JSON.parse(JSON.stringify(state)) : null;
  state = s;
  processAnimations(state);
  render();
  lastAction = null;
});
socket.on('errorMessage', msg => alert(msg));

const params = new URLSearchParams(location.search);
const roomFromUrl = params.get('room');
if (roomFromUrl) q('#roomCode').value = roomFromUrl.toUpperCase();
