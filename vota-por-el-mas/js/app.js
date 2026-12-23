import { createStore } from "./store.js?v=2";
import { h, morphKids, forma, sizeFor, nameSize, withTimeout } from "../../shared/ui.js?v=2";
import { BANK, CATEGORIES } from "./questions.js?v=2";
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROUND_OPTIONS,
  MODES,
  TIME_OPTIONS,
  DEFAULT_SECONDS,
  secondsLeft,
  fmtClock,
  toArr,
  makeCode,
  normalizeCode,
  cleanName,
  pickQuestions,
  planRounds,
  tallyRound,
  finalStats,
} from "./logic.js?v=2";

const root = document.getElementById("app");

let store = null;
let session = null; // { code, pid, name }
let room = null;
let unwatch = null;
let lastKey = "";
let revealTimer = null;
let busy = false;
let homeMsg = "";
let draftName = "";
let draftCode = "";
let clockOffset = 0; // reloj del servidor menos reloj de este teléfono
let uiTimer = null;
let endArmed = false;
let armTimer = null;
let leaveArmed = false;
let leaveTimer = null;
let slow = false; // la sala no ha respondido en 8 segundos
let slowTimer = null;

const now = () => Date.now() + clockOffset;
const secondsSetting = (st) => (st && st.seconds !== undefined && st.seconds !== null ? Number(st.seconds) : DEFAULT_SECONDS);
const deadlineFor = (st) => (secondsSetting(st) > 0 ? now() + secondsSetting(st) * 1000 : null);

// ---------- utilidades ----------

const uid = () => "p" + Math.random().toString(36).slice(2, 10);
const sessionBox = () => (store && store.mode === "demo" ? sessionStorage : localStorage);
const loadSession = () => {
  try {
    return JSON.parse(sessionBox().getItem("vpm-session"));
  } catch {
    return null;
  }
};
const saveSession = (s) => (s ? sessionBox().setItem("vpm-session", JSON.stringify(s)) : sessionBox().removeItem("vpm-session"));

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const isHost = () => Boolean(room && session && room.hostId === session.pid);
const roomPath = (p = "") => `rooms/${session.code}${p ? "/" + p : ""}`;
const nameOf = (id) => (room && room.players && room.players[id] && room.players[id].name) || "—";
// Quien se sale de una partida queda marcado con left (se conserva su nombre para los resultados).
const isPresent = (id) => Boolean(room && room.players && room.players[id] && !room.players[id].left);
const sortedPlayerIds = (r) =>
  Object.entries(r.players || {})
    .filter(([, p]) => !p.left)
    .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0))
    .map(([id]) => id);

class UserError extends Error {}

function gameView() {
  const g = room.game;
  const rounds = toArr(g.rounds).map((r) => ({ ...r, cand: toArr(r.cand) }));
  return {
    phase: g.phase,
    current: Number(g.current || 0),
    order: toArr(g.order),
    rounds,
    deadline: Number(g.deadline || 0),
    // cuántas rondas cuentan para el podio (menos que el total si se termina antes)
    played: g.played === undefined || g.played === null ? rounds.length : Number(g.played),
  };
}
const votesFor = (i) => (room.votes && room.votes[i]) || {};

// ---------- acciones ----------

async function createRoom(name) {
  const pid = uid();
  let code = null;
  for (let i = 0; i < 8 && !code; i++) {
    const c = makeCode();
    if (!(await store.get(`rooms/${c}`))) code = c;
  }
  if (!code) throw new UserError("No pude generar un código. Intenta de nuevo.");
  await store.set(`rooms/${code}`, {
    createdAt: Date.now(),
    hostId: pid,
    status: "lobby",
    settings: { rounds: 10, mode: "mix", seconds: DEFAULT_SECONDS, cats: ["fiesta"] },
    players: { [pid]: { name, joinedAt: Date.now() } },
  });
  enter({ code, pid, name });
}

