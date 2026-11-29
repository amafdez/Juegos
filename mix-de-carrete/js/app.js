import { createStore } from "./store.js";
import { MAX_PLAYERS, MIN_PLAYERS, toArr, makeCode, normalizeCode, cleanName } from "./logic.js";
import { GAMES, ESPECIALES, gameById } from "./cards.js";
import { DEFAULT_SETTINGS, nextCard, rerollCard, chooseTruthOrDare, startEspalda, revealVote, tallyVotes } from "./engine.js";
import { CATEGORIES } from "./questions.js";

const root = document.getElementById("app");
const SESSION_KEY = "mix-session";

let store = null;
let session = null; // { code, pid, name }
let room = null;
let unwatch = null;
let lastKey = "";
let busy = false;
let homeMsg = "";
let draftName = "";
let draftCode = "";
let rulesOpen = false;
let homeOpen = false;
let revealing = false;

// ---------- utilidades ----------

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const uid = () => "p" + Math.random().toString(36).slice(2, 10);
const sessionBox = () => (store && store.mode === "demo" ? sessionStorage : localStorage);
const loadSession = () => {
  try {
    return JSON.parse(sessionBox().getItem(SESSION_KEY));
  } catch {
    return null;
  }
};
const saveSession = (s) => (s ? sessionBox().setItem(SESSION_KEY, JSON.stringify(s)) : sessionBox().removeItem(SESSION_KEY));
const clean = (o) => JSON.parse(JSON.stringify(o));

const isHost = () => Boolean(room && session && room.hostId === session.pid);
const roomPath = (p = "") => `rooms/${session.code}${p ? "/" + p : ""}`;
const nameOf = (id) => (room && room.players && room.players[id] && room.players[id].name) || "—";
const isPresent = (id) => Boolean(room && room.players && room.players[id] && !room.players[id].left);
const sortedPlayerIds = (r) =>
  Object.entries(r.players || {})
    .filter(([, p]) => !p.left)
    .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0))
    .map(([id]) => id);

const settings = () => {
  const s = { ...DEFAULT_SETTINGS, ...((room && room.settings) || {}) };
  s.games = toArr(s.games);
  s.cats = toArr(s.cats);
  return s;
};
const namesMap = () => Object.fromEntries(Object.entries((room && room.players) || {}).map(([id, p]) => [id, p.name]));
const lastJoined = () => {
  const ids = sortedPlayerIds(room);
  return ids[ids.length - 1] || null;
};
const currentCard = () => (room && room.game && room.game.card ? room.game.card : null);
const usedMap = () => (room && room.game && room.game.used) || {};

class UserError extends Error {}

// ---------- acciones ----------

async function createRoom(name) {
  const pid = uid();
  let code = null;
  for (let i = 0; i < 8 && !code; i++) {
    const c = makeCode();
    if (!(await store.get(`rooms/${c}`))) code = c;
  }
  if (!code) throw new UserError("No pude generar un código. Intenta de nuevo.");
  await store.set(`rooms/${code}`, clean({
    kind: "mix",
    createdAt: Date.now(),
    hostId: pid,
    status: "lobby",
    settings: DEFAULT_SETTINGS,
    players: { [pid]: { name, joinedAt: Date.now() } },
  }));
  enter({ code, pid, name });
}

async function joinRoom(code, name) {
  const r = await store.get(`rooms/${code}`);
  if (!r) throw new UserError("No encontré esa sala. Revisa el código.");
  if (r.kind !== "mix") throw new UserError("Ese código es de otro juego (Vota por el más).");
  const entries = Object.entries(r.players || {});
  const same = entries.find(([, p]) => p.name.toLowerCase() === name.toLowerCase());
  const prev = loadSession();
  let pid;
  if (same) {
    if (same[1].left) {
      pid = same[0];
      await store.remove(`rooms/${code}/players/${pid}/left`);
    } else if (prev && prev.code === code && prev.pid === same[0]) pid = same[0];
    else throw new UserError("Ese nombre ya está en la sala. Usa otro.");
  } else {
    if (entries.filter(([, p]) => !p.left).length >= MAX_PLAYERS) throw new UserError("La sala está llena.");
    pid = uid();
    await store.set(`rooms/${code}/players/${pid}`, { name, joinedAt: Date.now() });
  }
  enter({ code, pid, name });
}

