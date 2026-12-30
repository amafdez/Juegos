import { createStore } from "../../mix-de-carrete/js/store.js?v=2";
import { makeCode, normalizeCode, cleanName } from "../../mix-de-carrete/js/logic.js?v=2";
import { h, morphKids, withTimeout } from "../../shared/ui.js?v=2";
import { ROLES, ROLE, GRUPOS, bandoDe } from "./roles.js?v=2";
import { grabado, vineta, portada, horizonte, reverso } from "./grabados.js?v=2";
import * as M from "./motor.js?v=2";

// Sala en Firebase: rooms/CODIGO { kind, hostId, deck, players, game, votes }. deck y game van como texto JSON.
// Quien narra crea la sala y es el único que escribe deck y game. Cada persona escribe solo su voto, en votes/VOTACION/SU_ID.

const root = document.getElementById("app");
const KEY = "lobos-session";
let store = null, session = null, room = null, game = null, deck = {}, unwatch = null;
let msg = "", busy = false, slow = false, slowTimer = null, lastKey = "";
let draftName = "", draftCode = normalizeCode(new URLSearchParams(location.search).get("sala") || "");
let abierta = false; // mi carta está a la vista
let tab = "orden", sel = null, cambiando = false, ver = null;
let marca = { k: "", pick: [], choice: "" }; // lo que quien narra lleva marcado en el paso actual
let visto = ""; // última votación cuyo resultado ya cerré
try { draftName = localStorage.getItem("vpm-name") || ""; } catch {}

const box = () => (store && store.mode === "demo" ? sessionStorage : localStorage);
const load = () => { try { return JSON.parse(box().getItem(KEY)); } catch { return null; } };
const save = (s) => { try { s ? box().setItem(KEY, JSON.stringify(s)) : box().removeItem(KEY); } catch {} };
const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const path = (p) => `rooms/${session.code}${p ? "/" + p : ""}`;
const isHost = () => Boolean(room && session && room.hostId === session.pid);
const players = () => Object.entries((room && room.players) || {}).map(([id, p]) => ({ id, ...p })).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
const newId = () => "p" + Math.random().toString(36).slice(2, 10);

class UserError extends Error {}

// ---------- sala ----------

async function crear() {
  const pid = newId();
  let code = null;
  for (let i = 0; i < 12 && !code; i++) { const c = makeCode(); if (!(await store.get(`rooms/${c}`))) code = c; }
  if (!code) throw new UserError("No pude generar un código. Intenta de nuevo.");
  await store.set(`rooms/${code}`, { kind: "lobos", createdAt: Date.now(), hostId: pid, deck: JSON.stringify({ lobo: 2, vidente: 1 }) });
  entrar({ code, pid });
}

async function unirse() {
  const name = cleanName(draftName), code = normalizeCode(draftCode);
  if (!name) throw new UserError("Escribe tu nombre.");
  if (!code) throw new UserError("Escribe el código de la sala.");
  const r = await store.get(`rooms/${code}`);
  if (!r) throw new UserError("No encontré esa sala. Revisa el código.");
  if (r.kind !== "lobos") throw new UserError("Ese código es de otro juego.");
  const same = Object.entries(r.players || {}).find(([, p]) => p.name.toLowerCase() === name.toLowerCase());
  let pid = newId();
  if (same) {
    if (!confirm(`Ya hay alguien que se llama ${same[1].name}. ¿Eres tú y quieres volver a entrar?`)) return;
    pid = same[0];
  } else await store.set(`rooms/${code}/players/${pid}`, { name, joinedAt: Date.now() });
  try { localStorage.setItem("vpm-name", name); } catch {}
  entrar({ code, pid });
}

async function intentar(fn) {
  if (busy) return;
  busy = true; msg = ""; render();
  try { await withTimeout(fn(), 12000); }
  catch (e) { console.error(e); msg = e instanceof UserError ? e.message : "No hay conexión con la sala. Revisa tu internet e intenta de nuevo."; }
  busy = false; render();
}

