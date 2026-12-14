# Bonitu Plays — arquitectura

Trivial educativo para niños de 5 a 8 años, en bonitu.es. Interfaz en español
(es-ES). Una partida recorre **8 niveles seguidos**. Al final, el jugador puede
guardar su puntuación en una clasificación mensual.

## Archivos

```
index.html                 SPA: todas las pantallas son <div class="screen">; debug panel inline al final
css/base.css               Estilos compartidos y keyframes (twinkle, bounce-in, float, pulse, shake…)
js/engine.js               Motor: estado, timer, audio, enrutado de pantallas, puntuación, Supabase
js/levels/
  math.js                  🚀 Matemáticas: cohete a la luna, 10 sumas
  frases_traduccion.js     Banco de 50 frases para english.js (se carga antes)
  english.js               🇬🇧 Inglés: subir el Big Ben, 10 traducciones
  flags.js                 🌍 Banderas: biplano, banco de 70 banderas
  patterns.js              🐧 Series: pingüino bajo el agua, secuencias numéricas en 3 tramos
  memory.js                🎴 Memoria: rejilla 4×4, encontrar 3 parejas (🌈 🦄 🐄)
  disney.js                ✨ Personajes: 20 s para ver la rejilla, luego adivinar dónde estaba un personaje (3 rondas, 5 intentos)
  tictac.js                ❌ 3 en Raya: Mario contra Bowser, al mejor de 5, la IA sube de dificultad
  hangman.js               🔤 Ahorcado: Mario hacia la lava, máx. 6 fallos, 10 categorías
src/                       bg-music.mp3 (8,5 MB), bg-image.webp, mario/bowser.webp,
                           personajes-memoria/*.webp (16 personajes de disney.js)
```

## Orden de los niveles: hay que tocar tres sitios

El orden está fijo y se define en **tres sitios que deben coincidir**:

1. `Engine.init([...])` en `index.html`: registra los niveles.
2. `state.playlist` en `startGame()` de [js/engine.js](../js/engine.js), cerca de la
   línea 547: lo usa el botón "siguiente" de la pantalla de resultado.
3. `nextLevelId` de cada nivel: lo usa `showLevelComplete()`.

Orden actual: `math → english → flags → patterns → memory → disney → tictac → hangman`.
El bug de `c5321aa` (memory apuntaba a tictac y se saltaba disney) vino de
desincronizar 2 y 3. El comentario de `state.playlist` dice "shuffled", pero no
se baraja.

## Contrato de un nivel

Cada `js/levels/*.js` define una constante global (`MathLevel`, `DisneyLevel`…).
Los scripts son clásicos, no módulos ES. La documentación de referencia es la
cabecera de `engine.js`:

```js
{
  id, name, nextLevelId,            // nextLevelId: null en el último
  winTitle, loseTitle, winMessage, levelIntroMessage,
  answerClass,                      // clase CSS de los botones de respuesta
  mount(),                          // una vez al registrar: inyecta su <style>
  applyTheme(),                     // clase de tema + widget de progreso en #game-sidebar
  buildDots(), setProgress(qNum, total),
  generateQuestions(),              // 10 preguntas (TOTAL_Q)
  renderCard(q, idx),               // pinta #q-content
  onResult(won, score),             // animación en #result-level-extra
}
```

El CSS de cada nivel va en un `<style>` que inyecta `mount()`. Las clases de
tema se ponen en `#screen-game` desde `applyTheme()`. **Si un nivel nuevo añade
una clase de tema, añádela a la lista de `classList.remove(...)` de
`startLevel()` en `engine.js`** (línea 192: `mem-theme`, `dis-theme`,
`ttt-theme`, `hang-theme`). Si no, el tema se arrastra al nivel siguiente y al
saltar niveles con el debug panel (`069d975`). Lo mismo pasa con cualquier
elemento que un nivel inserte **fuera de `#q-card`** (escenarios, el subtítulo
`mem-hint` de memoria): el nivel siguiente solo vacía `#q-card`, así que su id
tiene que estar en la lista de elementos que `startLevel()` elimina.

