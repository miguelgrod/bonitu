#!/usr/bin/env node
/**
 * build-catalog.js — Regenera js/ornaments.js a partir de las carpetas de adornos.
 *
 * Recorre assets/ornaments/CATEGORIA/NOMBRE.svg (también acepta .png, .gif y .webp)
 * y escribe el catálogo { id, nombre, categoria, src, ancho, alto }. Es un script
 * clásico que lo publica en window.NavidadCatalogo (en el navegador, también con
 * file://) y en module.exports (en Node).
 *
 * Uso (desde la raíz del proyecto, con Node 16 o superior y sin dependencias):
 *     node tools/build-catalog.js
 *
 * Los nombres en español y el orden de las categorías se leen de tools/nombres.json.
 * Si un adorno no tiene nombre allí, se deduce de su nombre de archivo.
 *
 * Además genera en assets/animadas/ una versión con las bombillas parpadeando de
 * cada guirnalda de luces (carpeta light-garlands y archivos "light-string").
 * Esa carpeta se borra y se vuelve a crear en cada ejecución: no edites nada en ella.
 *
 * Y genera js/recursos-locales.js: una copia del vídeo, el árbol y los adornos
 * dentro de un script, para poder descargar el árbol abriendo index.html con
 * doble clic (ver escribirRecursosLocales). Vuelve a ejecutar este script si
 * cambias el vídeo, el árbol o los adornos.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// --- Rutas -----------------------------------------------------------------
const RAIZ = path.resolve(__dirname, '..');
const DIR_ADORNOS = path.join(RAIZ, 'assets', 'ornaments');
const ARCHIVO_SALIDA = path.join(RAIZ, 'js', 'ornaments.js');
const ARCHIVO_NOMBRES = path.join(__dirname, 'nombres.json');
const DIR_ANIMADAS = path.join(RAIZ, 'assets', 'animadas');
const ARCHIVO_RECURSOS = path.join(RAIZ, 'js', 'recursos-locales.js');

/** Extensiones de imagen admitidas, en orden de preferencia si hay duplicados. */
const EXTENSIONES = ['.svg', '.png', '.webp', '.gif'];

// --- Utilidades --------------------------------------------------------------

/** Lee tools/nombres.json; si no existe o está mal formado, devuelve diccionarios vacíos. */
function leerNombres() {
  try {
    const datos = JSON.parse(fs.readFileSync(ARCHIVO_NOMBRES, 'utf8'));
    return { categorias: datos.categorias || {}, adornos: datos.adornos || {} };
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`⚠  No se pudo leer ${ARCHIVO_NOMBRES}: ${err.message}`);
    return { categorias: {}, adornos: {} };
  }
}

/** "gold-star" → "Gold star" (último recurso cuando no hay traducción). */
function capitalizar(texto) {
  const limpio = texto.replace(/[-_]+/g, ' ').trim();
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}

/** Devuelve el nombre legible de un adorno a partir de su nombre de archivo. */
function nombreDeAdorno(base, diccionario) {
  if (diccionario[base]) return diccionario[base];
  let m = base.match(/^letter-(.+)$/i);
  if (m) return `Letra ${m[1].toLowerCase() === 'enye' ? 'Ñ' : m[1].toUpperCase()}`;
  m = base.match(/^number-(\d+)$/i);
  if (m) return `Número ${m[1]}`;
  return capitalizar(base);
}

/** Lee las dimensiones de un SVG (width/height o, si faltan, el viewBox). */
function dimensionesSVG(texto) {
  const etiqueta = (texto.match(/<svg\b[^>]*>/i) || [])[0];
  if (!etiqueta) return null;
  const atributo = (nombre) => {
    const m = etiqueta.match(new RegExp(`\\s${nombre}\\s*=\\s*["']([^"']*)["']`, 'i'));
    return m ? m[1].trim() : null;
  };
  // Solo valen medidas absolutas en píxeles (no porcentajes ni "em").
  const numero = (valor) => (valor && /^\d*\.?\d+(px)?$/i.test(valor) ? parseFloat(valor) : NaN);
  let ancho = numero(atributo('width'));
  let alto = numero(atributo('height'));
  if (!(ancho > 0 && alto > 0)) {
    const vb = (atributo('viewBox') || '').split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) [ancho, alto] = [vb[2], vb[3]];
  }
  return ancho > 0 && alto > 0 ? { ancho: +ancho.toFixed(2), alto: +alto.toFixed(2) } : null;
}

