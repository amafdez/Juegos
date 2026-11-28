# Mix de carrete

Mix de juegos para tomar sobre una sala con código de 4 letras. El host elige quién pasa las cartas (él o al azar entre celulares), los juegos incluidos, cuántas frases seguidas de Nunca nunca y Vota por el más (5, 10, 15) y las categorías (Solo chicas, Fiesta, Primos; Primos sin temas sexuales). Cada carta tiene un "?" con las reglas.

## Frecuencia

`SHARE` en `js/engine.js` define qué porcentaje de las cartas es de cada juego: cartas de grupo 28, Nunca nunca 13, Vota 13, especiales 10, Verdad o reto 9, pregunta secreta 8, Regala o toma 6, Espalda contra espalda 6, Canciones 4, El siete 3. Nunca nunca y Vota duran varias cartas seguidas, así que su probabilidad de salir se ajusta por el largo de la serie. Además: nunca el mismo juego dos veces seguidas, descansos mínimos para los juegos largos (canciones, el siete) y como mucho 3 cartas seguidas sin una de grupo o especial.

## Agregar contenido

`js/cards.js`: frases de Nunca nunca, verdades, retos, preguntas de espalda y secretas, cartas de regala y de grupo, canciones. Vota por el más usa `js/questions.js`. Las frases con `{target}` o `{last}` se reemplazan por un nombre.

Usa `rooms/$code` con `kind: "mix"`, así que no necesita reglas nuevas en Firebase.

```
node --test tests/engine.test.mjs
```
