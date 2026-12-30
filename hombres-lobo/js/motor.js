// Motor de la partida. Funciones puras: reciben un estado (JSON simple) y devuelven otro.
// Solo lo usa el celular de quien narra; el resto lee el estado y manda su voto.
//   s.cur  paso actual, { t: tipo, ... }
//   s.q    pasos que se intercalan antes de seguir (disparo del Cazador, sucesor del Alguacil...)
//   s.at   posición en el orden normal de la noche o del día
//   s.log  lo ya hecho en esta noche o día
import { ROLE, ROLES, LOBUNOS } from "./roles.js?v=2";

export const MIN = 4;
export const copy = (o) => JSON.parse(JSON.stringify(o));
export function shuffle(a, rng = Math.random) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- mazo ----------

export function resumen(deck, n) {
  const usadas = ROLES.filter((r) => !r.auto).reduce((t, r) => t + (deck[r.id] || 0) * r.cards, 0);
  const lobos = LOBUNOS.reduce((t, id) => t + (deck[id] || 0), 0);
  const aldeanos = n + (deck.ladron ? 2 : 0) - usadas;
  let error = "";
  if (n < MIN) error = `Faltan personas: se necesitan al menos ${MIN}, sin contar a quien narra.`;
  else if (!lobos) error = "Agrega al menos un lobo.";
  else if (aldeanos < 0) error = aldeanos === -1 ? "Sobra 1 carta. Quita una." : `Sobran ${-aldeanos} cartas. Quita algunas.`;
  return { lobos, aldeanos, especiales: usadas - lobos, error };
}

export function sugerido(n) {
  const d = { lobo: n < 6 ? 1 : n < 12 ? 2 : n < 18 ? 3 : 4, vidente: 1 };
  const orden = [["bruja", 6], ["cazador", 7], ["cupido", 9], ["protector", 10], ["nina", 11], ["anciano", 13], ["zorro", 14], ["nino", 15], ["tonto", 17]];
  for (const [id, min] of orden) if (n >= min) d[id] = 1;
  return d;
}

export function repartir(deck, players, { alguacil = true, rng = Math.random } = {}) {
  const ids = players.map((p) => p.id);
  let cards = [];
  for (const r of ROLES) if (!r.auto) cards.push(...Array((deck[r.id] || 0) * r.cards).fill(r.id));
  cards.push(...Array(Math.max(0, resumen(deck, ids.length).aldeanos)).fill("aldeano"));
  cards = shuffle(cards, rng);
  const left = [];
  // Las dos cartas que sobran para el Ladrón. Los hermanos y el propio Ladrón siempre se reparten.
  if (deck.ladron) {
    for (let i = 0; i < cards.length && left.length < 2; ) {
      if (["ladron", "hermanas", "hermanos"].includes(cards[i])) i++;
      else left.push(...cards.splice(i, 1));
    }
  }
  return {
    ids, names: Object.fromEntries(players.map((p) => [p.id, p.name])),
    roles: Object.fromEntries(ids.map((id, i) => [id, cards[i]])),
    left, pool: deck.comediante ? shuffle(["vidente", "zorro", "cuervo", "protector"], rng).slice(0, 3) : [],
    wolf: {}, dead: {}, lovers: [], charmed: {}, n: 0, phase: "cartas", at: -1, q: [], log: [], cur: { t: "cartas" }, night: {},
    useSheriff: alguacil, sheriff: null,
  };
}

// ---------- consultas ----------