async function joinRoom(code, name) {
  const r = await store.get(`rooms/${code}`);
  if (!r) throw new UserError("No encontré esa sala. Revisa el código.");
  if (r.kind === "mix") throw new UserError("Ese código es del Mix de carrete.");
  const entries = Object.entries(r.players || {});
  const active = entries.filter(([, p]) => !p.left);
  const same = entries.find(([, p]) => p.name.toLowerCase() === name.toLowerCase());
  const prev = loadSession();
  let pid;
  if (r.status === "playing") {
    if (!same) throw new UserError("La partida ya empezó. Para volver, entra con el mismo nombre de antes.");
    pid = same[0];
    if (same[1].left) await store.remove(`rooms/${code}/players/${pid}/left`);
  } else if (same) {
    if (same[1].left) {
      pid = same[0];
      await store.remove(`rooms/${code}/players/${pid}/left`);
    } else if (prev && prev.code === code && prev.pid === same[0]) pid = same[0];
    else throw new UserError("Ese nombre ya está en la sala. Usa otro.");
  } else {
    if (active.length >= MAX_PLAYERS) throw new UserError("La sala está llena.");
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
    hostTick();
  });
}

async function leave(removeSelf) {
  const s = session;
  if (unwatch) unwatch();
  unwatch = null;
  clearTimeout(revealTimer);
  clearTimeout(slowTimer);
  clearInterval(uiTimer);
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

// Salir en medio de una partida: queda marcado como ausente, se rehacen las rondas que faltan sin esa persona
// y, si quedan menos de 2, la partida termina. Puede volver entrando con el mismo nombre.
async function leaveGame() {
  const s = session;
  const r = room;
  const base = `rooms/${s.code}`;
  const upd = { [`${base}/players/${s.pid}/left`]: true };
  try {
    if (r && r.status === "playing" && r.game) {
      const g = gameView();
      if (g.phase !== "final") {
        const present = g.order.filter((id) => id !== s.pid && r.players[id] && !r.players[id].left);
        const next = g.current + 1;
        if (present.length < MIN_PLAYERS) {
          const played = g.phase === "result" ? g.current + 1 : g.current;
          upd[`${base}/game/phase`] = "final";
          upd[`${base}/game/played`] = played;
          g.rounds.slice(played).forEach((rd) => (upd[`seen/${rd.qid}`] = null));
        } else if (next < g.rounds.length) {
          const plan = planRounds({ playerIds: present, rounds: g.rounds.length - next, mode: r.settings.mode });
          plan.forEach((pl, i) => (upd[`${base}/game/rounds/${next + i}/cand`] = pl.cand));
        }
      }
    }
    await store.update(upd);
  } catch (e) {
    console.error(e);
  }
  leaveArmed = false;
  clearTimeout(leaveTimer);
  homeMsg = "Saliste de la partida. Puedes volver con el mismo nombre y el código.";
  leave(false);
}

// Dos toques para salir, así no se sale por accidente.
function askLeave() {
  if (leaveArmed) return leaveGame();
  leaveArmed = true;
  render();
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => {
    if (!leaveArmed) return;
    leaveArmed = false;
    render();
  }, 4000);
}

async function closeRoom() {
  if (!confirm("Se cierra la sala para todos.")) return;
  const path = roomPath();
  await store.remove(path);
}

const setSetting = (key, value) => store.set(roomPath(`settings/${key}`), value);

function toggleCat(id) {
  const cur = toArr(room.settings.cats);
  const next = cur.includes(id) ? cur.filter((c) => c !== id) : [...cur, id];
  if (next.length) setSetting("cats", next);
}