function entrar(s) {
  session = s; save(s); msg = "";
  if (unwatch) unwatch();
  slow = false; clearTimeout(slowTimer);
  slowTimer = setTimeout(() => { slow = true; render(); }, 8000);
  unwatch = store.watch(`rooms/${s.code}`, (val, err) => {
    clearTimeout(slowTimer); slow = false;
    if (!session) return;
    if (err) return salir("No pude leer la sala.");
    if (!val || !val.hostId) return salir("La sala se cerró.");
    if (val.hostId !== s.pid && !(val.players && val.players[s.pid])) return salir("Ya no estás en esa sala.");
    const antes = room && room.game;
    room = val;
    deck = parse(val.deck) || {};
    game = val.game ? parse(val.game) : null;
    if (!antes && game) abierta = false;
    render();
  });
  render();
}

function salir(m = "") {
  if (unwatch) unwatch();
  unwatch = null; clearTimeout(slowTimer);
  session = room = game = null; deck = {}; abierta = false; save(null); msg = m; render();
}

const escribir = (p, v) => Promise.resolve(store.set(path(p), v)).catch((e) => { console.error(e); alert("No se guardó. Revisa tu internet."); });
const setDeck = (d) => { deck = d; escribir("deck", JSON.stringify(d)); render(); };
// Cada cambio guarda el estado anterior en este celular, para poder deshacer.
const HIST = "lobos-hist";
const historia = () => { const x = parse(box().getItem(HIST) || "null"); return x && x.code === session.code ? x.l : []; };
const guardarHist = (l) => { try { box().setItem(HIST, JSON.stringify({ code: session.code, l: l.slice(-25) })); } catch {} };
const poner = (g) => { game = g; escribir("game", JSON.stringify(g)); render(); };
const cambiar = (g) => { guardarHist([...historia(), JSON.stringify(game)]); poner(g); };
const setGame = (fn) => { const g = M.copy(game); fn(g); cambiar(g); };
const deshacer = () => { const l = historia(); if (!l.length) return; const g = parse(l.pop()); guardarHist(l); poner(g); };
const votos = () => (room && room.votes && game && room.votes[M.vid(game)]) || {};
const votar = (quien, x) => escribir(`votes/${M.vid(game)}/${quien}`, x);
const quitar = (id) => store.remove(path(`players/${id}`));

function repartir() {
  const ps = players();
  if (M.resumen(deck, ps.length).error) return;
  tab = "orden"; sel = ver = null; cambiando = false;
  game = M.repartir(deck, ps, { alguacil: room.alguacil !== false });
  guardarHist([]); visto = "";
  Promise.resolve(store.update({ [path("votes")]: null, [path("game")]: JSON.stringify(game) })).catch((e) => { console.error(e); alert("No se guardó. Revisa tu internet."); });
  render();
}
const otra = () => { if (confirm("Vuelven a la sala, con las mismas personas y cartas.")) store.update({ [path("game")]: null, [path("votes")]: null }); };

// ---------- piezas ----------

const btn = (t, onclick, cls = "btn--main", extra = {}) => h("button", { type: "button", class: `btn ${cls}`, onclick, ...extra }, t);
const chip = (t, onclick, on) => h("button", { type: "button", class: "chip", onclick, ...(on == null ? {} : { "aria-pressed": String(on) }) }, t);

const guia = (ids) => h("dl", { class: "guia" }, ids.map((id) => h("div", {}, h("dt", {}, ROLE[id].n), h("dd", {}, ROLE[id].hace))));
const enJuego = () => ROLES.filter((r) => (r.auto ? true : deck[r.id])).map((r) => r.id);

function carta(p) {
  const r = ROLE[game.roles[p]];
  return h("section", { class: "carta" }, grabado(r.id),
    h("p", { class: "bando" }, game.wolf[p] ? "Lobos" : { solo: "Solitario", ambiguo: "Ambiguo" }[r.b] || bandoDe(r)),
    h("h1", { class: r.n.length > 18 ? "largo" : "" }, r.n),
    M.secretos(game, p).map((t) => h("p", { class: "aviso" }, t)),
    h("p", { class: "hace" }, r.hace),
    h("dl", {}, h("div", {}, h("dt", {}, "Cuándo actúas"), h("dd", {}, r.cuando)), h("div", {}, h("dt", {}, "Cómo ganas"), h("dd", {}, game.wolf[p] ? ROLE.lobo.gana : r.gana))));
}