**Niveles que se salen del flujo estándar** de 10 preguntas con timer:
`memory`, `disney`, `tictac` y `hangman`. Ponen `Engine.state.answered = true`
para que no corra el timer, gestionan sus rondas y cierran el nivel con su
propia función (`_winGame()` en memory y disney, `_finishLevel()` en tictac),
que rellena la pantalla de resultado y suma `state.totalStars`.

## Puntuación (flujo estándar)

- 10 preguntas, 30 s cada una. Anillo SVG: cian > 15 s, amarillo 8–15 s, rojo < 8 s.
- Puntos por acierto: `max(10, 100 − (30 − timeLeft) × 2)`, así que un nivel da 1000 como máximo.
- Pasa el nivel con ≥ 8/10. Estrellas: 3 si pasa, 2 con ≥ 7, 1 con ≥ 4 y 0 con menos.
- Pantalla de mitad (`screen-midpoint`) al llegar a la pregunta 5.
- Ahorcado: `SCORE_TABLE = [1000, 950, 880, 780, 650, 500, 200]` según fallos.
- 3 en Raya: gana quien llegue antes a 3 victorias, con un máximo de 5 partidas.
- Disney: gana con ≥ 2 de 3 rondas.

Pantallas: `home → game ⇄ midpoint → result → level-complete → … → all-complete → leaderboard`.

## Servicios externos

| Servicio | Dónde | Notas |
|---|---|---|
| Supabase (`hhhitgcolifdlbrnfthz`) | `engine.js`, `_fetchScores` y `_persistScore` | Tabla `scores` (name, score, stars, created_at). `fetch()` directo, sin SDK. La clasificación filtra por el mes actual (100 como máximo) |
| GA4 `G-CKDYZFS8QX` + GTM `GTM-MJSSPKF5` | `<head>` de `index.html` | — |
| Cookiebot `ac832a5e-…` | `<head>` de `index.html` | `data-blockingmode="auto"` |
| Google Fonts | `index.html` | Nunito; Press Start 2P solo en 3 en Raya |

## Audio

Hay un único `<audio>` de música (volumen 0,35, en bucle) desde `0ec6168`; antes
sonaba duplicada. Los efectos se sintetizan con Web Audio (`playCorrect`,
`playWrong`, `playLaunch`, `playStars`). La música arranca con la primera
interacción del usuario.

## Debug panel

Se activa con `?debug=bonitu` en la URL y se abre con la tecla `` ` ``. Permite
saltar a cualquier nivel, ir al resultado (`Engine.skipToResult(win)`) y a la
pantalla de mitad.

## Diseño

- Responsive con `clamp()` y unidades `vw`. Hay que probar en móvil, tablet, TV 1080p y 4K
  (`7cc0a50`, `07c3ef1`).
- Paleta: fondos `#050a1a` / `#0d1940` / `#1a2b5e`; acentos cian `#4ecdc4`,
  oro `#ffd700`, rojo `#ff6b6b` y verde `#2ecc71`.
- Fondo de estrellas: `buildStars()` crea 80 divs.

## Legal

- Público infantil. El límite del RGPD (art. 8, España) son 14 años. En la home
  hay una casilla obligatoria, "Soy adulto acompañando a un menor".
- Las puntuaciones se guardan 24 meses.
- Páginas: `aviso-legal.html`, `privacidad.html`, `cookies.html`. Contacto:
  bonitu@garciarodriguez.net.
- El modal de instrucciones de la home describe los 8 niveles. Actualízalo si
  cambian.

## Checklist para añadir un nivel

1. Crear `js/levels/<id>.js` cumpliendo el contrato.
2. Añadir `<script src>` en `index.html` antes del bloque de `Engine.init`.
3. Añadirlo a `Engine.init([...])`, a `state.playlist` en `engine.js` y encadenar
   los `nextLevelId` (el anterior apunta al nuevo, el nuevo al siguiente).
4. Si tiene clase de tema o inserta elementos fuera de `#q-card`, añadirlos a la
   limpieza de `startLevel()`.
5. Actualizar el modal de instrucciones de la home (`#modal` en `index.html`) y este documento.
6. Probar en local una partida completa y con `?debug=bonitu`.
