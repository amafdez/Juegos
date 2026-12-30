# Juegos

- `vota-por-el-mas/`: juego de votación para celular.
- `bingo-disco/`: bingo de misiones para salir con las amigas. Cada una tacha en su teléfono y el ranking de la noche se comparte por Firebase (`rooms/bingo-disco-AAAAMMDD`, la noche cambia a las 12 del día). "No pelear" sale en todas las cartillas (lista `ALWAYS`). Las misiones se editan en la lista `MISSIONS` de `bingo-disco/index.html`.
- `mix-de-carrete/`: mix de juegos para tomar (nunca nunca, vota por el más, verdad o reto, espalda contra espalda, regala o toma, canciones, el siete).
- `hombres-lobo/`: cartas para jugar a los hombres lobo. Quien narra crea la sala, elige las cartas, ve a quién despertar y marca lo que elige cada uno; la app lleva la cuenta y dice quién murió. El resto ve su carta explicada y vota en su celular. Los textos están en `js/roles.js` y el orden de la noche en `js/motor.js`. Usa `store.js` y `logic.js` del Mix. Tiene su propio sistema de diseño, en `hombres-lobo/DISENO.md`.

El menú está en `index.html`. Cada juego usa el mismo proyecto de Firebase y la misma regla `rooms/$code`.

## Diseño

Salvo Hombres lobo, todo el estilo común está en `shared/`: `estilo.css` (paleta, tipografía, botones, pantallas), `formas.js` (las formas difusas con grano, `<forma-difusa>`), `ui.js` (piezas que usan Vota y Mix) y `fonts/`.

- Paleta: rosa, lila, mostaza, crema, azul, guinda, oliva, bosque y terracota sobre papel. Cada tarjeta es de un color plano con su texto legible (clases `c-*`).
- Formas: `orbes` es Vota, `cinta` es Mix, `bola` es Bingo, `ondas` son las canciones. El color y la forma de cada carta del Mix están en `LOOK`, en `mix-de-carrete/js/app.js`.
- Tipografía: DM Serif Display para títulos, preguntas y nombres; DM Sans para lo demás. Son de Google Fonts, con licencia libre, y van dentro del repositorio.
- Sin emojis ni íconos, salvo la casa del Mix. Las animaciones se apagan con "reducir movimiento".

Los archivos se piden con `?v=2`. Si cambias código en `shared/` o en `js/` (no solo textos), sube ese número en todos lados para que ningún celular mezcle archivos viejos con nuevos: `grep -rl "?v=2" --include=*.html --include=*.js . | xargs sed -i "s/?v=2/?v=3/g"`.