// ---------- pantallas ----------

function inicio() {
  return h("main", { class: "screen" },
    h("header", { class: "hero" }, h("a", { class: "link", href: "../" }, "Todos los juegos"), portada(), h("h1", {}, "Hombres lobo")),
    h("div", { class: "block" },
      h("p", { class: "error", role: "alert" }, msg),
      h("label", { class: "field" }, "Tu nombre", h("input", { id: "name", class: "input", maxlength: "14", autocomplete: "off", value: draftName })),
      h("div", { class: "field" }, h("label", { for: "code" }, "Código de la sala"),
        h("div", { class: "join-row" }, h("input", { id: "code", class: "input input--code", maxlength: "4", autocomplete: "off", autocapitalize: "characters", value: draftCode }), btn("Entrar", () => intentar(unirse), "btn--main", { disabled: busy }))),
      btn("Voy a narrar: crear sala", () => intentar(crear), "btn--line", { disabled: busy })));
}

const espera = () => h("main", { class: "screen" }, h("div", { class: "waiting" }, h("h1", {}, slow ? "Sin conexión" : "Entrando"), slow && h("p", {}, "La sala no responde. Revisa tu internet."), btn("Volver al inicio", () => salir(), "btn--line")));

function codigo() {
  const link = `${location.origin}${location.pathname}?sala=${session.code}`;
  return h("header", { class: "code" }, h("p", {}, "Código de la sala"), h("p", { class: "vm-code" }, session.code),
      isHost() && h("button", { type: "button", class: "btn btn--text", onclick: async () => {
        try { if (navigator.share) await navigator.share({ title: "Hombres lobo", url: link }); else { await navigator.clipboard.writeText(link); alert("Link copiado."); } } catch {}
      } }, "Compartir link"));
}

function salaHost() {
  const ps = players(), r = M.resumen(deck, ps.length);
  const poner = (id, k) => { const d = { ...deck }; if (k) d[id] = k; else delete d[id]; setDeck(d); };
  const tile = (x) => {
    const k = x.auto ? Math.max(0, r.aldeanos) : deck[x.id] || 0, texto = [vineta(x.id), h("b", {}, x.n), h("span", {}, x.corto)];
    if (x.auto) return h("div", { class: "tile tile--wide" }, texto, h("div", { class: "step" }, h("output", {}, k)));
    if (x.max) return h("div", { class: `tile tile--wide ${k ? "on" : ""}` }, texto,
      h("div", { class: "step" }, h("button", { type: "button", "aria-label": "Quitar un lobo", disabled: !k, onclick: () => poner(x.id, k - 1) }, "−"), h("output", {}, k), h("button", { type: "button", "aria-label": "Agregar un lobo", disabled: k >= x.max, onclick: () => poner(x.id, k + 1) }, "+")));
    return h("button", { type: "button", class: `tile ${k ? "on" : ""}`, "aria-pressed": String(Boolean(k)), onclick: () => poner(x.id, k ? 0 : 1) }, texto);
  };
  return h("main", { class: "screen lobby" }, codigo(),
    h("div", { class: "block" },
      h("p", {}, ps.length ? `${ps.length} ${ps.length === 1 ? "persona" : "personas"}, sin contarte a ti` : "Comparte el código para que entren. Tú narras."),
      h("div", { class: "people" }, ps.map((p) => h("span", { class: "person" }, p.name, h("button", { type: "button", class: "x", "aria-label": `Quitar a ${p.name}`, onclick: () => { if (confirm(`¿Quitar a ${p.name}?`)) quitar(p.id); } }, "Quitar")))),
      btn("Agregar a alguien sin celular", () => {
        const name = cleanName(prompt("Nombre de la persona") || "");
        if (!name) return;
        if (ps.some((p) => p.name.toLowerCase() === name.toLowerCase())) return alert("Ese nombre ya está en la sala.");
        store.set(path(`players/${newId()}`), { name, joinedAt: Date.now(), manual: true });
      }, "btn--text")),
    h("div", { class: "block settings" },
      btn("Usar una mezcla sugerida", () => setDeck(M.sugerido(Math.max(M.MIN, ps.length))), "btn--line"),
      h("button", { type: "button", class: `tile tile--linea ${room.alguacil !== false ? "on" : ""}`, "aria-pressed": String(room.alguacil !== false), onclick: () => escribir("alguacil", room.alguacil === false) }, h("b", {}, "Con Alguacil"), h("span", {}, "La aldea elige a alguien cuyo voto vale doble")),
      GRUPOS.map((g) => h("section", { class: "group" }, h("h2", {}, g.n), h("div", { class: "tiles" }, ROLES.filter((x) => x.b === g.id).map(tile)))),
      btn("Cerrar sala", () => { if (confirm("Se cierra la sala para todos.")) store.remove(path()); }, "btn--text")),
    h("div", { class: "dock" },
      h("p", { class: "small" }, r.error || `${r.lobos} ${r.lobos === 1 ? "lobo" : "lobos"}, ${r.especiales} ${r.especiales === 1 ? "especial" : "especiales"} y ${r.aldeanos} ${r.aldeanos === 1 ? "aldeano" : "aldeanos"}`),
      btn("Repartir cartas", repartir, "btn--main", { disabled: Boolean(r.error) })));
}

