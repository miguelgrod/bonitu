# Navidad Izertis

Árbol de Navidad virtual en pixel art retro 16-bit: arrastra adornos desde el panel hasta el árbol, colócalos a tu gusto y exporta el resultado como PNG para el concurso.

Es HTML, CSS y JavaScript sin frameworks ni paso de build. La única dependencia externa es la fuente [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) de Google Fonts.

## Estructura

```
index.html
css/styles.css
js/app.js               Lógica: panel, drag & drop, guardado, exportación
js/ornaments.js         Catálogo de adornos (GENERADO: no editar a mano)
js/recursos-locales.js  Copia de vídeo, árbol y adornos para descargar desde file:// (GENERADO)
Abrir Navidad Izertis.command  Doble clic (macOS) para probar en local con servidor
tools/servidor.js       Servidor local mínimo (Node, sin dependencias)
tools/build-catalog.js  Regenera js/ornaments.js
tools/nombres.json      Nombres en español y orden de las categorías
assets/background.mp4   Vídeo de fondo en bucle (7 s, 1280×720)
assets/bgmusic.mp3      Música de fondo en bucle (copia de audio/bgmusic.mp3)
assets/izertis-logo-pixel-fine.svg  Logo fijo arriba a la izquierda
assets/tree.svg         Abeto sin adornos, fondo transparente
assets/ornaments/CATEGORIA/NOMBRE.svg
assets/animadas/        Guirnaldas con luces parpadeantes (GENERADO por build-catalog.js)
```

Categorías: `classic-ornaments`, `hanging-ornaments`, `gifts`, `details`, `light-garlands`, `letters`, `numbers`, `set32-ornaments` y `set32-gifts-and-details`.

## Ejecutar en local

Basta con abrir **`index.html` con doble clic**: funciona todo, también la descarga del árbol. Para ello los scripts son clásicos (no módulos ES). Además, Chrome no deja leer archivos locales desde un `<canvas>`, así que la descarga usa `js/recursos-locales.js`, una copia del vídeo, el árbol y los adornos que genera `tools/build-catalog.js`. Ese archivo (unos 6 MB) solo se carga al pulsar «Terminar árbol» con la app abierta como archivo. Desde un servidor web no se usa, así que puedes no subirlo al publicar la app.

También puedes abrirla con un servidor local:

**En macOS, con doble clic:** abre **`Abrir Navidad Izertis.command`**. Arranca un pequeño servidor local (`tools/servidor.js`, Node sin dependencias) y abre la app en el navegador. Deja abierta la ventana de Terminal mientras la uses y ciérrala para terminar. Desde la terminal, en cualquier sistema, el equivalente es `node tools/servidor.js --abrir`. El servidor solo escucha en tu ordenador, no guarda caché (cada recarga ve los últimos cambios) y, si el puerto 8080 está ocupado, usa el siguiente libre.

**Con Visual Studio Code y Live Server**

1. Instala la extensión **Live Server** (de Ritwick Dey).
2. Abre la carpeta del proyecto en VS Code.
3. Haz clic derecho sobre `index.html` y elige **Open with Live Server** (o pulsa **Go Live** en la barra de estado).

**Sin VS Code**, desde la carpeta del proyecto:

```bash
node tools/servidor.js --abrir
# o bien
python3 -m http.server 8080    # y abre http://localhost:8080
```

Una vez publicada en un servidor web (https), la app funciona igual sin nada de esto.

## Puesta en marcha: copiar los adornos

Los SVG de los adornos están en `navidad-adornos-svg/svg/`, pero ahora mismo Dropbox los tiene como **«solo en línea»** (en el disco ocupan 0 bytes). Hasta que se descarguen, el panel muestra un «?» en cada miniatura. Para resolverlo:

1. En el Finder, haz clic derecho sobre `navidad-adornos-svg` → **Hacer disponible sin conexión**, y espera a que termine la descarga.
2. Copia los SVG en su sitio y regenera el catálogo:

   ```bash
   mkdir -p assets/ornaments
   cp -R navidad-adornos-svg/svg/. assets/ornaments/
   node tools/build-catalog.js
   ```

El script avisa de cualquier archivo que siga vacío.

## Añadir adornos nuevos

