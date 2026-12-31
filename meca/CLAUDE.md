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
- La mejor marca personal ("MEJOR" en el marcador) se guarda en el navegador
  (`localStorage`, clave `meca:record`).

## Clasificación pública (pedida por Miguel el 2026-12-30)

Meca tiene **su propia clasificación y su propia puntuación, independientes de
las de Bonitu Plays**: tabla `meca_scores` en el mismo proyecto de Supabase
(`hhhitgcolifdlbrnfthz`). **Nunca la mezcles con la tabla `scores` del
trivial.**

- En la pantalla final: nombre o alias (20 caracteres como máximo). El
  formulario solo aparece con más de 0 puntos y se puede guardar una vez por
  partida. **No hay casilla de adulto**: Miguel pidió quitarla el 2026-12-31
  (en Bonitu Plays sí la hay). No la vuelvas a poner sin preguntar.
- Al guardar se redirige a `clasificacion/#<id>` (pedido por Miguel el
  2026-12-31), que resalta esa fila o avisa si no entra entre las 100 mejores.
- La pantalla final muestra el top 10 del mes (`created_at >= día 1`). El
  nombre se pinta con `textContent`, nunca como HTML.
- El último nombre usado se recuerda en `localStorage` (`meca:nombre`).
- **Página `clasificacion/`** (bonitu.es/meca/clasificacion/, sin tilde en la
  URL): las 100 mejores puntuaciones **de todos los tiempos; no se reinicia cada
  mes** (lo pidió Miguel). Se enlaza desde la pantalla de inicio. La pantalla
  final del juego, en cambio, muestra el top 10 del mes.
- El acceso a Supabase está en `js/supabase.js` (`window.MecaClasificacion`,
  con `leer({ desde, limite })` y `guardar(nombre, puntos, nivel)`), compartido
  por el juego y la página. La clave es la pública (rol `anon`), igual que en
  `js/engine.js`.

SQL de la tabla (lo ejecuta Miguel en Supabase; Claude no tiene acceso):

```sql
create table public.meca_scores (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 20),
  score integer not null,
  level integer not null,
  created_at timestamptz not null default now()
);
alter table public.meca_scores enable row level security;
create policy "leer" on public.meca_scores for select to anon using (true);
create policy "insertar" on public.meca_scores for insert to anon with check (true);
```

Limitaciones conocidas: cualquiera puede insertar puntuaciones inventadas (la
clave anon está en el navegador) y no hay moderación de nombres. Es el mismo
riesgo que en Bonitu Plays. La política de privacidad de bonitu.es cubre
"nombre y puntuación del marcador", con 24 meses de conservación, y eso
también se aplica a esta tabla.

## Archivos

```
index.html      Pantallas (inicio, pausa, fin con clasificación), marcador, pista y protagonista (SVG inline)
css/styles.css  Estética de plataformas retro, en la línea de 3 en Raya y Ahorcado de Bonitu Plays
js/frases.js    Banco de frases: window.MecaFrases = { faciles, medias, dificiles }
js/supabase.js  Acceso a la tabla meca_scores: window.MecaClasificacion
js/app.js       Lógica: bucle de animación, entrada, puntuación, sonido, guardado en la clasificación
js/clasificacion.js        Lógica de la página de clasificación
clasificacion/index.html   Página de clasificación de todos los tiempos (usa ../css y ../js)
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
  Servicios externos: Press Start 2P de Google Fonts y Supabase (clasificación).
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
