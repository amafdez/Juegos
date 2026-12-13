# Juegos

- `vota-por-el-mas/`: juego de votación para celular.
- `bingo-disco/`: bingo de misiones para salir con las amigas. Cada una tacha en su teléfono y el ranking de la noche se comparte por Firebase (`rooms/bingo-disco-AAAAMMDD`, la noche cambia a las 12 del día). "No pelear" sale en todas las cartillas (lista `ALWAYS`). Las misiones se editan en la lista `MISSIONS` de `bingo-disco/index.html`.
- `mix-de-carrete/`: mix de juegos para tomar (nunca nunca, vota por el más, verdad o reto, espalda contra espalda, regala o toma, canciones, el siete).

El menú está en `index.html`. Cada juego usa el mismo proyecto de Firebase y la misma regla `rooms/$code`.