1. Guarda la imagen en la carpeta de su categoría: `assets/ornaments/<categoria>/<nombre>.svg`. También se admiten `.png`, `.webp` y `.gif`. Si creas una carpeta nueva, aparece como una categoría nueva.
2. (Opcional) Añade su nombre en español a `tools/nombres.json`, en `"adornos"`, con el nombre de archivo sin extensión como clave. Ese nombre se muestra en el panel y es el texto alternativo de la imagen. Si no lo añades, se usa el nombre del archivo. Las letras (`letter-x`) y los números (`number-n`) se nombran solos. En `"categorias"` se define el nombre y el orden de cada categoría.
3. Regenera el catálogo con `node tools/build-catalog.js` (requiere Node 16 o superior, sin dependencias). Ejecútalo también si cambias el vídeo o el árbol, para actualizar `js/recursos-locales.js`.
4. Recarga la página.

El script lee las dimensiones de cada imagen (`width`/`height` o `viewBox` en los SVG) para mantener sus proporciones.

**Luces que parpadean.** Para cada guirnalda de luces (carpeta `light-garlands` y archivos `light-string`), el script genera en `assets/animadas/` una versión con las bombillas parpadeando. Para ello separa los colores claros (bombillas encendidas) de los oscuros (cable y casquillos), agrupa los píxeles de cada bombilla y les da un estado apagado y otro encendido con halo. Las bombillas se reparten en 3 grupos desfasados. La animación es CSS dentro del propio SVG, así que funciona también abriendo con doble clic. En el lienzo se usa la versión animada; en el panel, la original; y en el PNG exportado salen todas las luces encendidas. La carpeta `assets/animadas/` se borra y se regenera en cada ejecución. El umbral de luminosidad, el brillo de las bombillas apagadas, el halo y la velocidad se ajustan al principio de la sección «Luces parpadeantes» de `tools/build-catalog.js`.

**Tamaño en el árbol.** Cada categoría tiene un tamaño base en `TAMANO_BASE`, al principio de `js/app.js`, expresado en % de la altura del lienzo. Ahí puedes agrandar, por ejemplo, las guirnaldas. Los botones P/M/G multiplican ese tamaño por 0,7, 1 o 1,4. Las guirnaldas, además, se escalan libremente entre ×0,3 y ×3 (`ESCALA_MIN` y `ESCALA_MAX`).

## Cambiar el fondo o el árbol

- **Fondo:** sustituye `assets/background.mp4`, que se reproduce sin sonido y en bucle. El actual se generó a partir de `video/bg-video.mov` sin recodificar, con la herramienta `avconvert` de macOS:

  ```bash
  avconvert --source video/bg-video.mov --preset PresetPassthrough --output assets/background.mp4 --replace
  ```

  Si el vídeo no carga, se muestra un fondo de reserva (cielo nocturno y nieve).
- **Música:** sustituye `assets/bgmusic.mp3`, que es una copia de `audio/bgmusic.mp3`. Suena en bucle al 50 % de volumen (`VOLUMEN_MUSICA` en `js/app.js`). Los navegadores no permiten que una página suene antes de que el usuario interactúe con ella, así que la app intenta reproducirla al arrancar y, si el navegador lo bloquea, empieza con el primer clic, toque o tecla. El botón del altavoz, arriba a la derecha del panel, o la tecla `M` la silencian. Esa preferencia se recuerda entre visitas.
- **Árbol:** sustituye `assets/tree.svg`. La app mide su parte visible, ignorando los márgenes transparentes, y la coloca centrada en el lienzo y apoyada en el suelo. La altura (`altoPct`), el suelo (`sueloPct`) y el centro horizontal (`centroXPct`: 50 = centrado, 22,2 = centro del tercio izquierdo de la pantalla) se ajustan en el objeto `ARBOL` de `js/app.js`.

## Cómo se usa

Al cargar, un pop-up explica en tres pasos cómo decorar el árbol. Al pulsar **«¡A decorar!»** (o Intro) se cierra y empieza la música: ese clic es la interacción que exigen los navegadores para reproducir sonido. Si se cierra con Escape, la música empieza con el siguiente clic. El texto del pop-up está en `index.html`, en el `<dialog id="bienvenida">`.

