
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { v4: uuidv4 } = require("uuid");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;
const HOST = "0.0.0.0";

app.use(express.static("public"));

const SUITS = ["sword", "map", "key", "chest", "cannon", "anchor", "hook", "oracle", "kraken", "mermaid"];
const MERMAID_SUIT = "mermaid";
const MAX_PLAYERS = 4;

const TRAITS = [
  {
    id: "mystic",
    name: "Mystic",
    description: "Oracle: Sieh dir 3 Karten an statt 1."
  },
  {
    id: "treasure_hunter",
    name: "Treasure Hunter",
    description: "Werte 5, 6 und 7 geben am Spielende je +1 Punkt."
  },
  {
    id: "iron_anchor",
    name: "Iron Anchor",
    description: "Die nächsten zwei Karten nach Anchor sind geschützt."
  },
  {
    id: "demolition_expert",
    name: "Demolition Expert",
    description: "Cannon zerstört den ganzen Stapel einer gewählten Kartenart."
  },
  {
    id: "beast_master",
    name: "Beast Master",
    description: "Kraken: Du ziehst nur 1 weitere Karte; alle anderen 3."
  },
  {
    id: "siren",
    name: "Siren",
    description: "Mermaids geben am Spielende je +1 Punkt."
  },
  {
    id: "navigator",
    name: "Navigator",
    description: "Map: Sieh den ganzen Ablagestapel und wähle 1 Karte."
  },
  {
    id: "hook_master",
    name: "Hook Master",
    description: "Hook: Nimm 2 Karten deiner Wahl aus deiner Bank."
  },
  {
    id: "key_master",
    name: "Key Master",
    description: "Key + Chest: Bekomme doppelt so viele Karten aus dem Ablagestapel."
  }
];

const rooms = {};

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makePirateAvatar(name) {
  const seed = encodeURIComponent((name || "Pirate").slice(0, 16));
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
    <defs>
      <linearGradient id="bg" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0%" stop-color="#16324f"/>
        <stop offset="100%" stop-color="#0b1220"/>
      </linearGradient>
    </defs>
    <rect width="96" height="96" rx="48" fill="url(#bg)"/>
    <circle cx="48" cy="52" r="22" fill="#f0c7a4"/>
    <path d="M20 42 C28 18, 68 18, 76 42 L76 48 L20 48 Z" fill="#111827"/>
    <path d="M24 39 C30 24, 66 24, 72 39" fill="none" stroke="#fbbf24" stroke-width="3"/>
    <circle cx="40" cy="54" r="3" fill="#111827"/>
    <circle cx="56" cy="54" r="3" fill="#111827"/>
    <path d="M43 66 Q48 70 53 66" fill="none" stroke="#7c2d12" stroke-width="2.5" stroke-linecap="round"/>
    <rect x="14" y="40" width="10" height="10" rx="2" fill="#111827"/>
    <rect x="16" y="43" width="18" height="4" fill="#111827"/>
    <circle cx="16" cy="45" r="5" fill="none" stroke="#cbd5e1" stroke-width="2"/>
    <text x="48" y="88" text-anchor="middle" font-size="10" fill="#cbd5e1">${seed}</text>
  </svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    const start = suit === MERMAID_SUIT ? 4 : 2;
    const end = suit === MERMAID_SUIT ? 9 : 7;
    for (let value = start; value <= end; value++) {
      deck.push({ id: uuidv4(), suit, value });
    }
  }
  return shuffle(deck);
}

function drawInitialDiscard(deck) {
  const discard = [];
  for (const suit of SUITS) {
    const neededValue = suit === MERMAID_SUIT ? 4 : 2;
    const idx = deck.findIndex(c => c.suit === suit && c.value === neededValue);
    if (idx >= 0) discard.push(deck.splice(idx, 1)[0]);
  }
  return shuffle(discard);
}