function enter(s) {
  session = s;
  saveSession(s);
  localStorage.setItem("vpm-name", s.name);
  watchRoom(s.code);
}

function watchRoom(code) {
  if (unwatch) unwatch();
  let first = true;
  const timer = setTimeout(() => {
    if (first && session) {
      homeMsg = "No pude conectar con la sala. Revisa tu internet.";
      leave(false);
    }
  }, 8000);
  unwatch = store.watch(`rooms/${code}`, (val, err) => {
    clearTimeout(timer);
    if (err) {
      homeMsg = "No tengo permiso para leer la sala. Revisa las reglas de Firebase.";
      leave(false);
      return;
    }
    room = val;
    if (!session) return;
    if (!val) {
      homeMsg = first ? "Esa sala ya no existe." : "La sala se cerró.";
      leave(false);
      return;
    }
    if (!val.players || !val.players[session.pid]) {
      homeMsg = "Ya no estás en esa sala.";
      leave(false);
      return;
    }
    first = false;
    render();
    // Si quien tenía el celular se salió, el host pasa la carta.
    const c = currentCard();
    if (val.status === "playing" && c && isHost() && !isPresent(c.controller)) advance();
    // Cuando votan todas, quien controla muestra el resultado.
    if (val.status === "playing" && c && c.type === "vota" && c.stage === "vote" && c.controller === session.pid) {
      const present = sortedPlayerIds(val);
      const t = tallyVotes({ cand: c.cand, votes: (val.game.votes && val.game.votes[c.vid]) || {}, voters: present });
      if (t.voted >= present.length) reveal();
    }
  });
}

async function leave(removeSelf) {
  const s = session;
  if (unwatch) unwatch();
  unwatch = null;
  session = null;
  room = null;
  saveSession(null);
  lastKey = "";
  if (s && removeSelf) {
    try {
      await store.remove(`rooms/${s.code}/players/${s.pid}`);
    } catch {
      /* da igual */
    }
  }
  render();
}

async function leaveGame() {
  const s = session;
  try {
    await store.set(`rooms/${s.code}/players/${s.pid}/left`, true);
  } catch (e) {
    console.error(e);
  }
  homeOpen = false;
  homeMsg = "Saliste de la partida. Puedes volver con el mismo nombre y el código.";
  leave(false);
}

async function closeRoom() {
  if (!confirm("Se cierra la sala para todos.")) return;
  await store.remove(roomPath());
}

const setSetting = (key, value) => store.set(roomPath(`settings/${key}`), clean(value));

function toggleIn(key, id, min = 1) {
  const cur = settings()[key];
  const next = cur.includes(id) ? cur.filter((c) => c !== id) : [...cur, id];
  if (next.length >= min) setSetting(key, next);
}

const writeCard = (card) => {
  const upd = { [roomPath("game/card")]: clean(card) };
  if (card.cid) upd[roomPath(`game/used/${card.cid}`)] = true;
  return store.update(upd);
};

async function startGame() {
  if (busy) return;
  busy = true;
  render();
  try {
    const players = sortedPlayerIds(room);
    const card = nextCard({ settings: settings(), players, names: namesMap(), lastId: lastJoined(), hostId: room.hostId, used: {} });
    await store.update({
      [roomPath("game")]: clean({ card, used: card.cid ? { [card.cid]: true } : {}, count: 1 }),
      [roomPath("status")]: "playing",
    });
  } catch (e) {
    console.error(e);
    homeMsg = "No pude empezar. Intenta de nuevo.";
  } finally {
    busy = false;
    render();
  }
}

function advance() {
  const players = sortedPlayerIds(room);
  const card = nextCard({ settings: settings(), players, names: namesMap(), lastId: lastJoined(), hostId: room.hostId, prev: currentCard(), used: usedMap() });
  rulesOpen = false;
  homeOpen = false;
  const upd = { [roomPath("game/card")]: clean(card), [roomPath("game/votes")]: null, [roomPath("game/count")]: Number(room.game.count || 0) + 1 };
  if (card.cid) upd[roomPath(`game/used/${card.cid}`)] = true;
  return store.update(upd);
}