async function startGame() {
  if (busy) return;
  busy = true;
  render();
  try {
    const ids = sortedPlayerIds(room);
    const s = room.settings;
    const cats = toArr(s.cats).filter((c) => CATEGORIES.some((x) => x.id === c));
    const seen = (await store.get("seen")) || {};
    const { picked, resetCats } = pickQuestions({ bank: BANK, cats, rounds: Number(s.rounds), seen });
    const plan = planRounds({ playerIds: ids, rounds: picked.length, mode: s.mode });
    const rounds = picked.map((q, i) => ({ qid: q.id, cat: q.cat, q: q.t, cand: plan[i].cand, public: plan[i].public }));
    const upd = {
      [roomPath("game")]: { order: ids, rounds, current: 0, phase: "vote", deadline: deadlineFor(s) },
      [roomPath("status")]: "playing",
      [roomPath("votes")]: null,
    };
    for (const c of resetCats) for (const k of Object.keys(seen)) if (k.startsWith(c + "-")) upd[`seen/${k}`] = null;
    for (const q of picked) upd[`seen/${q.id}`] = true;
    await store.update(upd);
  } catch (e) {
    console.error(e);
    homeMsg = "No pude empezar la partida. Intenta de nuevo.";
  } finally {
    busy = false;
    render();
  }
}

const castVote = (candId) => {
  const g = gameView();
  if (g.phase !== "vote") return;
  if (g.deadline && now() > g.deadline + 500) return; // se acabó el tiempo
  return store.set(roomPath(`votes/${g.current}/${session.pid}`), candId);
};

const showResults = () => store.set(roomPath("game/phase"), "result");

function nextRound() {
  const g = gameView();
  if (g.current + 1 >= g.rounds.length)
    return store.update({ [roomPath("game/phase")]: "final", [roomPath("game/played")]: g.rounds.length });
  return store.update({
    [roomPath("game/current")]: g.current + 1,
    [roomPath("game/phase")]: "vote",
    [roomPath("game/deadline")]: deadlineFor(room.settings),
  });
}

// Termina la partida ahora: el podio cuenta solo las rondas ya jugadas y las preguntas que no salieron quedan disponibles.
function endGame() {
  const g = gameView();
  const played = g.phase === "result" ? g.current + 1 : g.current;
  const upd = { [roomPath("game/phase")]: "final", [roomPath("game/played")]: played };
  g.rounds.slice(played).forEach((r) => (upd[`seen/${r.qid}`] = null));
  endArmed = false;
  clearTimeout(armTimer);
  return store.update(upd);
}

// Dos toques para terminar, así no se termina por accidente.
function askEnd() {
  if (endArmed) return endGame();
  endArmed = true;
  render();
  clearTimeout(armTimer);
  armTimer = setTimeout(() => {
    if (!endArmed) return;
    endArmed = false;
    render();
  }, 4000);
}

const playAgain = () => {
  endArmed = false;
  const upd = { [roomPath("status")]: "lobby", [roomPath("game")]: null, [roomPath("votes")]: null };
  for (const [id, p] of Object.entries(room.players || {})) if (p.left) upd[roomPath(`players/${id}`)] = null;
  return store.update(upd);
};

// La ronda termina cuando votan todos o se acaba el tiempo, lo que ocurra primero.
// Lo decide el host; si el host se desconecta, cualquiera lo hace unos segundos después.
function hostTick() {
  clearTimeout(revealTimer);
  if (!room || room.status !== "playing" || !room.game) return;
  const g = gameView();
  if (g.phase !== "vote") return;
  const key = String(g.current);
  const votes = votesFor(g.current);
  const here = g.order.filter(isPresent);
  const everyone = here.length > 0 && here.every((id) => votes[id]);
  const left = g.deadline ? Math.max(0, g.deadline - now()) : null;
  let wait = null;
  if (isHost()) {
    if (everyone) wait = 700;
    else if (left !== null) wait = left;
  } else if (everyone) wait = 4000;
  else if (left !== null) wait = left + 4000;
  if (wait === null) return;
  revealTimer = setTimeout(() => {
    const cur = room && room.game ? gameView() : null;
    if (cur && cur.phase === "vote" && String(cur.current) === key) showResults();
  }, wait);
}

function startCountdown() {
  clearInterval(uiTimer);
  uiTimer = null;
  if (!room || !room.game || room.status !== "playing") return;
  const g = gameView();
  if (g.phase !== "vote" || !g.deadline) return;
  const paint = () => {
    const el = document.querySelector(".vm-timer");
    if (!el) return;
    const left = secondsLeft(g.deadline, now());
    el.textContent = fmtClock(left);
    el.classList.toggle("is-low", left <= 5);
    const bar = document.querySelector(".clock span");
    if (bar) bar.style.transform = `scaleX(${Math.min(1, Math.max(0, (g.deadline - now()) / (secondsSetting(room.settings) * 1000)))})`;
  };
  paint();
  uiTimer = setInterval(paint, 250);
}