function scorePlayer(player) {
  let total = 0;
  for (const suit of Object.keys(player.bank)) {
    const pile = player.bank[suit];
    if (!pile || !pile.length) continue;
    const top = pile[pile.length - 1];
    let val = top.value;
    if (player.trait?.id === "treasure_hunter" && [5, 6, 7].includes(val)) val += 1;
    if (player.trait?.id === "siren" && suit === MERMAID_SUIT) val += 1;
    total += val;
  }
  return total;
}

function createPlayer(id, name) {
  return {
    id,
    name,
    bank: {},
    score: 0,
    connected: true,
    avatar: "https://api.dicebear.com/7.x/adventurer/svg?seed=" + encodeURIComponent(name),
    trait: null
  };
}

function newPlayer(socketId, name) {
  return {
    id: socketId,
    name: (name || "Pirate").slice(0, 20),
    avatar: makePirateAvatar(name || "Pirate"),
    connected: true,
    bank: Object.fromEntries(SUITS.map(s => [s, []])),
    trait: null
  };
}

function createRoom(hostName) {
  const id = uuidv4().slice(0, 6).toUpperCase();
  const deck = createDeck();
  const discard = drawInitialDiscard(deck);
  rooms[id] = {
    id,
    state: "lobby",
    players: [],
    hostSocketId: null,
    turn: 0,
    deck,
    discard,
    playArea: [],
    pending: null,
    log: [],
    chat: [],
    notifications: [],
    winner: null,
    winnerTable: []
  };
  return id;
}

function roomBySocket(socketId) {
  return Object.values(rooms).find(r => r.players.some(p => p.id === socketId));
}

function currentPlayer(room) {
  return room.players[room.turn];
}

function addLog(room, text) {
  room.log.push(text);
  room.log = room.log.slice(-80);
}

function pushNotice(room, playerId, text) {
  room.notifications.push({ id: uuidv4(), playerId, text, ts: Date.now() });
  room.notifications = room.notifications.slice(-80);
}

function setName(room, socketId, newName) {
  const player = room.players.find(p => p.id === socketId);
  if (!player) return;
  player.name = (newName || "Pirate").slice(0, 20);
  player.avatar = makePirateAvatar(player.name);
  addLog(room, `✏️ ${player.name} hat den Namen aktualisiert.`);
}

function assignTraits(room) {
  const traits = shuffle(TRAITS).slice(0, room.players.length);
  room.players.forEach((player, i) => {
    player.trait = traits[i];
    pushNotice(room, player.id, `Dein Trait: ${traits[i].name} — ${traits[i].description}`);
    addLog(room, `🎴 ${player.name} erhält den Trait ${traits[i].name}.`);
  });
}

function topBankCard(player, suit) {
  const pile = player.bank[suit];
  return pile && pile.length ? pile[pile.length - 1] : null;
}

function removeTopBankCard(player, suit) {
  if (!player.bank[suit] || !player.bank[suit].length) return null;
  return player.bank[suit].pop();
}

function emitRoom(roomId) {
  const room = rooms[roomId];
  if (!room) return;

  room.players.forEach(player => {
    io.to(player.id).emit("state", {
      id: room.id,
      state: room.state,
      hostSocketId: room.hostSocketId,
      turn: room.turn,
      deckCount: room.deck.length,
      discardCount: room.discard.length,
      discardPreview: room.discard.slice(-8),
      playArea: room.playArea,
      pending: room.pending,
      log: room.log.slice(-40),
      chat: room.chat.slice(-50),
      winner: room.winner,
      winnerTable: room.winnerTable,
      you: player.id,
      notifications: room.notifications.filter(n => n.playerId === player.id).slice(-5),
      players: room.players.map((p, idx) => ({
        id: p.id,
        index: idx,
        name: p.name,
        avatar: p.avatar,
        connected: p.connected,
        trait: p.trait,
        score: scorePlayer(p),
        bankTop: Object.fromEntries(Object.entries(p.bank).map(([suit, cards]) => [suit, cards[cards.length - 1] || null])),
        bank: Object.fromEntries(Object.entries(p.bank).map(([suit, cards]) => [suit, cards.map(card => ({ ...card }))])),
        bankTotalCards: Object.values(p.bank).reduce((n, cards) => n + cards.length, 0)
      }))
    });
  });
}

