// Pared de espejos: llena .mirror con placas que se dan vuelta al pasar el dedo o el mouse.
(function () {
  const TONES = ["#c9cdd8", "#d6d9e2", "#c3c8d4", "#dfe1e8", "#cfd2dc", "#e6d3de", "#d3d6e0", "#ecc3d5"];
  window.espejo = function (box, size) {
    const w = box.clientWidth, ht = box.clientHeight;
    if (!w || !ht) return;
    const cols = Math.max(4, Math.round(w / size));
    const rows = Math.ceil(ht / (w / cols));
    box.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    box.style.gridAutoRows = `${(w - 2 * (cols - 1)) / cols}px`;
    const tiles = [];
    for (let i = 0; i < cols * rows; i++) {
      const t = document.createElement("i");
      t.style.setProperty("--c", TONES[(i * 7 + ((i / cols) | 0) * 5 + ((i * i) % 11)) % TONES.length]);
      t.style.setProperty("--d", (i % cols) + ((i / cols) | 0));
      tiles.push(t);
    }
    box.replaceChildren(...tiles);
    const host = box.parentElement;
    if (host.dataset.espejo) return;
    host.dataset.espejo = "1";
    host.addEventListener("pointermove", flip);
    host.addEventListener("pointerdown", flip);
    function flip(e) {
      const r = box.getBoundingClientRect();
      const n = getComputedStyle(box).gridTemplateColumns.split(" ").length;
      const side = r.width / n;
      const t = box.children[((e.clientY - r.top) / side | 0) * n + ((e.clientX - r.left) / side | 0)];
      if (!t || t.classList.contains("flip")) return;
      t.classList.add("flip");
      setTimeout(() => t.classList.remove("flip"), 600);
    }
  };
})();
