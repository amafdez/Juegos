// Correr con: node hombres-lobo/tests/motor.test.mjs
import assert from "node:assert/strict";
import { ROLES } from "../js/roles.js";
import * as M from "../js/motor.js";

const P = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `N${i}` })), V = "aldeano";
const mesa = (roles, extra = {}) => { const s = M.repartir({ lobo: 1 }, P(roles.length), { alguacil: false }); roles.forEach((r, i) => (s.roles[`p${i}`] = r)); return M.empezar({ ...s, ...extra }); };
// Avanza hasta el paso t. Sin respuesta indicada, contesta "nadie" si se puede.
function hasta(s, t, resp = {}) {
  for (let i = 0; i < 80 && s.cur.t !== t; i++) { const v = M.paso(s); s = M.avanzar(s, resp[s.cur.t] || { pick: v.none || !v.pick ? [] : v.pick.from.slice(0, v.pick.min), choice: v.none || !v.choices ? "" : v.choices[0].v }); }
  assert.equal(s.cur.t, t); return s;
}
const dia = (s, resp) => M.avanzar(hasta(s, "amanece", resp));
const votar = (s, x) => { s = M.avanzar(hasta(s, "voto"), { votes: Object.fromEntries(M.votantes(s).map((p) => [p, x])) }); return M.avanzar(s, { choice: x }); };
let s;

s = dia(mesa(["lobo", V, V, V]), { lobos: { pick: ["p1"] } }); assert(s.dead.p1); assert.equal(s.cur.t, "debate");
s = dia(mesa(["lobo", "protector", V, V]), { protector: { pick: ["p2"] }, lobos: { pick: ["p2"] } }); assert(!s.dead.p2); s = hasta(M.avanzar(s), "protector"); assert(!M.paso(s).pick.from.includes("p2"));
// Bruja: salva, envenena y no vuelve a despertar
s = dia(mesa(["lobo", "bruja", V, V, V, V]), { lobos: { pick: ["p2"] }, bruja: { choice: "p2" }, veneno: { pick: ["p3"] } }); assert(!s.dead.p2 && s.dead.p3 && s.healUsed && s.poisonUsed); s = hasta(s, "lobos"); assert.equal(M.avanzar(s, { pick: ["p4"] }).cur.t, "amanece");
// Solo gastó una: la segunda noche no se le muestra la víctima
s = dia(mesa(["lobo", "bruja", V, V, V, V]), { lobos: { pick: ["p2"] }, bruja: { choice: "p2" } }); s = hasta(s, "bruja"); assert.match(M.paso(s).nota, /Ya usó/); assert.equal(M.avanzar(s).cur.t, "veneno");
s = dia(mesa(["lobo", "anciano", "vidente", V, V]), { lobos: { pick: ["p1"] } }); assert(!s.dead.p1); s = votar(s, "p1"); assert(s.dead.p1 && s.noPowers); s = hasta(s, "lobos"); assert.equal(s.n, 2);
s = dia(mesa(["lobo", "cupido", "cazador", V, V, V]), { cupido: { pick: ["p2", "p3"] }, lobos: { pick: ["p3"] } }); assert(s.dead.p2.c === "amor" && s.cur.t === "cazador"); s = M.avanzar(s, { pick: ["p0"] }); assert.equal(s.win, "aldea");
s = dia(mesa(["infecto", V, V, V, V]), { lobos: { pick: ["p1"] }, infecto: { choice: "si" } }); assert(!s.dead.p1 && M.isWolf(s, "p1"));
s = dia(mesa(["feroz", "lobo", V, V, V, V]), { lobos: { pick: ["p2"] }, feroz: { pick: ["p3"] } }); assert(s.dead.p2 && s.dead.p3); s = hasta(votar(s, "p1"), "lobos"); assert.equal(M.avanzar(s, { pick: ["p4"] }).cur.t, "amanece");
s = hasta(dia(mesa(["albino", "lobo", V, V, V, V])), "albino"); assert.equal(s.n, 2); s = M.avanzar(M.avanzar(s, { pick: ["p1"] })); assert(s.dead.p1);
s = dia(mesa(["lobo", "nino", V, V, V]), { nino: { pick: ["p2"] }, lobos: { pick: ["p2"] } }); assert.equal(s.cur.t, "transforma"); assert(M.isWolf(s, "p1"));
s = dia(mesa(["lobo", "caballero", V, V, V]), { lobos: { pick: ["p1"] } }); s = dia(M.avanzar(s, { pick: ["p0"] })); assert.equal(s.dead.p0.c, "oxido"); assert.equal(s.win, "aldea");
s = votar(dia(mesa(["lobo", "tonto", V, V])), "p1"); assert(!s.dead.p1 && s.cur.t === "perdon" && !M.puedeVotar(s, "p1"));
s = hasta(dia(mesa(["lobo", "turco", V, V])), "voto"); s = M.avanzar(s, { votes: { p0: "p2", p2: "p0" } }); assert.equal(M.paso(s).title, "Empate"); s = M.avanzar(s); assert(s.dead.p1 && s.cur.t === "turco"); s = hasta(M.avanzar(s, { pick: ["p2"] }), "voto"); assert.deepEqual(M.votantes(s), ["p2"]);
s = votar(dia(mesa(["lobo", "sirvienta", "bruja", V, V, V]), { veneno: { pick: ["p4"] } }), "p2"); assert.equal(s.cur.t, "sirvienta"); s = M.avanzar(s, { choice: "si" }); assert(s.roles.p1 === "bruja" && s.dead.p2 && !s.poisonUsed);
s = M.avanzar(votar(dia(mesa(["lobo", "juez", V, V, V, V])), "p2")); assert.equal(s.cur.t, "juez"); s = M.avanzar(s, { choice: "si" }); assert.equal(s.cur.t, "voto"); s = M.avanzar(votar(s, "p3")); assert.equal(s.n, 2);
s = dia(mesa(["lobo", "angel", V, V]), { lobos: { pick: ["p1"] } }); assert.equal(s.win, "angel");
s = M.avanzar(hasta(mesa(["lobo", "flautista", V, V]), "flautista"), { pick: ["p2", "p3"] }); assert(!s.win); s = M.avanzar(hasta(s, "flautista"), { pick: ["p0"] }); s = hasta(s, "fin"); assert.equal(s.win, "flautista");
s = votar(dia(mesa(["lobo", V, "cupido", V]), { cupido: { pick: ["p0", "p1"] }, lobos: { pick: ["p2"] } }), "p3"); s = M.avanzar(s); assert.equal(s.win, "amor");
s = hasta(mesa(["ladron", V, V, V], { left: ["lobo", V] }), "ladron"); assert.deepEqual(M.paso(s).choices.map((c) => c.v), ["lobo"]);
// Conteo: Alguacil vale dos, el Cuervo suma dos, los muertos no cuentan
s = mesa(["lobo", V, V, V, V]); s.sheriff = "p1"; s.raven = "p3"; s.dead.p4 = { n: 1 }; const k = M.contar(s, { p0: "p2", p1: "p0", p4: "p2" }); assert.deepEqual(k.tot, { p2: 1, p0: 2, p3: 2 }); assert.deepEqual(k.top.sort(), ["p0", "p3"]);