function duplicateSuit(playArea) {
  const seen = new Set();
  for (const c of playArea) {
    if (seen.has(c.suit)) return c.suit;
    seen.add(c.suit);
  }
  return null;
}

function protectedOnBust(room, player) {
  const cards = room.playArea;
  const anchorIndex = cards.findIndex(c => c.suit === "anchor");
  if (anchorIndex === -1) return [];
  const protectedIdx = new Set();
  for (let i = 0; i <= anchorIndex; i++) protectedIdx.add(i); // base anchor keeps previous cards + anchor
  if (player.trait?.id === "iron_anchor") {
    if (anchorIndex + 1 < cards.length) protectedIdx.add(anchorIndex + 1);
    if (anchorIndex + 2 < cards.length) protectedIdx.add(anchorIndex + 2);
  }
  return cards.filter((_, i) => protectedIdx.has(i));
}

function reshuffleDiscard(room) {
  room.discard = shuffle(room.discard);
}

function applyBustIfNeeded(room, player) {
  const dup = duplicateSuit(room.playArea);
  if (!dup) return false;
  const safe = protectedOnBust(room, player);
  const sunk = room.playArea.filter(c => !safe.some(s => s.id === c.id));
  safe.forEach(card => player.bank[card.suit].push(card));
  room.discard.push(...sunk);
  reshuffleDiscard(room);
  addLog(room, `💥 ${player.name} bustet. ${sunk.length} Karte(n) gehen in den Ablagestapel.`);
  room.playArea = [];
  room.pending = null;
  room.turn = (room.turn + 1) % room.players.length;
  return true;
}

function takeRandomFromDiscard(room, count) {
  reshuffleDiscard(room);
  const taken = [];
  for (let i = 0; i < count && room.discard.length; i++) {
    taken.push(room.discard.pop());
  }
  return taken;
}

function endGameIfNeeded(room) {
  if (room.deck.length > 0) return false;
  room.state = "ended";
  room.winnerTable = room.players
    .map(p => ({ name: p.name, avatar: p.avatar, score: scorePlayer(p) }))
    .sort((a, b) => b.score - a.score);
  room.winner = room.winnerTable[0] || null;
  addLog(room, `🏆 ${room.winner?.name || "Niemand"} gewinnt mit ${room.winner?.score || 0} Punkten!`);
  room.players.forEach(p => pushNotice(room, p.id, `Spiel beendet. Gewinner: ${room.winner?.name || "Niemand"} mit ${room.winner?.score || 0} Punkten.`));
  return true;
}

function bankTurn(room, player) {
  const banked = [...room.playArea];
  room.playArea.forEach(card => player.bank[card.suit].push(card));

  const hasKey = banked.some(c => c.suit === "key");
  const hasChest = banked.some(c => c.suit === "chest");
  if (hasKey && hasChest) {
    let bonusCount = banked.length;
    if (player.trait?.id === "key_master") bonusCount *= 2;
    const bonus = takeRandomFromDiscard(room, bonusCount);
    bonus.forEach(card => player.bank[card.suit].push(card));
    addLog(room, `🗝️📦 ${player.name} erhält ${bonus.length} Bonuskarte(n) aus dem Ablagestapel.`);
  }

  addLog(room, `✅ ${player.name} bankt ${banked.length} Karte(n).`);
  room.playArea = [];
  room.pending = null;
  if (!endGameIfNeeded(room)) room.turn = (room.turn + 1) % room.players.length;
}

function buildMapOptions(room, player) {
  reshuffleDiscard(room);
  if (player.trait?.id === "navigator") return [...room.discard];
  return room.discard.slice(0, Math.min(3, room.discard.length));
}

