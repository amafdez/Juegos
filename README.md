# Juegos

- `vota-por-el-mas/`: juego de votación para celular.
- `bingo-disco/`: bingo de misiones para salir con las amigas. Cada una tacha en su teléfono y el ranking de la noche se comparte por Firebase (`rooms/bingo-disco-AAAAMMDD`, la noche cambia a las 12 del día). "No pelear" sale en todas las cartillas (lista `ALWAYS`). Las misiones se editan en la lista `MISSIONS` de `bingo-disco/index.html`.
- `mix-de-carrete/`: mix de juegos para tomar (nunca nunca, vota por el más, verdad o reto, espalda contra espalda, regala o toma, canciones, el siete).

El menú está en `index.html`. Cada juego usa el mismo proyecto de Firebase y la misma regla `rooms/$code`.

## Diseño

Todo el estilo común está en `shared/`: `estilo.css` (colores, tipografía, botones, pantallas), `ui.js` (piezas que usan Vota y Mix), `espejo.js` (pared de espejos de la portada y Bingo) y la tipografía.

- Paleta: guinda, chicle, hielo, labial y plata. Labial es solo para la acción principal y la ganadora; el trazo de labial es la firma.
- Una sola tipografía (Astrid Grotesk Bold), sin emojis ni íconos, salvo la casa del Mix.
- Las animaciones usan solo `transform`, `opacity` y el trazo, y se apagan con "reducir movimiento".

Los archivos se piden con `?v=2`. Si cambias código en `shared/` o en `js/` (no solo textos), sube ese número en todos lados para que ningún celular mezcle archivos viejos con nuevos: `grep -rl "?v=2" --include=*.html --include=*.js . | xargs sed -i "s/?v=2/?v=3/g"`.