// ---------- vistas ----------

// Cada persona y cada ronda toma un color de la paleta (clases c-* en estilo.css).
const TONOS = ["rosa", "lila", "mostaza", "azul", "crema"];
const tono = (i) => `c-${TONOS[i % TONOS.length]}`;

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

function homeView() {
  const name = h("input", {
    class: "input",
    id: "name",
    placeholder: "Tu nombre",
    maxlength: "14",
    autocomplete: "off",
    value: draftName,
    "aria-label": "Tu nombre",
  });
  const code = h("input", {
    class: "input input--code",
    id: "code",
    placeholder: "LOBO",
    maxlength: "4",
    autocomplete: "off",
    autocapitalize: "characters",
    value: draftCode,
    "aria-label": "Código de la sala",
  });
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
      { class: "poster hero hero--vota" },
      forma("orbes", "#eddbb4,#e090a5,#e2a345,#c9604a,#d0afd8", 2, { viva: true }),
      h("a", { class: "link", href: "../" }, "Todos los juegos"),
      h("h1", { class: "giant" }, "Vota por", h("br"), "el más"),
      h("p", { class: "about" }, "Una pregunta, de 2 a 6 nombres y todas votan. Solo en algunas rondas se sabe quién votó por quién.")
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
      h("div", { class: "join-row" }, code, join)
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
      return h("span", { class: `person ${tono(i)}` }, nameOf(id), tag ? h("small", {}, tag) : null);
    })
  );
}

function lobbyView() {
  const s = room.settings;
  const host = isHost();
  const cats = toArr(s.cats);
  const n = sortedPlayerIds(room).length;
  const modeLabel = (MODES.find((m) => m.id === s.mode) || MODES[2]).label;
  const catNames = CATEGORIES.filter((c) => cats.includes(c.id)).map((c) => c.name);

  const settings = host
    ? h(
        "div",
        { class: "block settings" },
        setting("Rondas", ROUND_OPTIONS.map((r) => chip(String(r), Number(s.rounds) === r, () => setSetting("rounds", r)))),
        setting("Nombres por ronda", MODES.map((m) => chip(m.label, s.mode === m.id, () => setSetting("mode", m.id)))),
        setting("Tiempo por ronda", TIME_OPTIONS.map((t) => chip(t ? `${t} s` : "Sin tiempo", secondsSetting(s) === t, () => setSetting("seconds", t))), "La ronda termina cuando votan todas o se acaba el tiempo."),
        setting("Categorías", CATEGORIES.map((c) => chip(c.name, cats.includes(c.id), () => toggleCat(c.id))), "Primos evita temas sexuales. Las otras no.")
      )
    : h(
        "div",
        { class: "block" },
        h("p", { class: "dim" }, `${plural(Number(s.rounds), "ronda", "rondas")}, ${modeLabel.toLowerCase()}, ${secondsSetting(s) ? secondsSetting(s) + " s" : "sin tiempo"}. ${catNames.join(", ")}.`)
      );

  const canStart = n >= MIN_PLAYERS && cats.length > 0 && !busy;
  return [
    h(
      "div",
      { class: "poster code c-crema" },
      forma("orbes", "#eddbb4,#e090a5,#e2a345,#c9604a,#d0afd8", 5),
      h("p", {}, "Código de la sala"),
      h("p", { class: "vm-code", "aria-label": `Código ${session.code.split("").join(" ")}` }, session.code),
      h("p", {}, "Compartan este código para entrar.")
    ),
    h("div", { class: "block" }, h("p", {}, `Están ${n} de ${MAX_PLAYERS}`), playerRows(), demoBanner()),
    settings,
    h(
      "div",
      { class: "dock" },
      consumeMsg(),
      host ? btn(n < MIN_PLAYERS ? "Falta al menos una más" : busy ? "Empezando" : "Empezar", "btn--main", startGame, canStart ? {} : { disabled: "" }) : h("p", {}, `Esperando a que ${nameOf(room.hostId)} empiece.`),
      host ? btn("Cerrar sala", "btn--text", closeRoom) : btn("Salir", "btn--text", () => leave(true))
    ),
  ];
}