function onDrawnCard(room, player, card) {
  if (card.suit === "oracle") {
    const peekCount = player.trait?.id === "mystic" ? 3 : 1;

    room.pending = {
      type: "oraclePeek",
      peek: room.deck.slice(-peekCount).reverse(),
      required: false
    };

    addLog(room, `🔮 ${player.name} sieht die nächsten ${peekCount} Karte(n).`);
  } else if (card.suit === "kraken") {
    const remaining = player.trait?.id === "beast_master" ? 1 : 3;
    room.pending = { type: "kraken", remaining, required: true };
    addLog(room, `🐙 ${player.name} muss noch ${remaining} weitere Karte(n) ziehen.`);
  } else if (card.suit === "map") {
    room.pending = { type: "mapChoice", options: buildMapOptions(room, player), required: room.discard.length > 0 };
    addLog(room, `🗺️ ${player.name} darf aus dem Ablagestapel wählen.`);
  } else if (card.suit === "hook") {
  const options = Object.entries(player.bank).flatMap(([suit, cards]) =>
    cards.map(c => ({ ...c, suit }))
  );
  const maxPick = player.trait?.id === "hook_master" ? 2 : 1;

  if (options.length > 0) {
    room.pending = {
      type: "hookChoice",
      options,
      picksLeft: Math.min(maxPick, options.length),
      maxPick,
      required: true
    };
    addLog(room, `🪝 ${player.name} darf ${Math.min(maxPick, options.length)} Karte(n) aus der Bank erneut ausspielen.`);
  } else {
    room.pending = null;
    addLog(room, `🪝 ${player.name} hat Hook gezogen, aber keine Karten in der Bank.`);
  }
  } else if (card.suit === "cannon") {
    const options = [];
    room.players.filter(p => p.id !== player.id).forEach(opp => {
      Object.keys(opp.bank).forEach(suit => {
        if (opp.bank[suit].length) options.push({ ownerId: opp.id, ownerName: opp.name, suit, card: topBankCard(opp, suit) });
      });
    });
    room.pending = { type: "cannonChoice", options, required: options.length > 0 };
    addLog(room, `💣 ${player.name} wählt ein Ziel für Cannon.`);
  }
}

