// <forma-difusa>: formas difusas con grano, dibujadas con WebGL.
//   tipo:    orbes | cinta | bola | ondas
//   colores: fondo y hasta 4 colores, separados por coma
//   viva:    se mueve lento mientras está a la vista
//   entra:   crece una vez al aparecer
//   semilla: número que cambia la composición
// Todas comparten un solo contexto WebGL y copian el resultado a su propio canvas. Sin WebGL queda un degradado CSS.
(function () {
  const TIPOS = ["orbes", "cinta", "bola", "ondas"];
  const FRAG = `
precision highp float;
uniform vec2 res; uniform float t, tipo, seed, grow; uniform vec3 bg, a, b, c, d;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 center;
// Disco con un borde nítido y el opuesto difuso, como aerógrafo.
float orb(vec2 p, vec2 o, float r, float ang, float g){
  vec2 v = p - o; float l = length(v);
  float s = mix(.012, .62, smoothstep(-.5, 1., dot(v / max(l, .001), vec2(cos(ang), sin(ang))))) * r;
  return 1. - smoothstep(r - s, r + s, l + (g - .5) * s * .9);
}
void main(){
  vec2 px = gl_FragCoord.xy; float m = min(res.x, res.y); float land = step(res.y * 1.05, res.x);
  vec2 p = (px - res * .5) / m * 2.;
  float g = hash(px), g2 = hash(px + 71.7);
  vec3 col = bg;
  float s1 = sin(seed * 12.9), s2 = cos(seed * 7.3);
  if (tipo < .5) {
    p -= mix(vec2(0., .12), vec2(res.x / m * .5, 0.), land);
    col = mix(col, d, .75 * (1. - smoothstep(.2, 1.7, length(p - vec2(1.1, 1.2)) + (g - .5) * .25)));
    vec2 o1 = vec2(-.26 + .08 * s1 + .05 * sin(t * .5), .3 + .06 * s2 + .06 * cos(t * .4));
    vec2 o2 = vec2(.34 + .05 * sin(t * .37 + 2.), -.32 - .06 * s1 + .06 * cos(t * .45 + 1.));
    float k1 = orb(p, o1, .6 * grow, .7 + s2 * .7 + .3 * sin(t * .3), g);
    float k2 = orb(p, o2, .5 * grow, 3.9 + s1 * .7 + .3 * cos(t * .33), g2);
    col = mix(col, mix(a, c, smoothstep(-.1, .8, p.y - o1.y + p.x * .4) * .6), k1);
    col = mix(col, b, k2 * .94);
  } else if (tipo < 1.5) {
    p -= mix(vec2(.1, 0.), vec2(res.x / m * .48, 0.), land);
    float y = p.y * 1.25;
    float cx = .42 * sin(y * 1.9 + s1 * 2. + t * .35) + .14 * sin(y * 3.7 + t * .5 + s2);
    float dx = (.42 * 1.9 * cos(y * 1.9 + s1 * 2. + t * .35) + .14 * 3.7 * cos(y * 3.7 + t * .5 + s2)) * 1.25;
    float w = .3 + .13 * sin(y * 1.4 + 1. + t * .3);
    float q = (p.x - cx) / sqrt(1. + dx * dx * .55) / w / max(grow, .001);
    float side = q > 0. ? mix(.2, .95, .5 + .5 * sin(y * 1.6 + 2.)) : mix(.95, .2, .5 + .5 * sin(y * 1.6 + 2.));
    float k = 1. - smoothstep(1. - side, 1. + side * .7, abs(q) + (g - .5) * side * .8);
    float u = clamp(.5 - y * .34 + q * .1 + (g2 - .5) * .12, 0., 1.);
    vec3 r = u < .42 ? mix(a, b, smoothstep(.1, .42, u)) : u < .7 ? mix(b, c, (u - .42) / .28) : mix(c, d, (u - .7) / .3);
    col = mix(col, r, k);
  } else if (tipo < 2.5) {
    p -= mix(vec2(0., .1), vec2(res.x / m * .52, 0.), land);
    float R = .82 * grow; float l = length(p);
    col = mix(col, a, .7 * (1. - smoothstep(R * .7, R * 1.75, l + (g - .5) * .4)));
    if (l < R) {
      vec3 n = vec3(p, sqrt(R * R - l * l)) / R;
      float lat = asin(n.y), rows = 15., row = floor((lat / 3.14159 + .5) * rows);
      float ring = cos(((row + .5) / rows - .5) * 3.14159);
      float cnt = max(4., floor(ring * 30.));
      float lon = atan(n.x, n.z) + t * .16;
      float cel = floor(lon / 6.28318 * cnt);
      vec2 f = vec2(fract(lon / 6.28318 * cnt), fract((lat / 3.14159 + .5) * rows)) - .5;
      float h = hash(vec2(mod(cel, cnt), row) + seed);
      float lit = clamp(dot(n, normalize(vec3(-.5, .65, .6))), 0., 1.);
      float tw = .5 + .5 * sin(t * 1.3 + h * 40.);
      float br = clamp(lit * .85 + (h - .5) * .5 + tw * .18, .06, 1.);
      float e = max(abs(f.x), abs(f.y));
      float k = 1. - smoothstep(.3 + .17 * br, .36 + .17 * br, e + (g - .5) * .08);
      vec3 tile = mix(b, c, smoothstep(.2, .7, br)); tile = mix(tile, d, smoothstep(.72, 1., br));
      col = mix(mix(bg, a, .35), tile, k * smoothstep(0., .3, n.z) * mix(.55, 1., br));
    }
  } else {
    p -= mix(vec2(0., .15), vec2(res.x / m * .5, 0.), land);
    float x = p.x * 1.05, n = 17.; float id = floor((x + 1.) * .5 * n); float f = fract((x + 1.) * .5 * n) - .5;
    float xc = (id + .5) / n * 2. - 1.;
    float amp = (.16 + .62 * abs(sin(xc * 3.1 + seed) * cos(xc * 1.7 + seed * 2.)) + .08 * sin(t * 2.2 + id * .9)) * grow * (1. - xc * xc * .75);
    float v = smoothstep(amp + .22, amp - .3, abs(p.y) + (g - .5) * .35);
    float bar = 1. - smoothstep(.2, .46, abs(f) + (g2 - .5) * .1);
    if (abs(x) < 1.) col = mix(col, mix(mix(a, b, smoothstep(-.9, .2, xc)), c, smoothstep(.1, .9, xc)), v * bar);
  }
  col += (g - .5) * .075;
  gl_FragColor = vec4(col, 1.);
}`;

  let gl, cv, loc;
  function setup() {
    if (cv && !(gl && gl.isContextLost())) return gl;
    cv = document.createElement("canvas");
    gl = cv.getContext("webgl", { preserveDrawingBuffer: true, antialias: false });
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, "attribute vec2 v;void main(){gl_Position=vec4(v,0.,1.);}"));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(pr)); return (gl = null); }
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(pr, "v");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const L = {};
    loc = (n) => (n in L ? L[n] : (L[n] = gl.getUniformLocation(pr, n)));
    return gl;
  }
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const quiet = matchMedia("(prefers-reduced-motion: reduce)");

  const alive = new Set();
  let raf = 0, last = 0;
  function loop(now) {
    raf = 0;
    if (now - last > 30) { last = now; alive.forEach((el) => el.tick(now)); }
    if (alive.size) raf = requestAnimationFrame(loop);
  }
  const wake = (el) => { alive.add(el); if (!raf) raf = requestAnimationFrame(loop); };

  class FormaDifusa extends HTMLElement {
    static observedAttributes = ["tipo", "colores", "semilla"];
    connectedCallback() {
      if (!this.shadowRoot) {
        this.attachShadow({ mode: "open" }).innerHTML = "<style>:host{display:block;position:absolute;inset:0;overflow:hidden;pointer-events:none}canvas{display:block;width:100%;height:100%}</style><canvas></canvas>";
        this.setAttribute("aria-hidden", "true");
      }
      this.canvas = this.shadowRoot.querySelector("canvas");
      this.t0 = performance.now();
      this.seen = true;
      this.size = new ResizeObserver(() => this.draw(performance.now()));
      this.size.observe(this);
      this.view = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; if (this.seen && this.moving) wake(this); });
      this.view.observe(this);
      if (this.moving) wake(this);
    }
    disconnectedCallback() { alive.delete(this); this.size.disconnect(); this.view.disconnect(); }
    attributeChangedCallback() { if (this.canvas) this.draw(performance.now()); }
    get moving() { return !quiet.matches && (this.hasAttribute("viva") || (this.hasAttribute("entra") && performance.now() - this.t0 < 1000)); }
    tick(now) {
      if (this.seen) this.draw(now);
      if (!this.seen || !this.moving) alive.delete(this);
    }
    draw(now) {
      const w = this.clientWidth, h = this.clientHeight;
      if (!w || !h) return;
      const pal = this.getAttribute("colores").split(",");
      if (!setup()) {
        this.style.background = `radial-gradient(circle at 65% 40%, ${pal[1]}, transparent 45%), radial-gradient(circle at 80% 70%, ${pal[2] || pal[1]}, transparent 40%), ${pal[0]}`;
        return;
      }
      // Tope de píxeles, para que se mueva fluido en celulares modestos.
      const k = Math.min(devicePixelRatio || 1, 2, Math.sqrt(700000 / (w * h)));
      const W = Math.round(w * k), H = Math.round(h * k);
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      gl.viewport(0, 0, W, H);
      const age = Math.min(1, (now - this.t0) / 900);
      const seed = Number(this.getAttribute("semilla") || 1);
      gl.uniform2f(loc("res"), W, H);
      gl.uniform1f(loc("t"), quiet.matches || !this.hasAttribute("viva") ? seed * 3 : seed * 3 + now / 1000);
      gl.uniform1f(loc("tipo"), TIPOS.indexOf(this.getAttribute("tipo")));
      gl.uniform1f(loc("seed"), seed);
      gl.uniform1f(loc("grow"), this.hasAttribute("entra") && !quiet.matches ? 1 - Math.pow(1 - age, 4) : 1);
      ["bg", "a", "b", "c", "d"].forEach((n, i) => gl.uniform3fv(loc(n), rgb(pal[i] || pal[pal.length - 1])));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.canvas.getContext("2d").drawImage(cv, 0, 0);
    }
  }
  customElements.define("forma-difusa", FormaDifusa);
})();
