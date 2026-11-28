import test from "node:test";
import assert from "node:assert/strict";
import { nextCard, SHARE, startEspalda, revealVote, tallyVotes } from "../js/engine.js";

const ids = ["a", "b", "c", "d", "e"];
const names = { a: "Ama", b: "Sofi", c: "Cata", d: "Javi", e: "Fran" };

test("nextCard: frecuencias cercanas a lo definido, sin repetir juego seguido ni marcadores sueltos", () => {
  let prev = null;
  const used = {};
  const cnt = {};
  const N = 3000;
  for (let i = 0; i < N; i++) {
    const c = nextCard({ settings: { cats: ["chicas", "fiesta", "primos"] }, players: ids, names, lastId: "e", hostId: "a", prev, used });
    if (c.cid) used[c.cid] = true;
    cnt[c.game] = (cnt[c.game] || 0) + 1;
    assert.ok(!/[{}]/.test(c.text || ""), "placeholder sin reemplazar");
    if (c.type === "espalda") assert.notEqual(c.target, c.target2);
    if (prev && !(prev.total && prev.n < prev.total)) assert.notEqual(prev.game, c.game);
    if (i % 400 === 399) for (const k in used) delete used[k];
    prev = c;
  }
  const share = (g) => (100 * (cnt[g] || 0)) / N;
  assert.ok(share("toma") > 18 && share("toma") < 32, "toma " + share("toma"));
  assert.ok(share("canciones") < 6 && share("siete") < 5, "juegos largos poco frecuentes");
  assert.ok(Object.keys(SHARE).every((g) => cnt[g] > 0), "todos los juegos salen");
});

test("nextCard: respeta los juegos elegidos", () => {
  let prev = null;
  for (let i = 0; i < 40; i++) {
    const c = nextCard({ settings: { games: ["nunca", "toma"] }, players: ids, names, hostId: "a", prev });
    assert.ok(["nunca", "toma"].includes(c.type));
    prev = c;
  }
});

test("votación: espalda parte en posición, vota cuenta y define ganadoras", () => {
  const e = nextCard({ settings: { games: ["espalda"] }, players: ids, names, hostId: "a" });
  assert.equal(e.stage, "ready");
  assert.equal(startEspalda({ settings: {}, card: e }).stage, "play");
  const v = nextCard({ settings: { games: ["vota"] }, players: ids, names, hostId: "a" });
  assert.deepEqual(v.cand, ids);
  const r = revealVote({ card: v, votes: { a: "b", b: "b", c: "d", z: "b" }, voters: ids });
  assert.deepEqual(r.result.winners, ["b"]);
  assert.equal(r.result.counts.b, 2);
  assert.ok(r.result.sips >= 1 && r.result.sips <= 3);
  const tie = tallyVotes({ cand: ids, votes: { a: "b", b: "c" }, voters: ids });
  assert.deepEqual(tie.winners.sort(), ["b", "c"]);
});

test("kiss list: no sale en Primos y sí en Solo chicas", () => {
  let prev = null;
  let k = 0;
  for (let i = 0; i < 400; i++) {
    const c = nextCard({ settings: { cats: ["primos"] }, players: ids, names, hostId: "a", prev });
    assert.notEqual(c.type, "kiss");
    prev = c;
  }
  prev = null;
  for (let i = 0; i < 400; i++) {
    const c = nextCard({ settings: { cats: ["chicas"] }, players: ids, names, hostId: "a", prev });
    if (c.type === "kiss") k++;
    prev = c;
  }
  assert.ok(k > 5);
});

test("listas de Ama: Solo chicas no incluye a alguien presente, Fiesta sí", async () => {
  const { NUNCA_LISTA } = await import("../js/lista.js");
  const present = new Set(NUNCA_LISTA.filter((i) => i.p).map((i) => i.t));
  assert.ok(present.size > 10);
  const seen = { chicas: 0, fiesta: 0 };
  for (const cat of ["chicas", "fiesta"]) {
    let prev = null;
    for (let i = 0; i < 1500; i++) {
      const c = nextCard({ settings: { cats: [cat], games: ["nunca"] }, players: ids, names, hostId: "a", prev });
      if (present.has(c.text)) seen[cat]++;
      prev = c;
    }
  }
  assert.equal(seen.chicas, 0);
  assert.ok(seen.fiesta > 0);
});
