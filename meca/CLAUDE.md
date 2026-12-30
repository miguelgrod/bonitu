# Meca

Juego de mecanografía para niños, para que ganen velocidad con el teclado.
Una frase avanza como una marquesina de derecha a izquierda, bloque a bloque, y
hay que teclearla antes de que sus letras entren en la tubería de la izquierda.
Se publicará en bonitu.es/meca/. No comparte código con Bonitu Plays.

## Reglas del juego (pedidas por Miguel el 2026-12-30)

- Letra acertada: **+1 punto**. Letra fallada: **−1 punto** y un error. En
  los dos casos se pasa a la letra siguiente (el error no bloquea).
- Cada frase completa es un **nivel de velocidad**: **+100 puntos** y la
  velocidad se multiplica por `FACTOR_VELOCIDAD`.
- Se pierde si una letra sin teclear entra en la tubería (no se sigue el ritmo)
  o al llegar a **20 errores** en toda la partida.
- La puntuación puede ser negativa: se aplica la regla tal cual, sin mínimo.

Decisiones mías, no pedidas, que Miguel puede cambiar:

- No distingue mayúsculas, tildes ni diéresis (á = a, ü = u), porque las teclas
  muertas cuestan a los niños. La ñ sí cuenta como letra propia.
- Solo se puede teclear la letra que toca cuando ya es visible en la pista.
- Cada frase nueva entra por la derecha, así que el margen se recupera en cada
  nivel. Lo que acaba ganando es la velocidad, que sube en cada nivel.
- Frases por tramos: fáciles en los niveles 1–3, medias en 4–7 y difíciles a
  partir del 8 (`js/frases.js`).
- La mejor marca se guarda solo en el navegador (`localStorage`, clave
  `meca:record`). **No hay servidor, clasificación ni recogida de datos.** Si
  algún día se quiere una clasificación, ojo: el público son menores (ver Legal
  en `docs/BONITU-PLAYS.md`).

## Archivos

```
index.html      Pantallas (inicio, pausa, fin), marcador, pista y protagonista (SVG inline)
css/styles.css  Estética de plataformas retro, en la línea de 3 en Raya y Ahorcado de Bonitu Plays
js/frases.js    Banco de frases: window.MecaFrases = { faciles, medias, dificiles }
js/app.js       Lógica: bucle de animación, entrada, puntuación, sonido
```

Los ajustes están como constantes al principio de `js/app.js`:
`VELOCIDAD_INICIAL` (0,8 letras/s), `FACTOR_VELOCIDAD` (×1,12 por nivel),
`PUNTOS_NIVEL`, `MAX_ERRORES`, `CELDAS_HORIZONTAL`/`CELDAS_VERTICAL` (bloques
visibles en la pista) y `LIMITE` (ancho de la tubería).

## Cómo funciona por dentro

- **Todo se mide en celdas** (una celda = un bloque de letra), no en píxeles.
  `medir()` calcula los px de una celda a partir del ancho de la pista y fija
  `--celda` en CSS. Así el ritmo es el mismo en cualquier pantalla.
- `frase.offset` es la posición (en celdas) de su primera letra; el bucle le
  resta `velocidad × dt`. Se pierde cuando el centro de la letra que toca pasa
  de `LIMITE`.
- **La entrada se lee del evento `input`** de un `<input>` invisible
  (`#teclado`), no de `keydown`. Así funcionan las teclas muertas de las tildes
  (llegan como composición) y los teclados de móvil. No cambies a `keydown`.
- El sonido se sintetiza con Web Audio; no hay archivos de audio.
- No hay atajos con letras (por ejemplo, M para silenciar), porque todas las
  letras son jugadas. Escape pausa. Cambiar de pestaña o de ventana, también.

## Convenciones

- Sin build ni dependencias; scripts clásicos (funciona con doble clic).
  La única dependencia externa es Press Start 2P de Google Fonts.
- **Press Start 2P no tiene mayúsculas con tilde** (sale «RéCORD»). Evita
  textos en mayúsculas con tilde: por eso el marcador dice «MEJOR».
- Diseño de plataformas genérico (nubes, colinas, ladrillos, tuberías,
  monedas, bloques) con un protagonista pixelado propio. No uses personajes ni
  imágenes de Nintendo.
- Commits con el prefijo `Meca: …`.

## Probar

- `python3 -m http.server 8080` desde la raíz del repo y abrir
  http://localhost:8080/meca/, o abrir `index.html` con doble clic.
- Probado el 2026-12-30 con Chrome headless y partidas simuladas: avance,
  aciertos, errores, subida de nivel, las dos formas de perder y el diseño a
  500 px. **No se ha jugado a mano.** En headless, `requestAnimationFrame` no
  avanza con `--virtual-time-budget`; para las capturas se sustituyó por
  `setTimeout` en una copia de la página.
- Pensado para teclado físico. En móvil funciona, pero el teclado virtual
  puede tapar la pista.