/** Lee las dimensiones de una imagen de mapa de bits (PNG, GIF o WebP) desde su cabecera. */
function dimensionesBitmap(buf, ext) {
  if (ext === '.png' && buf.length >= 24 && buf.toString('ascii', 1, 4) === 'PNG') {
    return { ancho: buf.readUInt32BE(16), alto: buf.readUInt32BE(20) };
  }
  if (ext === '.gif' && buf.length >= 10 && buf.toString('ascii', 0, 3) === 'GIF') {
    return { ancho: buf.readUInt16LE(6), alto: buf.readUInt16LE(8) };
  }
  if (ext === '.webp' && buf.length >= 30 && buf.toString('ascii', 8, 12) === 'WEBP') {
    const tipo = buf.toString('ascii', 12, 16);
    if (tipo === 'VP8X') return { ancho: 1 + buf.readUIntLE(24, 3), alto: 1 + buf.readUIntLE(27, 3) };
    if (tipo === 'VP8 ') return { ancho: buf.readUInt16LE(26) & 0x3fff, alto: buf.readUInt16LE(28) & 0x3fff };
    if (tipo === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { ancho: (b & 0x3fff) + 1, alto: ((b >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

/** Ruta dentro de assets/, relativa a index.html y con cada tramo codificado para usarla como URL. */
function rutaWeb(...tramos) {
  return ['assets', ...tramos].map(encodeURIComponent).join('/');
}

// --- Luces parpadeantes -------------------------------------------------------
//
// Los SVG de las guirnaldas son pixel art: un <path> por color, formado por
// rectángulos "M x y h ancho v alto h -ancho z". Los colores claros son las
// bombillas encendidas; los oscuros, el cable y los casquillos. Para cada
// bombilla (grupo de celdas claras que se tocan) se dibuja:
//   - una capa fija con la bombilla apagada (sus colores oscurecidos), y
//   - una capa "encendida" (colores originales + halo de 1 píxel) que parpadea.
// Las bombillas se reparten en 3 grupos desfasados, como una guirnalda real.
// La animación va en CSS dentro del propio SVG, así que funciona en <img>.

/** ¿El adorno tiene luces que deben parpadear? */
const tieneLuces = (categoria, base) => categoria === 'light-garlands' || /light-string/i.test(base);

/** Luminosidad (HSL) a partir de la cual un color se considera "luz encendida". */
const UMBRAL_LUZ = 0.52;
/** Brillo de la bombilla apagada respecto a la encendida. */
const BRILLO_APAGADA = 0.42;
/** Opacidad del halo de luz alrededor de cada bombilla encendida. */
const OPACIDAD_HALO = 0.35;
/** Grupos de bombillas que parpadean desfasados y duración del ciclo (s). */
const GRUPOS_LUZ = 3;
const CICLO_LUZ = 1.8;

function luminosidad(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
}

function oscurecer(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const canal = (v) => Math.round(v * factor).toString(16).padStart(2, '0');
  return `#${canal(n >> 16)}${canal((n >> 8) & 255)}${canal(n & 255)}`;
}

/** Convierte un conjunto de celdas "x,y" en un trazado con un rectángulo por tramo horizontal. */
function trazadoDeCeldas(celdas) {
  const filas = new Map();
  for (const celda of celdas) {
    const [x, y] = celda.split(',').map(Number);
    if (!filas.has(y)) filas.set(y, []);
    filas.get(y).push(x);
  }
  let d = '';
  for (const [y, xs] of [...filas].sort((a, b) => a[0] - b[0])) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i < xs.length; ) {
      let j = i;
      while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
      const ancho = j - i + 1;
      d += `M${xs[i]} ${y}h${ancho}v1h-${ancho}z`;
      i = j + 1;
    }
  }
  return d;
}

/** Agrupa celdas por color y devuelve los <path> correspondientes. */
function pathsPorColor(celdasConColor, atributos = '') {
  const porColor = new Map();
  for (const [celda, color] of celdasConColor) {
    if (!porColor.has(color)) porColor.set(color, []);
    porColor.get(color).push(celda);
  }
  return [...porColor].map(([color, celdas]) => `<path fill="${color}"${atributos} d="${trazadoDeCeldas(celdas)}"/>`);
}

/**
 * Devuelve la versión animada de un SVG de luces, o null si el SVG no tiene
 * el formato esperado (en ese caso el adorno se queda sin animar).
 */
function svgConLucesParpadeantes(texto) {
  const apertura = (texto.match(/<svg\b[^>]*>/i) || [])[0];
  if (!apertura) return null;
  const titulo = (texto.match(/<title>[\s\S]*?<\/title>/i) || [''])[0];
  const caja = dimensionesSVG(texto);
  const vb = ((apertura.match(/viewBox\s*=\s*["']([^"']+)["']/i) || [])[1] || '').split(/[\s,]+/).map(Number);
  const ancho = vb.length === 4 ? vb[2] : caja?.ancho;
  const alto = vb.length === 4 ? vb[3] : caja?.alto;

  const trazos = [...texto.matchAll(/<path\s+fill="(#[0-9a-fA-F]{6})"\s+d="([^"]*)"\s*\/>/g)];
  // Todo lo que no sea <svg>, <title> o esos <path> haría que la conversión perdiera algo: se descarta.
  const resto = texto.replace(/<path\s+fill="#[0-9a-fA-F]{6}"\s+d="[^"]*"\s*\/>/g, '')
    .replace(/<\?xml[^>]*>|<svg\b[^>]*>|<\/svg>|<title>[\s\S]*?<\/title>/gi, '').trim();
  if (!trazos.length || resto) return null;

  const fijos = [];             // cable, casquillos...: sin cambios
  const claras = new Map();     // "x,y" → color de las celdas de luz
  for (const [completo, color, d] of trazos) {
    if (luminosidad(color) <= UMBRAL_LUZ) {
      fijos.push(completo);
      continue;
    }
    const rects = [...d.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-\d+z/g)];
    if (rects.map((m) => m[0]).join('') !== d) return null; // formato inesperado
    for (const m of rects) {
      const [x, y, w, h] = m.slice(1).map(Number);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) claras.set(`${x + i},${y + j}`, color);
    }
  }
  if (!claras.size) return null;

  // Bombillas = grupos de celdas claras que se tocan (también en diagonal)
  const visitadas = new Set();
  const bombillas = [];
  for (const inicio of claras.keys()) {
    if (visitadas.has(inicio)) continue;
    visitadas.add(inicio);
    const celdas = [];
    const pendientes = [inicio];
    while (pendientes.length) {
      const celda = pendientes.pop();
      celdas.push(celda);
      const [x, y] = celda.split(',').map(Number);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const vecina = `${x + dx},${y + dy}`;
          if (claras.has(vecina) && !visitadas.has(vecina)) {
            visitadas.add(vecina);
            pendientes.push(vecina);
          }
        }
      }
    }
    bombillas.push(celdas);
  }
  const xMin = (celdas) => Math.min(...celdas.map((c) => Number(c.split(',')[0])));
  bombillas.sort((a, b) => xMin(a) - xMin(b));

  // Capa apagada (fija) y capas encendidas por grupo
  const apagadas = [...claras].map(([celda, color]) => [celda, oscurecer(color, BRILLO_APAGADA)]);
  const grupos = Array.from({ length: GRUPOS_LUZ }, () => ({ luz: [], halo: [] }));
  bombillas.forEach((celdas, i) => {
    const grupo = grupos[i % GRUPOS_LUZ];
    // Color dominante de la bombilla, para su halo
    const cuenta = new Map();
    for (const c of celdas) cuenta.set(claras.get(c), (cuenta.get(claras.get(c)) || 0) + 1);
    const dominante = [...cuenta].sort((a, b) => b[1] - a[1])[0][0];
    const propias = new Set(celdas);
    const halo = new Set();
    for (const celda of celdas) {
      grupo.luz.push([celda, claras.get(celda)]);
      const [x, y] = celda.split(',').map(Number);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [hx, hy] = [x + dx, y + dy];
          const vecina = `${hx},${hy}`;
          if (propias.has(vecina) || claras.has(vecina)) continue;
          if (hx < 0 || hy < 0 || (ancho && hx >= ancho) || (alto && hy >= alto)) continue;
          halo.add(vecina);
        }
      }
    }
    for (const celda of halo) grupo.halo.push([celda, dominante]);
  });

  const retardo = (k) => (k ? `.g${k}{animation-delay:-${((CICLO_LUZ * k) / GRUPOS_LUZ).toFixed(2)}s}` : '');
  const estilo =
    `<style>.luz{animation:luz ${CICLO_LUZ}s steps(1,end) infinite}` +
    Array.from({ length: GRUPOS_LUZ }, (_, k) => retardo(k)).join('') +
    `@keyframes luz{0%{opacity:1}66.67%{opacity:0}}` +
    `@media (prefers-reduced-motion:reduce){.luz{animation:none}}</style>`;

  return [
    apertura,
    titulo,
    '<!-- Versión animada generada por tools/build-catalog.js: no editar -->',
    estilo,
    ...fijos,
    `<g class="apagada">${pathsPorColor(apagadas).join('')}</g>`,
    ...grupos.map(
      (g, k) =>
        `<g class="luz g${k}">${pathsPorColor(g.halo, ` fill-opacity="${OPACIDAD_HALO}"`).join('')}${pathsPorColor(g.luz).join('')}</g>`
    ),
    '</svg>',
    '',
  ].join('\n');
}

