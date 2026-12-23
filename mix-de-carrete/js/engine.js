// Motor del Mix de carrete: elige la siguiente carta. Sin DOM ni Firebase, para poder probarlo.
import { GAMES, NUNCA, VERDAD, RETO, ESPALDA, REGALA, CANCIONES, TOMA, SECRETA, ESPECIALES } from "./cards.js?v=2";
import { NUNCA_LISTA, KISS_LISTA } from "./lista.js?v=2";
import { BANK } from "./questions.js?v=2";
import { shuffle } from "./logic.js?v=2";

export const ROUNDS = [5, 10, 15];

// Frecuencia: porcentaje de las cartas que debería ser de cada juego. Nunca nunca y Vota por el más se quedan en pantalla
// hasta que quien controla pasa a la siguiente carta, así que cada aparición cuenta como una carta.
export const SHARE = {
  toma: 24,
  nunca: 11,
  kiss: 8,
  vota: 9,
  especial: 10,
  verdad: 9,
  secreta: 8,
  regala: 5,
  espalda: 6,
  canciones: 5,
  siete: 5,
};
const COOLDOWN = { canciones: 8, siete: 8, especial: 3, espalda: 3 }; // cartas mínimas entre dos apariciones
const MAX_WITHOUT_GROUP = 3; // como mucho 3 cartas seguidas sin una de grupo o especial
const HISTORY = 10;

export const DEFAULT_SETTINGS = {
  control: "host", // "host": el host pasa las cartas. "turnos": cada carta cae en el celular de alguien al azar.
  games: GAMES.map((g) => g.id),
  cats: ["fiesta"],
};

const hash = (s) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

function fresh(items, used, rng) {
  const unused = items.filter((it) => !used[it.id]);
  return pick(unused.length ? unused : items, rng);
}

const unique = (items) => [...new Map(items.map((i) => [i.id, i])).values()];

// Las listas de Ama van tal cual. Solo chicas deja fuera lo que menciona a alguien presente; Fiesta tiene todo. Primos no las usa.
const listaNunca = (cats) =>
  unique(
    NUNCA_LISTA.filter((i) => cats.includes("fiesta") || (cats.includes("chicas") && !i.p)).map((i) => ({ id: "l-" + hash(i.t), t: i.t, cat: cats.includes("fiesta") ? "fiesta" : "chicas" }))
  );
const listaKiss = (cats) =>
  cats.some((c) => c === "chicas" || c === "fiesta") ? KISS_LISTA.map((t) => ({ id: "k-" + hash(t), t, cat: "fiesta" })) : [];

const fromCats = (table, cats, kind) =>
  cats.flatMap((c) => (table[c] || []).map((t) => ({ id: `${kind}-${c}-${hash(t)}`, t, cat: c })));

const fill = (text, ctx) =>
  text.replace(/\{target\}/g, ctx.names[ctx.target] || "alguien").replace(/\{last\}/g, ctx.names[ctx.last] || "alguien");