const leaveButton = () => btn(leaveArmed ? "Toca otra vez para salir" : "Salir de la partida", leaveArmed ? "btn--line" : "btn--text", askLeave);
const endButton = () => btn(endArmed ? "Toca otra vez para terminar" : "Terminar partida", endArmed ? "btn--line" : "btn--text", askEnd);

function voteView(g) {
  const r = g.rounds[g.current];
  const votes = votesFor(g.current);
  const mine = votes[session.pid];
  const here = g.order.filter(isPresent);
  const done = here.filter((id) => votes[id]).length;
  const pending = here.filter((id) => !votes[id]);
  const left = g.deadline ? secondsLeft(g.deadline, now()) : null;

  return h(
    "div",
    { class: "round" },
    h(
      "div",
      { class: `poster ask ${tono(g.current)}` },
      h(
        "div",
        { class: "ask-head" },
        h("span", {}, `Ronda ${g.current + 1} de ${g.rounds.length}`),
        left !== null ? h("span", { class: "vm-timer" + (left <= 5 ? " is-low" : ""), role: "timer" }, fmtClock(left)) : null
      ),
      h("p", { class: sizeFor(r.q) }, r.q),
      h("div", { class: "clock", "aria-hidden": "true" }, h("span", { style: left === null ? "transform:scaleX(0)" : `transform:scaleX(${Math.min(1, Math.max(0, (g.deadline - now()) / (secondsSetting(room.settings) * 1000)))})` })),
    ),
    h(
      "div",
      { class: "names", role: "group", "aria-label": "Elige una persona" },
      r.cand.map((c) => h("button", { class: "vote", type: "button", "aria-pressed": String(mine === c), onclick: () => castVote(c) }, nameOf(c)))
    ),
    h(
      "div",
      { class: "dock" },
      h("p", { "aria-live": "polite" }, `${done} de ${here.length} votaron. ${mine ? "Puedes cambiar tu voto." : "Toca un nombre."}`),
      isHost() && done > 0 && pending.length ? btn("Mostrar resultados", "btn--line", showResults) : null,
      isHost() ? endButton() : leaveButton()
    )
  );
}

function resultView(g) {
  const r = g.rounds[g.current];
  const t = tallyRound(r.cand, votesFor(g.current));
  const rows = r.cand.filter((c) => !t.winners.includes(c)).sort((a, b) => t.counts[b] - t.counts[a]);
  const last = g.current + 1 >= g.rounds.length;
  const tie = t.winners.length > 1;
  const longest = t.winners.map(nameOf).sort((a, b) => b.length - a.length)[0] || "";
  const size = t.winners.length > 2 ? "n4" : tie && nameSize(longest) === "n1" ? "n2" : nameSize(longest);
  const whoFor = (c) => (r.public && t.voters[c].length ? `${t.voters[c].length === 1 ? "Votó" : "Votaron"} ${t.voters[c].map(nameOf).join(", ")}` : null);

  return h(
    "div",
    { class: "round" },
    h(
      "div",
      { class: "poster reveal" },
      forma("orbes", "#eddbb4,#e090a5,#e8b45a,#e8a0a0,#d0afd8", g.current + 1, { entra: true }),
      h("div", { class: "ask-head" }, h("span", {}, `Ronda ${g.current + 1} de ${g.rounds.length}`), h("span", {}, r.public ? "Voto público" : "Voto privado")),
      h("p", { class: "q" }, r.q),
      h(
        "div",
        { class: "winners" },
        t.winners.length
          ? t.winners.map((c, i) => h("p", { class: `winner ${size}`, vars: { "--i": i } }, nameOf(c)))
          : h("p", { class: "t2" }, "Nadie votó")
      ),
      t.winners.length
        ? h("div", { class: "tally" }, h("p", {}, `${plural(t.max, "voto", "votos")}${tie ? " cada una. Empate." : ""}`), t.winners.map((c) => (whoFor(c) ? h("p", { class: "small" }, tie ? `Por ${nameOf(c)}: ${t.voters[c].map(nameOf).join(", ")}` : whoFor(c)) : null)))
        : null
    ),
    h(
      "div",
      { class: "rest" },
      rows.map((c) => h("div", { class: "row" }, h("span", {}, nameOf(c)), h("span", { class: "n" }, String(t.counts[c])), whoFor(c) ? h("span", { class: "who" }, whoFor(c)) : null))
    ),
    h(
      "div",
      { class: "dock" },
      isHost() ? btn(last ? "Ver el final" : "Siguiente", "btn--main", nextRound) : h("p", {}, `${nameOf(room.hostId)} pasa a la siguiente.`),
      isHost() ? (last ? null : endButton()) : leaveButton()
    )
  );
}