// --- Proceso principal --------------------------------------------------------

function construirCatalogo() {
  if (!fs.existsSync(DIR_ADORNOS)) {
    console.error(`✖  No existe la carpeta ${path.relative(RAIZ, DIR_ADORNOS)}.`);
    process.exit(1);
  }

  const nombres = leerNombres();
  const avisos = [];
  const catalogo = [];

  // Las versiones animadas se regeneran desde cero en cada ejecución
  fs.rmSync(DIR_ANIMADAS, { recursive: true, force: true });

  const carpetas = fs
    .readdirSync(DIR_ADORNOS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name);

  for (const categoria of carpetas) {
    const dir = path.join(DIR_ADORNOS, categoria);
    const vistos = new Map(); // nombre base → extensión elegida

    const archivos = fs
      .readdirSync(dir)
      .filter((f) => !f.startsWith('.') && EXTENSIONES.includes(path.extname(f).toLowerCase()))
      // Primero las extensiones preferidas, para que el SVG gane a un PNG con el mismo nombre.
      .sort((a, b) => EXTENSIONES.indexOf(path.extname(a).toLowerCase()) - EXTENSIONES.indexOf(path.extname(b).toLowerCase()));

    for (const archivo of archivos) {
      const ext = path.extname(archivo).toLowerCase();
      const base = path.basename(archivo, path.extname(archivo));
      const ruta = path.join(dir, archivo);

      if (vistos.has(base)) {
        avisos.push(`${categoria}/${archivo}: se ignora porque ya existe ${base}${vistos.get(base)}`);
        continue;
      }
      const buf = fs.readFileSync(ruta);
      if (buf.length === 0) {
        avisos.push(`${categoria}/${archivo}: el archivo está vacío (¿Dropbox lo tiene "solo en línea"?); se omite`);
        continue;
      }
      vistos.set(base, ext);

      const dims = ext === '.svg' ? dimensionesSVG(buf.toString('utf8')) : dimensionesBitmap(buf, ext);
      if (!dims) avisos.push(`${categoria}/${archivo}: no se pudieron leer sus dimensiones; se medirá en el navegador`);

      const adorno = {
        id: `${categoria}/${base}`,
        nombre: nombreDeAdorno(base, nombres.adornos),
        categoria,
        src: rutaWeb('ornaments', categoria, archivo),
        ancho: dims ? dims.ancho : null,
        alto: dims ? dims.alto : null,
      };

      // Guirnaldas de luces: versión con las bombillas parpadeando
      if (ext === '.svg' && tieneLuces(categoria, base)) {
        const animado = svgConLucesParpadeantes(buf.toString('utf8'));
        if (animado) {
          fs.mkdirSync(path.join(DIR_ANIMADAS, categoria), { recursive: true });
          fs.writeFileSync(path.join(DIR_ANIMADAS, categoria, archivo), animado, 'utf8');
          adorno.animada = rutaWeb('animadas', categoria, archivo);
        } else {
          avisos.push(`${categoria}/${archivo}: no tiene el formato esperado; sus luces no parpadearán`);
        }
      }
      catalogo.push(adorno);
    }
  }

  // Categorías: primero las de nombres.json (en su orden), después el resto por orden alfabético.
  const presentes = new Set(catalogo.map((a) => a.categoria));
  const ordenConocido = Object.keys(nombres.categorias).filter((c) => presentes.has(c));
  const resto = [...presentes].filter((c) => !ordenConocido.includes(c)).sort();
  const categorias = [...ordenConocido, ...resto].map((id) => ({
    id,
    nombre: nombres.categorias[id] || capitalizar(id),
  }));

  // Adornos ordenados por categoría y, dentro de cada una, alfabéticamente en español.
  const posicion = new Map(categorias.map((c, i) => [c.id, i]));
  const colador = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
  catalogo.sort((a, b) => posicion.get(a.categoria) - posicion.get(b.categoria) || colador.compare(a.nombre, b.nombre));

  return { categorias, catalogo, avisos };
}