for (let n = 4; n <= 30; n++) assert.equal(M.resumen(M.sugerido(n), n).error, "");
// Partidas al azar con mazos al azar: ningún paso falla y todas terminan.
let fin = 0, tot = 0; const vistos = new Set(), ganan = {};
for (let i = 0; i < 6000; i++) {
  const n = 4 + Math.floor(Math.random() * 20), deck = { lobo: 1 + (i % 2) };
  for (const r of M.shuffle(ROLES.filter((r) => !r.auto && r.id !== "lobo"))) if (Math.random() < 0.6 && M.resumen({ ...deck, [r.id]: 1 }, n).aldeanos >= 0) deck[r.id] = 1;
  if (M.resumen(deck, n).error) continue;
  let s = M.repartir(deck, P(n)); tot++;
  assert.equal(Object.values(s.roles).filter(Boolean).length, n); assert.equal(s.left.length, deck.ladron ? 2 : 0);
  s = M.empezar(s);
  for (let j = 0; j < 3000 && !s.over; j++) {
    const v = M.paso(s); vistos.add(s.cur.t);
    assert(v.title && !/undefined|null|NaN/.test(JSON.stringify([v.title, v.nota, v.choices || [], M.siguientes(s)])), JSON.stringify([s.cur, v]));
    for (const p of s.ids) assert(!/undefined/.test(M.secretos(s, p).join()));
    if (v.pick) assert(v.pick.from.length >= v.pick.min || v.none, `sin opciones: ${s.cur.t}`);
    const nadie = v.none && (Math.random() < 0.2 || (v.pick && v.pick.from.length < v.pick.min) || (v.choices && !v.choices.length));
    const A = M.alive(s);
    s = M.avanzar(s, { pick: v.pick && !nadie ? M.shuffle(v.pick.from).slice(0, v.pick.min) : [], choice: nadie || !v.choices ? "" : s.cur.t === "fin" ? "fin" : M.shuffle(v.choices)[0].v, votes: Object.fromEntries(M.votantes(s).map((p) => [p, M.shuffle(A)[0]])) });
    assert(JSON.stringify(s).length < 20000);
  }
  if (s.over) { fin++; ganan[s.win] = (ganan[s.win] || 0) + 1; }
}
assert.equal(fin, tot);
console.log("ok", fin, "partidas,", vistos.size, "tipos de paso", ganan);
