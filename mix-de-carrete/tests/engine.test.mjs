import test from "node:test";
import assert from "node:assert/strict";
import { nextCard, SHARE } from "../js/engine.js";

const ids = ["a", "b", "c", "d", "e"];
const names = { a: "Ama", b: "Sofi", c: "Cata", d: "Javi", e: "Fran" };

test("nextCard: frecuencias cercanas a lo definido, sin repetir juego seguido ni marcadores sueltos", () => {
  let prev = null;
  const used = {};
  const cnt = {};
  const N = 3000;
  for (let i = 0; i < N; i++) {
    const c = nextCard({ settings: { cats: ["chicas", "fiesta", "primos"], nunca: 5, vota: 5 }, players: ids, names, lastId: "e", hostId: "a", prev, used });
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

test("nextCard: respeta los juegos elegidos y las series", () => {
  let prev = null;
  for (let i = 0; i < 40; i++) {
    const c = nextCard({ settings: { games: ["nunca", "toma"], nunca: 5 }, players: ids, names, hostId: "a", prev });
    assert.ok(["nunca", "toma"].includes(c.type));
    if (prev && prev.total && prev.n < prev.total) assert.equal(c.type, "nunca");
    prev = c;
  }
});