function reroll() {
  const c = currentCard();
  const card = rerollCard({ settings: settings(), card: c, names: namesMap(), lastId: lastJoined(), players: sortedPlayerIds(room), used: usedMap() });
  const upd = { [roomPath("game/card")]: clean(card) };
  if (card.cid) upd[roomPath(`game/used/${card.cid}`)] = true;
  if (c.type === "vota") upd[roomPath("game/votes")] = null;
  return store.update(upd);
}

const choose = (choice) => writeCard(chooseTruthOrDare({ settings: settings(), card: currentCard(), choice, used: usedMap() }));
const beginEspalda = () => writeCard(startEspalda({ settings: settings(), card: currentCard(), used: usedMap() }));
const votesNow = () => (room.game && room.game.votes && room.game.votes[currentCard().vid]) || {};
const castVote = (candId) => {
  const c = currentCard();
  if (c.type !== "vota" || c.stage !== "vote") return;
  return store.set(roomPath(`game/votes/${c.vid}/${session.pid}`), candId);
};
async function reveal() {
  const c = currentCard();
  if (revealing || c.type !== "vota" || c.stage !== "vote") return;
  revealing = true;
  try {
    await writeCard(revealVote({ card: c, votes: votesNow(), voters: sortedPlayerIds(room) }));
  } finally {
    revealing = false;
  }
}

function endGame() {
  homeOpen = false;
  return store.update({ [roomPath("game")]: null, [roomPath("status")]: "lobby" });
}

// ---------- vistas ----------

const btn = (text, cls, onClick, extra = {}) => h("button", { class: `jg-btn ${cls}`, type: "button", onclick: onClick, ...extra }, text);
const chip = (label, pressed, onClick) =>
  h("button", { class: "vm-chip", type: "button", "aria-pressed": String(Boolean(pressed)), onclick: onClick }, label);
const demoBanner = () =>
  store.mode === "demo" ? h("p", { class: "vm-demo" }, "Modo demo: sin Firebase solo funciona entre pestañas de este navegador.") : null;
const consumeMsg = () => {
  const m = homeMsg;
  homeMsg = "";
  return m ? h("p", { class: "vm-error", role: "alert" }, m) : null;
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function homeView() {
  const name = h("input", { class: "vm-input", id: "name", placeholder: "Tu nombre", maxlength: "14", autocomplete: "off", value: draftName, "aria-label": "Tu nombre" });
  const code = h("input", { class: "vm-input vm-input--code", id: "code", placeholder: "CÓDIGO", maxlength: "4", autocomplete: "off", autocapitalize: "characters", value: draftCode, "aria-label": "Código de la sala" });
  name.addEventListener("input", () => (draftName = name.value));
  code.addEventListener("input", () => {
    code.value = normalizeCode(code.value);
    draftCode = code.value;
  });
  const err = h("p", { class: "vm-error", role: "alert" });
  const fail = (m) => {
    err.textContent = m;
  };
  const run = async (fn) => {
    if (busy) return;
    busy = true;
    fail("");
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      fail(e instanceof UserError ? e.message : "No pude conectar. Revisa tu internet o firebase-config.js.");
    } finally {
      busy = false;
    }
  };
  const getName = () => {
    const n = cleanName(name.value);
    if (!n) fail("Escribe tu nombre primero.");
    return n;
  };
  const doCreate = () => {
    const n = getName();
    if (n) run(() => createRoom(n));
  };
  const doJoin = () => {
    const n = getName();
    if (!n) return;
    const c = normalizeCode(code.value);
    if (c.length !== 4) return fail("El código tiene 4 letras.");
    run(() => joinRoom(c, n));
  };
  code.addEventListener("keydown", (e) => e.key === "Enter" && doJoin());
  name.addEventListener("keydown", (e) => e.key === "Enter" && (normalizeCode(code.value).length === 4 ? doJoin() : doCreate()));
  const initial = consumeMsg();
  if (initial) err.textContent = initial.textContent;

  return [
    h(
      "div",
      { class: "jg-stack" },
      h("a", { class: "caption", href: "../", style: "color:var(--ink-2)" }, "Todos los juegos"),
      h("h1", { class: "display", style: "margin:0" }, "Mix de carrete"),
      h("p", { class: "body" }, "Un mix de juegos para tomar. Van apareciendo al azar: nunca nunca, vota por el más, verdad o reto, espalda contra espalda, canciones y más.")
    ),
    demoBanner(),
    h(
      "div",
      { class: "jg-stack" },
      h("label", { class: "vm-field" }, h("span", { class: "label" }, "Tu nombre"), name),
      btn("Crear sala", "jg-btn--pink", doCreate),
      h("p", { class: "caption", style: "color:var(--ink-2)" }, "O entra a una sala con su código."),
      h("label", { class: "vm-field" }, h("span", { class: "label" }, "Código"), code),
      btn("Entrar", "jg-btn--sky", doJoin),
      err
    ),
    h("p", { class: "caption", style: "color:var(--ink-2)" }, "Solo para mayores de 18. Tomen a su ritmo: pasar siempre vale.")
  ];
}