function content(type, s, rng, used, ctx, extra = {}) {
  const cats = s.cats && s.cats.length ? s.cats : ["fiesta"];
  if (type === "nunca") {
    const items = [...fromCats(NUNCA, cats, "n").map((i) => ({ ...i, t: `Nunca nunca he ${i.t}` })), ...listaNunca(cats)];
    const it = fresh(items, used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "vota") {
    const items = BANK.filter((q) => cats.includes(q.cat)).map((q) => ({ id: "v-" + q.id, t: q.t, cat: q.cat }));
    const it = fresh(items, used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "verdad") {
    const reto = extra.choice === "reto";
    const it = fresh(fromCats(reto ? RETO : VERDAD, cats, reto ? "r" : "t"), used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "espalda") {
    const it = fresh(fromCats(ESPALDA, cats, "e"), used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "secreta") {
    const it = fresh(fromCats(SECRETA, cats, "q"), used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "regala") {
    const it = fresh(REGALA.map((t) => ({ id: "g-" + hash(t), t })), used, rng);
    return { cid: it.id, text: it.t };
  }
  if (type === "toma") {
    const it = fresh(TOMA.map((t) => ({ id: "m-" + hash(t), t })), used, rng);
    return { cid: it.id, text: fill(it.t, ctx) };
  }
  if (type === "kiss") {
    const it = fresh(listaKiss(cats), used, rng);
    return { cid: it.id, text: it.t, cat: it.cat };
  }
  if (type === "canciones") {
    const it = fresh(CANCIONES.map((c) => ({ id: "c-" + hash(c.song), ...c })), used, rng);
    return { cid: it.id, text: it.song };
  }
  if (type === "regla" || type === "dedo" || type === "chancho" || type === "curado") {
    const text = {
      regla: "{target} pone una regla.",
      dedo: "{target} pone un dedo sobre la mesa. Todas lo imitan.",
      chancho: "{target} infla las mejillas. Todas lo imitan.",
      curado: "Elijan al más curado. Regala todos sus tragos las próximas 3 cartas.",
    }[type];
    return { cid: "x-" + type + "-" + Math.floor(rng() * 1e9), text: fill(text, ctx) };
  }
  return { cid: "s-" + Math.floor(rng() * 1e9), text: "Cuenten desde el 1. Los números con 7 o múltiplos de 7 se aplauden." };
}

// Elige el juego de la siguiente carta respetando frecuencias, descansos y la regla de las cartas de grupo.
function chooseType({ games, s, prev, players, rng }) {
  const g0 = (c) => c.game || c.type;
  const hist = prev ? [...(prev.hist || []), g0(prev)].slice(-HISTORY) : [];
  const since = (t) => {
    const i = hist.lastIndexOf(t);
    return i < 0 ? Infinity : hist.length - 1 - i;
  };
  const cats0 = s.cats && s.cats.length ? s.cats : ["fiesta"];
  let options = games.filter((g) => (players.length >= 2 || g !== "espalda") && (g !== "kiss" || cats0.some((c) => c === "chicas" || c === "fiesta")));
  options = options.filter((g) => !prev || g !== g0(prev));
  const rested = options.filter((g) => !COOLDOWN[g] || since(g) >= COOLDOWN[g]);
  if (rested.length) options = rested;
  if (!options.length) options = games;

  // Si pasaron demasiadas cartas sin una de grupo, sale una de grupo o especial.
  const groupy = ["toma", "especial"].filter((g) => options.includes(g));
  const dry = hist.slice(-MAX_WITHOUT_GROUP);
  if (groupy.length && dry.length >= MAX_WITHOUT_GROUP && !dry.some((t) => ["toma", "especial"].includes(t))) {
    return pick(groupy, rng);
  }

  const weights = options.map((g) => SHARE[g] || 5);
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < options.length; i++) {
    r -= weights[i];
    if (r <= 0) return options[i];
  }
  return options[options.length - 1];
}

/**
 * Siguiente carta.
 *  prev: carta anterior (o null). used: { cid: true }. players: ids presentes. names: { id: nombre }.
 *  lastId: la última persona en entrar a la sala.
 */
export function nextCard({ settings, players, names = {}, lastId = null, hostId, prev = null, used = {}, rng = Math.random }) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const enabled = (Array.isArray(s.games) ? s.games : Object.values(s.games || {})).filter((id) => GAMES.some((g) => g.id === id));
  const games = enabled.length ? enabled : ["nunca"];
  const type = chooseType({ games, s, prev, players, rng });

  let controller = hostId;
  if (s.control === "turnos") {
    const others = players.filter((p) => !prev || p !== prev.controller);
    controller = pick(others.length ? others : players, rng);
  }
  const single = s.control === "turnos" ? controller : pick(players, rng);

  // Las especiales sortean cuál sale.
  let realType = type;
  if (type === "especial") realType = pick(ESPECIALES, rng).id;

  const ctx = { names, target: single, last: lastId };
  const card = { type: realType, controller, ...content(realType, s, rng, used, ctx) };
  card.game = type;
  card.hist = prev ? [...(prev.hist || []), prev.game || prev.type].slice(-HISTORY) : [];

  if (["verdad", "regala", "canciones", "siete", "secreta", "regla", "dedo", "chancho"].includes(realType)) card.target = single;
  if (realType === "verdad") {
    card.stage = "pick";
    card.text = "";
    card.cid = "";
  }
  if (realType === "vota") {
    card.stage = "vote";
    card.vid = "v" + Math.floor(rng() * 1e9);
    card.cand = [...players];
  }
  if (realType === "espalda") {
    // Primero se ponen espalda con espalda ("ready"); al comenzar sale la primera pregunta ("play").
    const first = s.control === "turnos" ? controller : null;
    const pool = shuffle(players.filter((p) => p !== first), rng);
    card.target = first || pool.shift();
    card.target2 = pool[0];
    card.stage = "ready";
    card.text = "";
    card.cid = "";
  }

  // Avisos que siguen activos unas cartas más (regla nueva, más curado).
  const banners = ((prev && prev.banners) || []).map((b) => ({ ...b, left: b.left - 1 })).filter((b) => b.left > 0);
  if (realType === "regla") banners.push({ t: `Regla de ${names[single] || "alguien"}`, left: 8 });
  if (realType === "curado") banners.push({ t: "El más curado regala sus tragos", left: 4 });
  if (banners.length) card.banners = banners;
  return card;
}

// Cambia solo el texto de la carta actual (botón "Otra"), sin avanzar de carta.
export function rerollCard({ settings, card, names = {}, lastId = null, players = null, used = {}, rng = Math.random }) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  if (["siete", "regla", "dedo", "chancho", "curado"].includes(card.type)) return card;
  if (card.type === "verdad" && card.stage === "pick") return card;
  if (card.type === "espalda" && card.stage === "ready") return card;
  const extra = card.type === "verdad" ? { choice: card.choice } : {};
  const ctx = { names, target: card.target, last: lastId };
  const next = { ...card, ...content(card.type, s, rng, { ...used, [card.cid]: true }, ctx, extra) };
  if (card.type === "vota") {
    next.stage = "vote";
    next.vid = "v" + Math.floor(rng() * 1e9);
    if (players) next.cand = [...players];
    delete next.result;
  }
  return next;
}

// Espalda contra espalda: ya están en posición, sale la primera pregunta.
export function startEspalda({ settings, card, used = {}, rng = Math.random }) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  return { ...card, stage: "play", ...content("espalda", s, rng, used, { names: {} }) };
}

// Verdad o reto: la persona elige y aparece el texto.
export function chooseTruthOrDare({ settings, card, choice, used = {}, rng = Math.random }) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  return { ...card, choice, stage: "shown", ...content("verdad", s, rng, used, { names: {} }, { choice }) };
}

// Vota por el más: cuenta los votos (solo de quienes están presentes y para candidatos de la carta).
export function tallyVotes({ cand, votes = {}, voters }) {
  const counts = Object.fromEntries(cand.map((c) => [c, 0]));
  let voted = 0;
  for (const [voter, choice] of Object.entries(votes || {})) {
    if (voters && !voters.includes(voter)) continue;
    if (!(choice in counts)) continue;
    counts[choice]++;
    voted++;
  }
  const max = Math.max(0, ...Object.values(counts));
  const winners = max > 0 ? cand.filter((c) => counts[c] === max) : [];
  return { counts, max, winners, voted };
}

// Cierra la votación: guarda el resultado y cuántos tragos recibe quien gane (1 a 3, al azar).
export function revealVote({ card, votes, voters, rng = Math.random }) {
  const t = tallyVotes({ cand: card.cand, votes, voters });
  const sips = 1 + Math.floor(rng() * 3);
  return { ...card, stage: "result", result: { counts: t.counts, winners: t.winners, max: t.max, voted: t.voted, sips } };
}