function salaJugador() {
  const yo = room.players[session.pid];
  return h("main", { class: "screen lobby" }, codigo(),
    h("div", { class: "block" }, h("h1", {}, game ? "La partida ya empezó. Entras en la próxima." : `${yo.name}, ya estás dentro`), h("p", {}, "Cuando se repartan las cartas, la tuya aparecerá aquí."),
      h("div", { class: "people" }, players().map((p) => h("span", { class: "person" }, p.name)))),
    h("div", { class: "block" }, h("details", {}, h("summary", {}, "Cartas elegidas"), guia(enJuego())),
      btn("Salir", () => { const id = session.pid; if (!game) quitar(id); salir(); }, "btn--text")));
}

// Quiénes siguen y quiénes salieron. Solo cuenta lo que ya se anunció.
function aldea() {
  const s = game, fuera = s.ids.filter((p) => s.dead[p]);
  return h("details", {}, h("summary", {}, `${M.alive(s).length} siguen con vida`), h("dl", { class: "guia" },
    h("div", {}, h("dt", {}, "Siguen"), h("dd", {}, M.alive(s).map((p) => s.names[p] + (s.sheriff === p ? " (Alguacil)" : "")).join(", "))),
    fuera.length > 0 && h("div", {}, h("dt", {}, "Salieron"), h("dd", {}, fuera.map((p) => `${s.names[p]}, ${ROLE[s.roles[p]].n}`).join("; ")))));
}

function miCarta() {
  const p = session.pid;
  return h("main", { class: "screen" },
    abierta ? carta(p) : h("button", { type: "button", class: "tapada", onclick: () => { abierta = true; render(); } }, reverso(), h("b", {}, `${game.names[p]}, toca para ver tu carta`), h("span", {}, "Que nadie más mire tu pantalla.")),
    h("div", { class: "block" },
      game.dead[p] && h("p", { class: "aviso" }, "Quedaste fuera. No puedes hablar ni dar pistas."),
      abierta && btn("Ocultar mi carta", () => { abierta = false; render(); }),
      game.n > 0 && aldea(),
      h("details", {}, h("summary", {}, "Todas las cartas en juego"), guia(enJuego())),
      btn("Salir", () => { if (confirm("Puedes volver con el mismo nombre y código.")) salir(); }, "btn--text")));
}

// ---------- votación en cada celular ----------

