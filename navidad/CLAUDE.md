# Bonitu Navidad

Árbol de Navidad virtual en pixel art 16-bit. Se decora arrastrando adornos y
el resultado se descarga en JPG (o se comparte desde el móvil). Solo JPG, y
la interfaz no nombra el formato: así lo pidió Miguel el 2026-12-14. **La
imagen no se envía a ningún sitio**: no hay backend, email ni recogida de
datos. No comparte código con Bonitu Plays.

Nació como "Navidad Izertis", para un concurso de esa empresa. El 2026-12-14
se quitaron el logo, el email del concurso y el nombre. Queda una huella a
propósito: las claves de `localStorage` empiezan por `navidad-izertis:`, porque
renombrarlas borraría los árboles que la gente ya tiene guardados.

**El manual completo está en [README.md](README.md)** (estructura, ejecución en
local, cómo añadir adornos, controles, versión móvil, exportación). Léelo antes
de tocar nada. Este archivo recoge solo lo que un agente necesita además.

## Estado

- **Publicado en https://bonitu.es/navidad/** desde el 2026-12-14, con el
  deploy de Bonitu: push a `main` → S3 → CloudFront. Cada push lo publica.
- Lo que se publica pesa unos 7,8 MB. El material de trabajo está en el
  `.gitignore` de la raíz y no se sube: `Adornos/` (88 MB de PNG originales),
  `navidad-adornos-svg/` y su `.zip`, `video/` y `audio/` (originales ya
  copiados a `assets/`) y `js/recursos-locales.js`. Este último es generado,
  pesa unos 6 MB y solo se usa con `file://`. Por eso, en un clon nuevo, hay
  que ejecutar `node tools/build-catalog.js` antes de abrir la app con doble
  clic.
- No usa nada de la infraestructura de Bonitu (ni Supabase, ni GA4, ni
  Cookiebot). Que siga así: si algún día se muda, basta con copiar la carpeta.
- Commits con el prefijo `Navidad: …`.

## Reglas

1. **No edites a mano los archivos generados:** `js/ornaments.js`,
   `js/recursos-locales.js` y todo `assets/animadas/`. Se regeneran con
   `node tools/build-catalog.js` (Node ≥ 16, sin dependencias). Hay que
   ejecutarlo al cambiar adornos, el árbol, el vídeo o `tools/nombres.json`.
2. **Scripts clásicos, no módulos ES.** Así funciona abriendo `index.html` con
   doble clic (`file://`). No pases a `import`/`export`.
3. **Sin frameworks ni build.** La única dependencia externa es Press Start 2P
   de Google Fonts.
4. Los ajustes están como constantes al principio de `js/app.js`:
   `TAMANO_BASE`, `ARBOL`, `MODO_MOVIL`, `CALIDAD_JPG`, `VOLUMEN_MUSICA`,
   `ESCALA_MIN`/`ESCALA_MAX`. `MODO_MOVIL` debe coincidir con la media query
   `(orientation: portrait)` de `css/styles.css`.
5. Las posiciones se guardan en % de un lienzo 4:3 fijo en `localStorage`
   (`navidad-izertis:arbol:v1`). Si cambias su formato, sube la versión de la
   clave para no restaurar árboles incompatibles. No cambies el prefijo.
6. La exportación usa un tamaño que es múltiplo entero de los píxeles del
   vídeo, con `imageSmoothingEnabled = false`. No lo cambies o el pixel art se
   deforma.
7. Si cambias el comportamiento, actualiza el README: es el manual para
   personas y está escrito en español.

## Probar

`node tools/servidor.js --abrir`: sin caché y busca un puerto libre a partir
del 8080. También vale abrir `index.html` con doble clic. Hay que probar en
horizontal y en vertical (versión móvil).

## Detalle conocido

El comentario de `Abrir Bonitu Navidad.command` dice que el servidor hace falta
para descargar el árbol. Ya no es así: con `js/recursos-locales.js` también
funciona desde `file://`, como explica el README.