io.on("connection", socket => {
  socket.on("createRoom", ({ name }) => {
    const roomId = createRoom(name);
    const room = rooms[roomId];
    room.hostSocketId = socket.id;
    room.players.push(newPlayer(socket.id, name));
    socket.join(roomId);
    addLog(room, `🏴‍☠️ ${room.players[0].name} erstellt den Raum.`);
    emitRoom(roomId);
  });

  socket.on("joinRoom", ({ roomId, name }) => {
    const room = rooms[(roomId || "").toUpperCase()];
    if (!room) return socket.emit("errorMessage", "Raum nicht gefunden.");
    if (room.players.length >= MAX_PLAYERS) return socket.emit("errorMessage", "Raum ist voll.");
    if (room.state !== "lobby") return socket.emit("errorMessage", "Spiel läuft bereits.");
    room.players.push(newPlayer(socket.id, name));
    socket.join(room.id);
    addLog(room, `⚓ ${room.players[room.players.length - 1].name} ist beigetreten.`);
    emitRoom(room.id);
  });

  socket.on("renamePlayer", ({ name }) => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    setName(room, socket.id, name);
    emitRoom(room.id);
  });

socket.on("startGame", () => {
  const room = findRoom(socket.id);
  if (!room) return;

  if (room.hostSocketId !== socket.id) {
    return socket.emit("errorMessage", "Nur der Host kann das Spiel starten.");
  }

  const activePlayers = room.players.filter(p => p && p.connected !== false);

  if (activePlayers.length < 2) {
    return socket.emit("errorMessage", "Mindestens 2 Spieler nötig.");
  }

  room.players.forEach(p => {
    if (typeof p.connected === "undefined") p.connected = true;
  });

  room.state = "live";
  room.turn = 0;

  assignTraitsToRoom(room);   // falls diese Funktion schon existiert
  addLog(room, "🎮 Das Spiel hat begonnen.");

  emitRoom(room.id);
});

  socket.on("drawCard", () => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== "live") return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;

    if (room.pending?.type === "mapChoice" || room.pending?.type === "hookChoice" || room.pending?.type === "cannonChoice") return;
    if (room.pending?.required && room.pending.type !== "kraken") return;
    if (!room.deck.length) return;

    const card = room.deck.pop();
    room.playArea.push(card);
    addLog(room, `🃏 ${player.name} zieht ${card.value} ${card.suit}.`);

    onDrawnCard(room, player, card);

    if (room.pending?.type === "kraken") {
      room.pending.remaining -= 1;
      room.pending.required = room.pending.remaining > 0;
      if (room.pending.remaining <= 0) room.pending = null;
    }

    if (!applyBustIfNeeded(room, player)) endGameIfNeeded(room);
    emitRoom(room.id);
  });

  socket.on("bankCards", () => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== "live") return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (!room.playArea.length) return;
    if (room.pending?.required) return socket.emit("errorMessage", "Du musst erst den aktuellen Effekt abschließen.");
    bankTurn(room, player);
    emitRoom(room.id);
  });

  socket.on("chooseMap", ({ cardId }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== "mapChoice") return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    const idx = room.discard.findIndex(c => c.id === cardId);
    if (idx === -1) return;
    const [card] = room.discard.splice(idx, 1);
    room.playArea.push(card);
    room.pending = null;
    addLog(room, `🗺️ ${player.name} nimmt ${card.value} ${card.suit} aus dem Ablagestapel.`);
    onDrawnCard(room, player, card);
    applyBustIfNeeded(room, player);
    emitRoom(room.id);
  });

  socket.on("chooseHook", ({ cardId }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== "hookChoice") return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    let chosen = null;
    for (const suit of Object.keys(player.bank)) {
      const idx = player.bank[suit].findIndex(c => c.id === cardId);
      if (idx >= 0) {
        chosen = player.bank[suit].splice(idx, 1)[0];
        break;
      }
    }
    if (!chosen) return;
    room.playArea.push(chosen);
    room.pending.picksLeft -= 1;
    if (room.pending.picksLeft <= 0) room.pending = null;
    addLog(room, `🪝 ${player.name} spielt ${chosen.value} ${chosen.suit} erneut aus.`);
    onDrawnCard(room, player, chosen);
    applyBustIfNeeded(room, player);
    emitRoom(room.id);
  });

  socket.on("chooseCannon", ({ ownerId, suit }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== "cannonChoice") return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    const victim = room.players.find(p => p.id === ownerId);
    if (!victim) return;
    room.pending = null;
    if (player.trait?.id === "demolition_expert") {
      const removed = victim.bank[suit] || [];
      victim.bank[suit] = [];
      room.discard.push(...removed);
      reshuffleDiscard(room);
      addLog(room, `💥 ${player.name} zerstört den ganzen ${suit}-Stapel von ${victim.name}.`);
    } else {
      const removed = removeTopBankCard(victim, suit);
      if (removed) {
        room.discard.push(removed);
        reshuffleDiscard(room);
        addLog(room, `💣 ${player.name} zerstört ${removed.value} ${removed.suit} von ${victim.name}.`);
      }
    }
    emitRoom(room.id);
  });

  socket.on("chat", ({ text }) => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || !text) return;
    room.chat.push({ name: player.name, text: String(text).slice(0, 180) });
    room.chat = room.chat.slice(-80);
    emitRoom(room.id);
  });

  socket.on("disconnect", () => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (player) player.connected = false;
    addLog(room, `📴 ${player?.name || "Ein Spieler"} hat die Verbindung verloren.`);
    emitRoom(room.id);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Server running on port ${PORT}`);
});