function playerRows() {
  return h(
    "div",
    { class: "vm-list" },
    sortedPlayerIds(room).map((id) => {
      const tags = [id === room.hostId ? "Host" : null, id === session.pid ? "Tú" : null].filter(Boolean).join(" · ");
      return h("div", { class: "vm-row" }, h("span", {}, nameOf(id)), tags ? h("span", { class: "vm-tag" }, tags) : null);
    })
  );
}

function rulesList() {
  return h(
    "details",
    { class: "mx-details" },
    h("summary", {}, "Reglas de cada juego"),
    h("dl", {}, GAMES.flatMap((g) => [h("dt", {}, g.name), h("dd", {}, g.rules)]))
  );
}

function lobbyView() {
  const s = settings();
  const host = isHost();
  const n = sortedPlayerIds(room).length;
  const panel = host
    ? h(
        "div",
        { class: "jg-card vm-settings" },
        h(
          "div",
          { class: "vm-field" },
          h("span", { class: "label" }, "Quién pasa las cartas"),
          h("div", { class: "vm-chips" }, chip("Yo (host)", s.control === "host", () => setSetting("control", "host")), chip("Al azar entre celulares", s.control === "turnos", () => setSetting("control", "turnos"))),
          h("p", { class: "caption", style: "color:var(--ink-2)" }, s.control === "turnos" ? "Cada carta cae en el celular de alguien distinto. Esa persona la pasa." : "Solo tú pasas las cartas. Todos las ven en su celular.")
        ),
        h("div", { class: "vm-field" }, h("span", { class: "label" }, "Juegos"), h("div", { class: "vm-chips" }, GAMES.map((g) => chip(g.name, s.games.includes(g.id), () => toggleIn("games", g.id))))),
        h(
          "div",
          { class: "vm-field" },
          h("span", { class: "label" }, "Categorías"),
          h("div", { class: "vm-chips" }, CATEGORIES.map((c) => chip(c.name, s.cats.includes(c.id), () => toggleIn("cats", c.id)))),
          h("p", { class: "caption", style: "color:var(--ink-2)" }, "Primos evita temas sexuales. Las otras no.")
        )
      )
    : h(
        "div",
        { class: "jg-card" },
        h("p", { class: "answer" }, `Esperando a que ${nameOf(room.hostId)} empiece.`),
        h("p", { class: "caption", style: "color:var(--ink-2)" }, `${s.control === "turnos" ? "Cartas al azar entre celulares" : "El host pasa las cartas"} · ${s.games.map((id) => gameById(id)?.name).filter(Boolean).join(", ")}`)
      );

  return [
    h(
      "div",
      { class: "jg-stack", style: "justify-items:center;text-align:center" },
      h("p", { class: "label", style: "color:var(--ink-2)" }, "Código de la sala"),
      h("p", { class: "mega vm-code", "aria-label": `Código ${session.code.split("").join(" ")}` }, session.code),
      h("p", { class: "caption", style: "color:var(--ink-2)" }, "Compartan este código para entrar.")
    ),
    demoBanner(),
    h("div", { class: "jg-stack" }, h("span", { class: "label" }, `Jugadores · ${n} de ${MAX_PLAYERS}`), playerRows()),
    panel,
    rulesList(),
    consumeMsg(),
    h(
      "div",
      { class: "jg-stack" },
      host ? btn("Empezar", "jg-btn--pink", startGame, n >= MIN_PLAYERS && !busy ? {} : { disabled: "" }) : null,
      host && n < MIN_PLAYERS ? h("p", { class: "caption", style: "color:var(--ink-2)" }, "Se necesitan al menos 2 personas.") : null,
      host ? btn("Cerrar sala", "jg-btn--ghost", closeRoom) : btn("Salir", "jg-btn--ghost", () => leave(true))
    ),
  ];
}

