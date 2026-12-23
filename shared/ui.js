// Piezas de interfaz que comparten Vota por el más y Mix de carrete.

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "vars") for (const [n, val] of Object.entries(v)) el.style.setProperty(n, val);
    else if (k.startsWith("on")) el[k] = v; // como propiedad, para que morph pueda copiarla
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(3)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// Actualiza un nodo en su lugar en vez de reemplazarlo. Así un voto ajeno no borra el botón que alguien está
// tocando ni repite las animaciones.
export function morph(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return a.replaceWith(b);
  if (a.nodeType === 3) {
    if (a.data !== b.data) a.data = b.data;
    return;
  }
  a.onclick = b.onclick;
  for (const { name } of [...a.attributes]) if (name !== "open" && !b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  morphKids(a, [...b.childNodes]);
}
export function morphKids(a, next) {
  const cur = [...a.childNodes];
  next.forEach((n, i) => (cur[i] ? morph(cur[i], n) : a.append(n)));
  cur.slice(next.length).forEach((n) => n.remove());
}

// Texto encerrado con un trazo de labial.
const NS = "http://www.w3.org/2000/svg";
export function ringed(text, { draws = false, wait = "" } = {}) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "ring" + (draws ? " draws" : ""));
  svg.setAttribute("viewBox", "0 0 200 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  if (wait) svg.style.setProperty("--wait", wait);
  const path = document.createElementNS(NS, "path");
  path.setAttribute("pathLength", "1");
  path.setAttribute("d", RING);
  svg.append(path);
  return h("span", { class: "ringed" }, text, svg);
}
export const RING = "M158 12C112-3 40 1 14 30-8 56 22 90 88 95c62 4 108-16 107-48C194 16 142 3 84 8";

// Mientras más corto el texto, más grande la letra. Una palabra muy larga también la achica, para que no se corte.
export function sizeFor(text) {
  const long = Math.max(...text.split(/\s+/).map((w) => w.length));
  const n = text.length;
  if (n <= 16 && long <= 8) return "t0";
  if (n <= 38 && long <= 10) return "t1";
  if (n <= 75 && long <= 13) return "t2";
  if (n <= 130) return "t3";
  return "t4";
}
export const nameSize = (name) => (name.length <= 5 ? "n1" : name.length <= 7 ? "n2" : name.length <= 10 ? "n3" : "n4");

export const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