function escribirCatalogo({ categorias, catalogo }) {
  const lineas = (lista) => lista.map((o) => `      ${JSON.stringify(o)},`).join('\n');
  const contenido = `/**
 * ARCHIVO GENERADO AUTOMÁTICAMENTE por tools/build-catalog.js — no lo edites a mano.
 *
 * Para añadir adornos: copia el archivo en assets/ornaments/<categoria>/
 * y ejecuta \`node tools/build-catalog.js\` desde la raíz del proyecto.
 *
 * @typedef {Object} Adorno
 * @property {string} id         Identificador estable: "categoria/nombre-de-archivo".
 * @property {string} nombre     Nombre legible en español (también es el texto alternativo).
 * @property {string} categoria  Carpeta de la que procede.
 * @property {string} src        Ruta de la imagen, relativa a index.html.
 * @property {?number} ancho     Ancho intrínseco (null si no se pudo leer).
 * @property {?number} alto      Alto intrínseco (null si no se pudo leer).
 * @property {string} [animada]  Solo en guirnaldas de luces: versión con las bombillas parpadeando.
 *
 * Es un script clásico (no un módulo ES) para que la app funcione también abriendo
 * index.html con doble clic: publica el catálogo en window.NavidadCatalogo y,
 * si se carga desde Node, en module.exports.
 */
(function (raiz) {
  'use strict';

  var catalogo = {
    /** Categorías en el orden en que aparecen en el panel. */
    CATEGORIAS: [
${lineas(categorias)}
    ],

    /** @type {Adorno[]} */
    CATALOGO: [
${lineas(catalogo)}
    ],
  };

  if (typeof module === 'object' && module.exports) module.exports = catalogo;
  raiz.NavidadCatalogo = catalogo;
})(typeof window !== 'undefined' ? window : globalThis);
`;
  fs.mkdirSync(path.dirname(ARCHIVO_SALIDA), { recursive: true });
  fs.writeFileSync(ARCHIVO_SALIDA, contenido, 'utf8');
}