const houseIcon = () => {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "22");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z");
  svg.append(path);
  return svg;
};

function voteBlock(c) {
  const me = session.pid;
  const present = sortedPlayerIds(room);
  const mine = votesNow()[me];
  const done = tallyVotes({ cand: c.cand, votes: votesNow(), voters: present }).voted;
  const cand = c.cand.filter((id) => room.players[id]);
  return [
    h("p", { class: "question" }, c.text),
    h(
      "div",
      { class: "mx-vote", role: "group", "aria-label": "Elige una persona" },
      cand.map((id) => h("button", { class: "jg-vote-opt" + (mine === id ? " is-selected" : ""), type: "button", "aria-pressed": String(mine === id), onclick: () => castVote(id) }, nameOf(id)))
    ),
    h("p", { class: "caption", "aria-live": "polite" }, `${done} de ${present.length} votaron · ${mine ? "Puedes cambiar tu voto" : "Toca un nombre para votar"}`),
  ];
}

function resultBlock(c) {
  const r = c.result;
  const cand = c.cand.filter((id) => room.players[id]);
  const rows = [...cand].sort((a, b) => (r.counts[b] || 0) - (r.counts[a] || 0));
  const total = Object.values(r.counts).reduce((a, b) => a + b, 0) || 1;
  const winners = (r.winners || []).map(nameOf).join(" y ");
  return [
    h("p", { class: "question" }, c.text),
    r.winners && r.winners.length
      ? h("p", { class: "display mx-target" }, `${winners} ${r.winners.length > 1 ? "toman" : "toma"} ${r.sips} ${r.sips === 1 ? "trago" : "tragos"}`)
      : h("p", { class: "answer" }, "Nadie votó. Nadie toma."),
    h(
      "div",
      { class: "jg-results mx-results" },
      rows.map((id) =>
        h(
          "div",
          { class: "jg-result" + ((r.winners || []).includes(id) ? " is-winner" : ""), style: `--share:${Math.round(((r.counts[id] || 0) / total) * 100)}` },
          h("span", { class: "bar" }),
          h("span", { class: "name" }, nameOf(id)),
          h("span"),
          h("span", { class: "count" }, String(r.counts[id] || 0))
        )
      )
    ),
  ];
}