export const alive = (s) => s.ids.filter((p) => !s.dead[p]);
export const isWolf = (s, p) => LOBUNOS.includes(s.roles[p]) || Boolean(s.wolf[p]);
export const wolves = (s) => alive(s).filter((p) => isWolf(s, p));
export const holders = (s, role) => alive(s).filter((p) => s.roles[p] === role);
const enAldea = (id) => ["aldea", "ambiguo"].includes(ROLE[id].b);
const power = (s, p) => !(s.noPowers && enAldea(s.roles[p]));
export const lista = (s, ps) => {
  const l = ps.map((p) => s.names[p]);
  return l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}`;
};

// ---------- muertes ----------

export const CAUSA = { lobos: "víctima de los lobos", bruja: "veneno de la Bruja", albino: "víctima del Lobo Albino", oxido: "espada oxidada", amor: "murió de pena", voto: "votación", cazador: "disparo del Cazador", empate: "pagó el empate", narrador: "marcado a mano" };

export function kill(s, p, c) {
  if (!p || s.dead[p]) return;
  const role = s.roles[p];
  s.dead[p] = { n: s.n, c };
  if (isWolf(s, p) || role === "nino" || role === "perro") s.wolfDied = true;
  if (role === "angel" && s.n === 1 && ["lobos", "bruja", "albino", "voto"].includes(c)) s.win = "angel";
  if (role === "cazador" && power(s, p)) s.q.push({ t: "cazador", p });
  if (role === "caballero" && c === "lobos" && power(s, p) && wolves(s).length) s.q.push({ t: "oxido", p });
  if (role === "anciano" && ["voto", "bruja", "cazador"].includes(c) && !s.noPowers) { s.noPowers = true; s.q.push({ t: "sinpoderes", p }); }
  if (s.sheriff === p) { s.sheriff = null; s.q.push({ t: "sucesor", p }); }
  for (const k of holders(s, "nino")) if (s.model && s.model[k] === p && !s.wolf[k] && power(s, k)) { s.wolf[k] = true; s.q.push({ t: "transforma", p: k }); }
  if (s.lovers.includes(p)) s.lovers.filter((x) => x !== p).forEach((x) => kill(s, x, "amor"));
}

export const GANADOR = { aldea: "Gana la aldea", lobos: "Ganan los lobos", amor: "Ganan los enamorados", flautista: "Gana el Flautista", angel: "Gana el Ángel", albino: "Gana el Lobo Albino", nadie: "No queda nadie" };

export function ganador(s) {
  if (s.win) return s.win;
  const a = alive(s), f = a.filter((p) => s.roles[p] === "flautista");
  if (f.length && a.length > 1 && a.every((p) => f.includes(p) || s.charmed[p])) return "flautista";
  if (s.phase !== "day" || s.at < 0) return null; // las muertes de la noche cuentan recién al amanecer
  if (!a.length) return "nadie";
  if (a.length === 2 && a.every((p) => s.lovers.includes(p)) && (isWolf(s, a[0]) !== isWolf(s, a[1]) || f.length)) return "amor";
  const w = wolves(s);
  if (!w.length) return "aldea";
  if (w.length === a.length) {
    if (a.length === 1 && s.roles[a[0]] === "albino") return "albino";
    if (!a.some((p) => s.roles[p] === "albino")) return "lobos";
  }
  return null;
}

// ---------- orden de los pasos ----------

const NOCHE = ["ladron", "comediante", "cupido", "enamorados", "vidente", "zorro", "juezsena", "hermanas", "hermanos", "nino", "perro", "cuervo", "protector", "lobos", "infecto", "feroz", "albino", "bruja", "veneno", "flautista", "hechizados"];
const DIA = ["amanece", "domador", "alguacil", "debate", "voto", "juez"];
const PRIMERA = ["ladron", "cupido", "enamorados", "juezsena", "hermanas", "hermanos", "nino", "perro"];
const CARTA = { juezsena: "juez", veneno: "bruja" };

// ¿Toca este paso? true, false o "falsa" (la carta le sobró al Ladrón: se llama igual, para no delatarlo).
function toca(s, t) {
  if (PRIMERA.includes(t) && s.n !== 1) return false;
  if (["amanece", "debate", "voto"].includes(t)) return true;
  if (t === "enamorados") return s.lovers.length > 0;
  if (t === "hechizados") return alive(s).some((p) => s.charmed[p]) && holders(s, "flautista").length > 0;
  if (t === "lobos") return wolves(s).length > 0;
  if (t === "alguacil") return s.useSheriff && !s.sheriff && !s.sheriffGone;
  if ((t === "infecto" && s.infectUsed) || (t === "feroz" && s.wolfDied) || (t === "albino" && s.n % 2) || (t === "zorro" && s.foxOut)) return false;
  if (t === "comediante" && !s.pool.length) return false;
  if ((t === "bruja" && s.healUsed && s.poisonUsed) || (t === "veneno" && s.poisonUsed)) return false;
  if (t === "juez" && (s.juezUsed || s.secondVote)) return false;
  const role = CARTA[t] || t;
  if (holders(s, role).some((p) => power(s, p))) return true;
  return s.phase === "night" && t !== "veneno" && s.left.includes(role) && !(s.noPowers && enAldea(role)) ? "falsa" : false;
}

function next(s) {
  for (let guard = 0; guard < 200; guard++) {
    if (s.q.length) { s.cur = s.q.shift(); return s; }
    const w = !s.winOff && ganador(s);
    if (w) { s.win = w; s.cur = { t: "fin" }; return s; }
    const orden = s.phase === "night" ? NOCHE : DIA;
    s.at++;
    if (s.at >= orden.length) { s.phase === "night" ? amanecer(s) : anochecer(s); continue; }
    const v = toca(s, orden[s.at]);
    if (v) { s.cur = { t: orden[s.at], ...(v === "falsa" ? { fake: true } : {}) }; return s; }
  }
  throw new Error("La partida no avanza");
}

function anochecer(s) {
  s.n++; s.phase = "night"; s.at = -1; s.log = []; s.night = { protect: [] }; s.raven = null; s.secondVote = false; s.result = null; s.cur = { t: "" };
}

function amanecer(s) {
  const x = s.night, d = [];
  s.phase = "day"; s.at = -1; s.log = []; s.elder = null; s.saved = []; s.cur = { t: "" };
  for (const v of [x.victim, x.victim2]) {
    if (!v) continue;
    if (x.protect.includes(v) || x.heal === v) { s.saved.push({ p: v, por: x.heal === v ? "La Bruja" : "El Protector" }); continue; }
    if (v === x.victim && x.infect) { s.wolf[v] = true; continue; }
    if (s.roles[v] === "anciano" && !s.elderHit && power(s, v)) { s.elderHit = true; s.elder = v; continue; }
    d.push({ p: v, c: "lobos" });
  }
  if (x.poison) d.push({ p: x.poison, c: "bruja" });
  if (x.white) d.push({ p: x.white, c: "albino" });
  if (s.rust && !s.dead[s.rust]) d.push({ p: s.rust, c: "oxido" });
  s.rust = null;
  s.dawn = d.filter((a, i) => !s.dead[a.p] && d.findIndex((b) => b.p === a.p) === i);
}

export const empezar = (s) => { s = copy(s); anochecer(s); return next(s); };

// Quienes mueren esta mañana, incluida la pareja que muere de pena.
export function anuncio(s) {
  const l = [...s.dawn];
  if (l.some((d) => s.lovers.includes(d.p))) s.lovers.forEach((p) => { if (!s.dead[p] && !l.some((d) => d.p === p)) l.push({ p, c: "amor" }); });
  return l;
}

const TITULO = { enamorados: "Enamorados", hechizados: "Hechizados", lobos: "Lobos", veneno: "Bruja, veneno", bruja: "Bruja", juezsena: "Juez Tartamudo", amanece: "Amanecer", alguacil: "Alguacil", debate: "Debate", voto: "Votación", juez: "Seña del Juez" };
const dibujo = (t) => ({ lobos: "lobo", infectado: "infecto", enamorados: "cupido", hechizados: "flautista", olfato: "zorro", oxido: "caballero", sinpoderes: "anciano", transforma: "nino", perdon: "tonto", carta: "vidente" }[t] || (ROLE[CARTA[t] || t] ? CARTA[t] || t : null));

// Lo que viene después del paso actual, para mostrar la lista completa de la noche.
export function siguientes(s) {
  const orden = s.phase === "night" ? NOCHE : [];
  return orden.slice(s.at + 1).filter((t) => t !== "veneno" && toca(s, t)).map((t) => ({ t, title: TITULO[t] || ROLE[t].n, role: dibujo(t), who: t === "lobos" ? wolves(s) : t === "enamorados" ? s.lovers : t === "hechizados" ? [] : holders(s, CARTA[t] || t) }));
}

// ---------- votación ----------

export const puedeVotar = (s, p) => !s.dead[p] && Boolean(s.roles[p]) && !(s.noVote && s.noVote[p]) && !(s.voters && s.voters.n === s.n && !s.voters.l.includes(p));
export const votantes = (s) => s.ids.filter((p) => puedeVotar(s, p));
export const vid = (s) => `${s.n}${s.secondVote ? "b" : "a"}`;

// votes: { quien: por quién }. El Alguacil vale dos; el acusado por el Cuervo parte con dos.
export function contar(s, votes = {}) {
  const tot = {}, limpio = {};
  for (const p of votantes(s)) {
    const x = votes[p];
    if (!x || !s.roles[x] || s.dead[x]) continue;
    limpio[p] = x;
    tot[x] = (tot[x] || 0) + (s.sheriff === p ? 2 : 1);
  }
  if (s.raven && !s.dead[s.raven] && !s.secondVote) tot[s.raven] = (tot[s.raven] || 0) + 2;
  const max = Math.max(0, ...Object.values(tot));
  return { votes: limpio, tot, top: max ? Object.keys(tot).filter((p) => tot[p] === max) : [] };
}

// ---------- qué ve quien narra en el paso actual ----------
// nota: recordatorio. pick: elegir personas. choices: opciones. none: texto si no se elige a nadie. show: carta que hay que mostrar.

export function paso(s) {
  const c = s.cur, A = alive(s), W = wolves(s), sin = (...x) => A.filter((p) => !x.flat().includes(p));
  const role = CARTA[c.t] || c.t, nm = (p) => s.names[p], N = (ps) => lista(s, ps);
  const who = c.as ? [c.as] : ROLE[role] ? holders(s, role) : [];
  const base = { title: TITULO[c.t] || (ROLE[role] ? ROLE[role].n : ""), role: dibujo(c.t), who };
  if (c.fake) return { ...base, nota: "Nadie tiene esta carta: sobró. Llámala igual, para que no se note.", ok: "Siguiente" };
  const v = { ...base, ...ver() };
  if (c.as) v.nota = `Poder prestado por el Comediante. ${v.nota || ""}`;
  return v;

  function ver() {
    switch (c.t) {
      case "cartas": return { title: "Todos ven su carta", ok: "Empezar la primera noche" };
      case "ladron": {
        const obliga = s.left.every((r) => LOBUNOS.includes(r)) || !W.length;
        const op = [...new Set(obliga ? s.left.filter((r) => LOBUNOS.includes(r)) : s.left)];
        return { nota: `Muéstrale las que sobraron: ${s.left.map((r) => ROLE[r].n).join(" y ")}.${obliga ? " Tiene que tomar un lobo." : ""}`, choices: op.map((r) => ({ v: r, l: `Toma ${ROLE[r].n}` })), none: obliga ? null : "Se queda con su carta" };
      }
      case "comediante": return { nota: "Elige qué poder usar esta noche. Lo usa ahora mismo.", choices: s.pool.map((r) => ({ v: r, l: ROLE[r].n })), none: "Ninguno esta noche" };
      case "cupido": return { nota: "Marca a las dos personas que enamora.", pick: { from: A, min: 2, max: 2 } };
      case "enamorados": return { who: s.lovers, nota: "Tócales el hombro para que se reconozcan.", ok: "Siguiente" };
      case "vidente": return { nota: "Marca a quién quiere ver.", pick: { from: sin(who), min: 1, max: 1 } };
      case "carta": return { title: "Muéstrale la carta", who: [c.by], nota: `Es la carta de ${nm(c.p)}.`, show: c.p, ok: "Ya la vio" };
      case "zorro": return { nota: "Marca a tres personas sentadas juntas.", pick: { from: A, min: Math.min(3, A.length), max: 3 }, none: "No olfatea" };
      case "olfato": return { title: c.hay ? "Hay un lobo" : "No hay lobos", who: [c.by], nota: c.hay ? "Hazle que sí con el pulgar." : "Hazle que no con el pulgar. Pierde el olfato.", ok: "Siguiente" };
      case "juezsena": return { nota: "Te muestra su seña secreta. Recuérdala para las votaciones.", ok: "Siguiente" };
      case "hermanas": case "hermanos": return { nota: "Se reconocen.", ok: "Siguiente" };
      case "nino": return { nota: "Marca a su modelo. Si muere, el Niño se vuelve lobo.", pick: { from: sin(who), min: 1, max: 1 } };
      case "perro": return { nota: "¿Qué será durante la partida?", choices: [{ v: "aldea", l: "Aldeano" }, { v: "lobo", l: "Lobo" }] };
      case "cuervo": return { nota: "Marca a quién acusa: parte con dos votos mañana.", pick: { from: A, min: 1, max: 1 }, none: "No acusa a nadie" };
      case "protector": return { nota: !c.as && s.lastProt && !s.dead[s.lastProt] ? `Marca a quién protege. Anoche fue ${nm(s.lastProt)} y no puede repetir.` : "Marca a quién protege. Puede ser a sí mismo.", pick: { from: c.as ? A : sin(s.lastProt || []), min: 1, max: 1 }, none: "A nadie" };
      case "lobos": return { who: W, nota: `Marca a su víctima.${holders(s, "nina").some((p) => power(s, p)) ? ` ${N(holders(s, "nina"))} es la Niña y puede espiar.` : ""}`, pick: { from: sin(W), min: 1, max: 1 }, none: "Sin víctima" };
      case "infecto": { const x = s.night.victim; return { nota: x ? `¿Infecta a ${nm(x)} en vez de matar? Solo una vez en la partida.` : "No hubo víctima a quien infectar.", choices: x ? [{ v: "si", l: `Infecta a ${nm(x)}` }] : [], none: "No infecta" }; }
      case "infectado": return { title: "Infección", who: [c.p], nota: `Pasa entre todos y tócale el hombro a ${nm(c.p)}. Ahora es lobo, y su carta se lo dirá.`, ok: "Siguiente" };
      case "feroz": return { nota: "Marca a su segunda víctima.", pick: { from: sin(W, s.night.victim || []), min: 1, max: 1 }, none: "Sin segunda víctima" };
      case "albino": return { nota: "Puede eliminar a otro lobo.", pick: { from: sin(who).filter((p) => W.includes(p)), min: 1, max: 1 }, none: "No elimina a nadie" };
      case "bruja": {
        const x = [s.night.victim, s.night.victim2].filter((p, i) => p && !(i === 0 && s.night.infect));
        if (s.healUsed) return { nota: "Ya usó la poción que salva. No le muestres a la víctima.", ok: "Siguiente" };
        return { nota: `${x.length ? `Muéstrale a la víctima: ${N(x)}.` : "Esta noche no hay víctima."} Le queda${s.poisonUsed ? " solo la poción que salva" : "n las dos pociones"}.`, choices: x.map((p) => ({ v: p, l: `Salva a ${nm(p)}` })), none: "No salva a nadie" };
      }
      case "veneno": return { nota: "Todavía tiene el veneno. Marca a quién se lo da.", pick: { from: sin(who), min: 1, max: 1 }, none: "No lo usa" };
      case "flautista": { const from = sin(who).filter((p) => !s.charmed[p]), k = Math.min(2, from.length); return { nota: "Marca a quiénes hechiza.", pick: { from, min: k, max: k } }; }
      case "hechizados": return { who: A.filter((p) => s.charmed[p]), nota: "Tócales el hombro para que se reconozcan.", ok: "Siguiente" };

      case "amanece": {
        const d = anuncio(s);
        return { title: d.length ? `${d.length > 1 ? "Murieron" : "Murió"} ${N(d.map((x) => x.p))}` : "No murió nadie",
          nota: [...d.map((x) => `${nm(x.p)} era ${ROLE[s.roles[x.p]].n}: ${CAUSA[x.c]}.`), s.elder && `${nm(s.elder)} es el Anciano y resistió. No lo digas.`, ...s.saved.map((x) => `${x.por} salvó a ${nm(x.p)}. No lo digas.`)].filter(Boolean).join(" "), ok: "Ya lo anuncié" };
      }
      case "domador": return { nota: W.includes(who[0]) ? "Está infectado: el oso gruñe siempre." : `Si a su lado hay un lobo vivo (${N(W)}), gruñe. Si no, silencio.`, ok: "Siguiente" };
      case "alguacil": return { title: "Elegir Alguacil", nota: "Su voto vale doble. Marca a quien elija la aldea.", pick: { from: A, min: 1, max: 1 }, none: "Otro día" };
      case "sucesor": return { title: "Nuevo Alguacil", nota: `${nm(c.p)} era Alguacil. Marca a quien nombra en su lugar.`, pick: { from: A, min: 1, max: 1 }, none: "Queda sin Alguacil" };
      case "debate": return { nota: s.raven && !s.dead[s.raven] ? `El Cuervo acusó a ${nm(s.raven)}: parte con dos votos. Anúncialo.` : "La aldea conversa. Cuando estén listos, abre la votación.", ok: "Abrir votación" };
      case "voto": return { title: s.secondVote ? "Segunda votación" : "Votación", nota: "Cada uno vota en su celular y puede cambiar su voto hasta que cierres.", ok: "Cerrar votación" };
      case "conteo": {
        const { tot, top } = s.result, emp = top.length > 1, turco = holders(s, "turco").some((p) => power(s, p));
        return { title: !top.length ? "Nadie votó" : emp ? "Empate" : `${nm(top[0])}, ${tot[top[0]]} ${tot[top[0]] === 1 ? "voto" : "votos"}`, nota: emp ? `Entre ${N(top)}.` : "", choices: top.map((p) => ({ v: p, l: `Sale ${nm(p)}` })), none: emp && turco ? "Paga la Cabeza de Turco" : "No sale nadie", sugiere: top.length === 1 ? top[0] : "" };
      }
      case "sirvienta": return { nota: `Antes de ver la carta de ${nm(c.v)}: ¿la Sirvienta se queda con ella?`, choices: [{ v: "si", l: "Sí, toma su carta" }], none: "No interviene" };
      case "condena": return { title: `Sale ${nm(c.p)}`, role: s.roles[c.p], nota: `Era ${ROLE[s.roles[c.p]].n}. Muestra su carta.`, ok: "Siguiente" };
      case "perdon": return { title: "La aldea perdona", nota: `${nm(c.p)} es el Tonto del Pueblo. Sigue jugando, pero ya no vota.`, ok: "Siguiente" };
      case "turco": return { title: `Paga ${nm(c.p)}`, nota: "Es la Cabeza de Turco. Marca a quienes podrán votar mañana.", pick: { from: A, min: 1, max: A.length }, none: "Mañana no vota nadie" };
      case "juez": return { nota: "¿Hizo su seña durante la votación? No digas quién es.", choices: [{ v: "si", l: "Sí, votar otra vez" }], none: "No hizo la seña" };
      case "cazador": return { title: "Dispara el Cazador", nota: `Marca a quién se lleva ${nm(c.p)}.`, pick: { from: A, min: 1, max: 1 }, none: "No dispara" };
      case "oxido": return { title: "Espada oxidada", nota: `Marca al primer lobo a la izquierda de ${nm(c.p)}. Muere mañana. No lo digas.`, pick: { from: W, min: 1, max: 1 }, none: W.length ? null : "Ya no quedan lobos" };
      case "sinpoderes": return { title: "Se acabaron los poderes", nota: `${nm(c.p)} era el Anciano y lo mató la propia aldea. Los aldeanos pierden sus poderes.`, ok: "Siguiente" };
      case "transforma": return { title: `${nm(c.p)} ahora es lobo`, nota: "Murió el modelo del Niño Salvaje. No lo digas: su carta se lo muestra.", ok: "Siguiente" };
      case "fin": return { title: GANADOR[s.win], nota: "Al terminar, todos verán las cartas de la partida.", choices: [{ v: "fin", l: "Terminar y mostrar cartas" }, { v: "seguir", l: "Seguir jugando" }], sugiere: "fin" };
    }
    throw new Error(`Paso desconocido: ${c.t}`);
  }
}

// Avanza. r: { pick: [ids], choice: valor, votes }. pick vacío y choice "" = nadie.
export function avanzar(s, r = {}) {
  if (s.cur.t === "cartas") return empezar(s);
  s = copy(s);
  const c = s.cur, pick = r.pick || [], [p] = pick, v = r.choice || "", x = s.night, a = paso(s);
  if (c.t !== "voto") {
    const hecho = pick.length ? lista(s, pick) : v ? (a.choices || []).find((o) => o.v === v)?.l || "" : a.none || "";
    s.log.push({ t: c.t, title: a.title, r: c.fake ? "Sobró" : hecho });
  }
  if (!c.fake) aplicar();
  return next(s);

  function aplicar() {
    switch (c.t) {
      case "ladron": if (v) { const [me] = holders(s, "ladron"); s.left.splice(s.left.indexOf(v), 1); s.roles[me] = v; } break;
      case "comediante": if (v) { s.pool = s.pool.filter((q) => q !== v); s.q.push({ t: v, as: holders(s, "comediante")[0] }); } break;
      case "cupido": s.lovers = pick; break;
      case "vidente": s.q.push({ t: "carta", p, by: c.as || holders(s, "vidente")[0] }); break;
      case "zorro": if (p) { const hay = pick.some((q) => isWolf(s, q)); if (!hay && !c.as) s.foxOut = true; s.q.push({ t: "olfato", hay, by: c.as || holders(s, "zorro")[0] }); } break;
      case "nino": s.model = { [holders(s, "nino")[0]]: p }; break;
      case "perro": if (v === "lobo") s.wolf[holders(s, "perro")[0]] = true; break;
      case "cuervo": if (p) s.raven = p; break;
      case "protector": if (p) x.protect.push(p); if (!c.as) s.lastProt = p || null; break;
      case "lobos": x.victim = p || null; break;
      case "infecto": if (v) { x.infect = true; s.infectUsed = true; if (!x.protect.includes(x.victim)) s.q.push({ t: "infectado", p: x.victim }); } break;
      case "feroz": x.victim2 = p || null; break;
      case "albino": x.white = p || null; break;
      case "bruja": if (v) { x.heal = v; s.healUsed = true; } break;
      case "veneno": if (p) { x.poison = p; s.poisonUsed = true; } break;
      case "flautista": for (const q of pick) s.charmed[q] = true; break;
      case "amanece": for (const d of s.dawn) kill(s, d.p, d.c); s.dawn = []; break;
      case "alguacil": case "sucesor": if (p) s.sheriff = p; else if (c.t === "sucesor") s.sheriffGone = true; break;
      case "voto": s.result = { id: vid(s), ...contar(s, r.votes) }; s.q.push({ t: "conteo" }); break;
      case "conteo": s.result.out = v || null; decidir(v); break;
      case "sirvienta":
        if (v) {
          const [me] = holders(s, "sirvienta"), nuevo = s.roles[c.v];
          s.roles[me] = nuevo; s.roles[c.v] = "sirvienta";
          // Toma la carta como nueva: los poderes de un solo uso vuelven.
          if (["perro", "nino"].includes(nuevo) && s.wolf[c.v]) { s.wolf[me] = true; delete s.wolf[c.v]; }
          if (nuevo === "nino" && s.model) s.model = { [me]: s.model[c.v] };
          if (nuevo === "bruja") s.healUsed = s.poisonUsed = false;
          if (nuevo === "infecto") s.infectUsed = false;
          if (nuevo === "zorro") s.foxOut = false;
          if (nuevo === "anciano") s.elderHit = false;
          kill(s, c.v, "voto");
        } else condenar(c.v);
        break;
      case "turco": s.voters = { n: s.n + 1, l: pick }; break;
      case "juez": if (v) { s.juezUsed = true; s.secondVote = true; s.q.push({ t: "voto" }); } break;
      case "cazador": kill(s, p, "cazador"); break;
      case "oxido": s.rust = p || null; break;
      case "fin": if (v === "seguir") { s.winOff = true; if (s.win === "angel") { s.win = null; s.winOff = false; } } else s.over = true; break;
    }
  }
  function condenar(q) { s.q.push({ t: "condena", p: q }); kill(s, q, "voto"); }
  function decidir(q) {
    if (!q) {
      const [t] = holders(s, "turco");
      if (s.result.top.length > 1 && t && power(s, t)) { s.q.push({ t: "turco", p: t }); kill(s, t, "empate"); }
      return;
    }
    if (s.roles[q] === "tonto" && power(s, q) && !(s.noVote && s.noVote[q])) { s.noVote = { ...s.noVote, [q]: true }; s.q.push({ t: "perdon", p: q }); return; }
    const [me] = holders(s, "sirvienta");
    if (me && me !== q && !s.lovers.includes(me) && power(s, me)) s.q.push({ t: "sirvienta", v: q });
    else condenar(q);
  }
}

// ---------- correcciones a mano ----------

// Lo que provoque la muerte (disparo, sucesor...) se resuelve antes de volver al paso actual.
export function marcarMuerte(s, p) {
  s = copy(s);
  const cur = s.cur, q = s.q;
  s.q = [];
  kill(s, p, "narrador");
  if (s.phase === "cartas") s.q = [];
  else if (s.q.length) { s.q.push(cur, ...q); s.cur = s.q.shift(); }
  else s.q = q;
  return s;
}
export function revivir(s, p) { s = copy(s); delete s.dead[p]; return s; }

// Lo que alguien ve en su carta, además de la descripción.
export function secretos(s, p) {
  const l = [], r = s.roles[p], nm = (x) => s.names[x];
  if (s.wolf[p]) l.push("Ahora eres lobo. Despiertas con la manada y ganas con los lobos.");
  else if (r === "nino" && s.model && s.model[p]) l.push(`Tu modelo es ${nm(s.model[p])}.`);
  if (s.lovers.includes(p)) l.push(`Hay amor entre tú y ${s.lovers.filter((x) => x !== p).map(nm)}. Si uno muere, el otro también.`);
  if (s.charmed[p]) l.push("Estás bajo el hechizo del Flautista.");
  if (s.noPowers && enAldea(r) && r !== "aldeano") l.push("La aldea perdió sus poderes, incluido el tuyo.");
  if (s.sheriff === p) l.push("Eres Alguacil: tu voto vale doble.");
  return l;
}