// --- Recursos para descargar el árbol desde file:// ----------------------------
//
// Abriendo index.html con doble clic (file://), el navegador no deja leer los
// archivos locales desde un <canvas>, así que no se podría generar la descarga.
// Los scripts sí cargan: por eso se copian aquí, como data: URI, el vídeo, el
// árbol y los adornos. La app solo carga este archivo al pulsar «Terminar árbol»
// en file://; desde un servidor web no se usa.

const TIPOS_MIME = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function escribirRecursosLocales(catalogo, avisos) {
  // Vídeo de fondo y árbol: los src="assets/..." de index.html (la música no se dibuja: se omite)
  const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
  const rutas = new Set([...html.matchAll(/\ssrc="(assets\/[^"]+)"/g)].map((m) => m[1]));
  for (const adorno of catalogo) {
    rutas.add(adorno.src);
    if (adorno.animada) rutas.add(adorno.animada);
  }

  const lineas = [];
  let bytes = 0;
  for (const ruta of rutas) {
    const tipo = TIPOS_MIME[path.extname(ruta).toLowerCase()];
    if (!tipo) continue;
    const archivo = path.join(RAIZ, ...ruta.split('/').map(decodeURIComponent));
    if (!fs.existsSync(archivo)) {
      avisos.push(`${ruta}: no existe; no se incluye en js/recursos-locales.js`);
      continue;
    }
    const buf = fs.readFileSync(archivo);
    bytes += buf.length;
    lineas.push(`  ${JSON.stringify(ruta)}: "data:${tipo};base64,${buf.toString('base64')}",`);
  }

  const contenido = `/*
 * ARCHIVO GENERADO AUTOMÁTICAMENTE por tools/build-catalog.js — no lo edites a mano.
 *
 * Copia del vídeo, el árbol y los adornos para poder descargar el árbol abriendo
 * index.html con doble clic (file://), donde el navegador no deja leer los archivos
 * locales desde un <canvas>. La app solo lo carga al pulsar «Terminar árbol» en ese caso.
 * Si cambias el vídeo, el árbol o los adornos, vuelve a ejecutar el script.
 */
window.NavidadRecursosLocales = {
${lineas.join('\n')}
};
`;
  fs.writeFileSync(ARCHIVO_RECURSOS, contenido, 'utf8');
  return { cantidad: lineas.length, megas: bytes / 1048576 };
}

// --- Ejecución ------------------------------------------------------------------

const resultado = construirCatalogo();
escribirCatalogo(resultado);
const locales = escribirRecursosLocales(resultado.catalogo, resultado.avisos);

for (const aviso of resultado.avisos) console.warn(`⚠  ${aviso}`);
console.log(
  `✔  ${path.relative(RAIZ, ARCHIVO_SALIDA)}: ${resultado.catalogo.length} adornos en ${resultado.categorias.length} categorías` +
    ` (${resultado.catalogo.filter((a) => a.animada).length} con luces parpadeantes en assets/animadas/).`
);
console.log(
  `✔  ${path.relative(RAIZ, ARCHIVO_RECURSOS)}: ${locales.cantidad} archivos (${locales.megas.toFixed(1)} MB originales) para descargar desde file://.`
);
for (const c of resultado.categorias) {
  const n = resultado.catalogo.filter((a) => a.categoria === c.id).length;
  console.log(`   · ${c.nombre.padEnd(24)} ${String(n).padStart(3)}  (${c.id})`);
}