function cardView() {
  const c = currentCard();
  const esp = ESPECIALES.find((e) => e.id === c.type);
  const g = esp || gameById(c.type);
  const s = settings();
  const me = session.pid;
  const controls = c.controller === me;
  const host = isHost();

  const head = h(
    "div",
    { class: "mx-head" },
    h("button", { class: "mx-help", type: "button", "aria-pressed": String(homeOpen), "aria-label": "Inicio", onclick: () => { homeOpen = !homeOpen; render(); } }, houseIcon()),
    h("p", { class: "label mx-title" }, g.name),
    h("button", { class: "mx-help", type: "button", "aria-pressed": String(rulesOpen), "aria-label": "Reglas del juego", onclick: () => { rulesOpen = !rulesOpen; render(); } }, "?")
  );

  const body = [];
  let cardClick = null;
  if (c.type === "verdad") {
    body.push(h("p", { class: "label" }, "Le toca a"), h("p", { class: "display mx-target" }, nameOf(c.target)));
    if (c.stage === "pick") {
      if (controls) body.push(h("div", { class: "mx-choices" }, btn("Verdad", "jg-btn--pink", () => choose("verdad")), btn("Reto", "jg-btn--sky", () => choose("reto"))));
      else body.push(h("p", { class: "caption" }, `${nameOf(c.controller)} elige verdad o reto.`));
    } else {
      body.push(h("p", { class: "label" }, c.choice === "reto" ? "Reto" : "Verdad"), h("p", { class: "question" }, c.text), h("p", { class: "caption" }, "Si no lo hace, toma 2 tragos."));
    }
  } else if (c.type === "vota") {
    body.push(...(c.stage === "result" && c.result ? resultBlock(c) : voteBlock(c)));
  } else if (c.type === "espalda") {
    body.push(h("p", { class: "display mx-target" }, `${nameOf(c.target)} y ${nameOf(c.target2)}`));
    if (c.stage === "ready") {
      body.push(h("p", { class: "question" }, "Pónganse espalda con espalda."));
      if (controls) body.push(btn("Comenzar", "jg-btn--pink", beginEspalda));
      else body.push(h("p", { class: "caption" }, `${nameOf(c.controller)} toca "Comenzar" cuando estén listos.`));
    } else {
      body.push(h("p", { class: "question" }, c.text));
      if (controls) {
        body.push(h("p", { class: "caption" }, "Toca la tarjeta para otra pregunta. Toca Listo para pasar de ronda."));
        cardClick = reroll;
      }
    }
  } else if (c.type === "regala") {
    body.push(h("p", { class: "label" }, "Le toca a"), h("p", { class: "display mx-target" }, nameOf(c.target)), h("p", { class: "question" }, c.text));
  } else if (c.type === "canciones") {
    body.push(h("p", { class: "label" }, "Pone la canción"), h("p", { class: "display mx-target" }, nameOf(c.target)), h("p", { class: "question" }, c.text), c.sub ? h("p", { class: "mx-sub" }, c.sub) : null);
  } else if (c.type === "kiss") {
    body.push(h("p", { class: "label" }, "Toma quien lo haya hecho"), h("p", { class: "question" }, c.text));
  } else if (c.type === "toma") {
    body.push(h("p", { class: "label" }, "Para todos"), h("p", { class: "question" }, c.text));
  } else if (c.type === "secreta") {
    body.push(h("p", { class: "label" }, "Pregunta secreta para"), h("p", { class: "display mx-target" }, nameOf(c.target)));
    if (c.target === me) body.push(h("p", { class: "question" }, c.text), h("p", { class: "caption" }, "Responde en voz alta, sin decir la pregunta. Si no quieres, toma 2."));
    else body.push(h("p", { class: "caption" }, `${nameOf(c.target)} lee una pregunta en su celular y responde en voz alta. Adivinen cuál era.`));
  } else if (esp) {
    body.push(h("p", { class: "label" }, esp.name), h("p", { class: "question" }, c.text), c.type === "regla" ? h("p", { class: "caption" }, "Dura 8 cartas o hasta que alguien la rompa. Quien la rompe toma 2.") : null, c.type === "dedo" || c.type === "chancho" ? h("p", { class: "caption" }, "La última en hacerlo pierde y toma 2.") : null);
  } else if (c.type === "siete") {
    body.push(h("p", { class: "label" }, "Empieza"), h("p", { class: "display mx-target" }, nameOf(c.target)), h("p", { class: "question" }, c.text));
  } else {
    body.push(h("p", { class: "question" }, c.text));
  }

  const canReroll = ["nunca", "kiss", "regala", "canciones", "toma", "secreta"].includes(c.type) || (c.type === "vota") || (c.type === "verdad" && c.stage === "shown");
  const label = { nunca: "Otra frase", vota: "Otra pregunta" }[c.type] || "Otra";
  const nextLabel = c.type === "espalda" ? "Listo" : "Siguiente";
  const actions = [];
  if (controls || (host && s.control === "host")) actions.push(btn(nextLabel, "jg-btn--pink", advance));
  else if (host) actions.push(btn("Pasar turno", "jg-btn--sky", advance));
  if (controls && c.type === "vota" && c.stage === "vote") actions.unshift(btn("Mostrar resultado", "jg-btn--sky", reveal));
  if (controls && canReroll && !(c.type === "espalda")) actions.push(btn(label, "jg-btn--ghost", reroll));
  const foot = h(
    "div",
    { class: "mx-foot" },
    actions.length ? h("div", { class: "vm-actions" }, actions) : h("p", { class: "caption", style: "color:var(--ink-2)" }, `Controla ${nameOf(c.controller)}`),
    controls && s.control === "turnos" ? h("p", { class: "caption", style: "color:var(--ink-2)" }, "Te tocó el celular. Pasa la carta cuando terminen.") : null
  );

  const cardEl = h("div", { class: `mx-card mx-card--${c.type}` }, body);
  if (cardClick) {
    cardEl.classList.add("is-tappable");
    cardEl.addEventListener("click", (e) => {
      if (!e.target.closest("button")) cardClick();
    });
  }

  const homePanel = homeOpen
    ? h(
        "div",
        { class: "jg-card mx-rules" },
        h("p", { class: "answer" }, host ? "¿Terminar la partida y volver a la sala?" : "¿Salir de la partida?"),
        h("div", { class: "vm-actions" }, btn(host ? "Terminar" : "Salir", "jg-btn--pink", host ? endGame : leaveGame), btn("Seguir jugando", "jg-btn--ghost", () => { homeOpen = false; render(); }))
      )
    : null;

  return h(
    "div",
    { class: "mx-play" },
    head,
    homePanel,
    cardEl,
    c.banners && c.banners.length ? h("div", { class: "mx-banners" }, c.banners.map((b) => h("span", { class: "vm-tag" }, `${b.t} · ${b.left > 1 ? b.left - 1 + " cartas más" : "última carta"}`))) : null,
    rulesOpen ? h("div", { class: "jg-card mx-rules" }, h("p", { class: "label" }, `Reglas: ${g.name}`), h("p", { class: "body" }, g.rules)) : null,
    foot
  );
}

