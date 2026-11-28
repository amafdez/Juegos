# Mix de carrete

Mix de juegos para tomar sobre una sala con código de 4 letras. Los códigos son palabras de 4 letras. El host elige quién pasa las cartas (él o al azar entre celulares), los juegos incluidos y las categorías (Solo chicas, Fiesta, Primos; Primos sin temas sexuales). Cada carta tiene un "?" con las reglas y un ícono de casa para terminar la partida (host) o salir (resto). Quien controla la carta puede pedir otra frase o pregunta, o cerrar la carta y pasar a la siguiente. Vota por el más se vota desde todos los celulares y la persona más votada toma de 1 a 3 tragos. En Espalda contra espalda, "Comenzar" muestra la primera pregunta, tocar la tarjeta cambia de pregunta y "Listo" pasa de ronda.

## Frecuencia

`SHARE` en `js/engine.js` define qué porcentaje de las cartas es de cada juego: cartas de grupo 24, Nunca nunca 11, especiales 10, Verdad o reto 9, Vota 9, Kiss list 8, pregunta secreta 8, Espalda contra espalda 6, Regala o toma 5, Canciones 5, El siete 5. Nunca nunca y Vota se quedan en pantalla hasta que quien controla pasa de carta, y cada aparición cuenta como una carta. Además: nunca el mismo juego dos veces seguidas, descansos mínimos para los juegos largos (canciones, el siete) y como mucho 3 cartas seguidas sin una de grupo o especial.

## Agregar contenido

`js/lista.js`: tus listas tal cual (Yo nunca y Kiss list). En Nunca nunca, Solo chicas deja fuera las frases marcadas con `"p": true` (las que mencionan a alguien presente); Fiesta tiene todas. Kiss list sale en Solo chicas y Fiesta. `js/cards.js`: frases de Nunca nunca, verdades, retos, preguntas de espalda y secretas, cartas de regala y de grupo, canciones. Vota por el más usa `js/questions.js`. Las frases con `{target}` o `{last}` se reemplazan por un nombre.

Usa `rooms/$code` con `kind: "mix"`, así que no necesita reglas nuevas en Firebase.

```
node --test tests/engine.test.mjs
```