function voto() {
  const s = game, p = session.pid, mio = votos()[p], puede = M.puedeVotar(s, p);
  return h("main", { class: "screen" }, h("div", { class: "block" },
    h("h1", { class: "titulo" }, puede ? "¿Quién es lobo?" : "Votación"),
    h("p", {}, !puede ? (s.dead[p] ? "Quedaste fuera, así que no votas." : "En esta votación no puedes votar.") : mio ? "Puedes cambiar tu voto hasta que se cierre la votación." : `Vota por quien quieras sacar${s.sheriff === p ? ". Tu voto vale doble." : "."}`),
    puede && h("div", { class: "lista" }, M.alive(s).filter((x) => x !== p).map((x) => h("button", { type: "button", class: "cand", "aria-pressed": String(mio === x), onclick: () => votar(p, x) }, h("b", {}, s.names[x]), mio === x && h("span", {}, "Tu voto"))))));
}

// Resultado: cada persona con la cantidad de votos y quiénes la votaron.
function tablero(s) {
  const { tot, votes, top } = s.result;
  return h("div", { class: "tablero" }, Object.keys(tot).sort((a, b) => tot[b] - tot[a]).map((x) => h("div", { class: top.includes(x) ? "mas" : "" },
    h("b", {}, s.names[x]), h("output", {}, tot[x]),
    h("span", {}, [...Object.keys(votes).filter((q) => votes[q] === x).map((q) => s.names[q] + (s.sheriff === q ? " (x2)" : "")), ...(s.raven === x && s.cur.t === "conteo" && !s.secondVote ? ["Cuervo (x2)"] : [])].join(", ")))));
}

function resultado() {
  const s = game, { top, out, tot } = s.result;
  return h("main", { class: "screen" }, h("div", { class: "block" },
    h("h1", { class: "titulo" }, !top.length ? "Nadie votó" : top.length > 1 ? "Empate" : s.names[top[0]]),
    top.length > 0 && h("p", {}, top.length > 1 ? `Entre ${M.lista(s, top)}.` : `Es la persona más votada, con ${tot[top[0]]}.`), tablero(s)),
    h("div", { class: "dock" }, btn("Volver a mi carta", () => { visto = s.result.id; render(); })));
}

function fin() {
  return h("main", { class: "screen" }, h("div", { class: "block" }, h("h1", { class: "titulo" }, game.win ? M.GANADOR[game.win] : "Las cartas"), h("p", {}, "Esto tenía cada persona."),
    h("div", {}, game.ids.map((p) => h("div", { class: "row" }, vineta(game.roles[p]), h("b", {}, game.names[p]), h("span", {}, ROLE[game.roles[p]].n + (game.wolf[p] ? ", lobo" : "")))))),
    h("div", { class: "block" }, isHost() ? btn("Volver a la sala", () => store.remove(path("game"))) : h("p", { class: "dim" }, "Quien narra puede repartir otra vez."),
      !isHost() && btn("Salir", () => salir(), "btn--text")));
}

function narrar() {
  const g = game;
  const tabs = h("nav", { class: "tabs" }, chip("Partida", () => { tab = "orden"; render(); }, tab === "orden"), chip("Jugadores", () => { tab = "jug"; render(); }, tab === "jug"));
  if (ver) return h("main", { class: "screen" }, carta(ver), h("div", { class: "block" }, btn("Ocultar carta", () => { ver = null; render(); })));
  return h("main", { class: "screen lobby narra" }, tabs, tab === "orden" ? verPartida(g) : verJugadores(g));
}