// ---------- render ----------

function buildScreen() {
  if (!session || !room) return { key: "home", kids: homeView(), cls: "" };
  if (room.status === "lobby") return { key: "lobby", kids: lobbyView(), cls: "" };
  const c = currentCard();
  if (!c) return { key: "wait", kids: [h("p", { class: "body" }, "Cargando partida")], cls: "" };
  return { key: `card-${room.game.count || 0}-${c.cid}-${c.vid || ""}-${c.stage || ""}`, kids: [cardView()], cls: "vm-screen--play" };
}

function render() {
  if (!store) return;
  const y = window.scrollY;
  const { key, kids, cls } = buildScreen();
  const fresh = key !== lastKey;
  lastKey = key;
  root.replaceChildren(h("main", { class: `vm-screen ${cls}${fresh ? " jg-in" : ""}` }, kids));
  window.scrollTo(0, fresh ? 0 : y);
}

// ---------- arranque ----------

async function boot() {
  root.replaceChildren(h("main", { class: "vm-screen" }, h("p", { class: "body" }, "Cargando")));
  try {
    store = await Promise.race([
      createStore(),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 10000)),
    ]);
  } catch (e) {
    console.error(e);
    root.replaceChildren(h("main", { class: "vm-screen" }, h("p", { class: "vm-error" }, "No pude cargar Firebase. Revisa firebase-config.js y tu internet.")));
    return;
  }
  draftName = localStorage.getItem("vpm-name") || "";
  session = loadSession();
  try {
    if (session) watchRoom(session.code);
    else render();
  } catch (e) {
    console.error(e);
    saveSession(null);
    session = null;
    render();
  }
}

window.addEventListener("error", (ev) => {
  if (root.textContent.trim() === "Cargando") root.replaceChildren(h("main", { class: "vm-screen" }, h("p", { class: "vm-error" }, "Error: " + (ev.message || "desconocido"))));
});

boot();
