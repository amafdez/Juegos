// Motor del Mix de carrete: elige la siguiente carta. Sin DOM ni Firebase, para poder probarlo.
import { GAMES, NUNCA, VERDAD, RETO, ESPALDA, REGALA, CANCIONES } from "./cards.js";
import { BANK } from "./questions.js";
import { shuffle } from "./logic.js";

export const ROUNDS = [5, 10, 15];
export const DEFAULT_SETTINGS = {
  control: "host", // "host": el host pasa las cartas. "turnos": cada carta cae en el celular de alguien al azar.
  games: GAMES.map((g) => g.id),
  cats: ["fiesta"],
  nunca: 10,
  vota: 10,
};

const hash = (s) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

// Elige un texto de las categorías activas que no haya salido todavía. Si se agotan, vuelve a empezar.
function fresh(items, used, rng) {
  const unused = items.filter((it) => !used[it.id]);
  return pick(unused.length ? unused : items, rng);
}

const fromCats = (table, cats, kind) =>
  cats.flatMap((c) => (table[c] || []).map((t) => ({ id: `${kind}-${c}-${hash(t)}`, t, cat: c })));

function content(type, s, rng, used, extra = {}) {
  const cats = (s.cats && s.cats.length ? s.cats : ["fiesta"]);
  if (type === "nunca") {
    const it = fresh(fromCats(NUNCA, cats, "n"), used, rng);
    return { cid: it.id, text: `Nunca nunca he ${it.t}`, cat: it.cat };
  }
  if (type === "vota") {
    const items = BANK.filter((q) => cats.includes(q.cat)).map((q) => ({ id: "v-" + q.id, t: q.t, cat: q.cat }));
    const it = fresh(items, used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "verdad") {
    const table = extra.choice === "reto" ? RETO : VERDAD;
    const it = fresh(fromCats(table, cats, extra.choice === "reto" ? "r" : "t"), used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "espalda") {
    const it = fresh(fromCats(ESPALDA, cats, "e"), used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "regala") {
    const it = fresh(REGALA.map((t) => ({ id: "g-" + hash(t), t })), used, rng);
    return { cid: it.id, text: it.t };
  }
  if (type === "canciones") {
    const it = fresh(CANCIONES.map((c) => ({ id: "c-" + hash(c.song), ...c })), used, rng);
    return { cid: it.id, text: it.song, sub: `Cada vez que se cante "${it.word}", todas toman un sorbo.` };
  }
  return { cid: "s-" + Math.floor(rng() * 1e9), text: "Cuenten desde el 1. Los números con 7 o múltiplos de 7 se aplauden." };
}

/**
 * Siguiente carta.
 *  prev: carta anterior (o null). used: { cid: true }. players: ids presentes.
 *  Si prev está en medio de una serie (Nunca nunca / Vota), sigue la serie.
 */
export function nextCard({ settings, players, hostId, prev = null, used = {}, rng = Math.random }) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const enabled = (Array.isArray(s.games) ? s.games : Object.values(s.games || {})).filter((id) => GAMES.some((g) => g.id === id));
  const games = enabled.length ? enabled : ["nunca"];
  let type, n = 1, total = 0;

  if (prev && prev.total && prev.n < prev.total && games.includes(prev.type)) {
    type = prev.type;
    n = prev.n + 1;
    total = prev.total;
  } else {
    const options = games.filter((g) => players.length >= 2 || g !== "espalda");
    const noRepeat = options.filter((g) => !prev || g !== prev.type);
    type = pick(noRepeat.length ? noRepeat : options, rng);
    const def = GAMES.find((g) => g.id === type);
    if (def.series) total = Number(s[type]) || 10;
  }

  // Quién controla el celular esta carta.
  let controller = hostId;
  if (s.control === "turnos") {
    const others = players.filter((p) => !prev || p !== prev.controller);
    controller = pick(others.length ? others : players, rng);
  }

  const card = { type, n, total, controller, ...content(type, s, rng, used) };
  if (type === "verdad") {
    // En modo turnos el celular cae justo en quien le toca; con host, se sortea quién es.
    card.target = s.control === "turnos" ? controller : pick(players, rng);
    card.stage = "pick";
    card.text = "";
    card.cid = "";
  }
  if (type === "regala") card.target = s.control === "turnos" ? controller : pick(players, rng);
  if (type === "espalda") {
    const first = s.control === "turnos" ? controller : null;
    const pool = shuffle(players.filter((p) => p !== first), rng);
    card.target = first || pool.shift();
    card.target2 = pool[0];
  }
  if (type === "siete" || type === "canciones") card.target = s.control === "turnos" ? controller : pick(players, rng);
  return card;
}

// Cambia solo el texto de la carta actual (botón "Otra"), sin avanzar la serie.
export function rerollCard({ settings, card, used = {}, rng = Math.random }) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  if (card.type === "siete") return card;
  const extra = card.type === "verdad" ? { choice: card.choice } : {};
  if (card.type === "verdad" && card.stage === "pick") return card;
  return { ...card, ...content(card.type, s, rng, { ...used, [card.cid]: true }, extra) };
}

// Verdad o reto: la persona elige y aparece el texto.
export function chooseTruthOrDare({ settings, card, choice, used = {}, rng = Math.random }) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  return { ...card, choice, stage: "shown", ...content("verdad", s, rng, used, { choice }) };
}