function finalView(g) {
  const dock = h(
    "div",
    { class: "dock" },
    isHost() ? btn("Jugar otra vez", "btn--main", playAgain) : null,
    isHost() ? btn("Cerrar sala", "btn--text", closeRoom) : btn("Salir", "btn--text", leaveGame)
  );
  if (g.played === 0) return [h("div", { class: "poster final" }, h("h1", { class: "t1" }, "No se jugó ninguna ronda")), dock];

  const players = Object.fromEntries(g.order.map((id) => [id, { name: nameOf(id) }]));
  const playedRounds = g.rounds.slice(0, g.played);
  const votesByRound = Object.fromEntries(playedRounds.map((_, i) => [i, votesFor(i)]));
  const { ranking, leaders } = finalStats({ rounds: playedRounds, votesByRound, players });
  const max = Math.max(1, ...ranking.map((s) => s.received));
  // El tamaño del nombre depende de los votos, con tope según su largo para que quepa.
  const fs = (s) => Math.min(22 + 58 * (s.received / max), 440 / Math.max(5, s.name.length));

  return [
    h(
      "div",
      { class: "poster final" },
      forma("orbes", "#eddbb4,#e090a5,#e8b45a,#e8a0a0,#d0afd8", 7, { entra: true, viva: true }),
      h("p", {}, `${g.played < g.rounds.length ? "Partida terminada antes" : "Fin de la partida"}, ${plural(g.played, "ronda", "rondas")}`),
      h("h1", { class: "t3" }, leaders.length === 1 ? "La más votada de la noche" : "Empate en la cima"),
      h(
        "ol",
        { class: "board" },
        ranking.map((s, i) => {
          return h(
            "li",
            { vars: { "--fs": `${Math.round(fs(s))}px`, "--i": i } },
            h("span", { class: "nm" }, s.name),
            h("span", { class: "v" }, plural(s.received, "voto", "votos"), h("br"), `ganó ${plural(s.wins, "ronda", "rondas")}`)
          );
        })
      )
    ),
    dock,
  ];
}

// ---------- render ----------

function buildScreen() {
  if (!session) return { key: "home", kids: homeView(), cls: "" };
  if (!room || (room.status === "playing" && !room.game)) return { key: "wait", kids: [waitView()], cls: "" };
  if (room.status === "lobby") return { key: "lobby", kids: lobbyView(), cls: "lobby" };
  const g = gameView();
  if (g.phase === "vote") return { key: `vote-${g.current}`, kids: [voteView(g)], cls: "" };
  if (g.phase === "result") return { key: `result-${g.current}`, kids: [resultView(g)], cls: "" };
  return { key: "final", kids: finalView(g), cls: "" };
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
    root.replaceChildren(h("main", { class: `screen ${cls} is-fresh` }, kids));
    window.scrollTo(0, 0);
  }
  lastKey = key;
  startCountdown();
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
  store.serverOffset((o) => {
    clockOffset = o;
  });
  draftName = localStorage.getItem("vpm-name") || "";
  session = loadSession();
  if (session) watchRoom(session.code);
  render();
}

boot();