// Deja a la vista a quien toca ahora.
function irAlTurno() {
  const t = root.querySelector(".ahora");
  if (t) t.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function avanzar(r) {
  cambiar(M.avanzar(game, r));
  if (game.log.length) irAlTurno(); else scrollTo(0, 0);
}

function verPartida(g) {
  const v = M.paso(g), k = `${g.n}${g.phase}${g.at}${g.log.length}${g.cur.t}`;
  if (marca.k !== k) marca = { k, pick: [], choice: v.sugiere || "" };
  const elegir = (p) => {
    const { max } = v.pick, on = marca.pick.includes(p);
    marca.pick = on ? marca.pick.filter((x) => x !== p) : max === 1 ? [p] : marca.pick.length < max ? [...marca.pick, p] : marca.pick;
    render();
  };
  const hay = v.pick ? marca.pick.length : marca.choice;
  const falta = v.pick && marca.pick.length > 0 && marca.pick.length < v.pick.min;
  const listo = v.ok || (falta ? `Faltan ${v.pick.min - marca.pick.length}` : hay ? "Listo" : v.none || (v.pick ? `Marca a ${v.pick.min === 1 ? "alguien" : v.pick.min}` : "Elige una opción"));
  const dock = h("div", { class: "dock" },
    btn(listo, () => avanzar({ pick: marca.pick, choice: marca.choice, votes: votos() }), "btn--main", { disabled: Boolean(falta || (!v.ok && !hay && !v.none)) }),
    historia().length > 0 && btn("Deshacer lo último", deshacer, "btn--text"));
  if (g.phase === "cartas") return [h("div", { class: "block" }, h("h1", { class: "titulo" }, v.title), h("p", {}, "Dales un momento para leerla. Después, todos cierran los ojos.")), dock];

  const noche = g.phase === "night", sig = M.siguientes(g), total = g.log.length + 1 + sig.length;
  const ahora = h("section", { class: "ahora" }, v.role && vineta(v.role),
    h("div", {}, h("h2", {}, v.title), v.who.length > 0 && !["condena", "carta"].includes(g.cur.t) && h("p", { class: "quien" }, M.lista(g, v.who)), v.nota && h("p", {}, v.nota)),
    v.show && h("button", { type: "button", class: "muestra", onclick: () => { ver = v.show; render(); scrollTo(0, 0); } }, vineta(g.roles[v.show]), h("b", {}, ROLE[g.roles[v.show]].n)),
    v.pick && h("div", { class: "opciones" }, v.pick.from.map((p) => chip(g.names[p], () => elegir(p), marca.pick.includes(p)))),
    v.choices && v.choices.length > 0 && h("div", { class: "opciones" }, v.choices.map((o) => chip(o.l, () => { marca.choice = marca.choice === o.v ? "" : o.v; render(); }, marca.choice === o.v))));
  return [horizonte(noche ? g.log.length / total : 0.5, !noche),
    h("div", { class: "block" }, h("h1", { class: "titulo" }, `${noche ? "Noche" : "Día"} ${g.n}`),
      h("ol", { class: "orden" },
        g.log.filter((o) => o.r || o.t === "amanece").map((o) => h("li", { class: "hecho" }, h("b", {}, o.title), h("span", {}, o.r))),
        h("li", {}, ahora),
        g.cur.t === "voto" && h("li", {}, urna(g)),
        g.cur.t === "conteo" && h("li", {}, tablero(g)),
        sig.map((o) => h("li", { class: "turno" }, o.role && vineta(o.role), h("b", {}, o.title), h("span", { class: "quien" }, M.lista(g, o.who)))))),
    dock];
}

// Quiénes han votado. Por las personas sin celular vota quien narra.
function urna(g) {
  const v = votos(), l = M.votantes(g), faltan = l.filter((p) => !v[p]), sin = l.filter((p) => room.players[p] && room.players[p].manual);
  return h("div", { class: "urna" },
    h("p", {}, h("b", {}, `${l.length - faltan.length} de ${l.length}`), " votos"),
    faltan.length > 0 ? h("p", { class: "dim" }, `Faltan ${M.lista(g, faltan)}.`) : h("p", { class: "dim" }, "Ya votaron todos."),
    sin.map((p) => h("div", {}, h("p", {}, `Voto de ${g.names[p]}, sin celular:`), h("div", { class: "opciones" }, M.alive(g).filter((x) => x !== p).map((x) => chip(g.names[x], () => votar(p, x), v[p] === x))))));
}

function verJugadores(g) {
  const vivos = M.alive(g), lobos = vivos.filter((p) => M.isWolf(g, p)).length;
  return [
    h("div", { class: "block" }, h("p", {}, `${vivos.length} con vida, ${lobos} ${lobos === 1 ? "lobo" : "lobos"}. Toca a alguien para ver su carta o corregir algo a mano.`),
      h("div", { class: "lista" }, g.ids.map((p) => h("div", { class: `jug ${g.dead[p] ? "muerto" : ""}` },
        h("button", { type: "button", "aria-expanded": String(sel === p), onclick: () => { sel = sel === p ? null : p; cambiando = false; render(); } }, h("b", {}, g.names[p]), h("span", {}, [ROLE[g.roles[p]].n, g.wolf[p] && "ahora lobo", g.sheriff === p && "Alguacil", g.lovers.includes(p) && "en pareja", g.charmed[p] && "con hechizo"].filter(Boolean).join(", "))),
        sel === p && h("div", { class: "acc" },
          cambiando ? [...new Set([...g.left, ...enJuego()])].map((r) => chip(ROLE[r].n, () => { cambiando = false; setGame((x) => { x.roles[p] = r; }); }, g.roles[p] === r))
            : [chip(g.dead[p] ? "Revivir" : "Marcar muerte", () => { sel = null; tab = "orden"; cambiar(g.dead[p] ? M.revivir(g, p) : M.marcarMuerte(g, p)); }),
              chip("Ver carta", () => { ver = p; render(); scrollTo(0, 0); }),
              !["lobo", "feroz", "infecto", "albino"].includes(g.roles[p]) && chip(g.wolf[p] ? "Ya no es lobo" : "Ahora es lobo", () => setGame((x) => { if (x.wolf[p]) delete x.wolf[p]; else x.wolf[p] = true; })),
              chip("Cambiar carta", () => { cambiando = true; render(); })]))))),
    h("div", { class: "block" }, btn("Terminar y mostrar las cartas a todos", () => { if (confirm("Todos verán las cartas de la partida.")) setGame((x) => { x.over = true; }); }, "btn--line"), btn("Cancelar y volver a la sala", otra, "btn--text")),
  ];
}

// ---------- dibujo ----------

function render() {
  let key, view;
  if (!session) [key, view] = ["inicio", inicio];
  else if (!room) [key, view] = ["espera", espera];
  else if (game && game.over) [key, view] = ["fin", fin];
  else if (isHost()) [key, view] = game ? [`narrar-${tab}-${ver}`, narrar] : ["host", salaHost];
  else if (!game || !game.roles[session.pid]) [key, view] = ["sala", salaJugador];
  else if (game.cur.t === "voto") [key, view] = [`voto-${M.vid(game)}`, voto];
  else if (game.result && visto !== game.result.id) [key, view] = [`resultado-${game.result.id}`, resultado];
  else [key, view] = [`carta-${abierta}`, miCarta];
  const el = view();
  if (key === lastKey && root.firstElementChild) {
    // No se pisa lo que alguien está escribiendo.
    morphKids(root, [el]);
  } else {
    root.replaceChildren(el);
    scrollTo(0, 0);
    if (key.startsWith("narrar-orden")) irAlTurno();
    if (key === "inicio") {
      root.querySelector("#name").oninput = (e) => (draftName = e.target.value);
      root.querySelector("#code").oninput = (e) => (draftCode = e.target.value);
    }
  }
  lastKey = key;
}

// Al bloquear el celular o cambiar de app, la carta se tapa sola.
document.addEventListener("visibilitychange", () => { if (document.hidden && (abierta || ver)) { abierta = false; ver = null; render(); } });

(async () => {
  try {
    store = await withTimeout(createStore(), 12000);
  } catch (e) {
    console.error(e);
    document.getElementById("bootmsg").innerHTML = 'No cargó. Revisa tu internet y <a class="link" href="">vuelve a intentar</a>.';
    return;
  }
  const s = load();
  // Un link con otro código gana sobre la sala anterior.
  if (s && (!draftCode || draftCode === s.code)) entrar(s);
  else render();
})();