| Acción | Ratón | Táctil | Teclado |
|---|---|---|---|
| Añadir un adorno | Arrastrar la miniatura al lienzo, o hacer clic | Mantener pulsado (o deslizar en horizontal) y arrastrar; o tocar | Tab hasta la miniatura e Intro |
| Mover | Arrastrar | Arrastrar | Flechas (con Mayús, más rápido) |
| Tamaño P/M/G | Controles del adorno | Controles del adorno | `+` / `-` |
| Tamaño libre (guirnaldas) | Arrastrar las asas de los extremos | Arrastrar las asas | `+` / `-` (pasos de ×1,15) |
| Girar (máx. ±32°) | Controles del adorno | Controles del adorno | `R` / `Mayús+R` |
| Traer al frente | Controles del adorno | Controles del adorno | `F` |
| Eliminar | Arrastrar al panel, o ✕ | Arrastrar al panel, o ✕ | `Supr` |
| Deshacer | Botón «Deshacer» | Botón «Deshacer» | `Ctrl+Z` / `Cmd+Z` |
| Música sí/no | Botón del altavoz | Botón del altavoz | `M` |

En táctil, un deslizamiento vertical sobre el panel hace scroll; para arrastrar un adorno en vertical, mantenlo pulsado un instante.

### Versión móvil (pantalla en vertical)

Con la pantalla en vertical (móviles, tablets o una ventana más alta que ancha), la app cambia de diseño. La media query `(orientation: portrait)` está en `css/styles.css`, y `MODO_MOVIL` en `js/app.js` debe coincidir con ella.

- **Lienzo más grande.** El lienzo sigue siendo 4:3, pero se amplía hasta que el árbol, con un margen (`MARGEN_FRANJA`), ocupa todo el ancho de la pantalla. Los laterales vacíos quedan fuera de la vista. Las posiciones guardadas y la imagen descargada no cambian: la descarga es siempre el lienzo 4:3 completo.
- **Bandeja de adornos abajo.** Recogida, muestra los adornos en una tira horizontal:
  - Deslizar en horizontal recorre la tira.
  - Arrastrar un adorno hacia arriba lo lleva al árbol.
  - Tocar un adorno lo añade.
- **Desplegar la bandeja.** Se despliega con el botón **«Adornos»**, tocando la barrita superior o deslizándola hacia arriba. Desplegada, muestra la cuadrícula completa por categorías. Se recoge sola al arrastrar o tocar un adorno, al tocar el árbol, con Escape o deslizando la barrita hacia abajo.
- **Acciones a mano.** El selector de categoría, Deshacer, Vaciar árbol (iconos), Música y «Terminar árbol» están siempre en la bandeja, al alcance del pulgar.
- **Quitar un adorno.** Se arrastra hasta la bandeja, igual que al panel en escritorio.
- **Compartir.** En el modal final aparece el botón **«Compartir»** si el navegador sabe compartir archivos (iPhone, Android). Abre la hoja de compartir del sistema con el JPG, por ejemplo para enviarlo por Mail. Si el navegador no puede, el botón no se muestra.

El árbol se guarda en `localStorage` (clave `navidad-izertis:arbol:v1`) y se restaura al recargar. Las posiciones se guardan en % de un lienzo con proporción fija 4:3, así que se mantienen al cambiar el tamaño de la ventana.

## Exportación y concurso

**Terminar árbol** compone la imagen en un `<canvas>` (con `imageSmoothingEnabled = false`). La imagen incluye el fotograma actual del vídeo, recortado a lo que se ve detrás del lienzo, más el árbol y los adornos. Para que el pixel art del fondo no se deforme, el tamaño es un múltiplo entero de los píxeles del vídeo: en una pantalla 16:9 sale de 1920×1440. El modal muestra la vista previa, los botones **Descargar JPG** (calidad 0,92, `CALIDAD_JPG` en `js/app.js`) y **Descargar PNG** (sin pérdida), y la instrucción para participar.

**Participar en el concurso:** cada participante descarga su árbol y lo envía por email a **mlenard@izertis.com**. El modal lo indica, y la dirección es un enlace `mailto:` que abre el correo con el asunto «Concurso de Navidad Izertis»; la imagen hay que adjuntarla a mano. El texto y la dirección están en `index.html`, dentro de `<div class="participar">`.
