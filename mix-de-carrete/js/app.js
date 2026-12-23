import { createStore } from "./store.js?v=2";
import { h, morphKids, forma, sizeFor, nameSize, withTimeout } from "../../shared/ui.js?v=2";
import { MAX_PLAYERS, MIN_PLAYERS, toArr, makeCode, normalizeCode, cleanName } from "./logic.js?v=2";
import { GAMES, ESPECIALES, gameById } from "./cards.js?v=2";
import { DEFAULT_SETTINGS, nextCard, rerollCard, chooseTruthOrDare, startEspalda, revealVote, tallyVotes } from "./engine.js?v=2";
import { CATEGORIES } from "./questions.js?v=2";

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
let lastPass = 0; // cuándo se pasó la última carta, para que un doble toque no salte dos
let slow = false; // la sala no ha respondido en 8 segundos
let slowTimer = null;

// ---------- utilidades ----------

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
  slow = false;
  clearTimeout(slowTimer);
  slowTimer = setTimeout(() => {
    slow = true;
    if (session) render();
  }, 8000);
  unwatch = store.watch(`rooms/${code}`, (val, err) => {
    clearTimeout(slowTimer);
    if (!session) return;
    if (err) {
      homeMsg = "No tengo permiso para leer la sala. Revisa las reglas de Firebase.";
      leave(false);
      return;
    }
    slow = false;
    room = val;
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
  clearTimeout(slowTimer);
  session = null;
  room = null;
  saveSession(null);
  lastKey = "";
  if (s && removeSelf) {
    // Sin esperar: sin conexión no respondería y la pantalla quedaría pegada.
    Promise.resolve(store.remove(`rooms/${s.code}/players/${s.pid}`)).catch(() => {});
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

function passCard() {
  if (Date.now() - lastPass < 600) return;
  lastPass = Date.now();
  return advance();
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

const TONOS = ["rosa", "lila", "mostaza", "azul", "crema"];

// Cada tipo de carta tiene su color (clases c-* en estilo.css) y su forma: tipo y colores, el primero igual al fondo.
const LOOK = {
  nunca: ["rosa", "cinta", "#e090a5,#eddbb4,#ecc05a,#c9707f,#d0afd8"],
  vota: ["lila", "orbes", "#d0afd8,#e8a3b5,#e3c56a,#eddbb4,#b9a5dc"],
  verdad: ["crema", "orbes", "#eddbb4,#e090a5,#d0afd8,#c6a846,#f6ead0"],
  secreta: ["bosque", "orbes", "#363a2b,#706c32,#8b7a34,#c6a846,#4b4a2c"],
  regala: ["mostaza", "orbes", "#c6a846,#e090a5,#eddbb4,#d98a5f,#dcc77d"],
  espalda: ["azul", "orbes", "#7d90be,#d0afd8,#e8a3b5,#eddbb4,#a9b6d6"],
  canciones: ["terracota", "ondas", "#ad543d,#e090a5,#e3c56a,#eddbb4,#ad543d"],
  kiss: ["guinda", "orbes", "#5c1638,#ad543d,#a23c62,#e090a5,#7a2a4d"],
  toma: ["crema", "cinta", "#eddbb4,#7d90be,#d0afd8,#e090a5,#e3a04f"],
  siete: ["oliva"],
  regla: ["terracota", "cinta", "#ad543d,#e3c56a,#d07a4e,#8f3f35,#7a2f33"],
  dedo: ["mostaza", "cinta", "#c6a846,#eddbb4,#e0a06a,#e090a5,#d0afd8"],
  chancho: ["rosa", "orbes", "#e090a5,#eddbb4,#efb3c0,#d0afd8,#ebb0bd"],
  curado: ["guinda", "cinta", "#5c1638,#7d90be,#a23c62,#8a3a35,#7a2a4d"],
};

const btn = (text, cls, onClick, extra = {}) => h("button", { class: `btn ${cls}`, type: "button", onclick: onClick, ...extra }, text);
const chip = (label, pressed, onClick) =>
  h("button", { class: "chip", type: "button", "aria-pressed": String(Boolean(pressed)), onclick: onClick }, label);
const demoBanner = () =>
  store.mode === "demo" ? h("p", { class: "demo" }, "Modo demo: sin Firebase solo funciona entre pestañas de este navegador.") : null;
const setting = (label, chips, help) => h("div", { class: "field" }, h("span", {}, label), h("div", { class: "chips" }, chips), help ? h("p", { class: "small dim" }, help) : null);
const consumeMsg = () => {
  const m = homeMsg;
  homeMsg = "";
  return m ? h("p", { class: "error", role: "alert" }, m) : null;
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function homeView() {
  const name = h("input", { class: "input", id: "name", placeholder: "Tu nombre", maxlength: "14", autocomplete: "off", value: draftName, "aria-label": "Tu nombre" });
  const code = h("input", { class: "input input--code", id: "code", placeholder: "LOBO", maxlength: "4", autocomplete: "off", autocapitalize: "characters", value: draftCode, "aria-label": "Código de la sala" });
  name.addEventListener("input", () => (draftName = name.value));
  code.addEventListener("input", () => {
    code.value = normalizeCode(code.value);
    draftCode = code.value;
  });
  const err = h("p", { class: "error", role: "alert" });
  const fail = (m) => {
    err.textContent = m;
  };
  const run = async (button, label, fn) => {
    if (busy) return;
    busy = true;
    fail("");
    const before = button.textContent;
    button.textContent = label;
    button.disabled = true;
    // Si se demora, solo se avisa: reactivar el botón permitiría entrar dos veces cuando vuelva la señal.
    const notice = setTimeout(() => fail("La conexión está lenta. Si no avanza, recarga la página."), 10000);
    try {
      await fn();
      fail("");
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      fail(e instanceof UserError ? e.message : "No pude conectar. Revisa tu internet e intenta de nuevo.");
    } finally {
      clearTimeout(notice);
      busy = false;
      button.textContent = before;
      button.disabled = false;
    }
  };
  const getName = () => {
    const n = cleanName(name.value);
    if (!n) {
      fail("Escribe tu nombre primero.");
      name.focus();
    }
    return n;
  };
  const doCreate = () => {
    const n = getName();
    if (n) run(create, "Creando sala", () => createRoom(n));
  };
  const doJoin = () => {
    const n = getName();
    if (!n) return;
    const c = normalizeCode(code.value);
    if (c.length !== 4) return fail("El código tiene 4 letras.");
    run(join, "Entrando", () => joinRoom(c, n));
  };
  const create = btn("Crear sala", "btn--main", doCreate);
  const join = btn("Entrar", "btn--line", doJoin);
  code.addEventListener("keydown", (e) => e.key === "Enter" && doJoin());
  name.addEventListener("keydown", (e) => e.key === "Enter" && (normalizeCode(code.value).length === 4 ? doJoin() : doCreate()));

  if (homeMsg) fail(homeMsg);
  homeMsg = "";

  return [
    h(
      "header",
      { class: "poster hero hero--mix" },
      forma("cinta", "#d0afd8,#7d90be,#e090a5,#d98a5f,#e3bd55", 1, { viva: true }),
      h("a", { class: "link", href: "../" }, "Todos los juegos"),
      h("h1", { class: "giant" }, "Mix de", h("br"), "carrete"),
      h("p", { class: "about" }, "Cartas para tomar que salen al azar: nunca nunca, verdad o reto, canciones y más.")
    ),
    h(
      "div",
      { class: "block" },
      h("label", { class: "field" }, "Tu nombre", name),
      err,
      create,
      demoBanner()
    ),
    h(
      "div",
      { class: "block" },
      h("label", { class: "field", for: "code" }, "¿Ya hay una sala? Entra con su código"),
      h("div", { class: "join-row" }, code, join),
      h("p", { class: "small dim" }, "Solo para mayores de 18. Tomen a su ritmo: pasar siempre vale.")
    ),
  ];
}

// Pantalla de espera. Siempre tiene salida: si la sala no responde, avisa y deja reintentar o volver.
function waitView() {
  return h(
    "div",
    { class: "waiting" },
    h("p", { class: "t3" }, slow ? "La sala no responde" : "Entrando a la sala"),
    slow ? h("p", {}, "Revisa tu internet. Si vuelve la señal, sigues donde estabas.") : null,
    slow ? btn("Reintentar", "btn--main", () => location.reload()) : null,
    slow ? btn("Volver al inicio", "btn--line", () => leave(false)) : null
  );
}

function playerRows() {
  return h(
    "div",
    { class: "people" },
    sortedPlayerIds(room).map((id, i) => {
      const tag = [id === session.pid ? "tú" : null, id === room.hostId ? "host" : null].filter(Boolean).join(", ");
      return h("span", { class: `person c-${TONOS[i % TONOS.length]}` }, nameOf(id), tag ? h("small", {}, tag) : null);
    })
  );
}

function rulesList() {
  return h("details", {}, h("summary", {}, "Reglas de cada juego"), h("dl", { class: "rules" }, GAMES.map((g) => h("div", {}, h("dt", {}, g.name), h("dd", {}, g.rules)))));
}

function lobbyView() {
  const s = settings();
  const host = isHost();
  const n = sortedPlayerIds(room).length;
  const panel = host
    ? h(
        "div",
        { class: "block settings" },
        setting(
          "Quién pasa las cartas",
          [chip("Yo", s.control === "host", () => setSetting("control", "host")), chip("Al azar entre celulares", s.control === "turnos", () => setSetting("control", "turnos"))],
          s.control === "turnos" ? "Cada carta cae en el celular de alguien distinto. Esa persona la pasa." : "Solo tú pasas las cartas. Todos las ven en su celular."
        ),
        setting("Categorías", CATEGORIES.map((c) => chip(c.name, s.cats.includes(c.id), () => toggleIn("cats", c.id))), "Primos evita temas sexuales. Las otras no."),
        h(
          "details",
          {},
          h("summary", {}, `Juegos: ${s.games.length === GAMES.length ? "todos" : `${s.games.length} de ${GAMES.length}`}`),
          h("div", { class: "chips" }, GAMES.map((g) => chip(g.name, s.games.includes(g.id), () => toggleIn("games", g.id))))
        ),
        rulesList()
      )
    : h(
        "div",
        { class: "block settings" },
        h("p", { class: "dim" }, `${s.control === "turnos" ? "Las cartas caen al azar entre celulares" : "El host pasa las cartas"}. ${s.games.map((id) => gameById(id)?.name).filter(Boolean).join(", ")}.`),
        rulesList()
      );

  return [
    h(
      "div",
      { class: "poster code c-lila" },
      forma("cinta", "#d0afd8,#7d90be,#e090a5,#d98a5f,#e3bd55", 4),
      h("p", {}, "Código de la sala"),
      h("p", { class: "vm-code", "aria-label": `Código ${session.code.split("").join(" ")}` }, session.code),
      h("p", {}, "Compartan este código para entrar.")
    ),
    h("div", { class: "block" }, h("p", {}, `Están ${n} de ${MAX_PLAYERS}`), playerRows(), demoBanner()),
    panel,
    h(
      "div",
      { class: "dock" },
      consumeMsg(),
      host
        ? btn(n < MIN_PLAYERS ? "Falta al menos una más" : busy ? "Empezando" : "Empezar", "btn--main", startGame, n >= MIN_PLAYERS && !busy ? {} : { disabled: "" })
        : h("p", {}, `Esperando a que ${nameOf(room.hostId)} empiece.`),
      host ? btn("Cerrar sala", "btn--text", closeRoom) : btn("Salir", "btn--text", () => leave(true))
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

// Texto principal de la carta, con el tamaño según su largo.
const say = (text) => h("p", { class: `fresh-text ${sizeFor(text)}` }, text);
const person = (id) => h("p", { class: `winner ${nameSize(nameOf(id))}` }, nameOf(id));
const foot = (text) => h("p", { class: "foot" }, text);

function voteBlock(c) {
  const present = sortedPlayerIds(room);
  const mine = votesNow()[session.pid];
  const done = tallyVotes({ cand: c.cand, votes: votesNow(), voters: present }).voted;
  const cand = c.cand.filter((id) => room.players[id]);
  return [
    say(c.text),
    h(
      "div",
      { class: "names", role: "group", "aria-label": "Elige una persona" },
      cand.map((id) => h("button", { class: "vote", type: "button", "aria-pressed": String(mine === id), onclick: () => castVote(id) }, nameOf(id)))
    ),
    h("p", { class: "foot", "aria-live": "polite" }, `${done} de ${present.length} votaron. ${mine ? "Puedes cambiar tu voto." : "Toca un nombre."}`),
  ];
}

function resultBlock(c) {
  const r = c.result;
  const wins = r.winners || [];
  const rows = c.cand.filter((id) => room.players[id]).sort((a, b) => (r.counts[b] || 0) - (r.counts[a] || 0));
  const max = Math.max(1, ...Object.values(r.counts));
  const longest = wins.map(nameOf).sort((a, b) => b.length - a.length)[0] || "";
  const size = wins.length > 2 ? "n4" : wins.length > 1 && nameSize(longest) !== "n4" ? "n3" : nameSize(longest);
  return [
    h("p", { class: "small" }, c.text),
    wins.length
      ? h("div", { class: "winners" }, wins.map((id, i) => h("p", { class: `winner ${size}`, vars: { "--i": i } }, nameOf(id))))
      : h("p", { class: "t2" }, "Nadie votó. Nadie toma."),
    wins.length ? h("p", { class: "t4" }, `${wins.length > 1 ? "Toman" : "Toma"} ${plural(r.sips, "trago", "tragos")}${wins.length > 1 ? " cada una" : ""}`) : null,
    h(
      "div",
      { class: "bars" },
      rows.map((id) =>
        h(
          "div",
          { class: "bar-row" + (wins.includes(id) ? " win" : "") },
          h("span", {}, nameOf(id)),
          h("span", {}, String(r.counts[id] || 0)),
          h("i", { vars: { "--s": (r.counts[id] || 0) / max } })
        )
      )
    ),
  ];
}

function cardView() {
  const c = currentCard();
  const esp = ESPECIALES.find((e) => e.id === c.type);
  const g = esp || gameById(c.type) || { name: "Carta", rules: "" };
  const s = settings();
  const me = session.pid;
  const controls = c.controller === me;
  const host = isHost();

  const head = h(
    "div",
    { class: "mx-head" },
    h("button", { class: "mx-help", type: "button", "aria-pressed": String(homeOpen), "aria-label": "Inicio", onclick: () => { homeOpen = !homeOpen; render(); } }, houseIcon()),
    h("p", { class: "mx-title" }, g.name),
    h("button", { class: "mx-help", type: "button", "aria-pressed": String(rulesOpen), "aria-label": "Reglas del juego", onclick: () => { rulesOpen = !rulesOpen; render(); } }, h("span", {}, "?"))
  );

  let body;
  let cls = "";
  let cardClick = null;
  if (c.type === "verdad" && c.stage === "pick") {
    cls = " mx-card--pick";
    const half = (id, text, tone, colors) => {
      const kids = [forma("orbes", colors, id === "reto" ? 4 : 2, { entra: true }), h("span", {}, text)];
      return controls ? h("button", { class: `half c-${tone}`, type: "button", onclick: () => choose(id) }, kids) : h("div", { class: `half c-${tone}` }, kids);
    };
    body = [
      h("div", { class: "top" }, h("p", { class: "who" }, "Le toca a"), person(c.target), controls ? null : h("p", { class: "small" }, `${nameOf(c.controller)} elige verdad o reto.`)),
      h("div", { class: "halves" }, half("verdad", "Verdad", "azul", "#7d90be,#d0afd8,#a9c0e0,#eddbb4,#9fb0d6"), half("reto", "Reto", "terracota", "#ad543d,#e090a5,#d98a4a,#e3c56a,#c46a55")),
    ];
  } else if (c.type === "verdad") {
    body = [h("p", { class: "who" }, `${c.choice === "reto" ? "Reto" : "Verdad"} para ${nameOf(c.target)}`), say(c.text), foot("Si no lo hace, toma 2 tragos.")];
  } else if (c.type === "vota") {
    body = c.stage === "result" && c.result ? resultBlock(c) : voteBlock(c);
  } else if (c.type === "espalda") {
    const pair = `${nameOf(c.target)} y ${nameOf(c.target2)}`;
    if (c.stage === "ready") {
      body = [h("div", {}, h("p", { class: "t1" }, pair), h("p", { class: "about" }, "Pónganse espalda con espalda.")), controls ? btn("Comenzar", "btn--main", beginEspalda) : foot(`${nameOf(c.controller)} toca "Comenzar" cuando estén listos.`)];
    } else {
      body = [h("p", { class: "who" }, pair), say(c.text), controls ? foot("Toca la tarjeta para otra pregunta. Toca Listo para pasar de ronda.") : null];
      if (controls) cardClick = (e) => e.target.closest("button") || reroll();
    }
  } else if (c.type === "regala") {
    body = [h("div", {}, h("p", { class: "who" }, "Le toca a"), person(c.target)), say(c.text)];
  } else if (c.type === "canciones") {
    body = [h("p", { class: "who" }, `Pone la canción ${nameOf(c.target)}`), say(c.text), c.sub ? foot(c.sub) : null];
  } else if (c.type === "kiss") {
    body = [h("p", { class: "who" }, "Toma quien lo haya hecho"), say(c.text)];
  } else if (c.type === "toma") {
    body = [h("p", { class: "who" }, "Para todos"), say(c.text)];
  } else if (c.type === "secreta") {
    body = [h("div", {}, h("p", { class: "who" }, "Pregunta secreta para"), person(c.target))];
    if (c.target === me) body.push(say(c.text), foot("Responde en voz alta, sin decir la pregunta. Si no quieres, toma 2."));
    else body.push(h("p", { class: "t4" }, `${nameOf(c.target)} lee una pregunta en su celular y responde en voz alta. Adivinen cuál era.`));
  } else if (esp) {
    body = [say(c.text), c.type === "regla" ? foot("Dura 8 cartas o hasta que alguien la rompa. Quien la rompe toma 2.") : null, c.type === "dedo" || c.type === "chancho" ? foot("La última en hacerlo pierde y toma 2.") : null];
  } else if (c.type === "siete") {
    body = [h("span", { class: "seven", "aria-hidden": "true" }, "7"), h("div", {}, h("p", { class: "who" }, "Empieza"), person(c.target)), h("p", { class: "t4" }, c.text)];
  } else {
    body = [say(c.text)];
  }

  // Una sola acción principal por carta. Mientras se vota o se elige, pasar de carta queda en segundo plano.
  const choosing = (c.type === "vota" && c.stage === "vote") || (c.type === "verdad" && c.stage === "pick") || (c.type === "espalda" && c.stage === "ready");
  const canReroll = ["nunca", "kiss", "regala", "canciones", "toma", "secreta", "vota"].includes(c.type) || (c.type === "verdad" && c.stage === "shown");
  const label = { nunca: "Otra frase", vota: "Otra pregunta" }[c.type] || "Otra";
  const canPass = controls || (host && s.control === "host");
  const main = [];
  const more = [];
  if (controls && c.type === "vota" && c.stage === "vote") main.push(btn("Mostrar resultado", "btn--main", reveal));
  if (canPass) (choosing ? more : main).push(btn(c.type === "espalda" ? "Listo" : "Siguiente", choosing ? "btn--text" : "btn--main", passCard));
  else if (host) more.push(btn("Pasar turno", "btn--text", passCard));
  if (controls && canReroll) more.push(btn(label, "btn--text", reroll));

  // La forma no va donde hay que leer mucho o ya hay otra imagen.
  const [tone, tipo, colors] = LOOK[c.type] || LOOK.toma;
  const seed = 1 + (Number(room.game.count || 0) % 9);
  const art = tipo && !cls && !(c.type === "vota" && c.stage === "vote") ? forma(tipo, colors, seed, { entra: true }) : null;

  return h(
    "div",
    { class: "mx-play" },
    head,
    // Siempre presente, para que abrir un panel no mueva la carta de lugar en el DOM.
    h(
      "div",
      { class: "panels" },
      homeOpen
        ? h(
            "div",
            { class: "panel" },
            h("p", { class: "lead" }, host ? "¿Terminar la partida y volver a la sala?" : "¿Salir de la partida?"),
            h("div", { class: "pair" }, btn(host ? "Terminar" : "Salir", "btn--main", host ? endGame : leaveGame), btn("Seguir", "btn--line", () => { homeOpen = false; render(); }))
          )
        : null,
      rulesOpen ? h("div", { class: "panel" }, h("p", { class: "lead" }, g.name), h("p", {}, g.rules)) : null
    ),
    h("div", { class: "deck" }, h("div", { class: `poster mx-card mx-card--${c.type}${cls} c-${tone}${cardClick ? " is-tappable" : ""}`, onclick: cardClick }, art, body)),
    c.banners && c.banners.length ? h("div", { class: "mx-banners" }, c.banners.map((b) => h("p", {}, `${b.t}: ${b.left > 1 ? plural(b.left - 1, "carta más", "cartas más") : "última carta"}`))) : null,
    h(
      "div",
      { class: "mx-foot" },
      controls && s.control === "turnos" ? h("p", {}, "Te tocó el celular. Pasa la carta cuando terminen.") : null,
      canPass ? null : h("p", {}, `Controla ${nameOf(c.controller)}`),
      main,
      more.length ? h("div", { class: "pair" }, more) : null
    )
  );
}

// ---------- render ----------

function buildScreen() {
  if (!session) return { key: "home", kids: homeView(), cls: "" };
  if (!room) return { key: "wait", kids: [waitView()], cls: "" };
  if (room.status === "lobby") return { key: "lobby", kids: lobbyView(), cls: "lobby is-fresh" };
  const c = currentCard();
  if (!c) {
    slow = true;
    return { key: "wait", kids: [waitView()], cls: "" };
  }
  return { key: `card-${room.game.count || 0}|${c.cid}-${c.vid || ""}-${c.stage || ""}`, kids: [cardView()], cls: "table" };
}

// La carta que se va sale volando sobre la nueva.
function throwCard() {
  const old = root.querySelector(".mx-card");
  if (!old || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = old.getBoundingClientRect();
  const ghost = old.cloneNode(true);
  ghost.classList.add("leaving");
  ghost.setAttribute("aria-hidden", "true");
  ghost.querySelectorAll("[entra]").forEach((f) => f.removeAttribute("entra"));
  ghost.inert = true;
  Object.assign(ghost.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  document.body.append(ghost);
  setTimeout(() => ghost.remove(), 400);
}

function render() {
  if (!store) return;
  const { key, kids, cls } = buildScreen();
  const main = root.firstElementChild;
  const same = key === lastKey && key !== "home" && main;
  if (same) {
    // Misma pantalla: se actualiza en su lugar, sin repetir animaciones ni perder toques.
    morphKids(main, kids.flat().filter(Boolean));
  } else {
    // Carta nueva: entra desde el mazo. Misma carta con otro texto o etapa: cambia solo el texto.
    const newCard = key.split("|")[0] !== lastKey.split("|")[0];
    if (cls === "table" && newCard) throwCard();
    const next = h("main", { class: `screen ${cls} ${newCard ? "is-new" : "is-swap"}` }, kids);
    if (cls === "table" && !newCard && currentCard().stage !== "result") next.querySelectorAll("[entra]").forEach((f) => f.removeAttribute("entra"));
    root.replaceChildren(next);
    window.scrollTo(0, 0);
  }
  lastKey = key;
}

// ---------- arranque ----------

function bootError() {
  document.getElementById("bootmsg")?.replaceChildren("No pude conectar. Revisa tu internet y ", h("a", { class: "link", href: "" }, "vuelve a intentar"), ".");
}

async function boot() {
  try {
    store = await withTimeout(createStore(), 10000);
  } catch (e) {
    console.error(e);
    bootError();
    return;
  }
  draftName = localStorage.getItem("vpm-name") || "";
  session = loadSession();
  if (session) watchRoom(session.code);
  render();
}

boot();
