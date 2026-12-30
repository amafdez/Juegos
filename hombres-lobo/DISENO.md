# Sistema de diseño de Hombres lobo

Es independiente de `shared/`: este juego es de secretos y de cuento viejo, no de carrete.

**Idea:** una xilografía. Todo parece tallado en una sola plancha de madera e impreso con tres tintas.

**Color** (variables en `lobos.css`)
- `--negro` es la tinta y el fondo de todas las pantallas. La noche es la del cuento: se juega con la luz prendida y los ojos cerrados.
- `--hueso` es lo tallado: texto y dibujos.
- `--sangre` es el único acento: ojos de lobo, ventanas encendidas y a quién le toca despertar. Un solo rojo por dibujo.
- Las cartas no llevan color por bando, para que nadie reconozca una carta de reojo.
- Elegido = impreso al revés (fondo hueso, tinta negra).

**Letra:** Grenze Gotisch para títulos y nombres de cartas. Alegreya Sans para lo demás: textos, botones, nombres de personas y el código de la sala (en gótica, la A y la N se confunden). Nada bajo 16 px.

**Forma:** bloques de borde cortado a mano (`--corte`). Sin píldoras, esquinas redondas, sombras ni degradados.

**Grabados** (`js/grabados.js`): SVG propios, uno por carta, frontales y de siluetas grandes. `grabado()` lleva rayos y borde tallado; `vineta()` es la versión chica. Para una carta nueva, dibuja en un cuadro de -100 a 100 con `N`, `H` y un solo `R`.

**Movimiento:** solo el cielo de quien narra. De noche, la luna cruza a medida que avanzan los turnos; de día sale el sol.
