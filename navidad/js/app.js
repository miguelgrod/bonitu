/* =====================================================================
 * Bonitu Navidad — lógica principal
 * ---------------------------------------------------------------------
 * Árbol de Navidad virtual que se decora arrastrando adornos.
 * JavaScript vanilla, sin dependencias ni paso de build.
 * Es un script clásico (no un módulo ES) para que la app funcione también
 * abriendo index.html con doble clic (file://), donde Chrome bloquea los módulos.
 *
 * Índice:
 *   1. Configuración
 *   2. Referencias al DOM
 *   3. Estado, guardado (localStorage) e historial (deshacer)
 *   4. Biblioteca de adornos (panel derecho; en móvil, bandeja inferior)
 *   5. Lienzo: árbol y adornos colocados
 *   6. Acciones sobre los adornos, selección y controles
 *   7. Drag & drop con Pointer Events (ratón, lápiz y táctil)
 *   8. Teclado
 *   9. Descarga del árbol (JPG y PNG) y modal final
 *  10. Música de fondo
 *  11. Arranque
 * ===================================================================== */

(() => {
  'use strict';

  // Catálogo generado por tools/build-catalog.js: js/ornaments.js lo publica en window.NavidadCatalogo.
  const { CATALOGO, CATEGORIAS } = window.NavidadCatalogo ?? { CATALOGO: [], CATEGORIAS: [] };


  /* ---------- 1. Configuración ---------------------------------------- */

  /** Clave de localStorage donde se guarda el árbol. Conserva el nombre antiguo de la app
   *  a propósito: cambiarla haría perder los árboles ya guardados (igual con CLAVE_MUSICA). */
  const CLAVE_ALMACEN = 'navidad-izertis:arbol:v1';

  /** Número máximo de pasos que se pueden deshacer. */
  const MAX_HISTORIAL = 60;

  /**
   * Tamaño base de cada categoría: lado mayor del adorno en tamaño "mediano",
   * en % de la ALTURA del lienzo. Ajusta aquí si una categoría se ve grande o pequeña.
   */
  const TAMANO_BASE = {
    'classic-ornaments': 8,
    'hanging-ornaments': 8.5,
    'set32-ornaments': 8,
    'details': 8,
    'gifts': 12,
    'set32-gifts-and-details': 9,
    'light-garlands': 26,
    'letters': 6.5,
    'numbers': 6.5,
  };
  const TAMANO_BASE_DEFECTO = 8;

  /** Multiplicadores de los 3 tamaños disponibles: pequeño, mediano y grande. */
  const ESCALAS = [0.7, 1, 1.4];
  const NOMBRES_TAMANO = ['pequeño', 'mediano', 'grande'];
  const TAMANO_INICIAL = 1;

  /**
   * Las guirnaldas, además de P/M/G, se escalan libremente con sus asas o con
   * las teclas + y − (cada pulsación multiplica o divide por PASO_ESCALA).
   */
  const ESCALA_MIN = 0.3;
  const ESCALA_MAX = 3;
  const PASO_ESCALA = 1.15;

  /** Giro "ligero": pasos de 8° con un máximo de ±32°. */
  const PASO_GIRO = 8;
  const GIRO_MAX = 32;

  /**
   * Colocación del árbol dentro del lienzo (en % del lienzo). Se mide la parte
   * VISIBLE de assets/tree.svg (sin márgenes transparentes) para que:
   *  - ocupe `altoPct` de la altura del lienzo,
   *  - su base quede a `sueloPct` del borde inferior,
   *  - su centro caiga en `centroXPct` del ancho del lienzo (50 = centrado;
   *    22,2 sería el centro del tercio izquierdo de una pantalla 16:9), sin
   *    salirse por la izquierda más allá de `margenPct`.
   */
  const ARBOL = { altoPct: 90, sueloPct: 1.5, centroXPct: 50, margenPct: 3 };

  /**
   * Móvil en vertical: el lienzo se agranda hasta que el árbol, con este margen
   * a cada lado (en % del ancho del lienzo), ocupa todo el ancho de la pantalla.
   */
  const MARGEN_FRANJA = 7;

  /** Diseño móvil (bandeja de adornos abajo): debe coincidir con la media query del CSS. */
  const MODO_MOVIL = matchMedia('(orientation: portrait)');

  /**
   * Ancho aproximado del PNG exportado (el alto sale de la relación del lienzo).
   * Se ajusta a un múltiplo ENTERO de los píxeles del vídeo que se ven tras el
   * lienzo, para que el fondo pixel art no se deforme (p. ej. 960 px de vídeo ×2 = 1920).
   */
  const ANCHO_EXPORTACION = 1440;

  /** Calidad del JPG descargable (0–1). Alta, para que el pixel art no se emborrone. */
  const CALIDAD_JPG = 0.92;

  /** Umbrales de arrastre (px) y pulsación larga en táctil (ms). */
  const UMBRAL_RATON = 4;
  const UMBRAL_TACTIL = 8;
  const PULSACION_LARGA = 220;

  /** Música de fondo: volumen (0–1) y clave de localStorage para recordar si está silenciada. */
  const VOLUMEN_MUSICA = 0.5;
  const CLAVE_MUSICA = 'navidad-izertis:musica';

  /** Iconos pixelados de los controles, dibujados como texto ('#' = píxel). */
  const ICONOS = {
    'girar-izq': ['#.####..', '##....#.', '###....#', '.......#', '.......#', '#......#', '.#....#.', '..####..'],
    'girar-der': ['..####.#', '.#....##', '#....###', '#.......', '#.......', '#......#', '.#....#.', '..####..'],
    'frente':    ['...##...', '..####..', '.######.', '...##...', '...##...', '........', '########', '########'],
    'eliminar':  ['##....##', '###..###', '.######.', '..####..', '..####..', '.######.', '###..###', '##....##'],
    'musica-si': ['...#..#.', '..##...#', '####.#.#', '####.#.#', '####.#.#', '####.#.#', '..##...#', '...#..#.'],
    'musica-no': ['...#....', '..##....', '####.#.#', '####..#.', '####.#.#', '####....', '..##....', '...#....'],
    'deshacer':  ['..#.....', '.##.....', '#######.', '.##....#', '..#....#', '.......#', '.######.', '........'],
    'vaciar':    ['...##...', '.######.', '........', '.######.', '.#.##.#.', '.#.##.#.', '.#.##.#.', '.######.'],
    'arriba':    ['........', '........', '...##...', '..####..', '.##..##.', '##....##', '........', '........'],
  };


  /* ---------- 2. Referencias al DOM ----------------------------------- */

  const $ = (selector) => document.querySelector(selector);

  const video = $('#fondo');
  const musica = $('#musica');
  const btnMusica = $('#btn-musica');
  const escena = $('#escena');
  const arbol = $('#arbol');
  const capa = $('#capa-adornos');
  const controles = $('#controles');
  const panel = $('#panel');
  const tirador = $('#btn-hoja');
  const biblioteca = $('#biblioteca');
  const filtro = $('#filtro');
  const btnDeshacer = $('#btn-deshacer');
  const btnVaciar = $('#btn-vaciar');
  const btnTerminar = $('#btn-terminar');
  const fantasma = $('#fantasma');
  const aviso = $('#aviso');
  const modal = $('#modal');
  const btnCerrarModal = $('#btn-cerrar-modal');
  const vistaPrevia = $('#vista-previa');
  const enlaceDescarga = $('#btn-descargar');
  const enlaceDescargaJpg = $('#btn-descargar-jpg');
  const btnCompartir = $('#btn-compartir');
  const bienvenida = $('#bienvenida');


  /* ---------- 3. Estado, guardado e historial ------------------------- */

  /** Catálogo indexado por id para búsquedas rápidas. */
  const PORID = new Map(CATALOGO.map((info) => [info.id, info]));

  /** Relaciones de aspecto medidas en el navegador (si el catálogo no las trae). */
  const aspectosMedidos = new Map();

  /**
   * Adornos colocados. Cada uno: { uid, id, x, y, tam, rot, z } y, opcional, escala
   *  - x, y: centro del adorno en % del ancho y del alto del lienzo.
   *  - tam:  0 = pequeño, 1 = mediano, 2 = grande.
   *  - escala: solo guirnaldas redimensionadas con sus asas; si existe, manda sobre tam.
   *  - rot:  giro en grados.
   *  - z:    orden de apilado (mayor = más al frente).
   */
  let adornos = [];

  /** uid del adorno seleccionado (o null). */
  let seleccionado = null;

  /** Pila de estados anteriores (JSON) para "Deshacer". */
  const historial = [];

  /** Agrupa cambios repetidos (p. ej. mover con flechas) en un único paso de deshacer. */
  let fusion = { clave: null, hasta: 0 };

  const limitar = (valor, min, max) => Math.min(max, Math.max(min, valor));
  const numero = (valor, porDefecto) => (Number.isFinite(Number(valor)) ? Number(valor) : porDefecto);
  const buscar = (uid) => adornos.find((a) => a.uid === uid);

  /** Multiplicador de tamaño de un adorno: su escala libre (guirnaldas) o la de P/M/G. */
  const factorDe = (a) => a.escala ?? ESCALAS[a.tam];

  /** Guirnaldas (de luces, de cuentas, espumillón...): se pueden escalar libremente con asas. */
  const esGuirnalda = (info) => info.categoria === 'light-garlands' || /garland|light-string|tinsel/i.test(info.id);

  /** Imagen que se usa en el lienzo: la versión animada si existe (luces que parpadean). */
  const imagenEnEscena = (info) => info.animada || info.src;

  /** Texto del tamaño para avisos y lectores de pantalla. */
  const textoTamano = (a) => (a.escala !== undefined ? `${Math.round(a.escala * 100)} %` : NOMBRES_TAMANO[a.tam]);

  function nuevoUid() {
    return globalThis.crypto?.randomUUID?.() ?? `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }

  /** Valida y completa un adorno (por ejemplo, al leerlo de localStorage). */
  function normalizar(a) {
    return {
      uid: typeof a.uid === 'string' && a.uid ? a.uid : nuevoUid(),
      id: a.id,
      x: limitar(numero(a.x, 50), 0, 100),
      y: limitar(numero(a.y, 50), 0, 100),
      tam: limitar(Math.round(numero(a.tam, TAMANO_INICIAL)), 0, ESCALAS.length - 1),
      rot: limitar(numero(a.rot, 0), -GIRO_MAX, GIRO_MAX),
      z: numero(a.z, 0),
      ...(Number(a.escala) > 0 ? { escala: limitar(Number(a.escala), ESCALA_MIN, ESCALA_MAX) } : {}),
    };
  }

  /** Lee el árbol guardado. Descarta adornos que ya no existen en el catálogo. */
  function cargarEstado() {
    try {
      const datos = JSON.parse(localStorage.getItem(CLAVE_ALMACEN));
      if (!datos || !Array.isArray(datos.adornos)) return [];
      const validos = datos.adornos.filter((a) => a && PORID.has(a.id)).map(normalizar);
      if (validos.length < datos.adornos.length) {
        console.info(`Se han descartado ${datos.adornos.length - validos.length} adornos que ya no están en el catálogo.`);
      }
      // Renumera el apilado (1..n) para que no crezca indefinidamente
      validos.sort((a, b) => a.z - b.z).forEach((a, i) => { a.z = i + 1; });
      return validos;
    } catch (err) {
      console.warn('No se pudo leer el árbol guardado:', err);
      return [];
    }
  }

  function guardarEstado() {
    try {
      localStorage.setItem(CLAVE_ALMACEN, JSON.stringify({ version: 1, adornos }));
    } catch (err) {
      console.warn('No se pudo guardar el árbol en localStorage:', err);
    }
  }

  /**
   * Apunta el estado actual en el historial ANTES de modificarlo.
   * @param {string|null} claveFusion  Si coincide con la del cambio anterior y han
   *   pasado menos de 1 s, ambos cambios se deshacen de una vez.
   */
  function registrarCambio(claveFusion = null) {
    const ahora = performance.now();
    if (claveFusion && claveFusion === fusion.clave && ahora < fusion.hasta) {
      fusion.hasta = ahora + 1000;
      return;
    }
    fusion = { clave: claveFusion, hasta: ahora + 1000 };
    historial.push(JSON.stringify(adornos));
    if (historial.length > MAX_HISTORIAL) historial.shift();
  }

  /** Tras cualquier cambio: pinta, guarda y actualiza botones. */
  function confirmarCambios() {
    sincronizarEscena();
    guardarEstado();
    actualizarBotones();
  }

  function deshacer() {
    if (!historial.length) {
      anunciar('No hay nada que deshacer');
      return;
    }
    adornos = JSON.parse(historial.pop());
    fusion = { clave: null, hasta: 0 };
    confirmarCambios();
    anunciar('Acción deshecha');
  }

  function vaciarArbol() {
    if (!adornos.length) {
      anunciar('El árbol ya está vacío');
      return;
    }
    registrarCambio();
    adornos = [];
    seleccionado = null;
    confirmarCambios();
    anunciar('Árbol vaciado. Pulsa «Deshacer» para recuperarlo');
  }

  /** Se usa aria-disabled (en vez de disabled) para que el botón no pierda el foco. */
  function actualizarBotones() {
    btnDeshacer.setAttribute('aria-disabled', String(historial.length === 0));
    btnVaciar.setAttribute('aria-disabled', String(adornos.length === 0));
  }

  /** Muestra un aviso breve; los lectores de pantalla también lo leen (role="status"). */
  let temporizadorAviso = 0;
  function anunciar(texto) {
    aviso.textContent = texto;
    aviso.classList.add('aviso--visible');
    clearTimeout(temporizadorAviso);
    const duracion = Math.max(2600, texto.length * 60); // los textos largos duran más
    temporizadorAviso = setTimeout(() => aviso.classList.remove('aviso--visible'), duracion);
  }


  /* ---------- 4. Biblioteca de adornos (panel derecho) ---------------- */

  function construirBiblioteca() {
    // Filtro de categorías
    filtro.append(new Option('Todas', ''));
    for (const categoria of CATEGORIAS) filtro.append(new Option(categoria.nombre, categoria.id));

    if (!CATALOGO.length) {
      const vacio = document.createElement('p');
      vacio.className = 'biblioteca__vacia';
      vacio.textContent =
        'No hay adornos en el catálogo. Copia los SVG en assets/ornaments/ y ejecuta «node tools/build-catalog.js».';
      biblioteca.append(vacio);
      return;
    }

    // Un grupo (sección con título y cuadrícula de miniaturas) por categoría
    for (const categoria of CATEGORIAS) {
      const items = CATALOGO.filter((info) => info.categoria === categoria.id);
      if (!items.length) continue;

      const seccion = document.createElement('section');
      seccion.className = 'grupo';
      seccion.dataset.categoria = categoria.id;

      const titulo = document.createElement('h2');
      titulo.className = 'grupo__titulo';
      titulo.id = `grupo-${categoria.id}`;
      titulo.textContent = categoria.nombre;
      seccion.setAttribute('aria-labelledby', titulo.id);

      const lista = document.createElement('ul');
      lista.className = 'cuadricula';
      for (const info of items) lista.append(crearMiniatura(info));

      seccion.append(titulo, lista);
      biblioteca.append(seccion);
    }
  }

  /** Explica en el panel (una sola vez) que no se encuentran las imágenes de los adornos. */
  let avisoImagenesMostrado = false;
  function avisarImagenesQueFaltan() {
    if (avisoImagenesMostrado) return;
    avisoImagenesMostrado = true;
    const nota = document.createElement('p');
    nota.className = 'biblioteca__aviso';
    nota.textContent =
      'No se encuentran las imágenes de los adornos en assets/ornaments/. ' +
      'Cópialas desde navidad-adornos-svg/svg/ y ejecuta «node tools/build-catalog.js» (ver README).';
    biblioteca.prepend(nota);
  }

  function crearMiniatura(info) {
    const item = document.createElement('li');
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'miniatura';
    boton.dataset.id = info.id;
    boton.title = info.nombre;

    const img = document.createElement('img');
    img.src = info.src;
    img.alt = info.nombre;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.draggable = false;
    img.addEventListener('load', () => recordarAspecto(info, img), { once: true });
    img.addEventListener('error', () => {
      boton.classList.add('miniatura--rota');
      avisarImagenesQueFaltan();
    }, { once: true });

    boton.append(img);
    item.append(boton);
    return item;
  }

  function filtrarBiblioteca() {
    const categoria = filtro.value;
    for (const grupo of biblioteca.querySelectorAll('.grupo')) {
      grupo.hidden = Boolean(categoria) && grupo.dataset.categoria !== categoria;
    }
    biblioteca.scrollTop = 0;
    biblioteca.scrollLeft = 0;
  }

  /*
   * Bandeja de adornos del diseño móvil (pantalla en vertical). Recogida
   * muestra una tira horizontal de adornos; desplegada, la cuadrícula entera.
   * Se despliega o recoge tocando «Adornos» o deslizando el asa (o la barrita
   * de arriba) hacia arriba o hacia abajo. En escritorio no hace nada.
   */

  /** Bandeja desplegada (solo tiene efecto en el diseño móvil). */
  let hojaAbierta = false;

  /** Con la bandeja recogida, los adornos forman una tira con scroll horizontal. */
  const enModoTira = () => MODO_MOVIL.matches && !hojaAbierta;

  function abrirHoja(abrir) {
    hojaAbierta = Boolean(abrir) && MODO_MOVIL.matches;
    panel.classList.toggle('panel--abierta', hojaAbierta);
    tirador.setAttribute('aria-expanded', String(hojaAbierta));
    tirador.title = hojaAbierta ? 'Recoger los adornos' : 'Ver todos los adornos';
  }

  /** Gesto de deslizar el asa: { pointerId, y0 } mientras el dedo está apoyado. */
  let gestoHoja = null;
  /** El "click" que sigue a deslizar el asa no debe volver a alternar la bandeja. */
  let ignorarClicHoja = false;

  /** Pulsar la barrita o el botón «Adornos»: empieza un posible gesto de deslizar. */
  function alPulsarAsa(evento) {
    if (!MODO_MOVIL.matches || !evento.isPrimary) return;
    if (!evento.target.closest('.tirador, .asa-hoja')) return;
    gestoHoja = { pointerId: evento.pointerId, y0: evento.clientY };
    ignorarClicHoja = false;
  }

  function alSoltarAsa(evento) {
    const g = gestoHoja;
    if (!g || evento.pointerId !== g.pointerId) return;
    gestoHoja = null;
    const dy = evento.clientY - g.y0;
    if (Math.abs(dy) < 16) return; // un toque: lo resuelve el evento "click"
    abrirHoja(dy < 0); // hacia arriba despliega, hacia abajo recoge
    ignorarClicHoja = true;
  }

  /** Clic o toque en la barrita o en «Adornos»: despliega o recoge la bandeja. */
  function alPulsarTirador() {
    if (ignorarClicHoja) {
      ignorarClicHoja = false;
      return;
    }
    abrirHoja(!hojaAbierta);
  }

  /** En la tira horizontal, la rueda del ratón (vertical) también la desplaza. */
  function alRuedaBiblioteca(evento) {
    if (!enModoTira() || evento.ctrlKey || Math.abs(evento.deltaY) <= Math.abs(evento.deltaX)) return;
    biblioteca.scrollLeft += evento.deltaY * (evento.deltaMode === 1 ? 16 : 1);
    evento.preventDefault();
  }

  /** Relación ancho/alto de un adorno: la del catálogo o, si falta, la medida al cargar. */
  function aspecto(info) {
    if (info.ancho > 0 && info.alto > 0) return info.ancho / info.alto;
    return aspectosMedidos.get(info.id) ?? 1;
  }

  function recordarAspecto(info, img) {
    if ((info.ancho > 0 && info.alto > 0) || aspectosMedidos.has(info.id)) return;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      aspectosMedidos.set(info.id, img.naturalWidth / img.naturalHeight);
      if (adornos.some((a) => a.id === info.id)) sincronizarEscena();
    }
  }


  /* ---------- 5. Lienzo: árbol y adornos colocados -------------------- */

  /** Nodo del DOM de cada adorno colocado, por uid. */
  const nodos = new Map();

  /** Caja visible del árbol en % del lienzo (para colocar adornos con el teclado). */
  let zonaArbol = null;

  /** Caja de píxeles no transparentes de la imagen del árbol (se calcula una vez por imagen). */
  let cajaArbol = null;

  /** Alto / ancho del lienzo (0,75 en 4:3). */
  function relacionEscena() {
    const ancho = escena.clientWidth;
    const alto = escena.clientHeight;
    return ancho && alto ? alto / ancho : 0.75;
  }

  /**
   * Medidas de un adorno en % de la ALTURA del lienzo, según su categoría,
   * su factor de tamaño (P/M/G o escala libre) y su relación de aspecto.
   */
  function medidas(info, factor) {
    const lado = (TAMANO_BASE[info.categoria] ?? TAMANO_BASE_DEFECTO) * factor;
    const asp = aspecto(info);
    return asp >= 1 ? { ancho: lado, alto: lado / asp } : { ancho: lado * asp, alto: lado };
  }

  function crearNodoAdorno(a, info) {
    const nodo = document.createElement('button');
    nodo.type = 'button';
    nodo.className = 'adorno';
    nodo.dataset.uid = a.uid;
    nodo.setAttribute('aria-describedby', 'ayuda-adorno');

    const img = document.createElement('img');
    img.src = imagenEnEscena(info);
    img.alt = info.nombre;
    img.draggable = false;
    img.addEventListener('load', () => recordarAspecto(info, img), { once: true });
    img.addEventListener('error', () => nodo.classList.add('adorno--roto'), { once: true });
    nodo.append(img);

    // Guirnaldas: asas en los extremos para escalarlas (solo se ven al seleccionarlas)
    if (esGuirnalda(info)) {
      nodo.classList.add('adorno--guirnalda');
      for (const lado of ['izq', 'der']) {
        const asa = document.createElement('span');
        asa.className = `asa asa--${lado}`;
        asa.setAttribute('aria-hidden', 'true');
        asa.title = 'Arrastra para cambiar el tamaño';
        nodo.append(asa);
      }
    }
    return nodo;
  }

  function aplicarEstilo(nodo, a, info, relacion) {
    const m = medidas(info, factorDe(a));
    nodo.style.left = `${a.x}%`;
    nodo.style.top = `${a.y}%`;
    nodo.style.width = `${m.ancho * relacion}%`; // % de altura → % de anchura
    nodo.style.height = `${m.alto}%`;
    nodo.style.zIndex = String(a.z);
    nodo.style.setProperty('--rot', `${a.rot}deg`);
    nodo.classList.toggle('seleccionado', a.uid === seleccionado);
    const giro = a.rot ? `, girado ${Math.abs(a.rot)}° a la ${a.rot > 0 ? 'derecha' : 'izquierda'}` : '';
    nodo.setAttribute('aria-label', `${info.nombre}, tamaño ${textoTamano(a)}${giro}`);
  }

  /** Refleja el estado en el DOM: crea, actualiza y elimina nodos de adornos. */
  function sincronizarEscena() {
    const relacion = relacionEscena();
    const vivos = new Set();

    for (const a of adornos) {
      const info = PORID.get(a.id);
      if (!info) continue;
      vivos.add(a.uid);
      let nodo = nodos.get(a.uid);
      if (!nodo) {
        nodo = crearNodoAdorno(a, info);
        nodos.set(a.uid, nodo);
        capa.append(nodo);
      }
      aplicarEstilo(nodo, a, info, relacion);
    }

    for (const [uid, nodo] of nodos) {
      if (!vivos.has(uid)) {
        nodo.remove();
        nodos.delete(uid);
      }
    }

    if (seleccionado && !vivos.has(seleccionado)) seleccionado = null;
    actualizarControles();
  }

  /** Prepara el árbol: si assets/tree.svg no carga, usa un árbol pixelado de reserva. */
  function prepararArbol() {
    const usarReserva = () => {
      console.warn('No se pudo cargar assets/tree.svg: se muestra un árbol de reserva.');
      arbol.src = arbolDeReserva();
    };
    arbol.addEventListener('load', colocarArbol);
    arbol.addEventListener('error', usarReserva, { once: true });
    if (arbol.complete) {
      if (arbol.naturalWidth) colocarArbol();
      else usarReserva();
    }
  }

  /**
   * Busca la caja de píxeles no transparentes de la imagen del árbol, en
   * coordenadas de su tamaño natural. Las imágenes grandes (el SVG declara
   * 1955×2465) se analizan reducidas a un máximo de 1024 px de lado.
   */
  function medirCajaVisible(img) {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const caja = { x0: 0, y0: 0, x1: w, y1: h, w, h };
    try {
      const f = Math.min(1, 1024 / Math.max(w, h));
      const mw = Math.max(1, Math.round(w * f));
      const mh = Math.max(1, Math.round(h * f));
      const lienzo = document.createElement('canvas');
      lienzo.width = mw;
      lienzo.height = mh;
      const ctx = lienzo.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, mw, mh);
      const { data } = ctx.getImageData(0, 0, mw, mh);
      let x0 = mw, y0 = mh, x1 = -1, y1 = -1;
      for (let y = 0; y < mh; y++) {
        for (let x = 0; x < mw; x++) {
          if (data[(y * mw + x) * 4 + 3] > 16) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (x1 >= 0) {
        const sx = w / mw;
        const sy = h / mh;
        Object.assign(caja, { x0: x0 * sx, y0: y0 * sy, x1: (x1 + 1) * sx, y1: (y1 + 1) * sy });
      }
    } catch {
      // Lienzo "contaminado" (p. ej. abriendo con file://): se usa la imagen entera.
    }
    return caja;
  }

  /** Calcula el tamaño y la posición del árbol (en % del lienzo). */
  function colocarArbol() {
    if (!arbol.naturalWidth) return;
    if (!cajaArbol || cajaArbol.src !== arbol.currentSrc) {
      cajaArbol = { ...medirCajaVisible(arbol), src: arbol.currentSrc };
    }
    const c = cajaArbol;
    const relacion = relacionEscena();
    const escala = ARBOL.altoPct / (c.y1 - c.y0);   // % del alto del lienzo por píxel de la imagen
    const escalaX = escala * relacion;              // % del ancho del lienzo por píxel de la imagen

    const izqDeseada = ARBOL.centroXPct - ((c.x0 + c.x1) / 2) * escalaX;
    const izqMinima = ARBOL.margenPct - c.x0 * escalaX;
    const izq = Math.max(izqDeseada, izqMinima);
    const abajo = ARBOL.sueloPct - (c.h - c.y1) * escala;

    escena.style.setProperty('--arbol-izq', `${izq}%`);
    escena.style.setProperty('--arbol-ajuste', '0%'); // anula el centrado por defecto del CSS
    escena.style.setProperty('--arbol-abajo', `${abajo}%`);
    escena.style.setProperty('--arbol-alto', `${c.h * escala}%`);

    zonaArbol = {
      izq: izq + c.x0 * escalaX,
      der: izq + c.x1 * escalaX,
      arriba: 100 - ARBOL.sueloPct - ARBOL.altoPct,
      abajo: 100 - ARBOL.sueloPct,
    };

    // Móvil en vertical: fracción del ancho del lienzo que debe caber en la pantalla
    // (el árbol y un margen). El CSS agranda el lienzo con ella. Es un valor en %,
    // así que no cambia al redimensionar (no provoca bucles con el ResizeObserver).
    const franja = limitar((zonaArbol.der - zonaArbol.izq + 2 * MARGEN_FRANJA) / 100, 0.3, 1);
    document.documentElement.style.setProperty('--franja-arbol', franja.toFixed(3));
  }

  /** Árbol pixelado sencillo (SVG) que se usa si falta assets/tree.svg. */
  function arbolDeReserva() {
    const rects = [];
    const fila = (x, y, w, color) => rects.push(`<rect x="${x}" y="${y}" width="${w}" height="1" fill="${color}"/>`);
    // Pisos de la copa: [fila inicial, fila final, semiancho arriba, semiancho abajo].
    // Se dibujan de abajo arriba para que cada piso solape al de debajo.
    const pisos = [[36, 56, 11, 23], [24, 44, 8, 19], [12, 31, 5, 14], [2, 18, 1, 9]];
    for (const [y0, y1, s0, s1] of pisos) {
      for (let y = y0; y < y1; y++) {
        const s = Math.round(s0 + ((s1 - s0) * (y - y0)) / (y1 - y0 - 1));
        fila(24 - s, y, 2 * s, '#2E8B4A');                    // verde base
        fila(24 + Math.ceil(s / 3), y, s - Math.ceil(s / 3), '#1E6236'); // sombra a la derecha
        if (y === y1 - 1) fila(24 - s, y, 2 * s, '#165029');  // borde inferior del piso
      }
    }
    rects.push('<rect x="20" y="56" width="8" height="8" fill="#7A4B2E"/><rect x="25" y="56" width="3" height="8" fill="#5C3720"/>');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640" viewBox="0 0 48 64" shape-rendering="crispEdges">${rects.join('')}</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  /** Prepara el vídeo de fondo; si falla, se queda el fondo de reserva del CSS. */
  function prepararVideo() {
    const sinVideo = () => {
      if (document.body.classList.contains('sin-video')) return;
      document.body.classList.add('sin-video');
      console.warn('No se pudo cargar assets/background.mp4: se usa el fondo de reserva.');
    };
    video.addEventListener('error', sinVideo);
    // Solo `video.error` indica un fallo real (networkState pasa un instante por
    // NETWORK_NO_SOURCE mientras el navegador elige la fuente). Y si al final carga, se muestra.
    if (video.error) sinVideo();
    video.addEventListener('loadeddata', () => document.body.classList.remove('sin-video'));

    // Respeta la preferencia de "reducir movimiento": el fondo se queda quieto.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      video.removeAttribute('autoplay');
      video.pause();
      return;
    }
    // Si el navegador bloquea la reproducción automática, se reintenta con la primera interacción.
    video.play()?.catch(() => {
      document.addEventListener('pointerdown', () => video.play().catch(() => {}), { once: true });
    });
  }


  /* ---------- 6. Acciones sobre los adornos, selección y controles ---- */

  const siguienteZ = () => adornos.reduce((max, a) => Math.max(max, a.z), 0) + 1;

  /** Añade un adorno en la posición indicada (en %) y lo selecciona. */
  function anadirAdorno(info, pos) {
    registrarCambio();
    const a = normalizar({ uid: nuevoUid(), id: info.id, x: pos.x, y: pos.y, tam: TAMANO_INICIAL, rot: 0, z: siguienteZ() });
    adornos.push(a);
    seleccionado = a.uid;
    confirmarCambios();
    return a.uid;
  }

  function moverAdorno(uid, pos, claveFusion = null) {
    const a = buscar(uid);
    if (!a) return;
    const x = limitar(pos.x, 0, 100);
    const y = limitar(pos.y, 0, 100);
    if (Math.abs(a.x - x) < 0.01 && Math.abs(a.y - y) < 0.01) return;
    registrarCambio(claveFusion);
    a.x = x;
    a.y = y;
    confirmarCambios();
  }

  function cambiarTamano(uid, tam) {
    const a = buscar(uid);
    const nuevo = limitar(tam, 0, ESCALAS.length - 1);
    if (!a || (a.tam === nuevo && a.escala === undefined)) return;
    registrarCambio();
    a.tam = nuevo;
    delete a.escala; // P/M/G anula la escala libre de las guirnaldas
    confirmarCambios();
    anunciar(`Tamaño ${NOMBRES_TAMANO[nuevo]}`);
  }

  /** Guirnaldas: multiplica su tamaño (teclas + y −). Pulsaciones seguidas se deshacen de una vez. */
  function escalarAdorno(uid, multiplicador) {
    const a = buscar(uid);
    if (!a) return;
    const nuevo = +limitar(factorDe(a) * multiplicador, ESCALA_MIN, ESCALA_MAX).toFixed(3);
    if (Math.abs(nuevo - factorDe(a)) < 0.001) {
      anunciar(multiplicador > 1 ? 'Ya está en el tamaño máximo' : 'Ya está en el tamaño mínimo');
      return;
    }
    registrarCambio(`escala:${uid}`);
    a.escala = nuevo;
    confirmarCambios();
    anunciar(`Tamaño ${textoTamano(a)}`);
  }

  function girar(uid, grados) {
    const a = buscar(uid);
    if (!a) return;
    const nuevo = limitar(a.rot + grados, -GIRO_MAX, GIRO_MAX);
    if (nuevo === a.rot) {
      anunciar('Ya está en el giro máximo');
      return;
    }
    registrarCambio(`girar:${uid}`);
    a.rot = nuevo;
    confirmarCambios();
  }

  function traerAlFrente(uid) {
    const a = buscar(uid);
    if (!a) return;
    const max = siguienteZ() - 1;
    if (a.z === max && adornos.filter((o) => o.z === max).length === 1) {
      anunciar('Ya está al frente');
      return;
    }
    registrarCambio();
    a.z = max + 1;
    confirmarCambios();
    anunciar('Adorno traído al frente');
  }

  function eliminarAdorno(uid) {
    const indice = adornos.findIndex((a) => a.uid === uid);
    if (indice < 0) return;
    const activo = document.activeElement;
    const teniaFoco = Boolean(nodos.get(uid)?.contains(activo) || controles.contains(activo));
    registrarCambio();
    const [a] = adornos.splice(indice, 1);
    if (seleccionado === uid) seleccionado = null;
    confirmarCambios();
    // El nodo enfocado ya no existe: el foco pasa al lienzo para no perderse.
    if (teniaFoco) escena.focus({ preventScroll: true });
    anunciar(`${PORID.get(a.id)?.nombre ?? 'Adorno'} eliminado`);
  }

  /** Posición inicial cuando se añade un adorno sin arrastrar (clic o teclado). */
  function posicionPorDefecto(info) {
    const z = zonaArbol ?? { izq: 30, der: 70, arriba: 8, abajo: 98 };
    const centro = (z.izq + z.der) / 2;
    const ancho = z.der - z.izq;
    const azar = (min, max) => min + Math.random() * (max - min);

    // Los regalos van al pie del árbol
    const esRegalo = info.categoria === 'gifts' || /(^|\/)gift/.test(info.id);
    if (esRegalo) {
      const m = medidas(info, ESCALAS[TAMANO_INICIAL]);
      return { x: centro + azar(-0.45, 0.45) * ancho, y: z.abajo - m.alto / 2 - azar(0, 2) };
    }
    // El resto, dentro de la copa (más estrecha arriba, como un triángulo)
    const t = azar(0.25, 0.8);
    return { x: centro + azar(-1, 1) * ancho * 0.4 * t, y: z.arriba + t * (z.abajo - z.arriba) };
  }

  function seleccionar(uid) {
    seleccionado = uid && buscar(uid) ? uid : null;
    for (const [id, nodo] of nodos) nodo.classList.toggle('seleccionado', id === seleccionado);
    actualizarControles();
  }

  /** Muestra la barra de controles junto al adorno seleccionado (o la oculta). */
  function actualizarControles() {
    const a = seleccionado ? buscar(seleccionado) : null;
    const nodo = a ? nodos.get(a.uid) : null;
    if (!nodo || (arrastre?.activo && arrastre.tipo === 'mover')) {
      controles.hidden = true;
      return;
    }

    // Justo detrás del adorno en el DOM: así Tab pasa del adorno a sus controles.
    if (nodo.nextElementSibling !== controles) {
      const focoDentro = controles.contains(document.activeElement);
      nodo.after(controles);
      if (focoDentro) nodo.focus({ preventScroll: true });
    }
    controles.hidden = false;

    for (const boton of controles.querySelectorAll('[data-tam]')) {
      boton.setAttribute('aria-pressed', String(a.escala === undefined && Number(boton.dataset.tam) === a.tam));
    }

    // Encima del adorno; si no cabe, debajo. Siempre dentro de la parte VISIBLE del
    // lienzo (en móvil el lienzo es más ancho que la pantalla y se recorta por los lados).
    const rCapa = capa.getBoundingClientRect();
    const rNodo = nodo.getBoundingClientRect();
    const ancho = controles.offsetWidth;
    const alto = controles.offsetHeight;
    const vista = document.documentElement;
    const minX = Math.max(0, -rCapa.left) + 4;
    const maxX = Math.min(rCapa.width, vista.clientWidth - rCapa.left) - ancho - 4;
    const minY = Math.max(0, -rCapa.top) + 4;
    const maxY = Math.min(rCapa.height, vista.clientHeight - rCapa.top) - alto - 4;
    let x = rNodo.left + rNodo.width / 2 - rCapa.left - ancho / 2;
    let y = rNodo.top - rCapa.top - alto - 10;
    if (y < minY) y = rNodo.bottom - rCapa.top + 10;
    x = limitar(x, minX, Math.max(minX, maxX));
    y = limitar(y, minY, Math.max(minY, maxY));
    controles.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  function alPulsarControl(evento) {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton || !seleccionado) return;
    const a = buscar(seleccionado);
    if (!a) return;
    switch (boton.dataset.accion) {
      case 'tam': cambiarTamano(a.uid, Number(boton.dataset.tam)); break;
      case 'girar-izq': girar(a.uid, -PASO_GIRO); break;
      case 'girar-der': girar(a.uid, PASO_GIRO); break;
      case 'frente': traerAlFrente(a.uid); break;
      case 'eliminar': eliminarAdorno(a.uid); break;
    }
  }

  /** Convierte un icono de texto ('#' = píxel) en un SVG nítido. */
  function iconoPixel(filas) {
    let d = '';
    filas.forEach((fila, y) => {
      for (const tramo of fila.matchAll(/#+/g)) d += `M${tramo.index} ${y}h${tramo[0].length}v1h-${tramo[0].length}z`;
    });
    return `<svg viewBox="0 0 ${filas[0].length} ${filas.length}" aria-hidden="true" focusable="false" shape-rendering="crispEdges"><path fill="currentColor" d="${d}"/></svg>`;
  }


  /* ---------- 7. Drag & drop con Pointer Events ----------------------- */

  /**
   * Arrastre en curso (o pendiente de superar el umbral). Campos:
   *  tipo: 'nuevo' (desde el panel) | 'mover' (un adorno ya colocado)
   *  info, uid, factor (de tamaño), rot, origen (elemento pulsado), pointerId, pointerType,
   *  inicioX/inicioY, x/y (puntero), desfaseX/desfaseY (puntero → centro del fantasma),
   *  activo (ya se arrastra), armado (táctil: pulsación larga cumplida), temporizador,
   *  ejeScroll ('y' en la cuadrícula; 'x' en la tira de la bandeja móvil recogida).
   */
  let arrastre = null;

  /** Evita que el "click" que sigue a un arrastre añada otro adorno. */
  let ignorarClicHasta = 0;

  function iniciarPendiente(evento, datos) {
    cancelarArrastre();
    arrastre = {
      desfaseX: 0,
      desfaseY: 0,
      ...datos,
      pointerId: evento.pointerId,
      pointerType: evento.pointerType,
      inicioX: evento.clientX,
      inicioY: evento.clientY,
      x: evento.clientX,
      y: evento.clientY,
      activo: false,
      // En táctil, desde el panel, hay que mantener pulsado o arrastrar en el sentido
      // contrario al scroll de la biblioteca: en horizontal en la cuadrícula (que se
      // desplaza en vertical) y hacia arriba en la tira del móvil (que va en horizontal).
      armado: !(evento.pointerType === 'touch' && datos.tipo === 'nuevo'),
      ejeScroll: enModoTira() ? 'x' : 'y',
      temporizador: 0,
    };
    if (!arrastre.armado) {
      arrastre.temporizador = setTimeout(() => {
        if (arrastre && !arrastre.activo) {
          arrastre.armado = true;
          arrastre.origen.classList.add('miniatura--lista');
        }
      }, PULSACION_LARGA);
    }
    window.addEventListener('pointermove', alMoverPuntero);
    window.addEventListener('pointerup', alSoltarPuntero);
    window.addEventListener('pointercancel', cancelarArrastre);
  }

  function alPulsarMiniatura(evento) {
    const boton = evento.target.closest('.miniatura');
    if (!boton || !evento.isPrimary || (evento.pointerType === 'mouse' && evento.button !== 0)) return;
    const info = PORID.get(boton.dataset.id);
    if (!info) return;
    iniciarPendiente(evento, { tipo: 'nuevo', info, factor: ESCALAS[TAMANO_INICIAL], rot: 0, origen: boton });
    // Gesto nuevo: el clic que llegue ahora es de este gesto, no del arrastre anterior.
    ignorarClicHasta = 0;
  }

  function alPulsarAdorno(evento) {
    const nodo = evento.target.closest('.adorno');
    if (!nodo || !evento.isPrimary || (evento.pointerType === 'mouse' && evento.button !== 0)) return;
    const a = buscar(nodo.dataset.uid);
    if (!a) return;
    const asa = evento.target.closest('.asa');
    if (asa) {
      iniciarRedimension(evento, nodo, a, asa);
      return;
    }
    seleccionar(a.uid);
    nodo.focus({ preventScroll: true });
    const r = nodo.getBoundingClientRect();
    iniciarPendiente(evento, {
      tipo: 'mover',
      info: PORID.get(a.id),
      uid: a.uid,
      factor: factorDe(a),
      rot: a.rot,
      origen: nodo,
      // Se conserva el punto por el que se agarró el adorno
      desfaseX: evento.clientX - (r.left + r.width / 2),
      desfaseY: evento.clientY - (r.top + r.height / 2),
    });
  }

  /*
   * Redimensionado de guirnaldas con sus asas: el tamaño crece o decrece en
   * proporción a la distancia entre el puntero y el centro de la guirnalda,
   * así que funciona igual con cualquier asa y con la guirnalda girada.
   */
  let redimension = null;

  function iniciarRedimension(evento, nodo, a, asa) {
    evento.preventDefault();
    cancelarArrastre();
    seleccionar(a.uid);
    nodo.focus({ preventScroll: true });
    const r = nodo.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    redimension = {
      uid: a.uid,
      pointerId: evento.pointerId,
      asa,
      cx,
      cy,
      distancia0: Math.max(6, Math.hypot(evento.clientX - cx, evento.clientY - cy)),
      factor0: factorDe(a),
      cambiado: false,
    };
    try {
      asa.setPointerCapture(evento.pointerId);
    } catch {
      /* el puntero ya no existe */
    }
    document.body.classList.add('redimensionando');
    window.addEventListener('pointermove', alRedimensionar);
    window.addEventListener('pointerup', terminarRedimension);
    window.addEventListener('pointercancel', terminarRedimension);
  }

  function alRedimensionar(evento) {
    const r = redimension;
    if (!r || evento.pointerId !== r.pointerId) return;
    const a = buscar(r.uid);
    if (!a) return;
    const distancia = Math.hypot(evento.clientX - r.cx, evento.clientY - r.cy);
    const factor = +limitar((r.factor0 * distancia) / r.distancia0, ESCALA_MIN, ESCALA_MAX).toFixed(3);
    if (factor === factorDe(a)) return;
    if (!r.cambiado) {
      registrarCambio(); // todo el gesto se deshace de una vez
      r.cambiado = true;
    }
    a.escala = factor;
    sincronizarEscena(); // se guarda al soltar
  }

  function terminarRedimension(evento) {
    const r = redimension;
    if (!r || (evento?.pointerId !== undefined && evento.pointerId !== r.pointerId)) return;
    window.removeEventListener('pointermove', alRedimensionar);
    window.removeEventListener('pointerup', terminarRedimension);
    window.removeEventListener('pointercancel', terminarRedimension);
    try {
      if (r.asa.hasPointerCapture?.(r.pointerId)) r.asa.releasePointerCapture(r.pointerId);
    } catch {
      /* sin captura que liberar */
    }
    document.body.classList.remove('redimensionando');
    redimension = null;
    if (r.cambiado) {
      guardarEstado();
      actualizarBotones();
      const a = buscar(r.uid);
      if (a) anunciar(`Tamaño ${textoTamano(a)}`);
    }
  }

  /** Pulsar en una zona vacía del lienzo (o en el árbol) deselecciona. En móvil, además, recoge la bandeja. */
  function alPulsarEscena(evento) {
    abrirHoja(false);
    if (!evento.target.closest('.adorno, .controles')) seleccionar(null);
  }

  function alMoverPuntero(evento) {
    if (!arrastre || evento.pointerId !== arrastre.pointerId) return;
    arrastre.x = evento.clientX;
    arrastre.y = evento.clientY;

    if (!arrastre.activo) {
      const dx = evento.clientX - arrastre.inicioX;
      const dy = evento.clientY - arrastre.inicioY;
      const umbral = arrastre.pointerType === 'touch' ? UMBRAL_TACTIL : UMBRAL_RATON;
      if (Math.hypot(dx, dy) < umbral) return;
      // Táctil sin pulsación larga: un gesto en el sentido del scroll se deja al
      // navegador (desplaza la biblioteca); solo el otro sentido inicia el arrastre.
      const haciaElScroll = arrastre.ejeScroll === 'x' ? Math.abs(dx) >= Math.abs(dy) : Math.abs(dy) >= Math.abs(dx);
      if (!arrastre.armado && haciaElScroll) {
        cancelarArrastre();
        return;
      }
      empezarArrastre();
    }
    moverFantasma();
  }

  /** Bloquea el scroll del panel mientras se arrastra un adorno con el dedo. */
  function alMoverTactil(evento) {
    if (arrastre && (arrastre.activo || arrastre.armado)) evento.preventDefault();
  }

  function empezarArrastre() {
    const d = arrastre;
    d.activo = true;
    clearTimeout(d.temporizador);
    d.origen.classList.remove('miniatura--lista');
    document.body.classList.add('arrastrando');
    try {
      d.origen.setPointerCapture(d.pointerId); // seguimos recibiendo eventos aunque salga de la ventana
    } catch {
      /* el puntero ya no existe: no pasa nada */
    }

    // El fantasma tiene el tamaño que tendrá el adorno en el lienzo
    const alturaEscena = escena.getBoundingClientRect().height;
    const m = medidas(d.info, d.factor);
    d.ancho = (m.ancho / 100) * alturaEscena;
    d.alto = (m.alto / 100) * alturaEscena;
    fantasma.src = imagenEnEscena(d.info);
    fantasma.style.width = `${d.ancho}px`;
    fantasma.style.height = `${d.alto}px`;
    fantasma.hidden = false;

    if (d.tipo === 'nuevo') {
      ignorarClicHasta = Infinity;
      // Con el dedo, el fantasma va un poco por encima para que se vea
      if (d.pointerType === 'touch') d.desfaseY = d.alto / 2 + 16;
      // Móvil: la bandeja desplegada se recoge para dejar ver el árbol donde soltarlo
      abrirHoja(false);
    } else {
      d.origen.classList.add('arrastrando');
      actualizarControles();
    }
  }

  /** Centro del fantasma en coordenadas de la ventana. */
  function centroFantasma() {
    return { x: arrastre.x - arrastre.desfaseX, y: arrastre.y - arrastre.desfaseY };
  }

  function moverFantasma() {
    const c = centroFantasma();
    fantasma.style.transform =
      `translate(${c.x - arrastre.ancho / 2}px, ${c.y - arrastre.alto / 2}px) rotate(${arrastre.rot}deg)`;
    const zona = zonaEn(c.x, c.y);
    escena.classList.toggle('escena--destino', zona === 'escena');
    panel.classList.toggle('panel--papelera', zona === 'panel' && arrastre.tipo === 'mover');
  }

  const dentro = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

  function zonaEn(x, y) {
    // Primero el panel: en móvil, la bandeja desplegada queda por encima del lienzo
    if (dentro(panel.getBoundingClientRect(), x, y)) return 'panel';
    if (dentro(escena.getBoundingClientRect(), x, y)) return 'escena';
    return null;
  }

  /** Coordenadas de ventana → % del lienzo. */
  function aPorcentaje(x, y) {
    const r = escena.getBoundingClientRect();
    return { x: ((x - r.left) / r.width) * 100, y: ((y - r.top) / r.height) * 100 };
  }

  function alSoltarPuntero(evento) {
    if (!arrastre || evento.pointerId !== arrastre.pointerId) return;
    const d = arrastre;
    if (!d.activo) {
      // No hubo arrastre: es un clic. Para las miniaturas lo gestiona el evento "click".
      terminarArrastre();
      return;
    }

    const c = centroFantasma();
    const zona = zonaEn(c.x, c.y);
    terminarArrastre();
    ignorarClicHasta = performance.now() + 400;

    if (d.tipo === 'nuevo') {
      if (zona === 'escena') {
        anadirAdorno(d.info, aPorcentaje(c.x, c.y));
        anunciar(`${d.info.nombre} añadido`);
      }
    } else if (zona === 'panel') {
      eliminarAdorno(d.uid); // arrastrarlo de vuelta al panel lo elimina
    } else if (zona === 'escena') {
      moverAdorno(d.uid, aPorcentaje(c.x, c.y));
    }
    // Si se suelta fuera de ambos, el adorno vuelve a su sitio.
  }

  /** Limpia el arrastre en curso sin aplicar cambios (Escape, pointercancel...). */
  function cancelarArrastre() {
    if (!arrastre) return;
    if (arrastre.activo) ignorarClicHasta = performance.now() + 400;
    terminarArrastre();
  }

  function terminarArrastre() {
    const d = arrastre;
    if (!d) return;
    clearTimeout(d.temporizador);
    window.removeEventListener('pointermove', alMoverPuntero);
    window.removeEventListener('pointerup', alSoltarPuntero);
    window.removeEventListener('pointercancel', cancelarArrastre);
    try {
      if (d.origen.hasPointerCapture?.(d.pointerId)) d.origen.releasePointerCapture(d.pointerId);
    } catch {
      /* sin captura que liberar */
    }
    d.origen.classList.remove('miniatura--lista', 'arrastrando');
    document.body.classList.remove('arrastrando');
    escena.classList.remove('escena--destino');
    panel.classList.remove('panel--papelera');
    fantasma.hidden = true;
    fantasma.removeAttribute('src');
    arrastre = null;
    actualizarControles();
  }

  /** Clic (o Intro/Espacio) en una miniatura: añade el adorno sin arrastrar. */
  function alActivarMiniatura(evento) {
    const boton = evento.target.closest('.miniatura');
    if (!boton) return;
    if (performance.now() < ignorarClicHasta) return; // venía de un arrastre
    const info = PORID.get(boton.dataset.id);
    if (!info) return;
    anadirAdorno(info, posicionPorDefecto(info));
    abrirHoja(false); // móvil: se recoge la bandeja para ver dónde ha quedado
    anunciar(`${info.nombre} añadido al árbol`);
  }


  /* ---------- 8. Teclado ---------------------------------------------- */

  function alPulsarTecla(evento) {
    if (modal.open || bienvenida.open) return; // los diálogos gestionan sus propias teclas
    const objetivo = evento.target instanceof Element ? evento.target : null;
    if (objetivo?.closest('input, textarea, select, [contenteditable="true"]')) return;

    const tecla = evento.key;
    const modificador = evento.ctrlKey || evento.metaKey;

    // Ctrl/Cmd + Z: deshacer
    if (modificador && !evento.shiftKey && !evento.altKey && tecla.toLowerCase() === 'z') {
      evento.preventDefault();
      deshacer();
      return;
    }

    if (tecla === 'Escape') {
      if (arrastre) cancelarArrastre();
      else if (hojaAbierta) abrirHoja(false);
      else if (seleccionado) seleccionar(null);
      return;
    }

    // M: activar o silenciar la música
    if (!modificador && !evento.altKey && tecla.toLowerCase() === 'm') {
      alternarMusica();
      return;
    }

    // El adorno sobre el que actúa el teclado: el enfocado o, desde sus controles, el seleccionado
    const nodo = objetivo?.closest('.adorno');
    const uid = nodo?.dataset.uid ?? (objetivo?.closest('.controles') ? seleccionado : null);

    // Supr elimina el adorno seleccionado; Retroceso, solo si el foco está en él
    if (tecla === 'Delete' || (tecla === 'Backspace' && uid)) {
      const aEliminar = uid ?? seleccionado;
      if (aEliminar) {
        evento.preventDefault();
        eliminarAdorno(aEliminar);
      }
      return;
    }

    const a = uid ? buscar(uid) : null;
    if (!a || modificador || evento.altKey) return;
    if (seleccionado !== a.uid) seleccionar(a.uid);

    const paso = evento.shiftKey ? 3 : 0.5;
    const mover = (dx, dy) => moverAdorno(a.uid, { x: a.x + dx, y: a.y + dy }, `teclado:${a.uid}`);

    switch (tecla) {
      case 'ArrowLeft': mover(-paso, 0); break;
      case 'ArrowRight': mover(paso, 0); break;
      case 'ArrowUp': mover(0, -paso); break;
      case 'ArrowDown': mover(0, paso); break;
      case '+': case '=':
        if (esGuirnalda(PORID.get(a.id))) escalarAdorno(a.uid, PASO_ESCALA);
        else cambiarTamano(a.uid, a.tam + 1);
        break;
      case '-': case '_':
        if (esGuirnalda(PORID.get(a.id))) escalarAdorno(a.uid, 1 / PASO_ESCALA);
        else cambiarTamano(a.uid, a.tam - 1);
        break;
      case 'r': case 'R': girar(a.uid, evento.shiftKey ? -PASO_GIRO : PASO_GIRO); break;
      case 'f': case 'F': traerAlFrente(a.uid); break;
      default: return; // tecla sin uso: no se bloquea su comportamiento normal
    }
    evento.preventDefault();
  }


  /* ---------- 9. Descarga del árbol (JPG y PNG) y modal final -------- */

  /** URLs temporales de las imágenes generadas (se liberan al generar otras). */
  let urlVistaPrevia = '';
  let urlJpg = '';

  /**
   * Compone la imagen final en un canvas: fotograma actual del vídeo + árbol + adornos.
   * Se dibuja todo sin suavizado (imageSmoothingEnabled = false) para conservar los píxeles.
   * @returns {Promise<HTMLCanvasElement>}
   */
  async function componerImagen() {
    const rEscena = escena.getBoundingClientRect();
    const region = regionDeVideo(rEscena);

    // Abierta con doble clic (file://): se dibuja desde las copias de js/recursos-locales.js
    const locales = MODO_ARCHIVO ? await cargarRecursosLocales() : null;
    if (MODO_ARCHIVO && !locales) throw new Error('No se pudo cargar js/recursos-locales.js');

    // Tamaño final: múltiplo entero de los píxeles de vídeo visibles (si hay vídeo)
    let W = ANCHO_EXPORTACION;
    if (region) W = Math.round(region.ancho * Math.max(1, Math.round(ANCHO_EXPORTACION / region.ancho)));
    const H = Math.round((W * rEscena.height) / rEscena.width);
    const k = W / rEscena.width; // px de pantalla → px de la imagen

    const lienzo = document.createElement('canvas');
    lienzo.width = W;
    lienzo.height = H;
    const ctx = lienzo.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    // 1. Fondo: el fotograma actual del vídeo, recortado a lo que se ve tras el lienzo
    let fuenteVideo = video;
    if (locales && region) {
      const copia = locales[video.getAttribute('src')];
      fuenteVideo = copia ? await videoEnElMismoInstante(copia).catch(() => null) : null;
    }
    if (!fuenteVideo || !dibujarFotogramaVideo(ctx, region, W, H, fuenteVideo)) dibujarFondoReserva(ctx, W, H);

    // 2. Árbol, en la misma posición que en pantalla
    if (arbol.complete && arbol.naturalWidth) {
      const r = arbol.getBoundingClientRect();
      const copia = locales?.[arbol.getAttribute('src')];
      const imagenArbol = copia ? await cargarImagen(copia).catch(() => null) : arbol;
      if (imagenArbol) {
        ctx.drawImage(imagenArbol, (r.left - rEscena.left) * k, (r.top - rEscena.top) * k, r.width * k, r.height * k);
      }
    }

    // 3. Adornos, de atrás hacia delante
    const ordenados = [...adornos].sort((a, b) => a.z - b.z);
    const urlsTemporales = [];
    const imagenes = await Promise.all(
      ordenados.map((a) => {
        const info = PORID.get(a.id);
        const m = medidas(info, factorDe(a));
        return imagenParaLienzo(info, (m.ancho / 100) * H, (m.alto / 100) * H, urlsTemporales, locales);
      })
    );
    ordenados.forEach((a, i) => {
      const img = imagenes[i];
      if (!img) return;
      const m = medidas(PORID.get(a.id), factorDe(a));
      const w = (m.ancho / 100) * H;
      const h = (m.alto / 100) * H;
      ctx.save();
      ctx.translate((a.x / 100) * W, (a.y / 100) * H);
      ctx.rotate((a.rot * Math.PI) / 180);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
    });
    urlsTemporales.forEach((url) => URL.revokeObjectURL(url));
    return lienzo;
  }

  /** Convierte el canvas en un archivo (PNG o JPG). */
  function aArchivo(lienzo, tipo, calidad) {
    return new Promise((resolver, rechazar) => {
      lienzo.toBlob((blob) => (blob ? resolver(blob) : rechazar(new Error('toBlob devolvió null'))), tipo, calidad);
    });
  }

  /**
   * Zona del vídeo (en píxeles del propio vídeo) que se ve detrás del lienzo,
   * teniendo en cuenta el object-fit: cover. Devuelve null si no hay vídeo.
   */
  function regionDeVideo(rEscena) {
    if (document.body.classList.contains('sin-video') || video.readyState < 2 || !video.videoWidth) return null;
    const rVideo = video.getBoundingClientRect();
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    // object-fit: cover → misma escala en ambos ejes, centrado
    const escala = Math.max(rVideo.width / vw, rVideo.height / vh);
    const origenX = rVideo.left + (rVideo.width - vw * escala) / 2;
    const origenY = rVideo.top + (rVideo.height - vh * escala) / 2;
    return {
      x: (rEscena.left - origenX) / escala,
      y: (rEscena.top - origenY) / escala,
      ancho: rEscena.width / escala,
      alto: rEscena.height / escala,
    };
  }

  /** Dibuja el fotograma actual del vídeo, recortado exactamente como se ve tras el lienzo. */
  function dibujarFotogramaVideo(ctx, region, W, H, fuente = video) {
    if (!region) return false;
    try {
      ctx.drawImage(fuente, region.x, region.y, region.ancho, region.alto, 0, 0, W, H);
      return true;
    } catch (err) {
      console.warn('No se pudo capturar el fotograma del vídeo:', err);
      return false;
    }
  }

  /** Fondo de reserva (cielo nocturno con suelo nevado) si no hay vídeo. */
  function dibujarFondoReserva(ctx, W, H) {
    const cielo = ctx.createLinearGradient(0, 0, 0, H);
    cielo.addColorStop(0, '#0E0C26');
    cielo.addColorStop(0.55, '#24224A');
    cielo.addColorStop(1, '#3B2E6E');
    ctx.fillStyle = cielo;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#D6DDF8';
    ctx.fillRect(0, Math.round(H * 0.88), W, H); // suelo nevado, como en el CSS
  }

  /**
   * Carga la imagen de un adorno lista para el canvas. Los SVG se rasterizan
   * al tamaño final exacto (con bordes nítidos), lo que además evita fallos de
   * Firefox con SVG sin dimensiones intrínsecas.
   */
  async function imagenParaLienzo(info, ancho, alto, urlsTemporales, locales = null) {
    const src = imagenEnEscena(info);
    const copia = locales?.[src];
    if (/\.svg$/i.test(src)) {
      try {
        let texto;
        if (copia) {
          texto = textoDeDataUri(copia);
        } else {
          const respuesta = await fetch(src);
          if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
          texto = await respuesta.text();
        }
        const doc = new DOMParser().parseFromString(texto, 'image/svg+xml');
        const svg = doc.documentElement;
        if (svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('SVG no válido');
        // Sin viewBox, al cambiar width/height se recortaría en vez de escalar
        if (!svg.hasAttribute('viewBox')) {
          const w = parseFloat(svg.getAttribute('width')) || info.ancho;
          const h = parseFloat(svg.getAttribute('height')) || info.alto;
          if (w > 0 && h > 0) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        }
        svg.setAttribute('width', String(Math.max(1, Math.round(ancho))));
        svg.setAttribute('height', String(Math.max(1, Math.round(alto))));
        svg.setAttribute('shape-rendering', 'crispEdges');
        // Guirnaldas animadas: en la imagen final, todas las luces encendidas
        const sinParpadeo = doc.createElementNS('http://www.w3.org/2000/svg', 'style');
        sinParpadeo.textContent = '.luz{animation:none!important;opacity:1!important}';
        svg.append(sinParpadeo);
        const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        urlsTemporales.push(url);
        return await cargarImagen(url);
      } catch (err) {
        console.warn(`No se pudo rasterizar ${src}; se usa la imagen tal cual.`, err);
      }
    }
    return cargarImagen(copia ?? src).catch(() => null);
  }

  /*
   * Descarga desde file:// (index.html abierto con doble clic). Ahí el navegador
   * no deja leer archivos locales desde un <canvas>, pero sí cargar scripts: por
   * eso tools/build-catalog.js genera js/recursos-locales.js con una copia (data:
   * URI) del vídeo, el árbol y los adornos. Solo se carga al pulsar «Terminar
   * árbol» en ese caso; desde un servidor web no se usa.
   */
  const MODO_ARCHIVO = location.protocol === 'file:';
  let promesaRecursos = null;

  function cargarRecursosLocales() {
    promesaRecursos ??= new Promise((resolver) => {
      if (window.NavidadRecursosLocales) {
        resolver(window.NavidadRecursosLocales);
        return;
      }
      const script = document.createElement('script');
      script.src = 'js/recursos-locales.js';
      script.onload = () => resolver(window.NavidadRecursosLocales ?? null);
      script.onerror = () => {
        promesaRecursos = null; // se reintentará en la siguiente descarga
        resolver(null);
      };
      document.head.append(script);
    });
    return promesaRecursos;
  }

  /** Texto de un data: URI en base64 (UTF-8). */
  function textoDeDataUri(uri) {
    const binario = atob(uri.slice(uri.indexOf(',') + 1));
    return new TextDecoder().decode(Uint8Array.from(binario, (c) => c.charCodeAt(0)));
  }

  /** Espera un evento de un elemento multimedia (con tiempo máximo). */
  function esperarEvento(elemento, tipo, ms) {
    return new Promise((resolver, rechazar) => {
      const limpiar = () => {
        clearTimeout(temporizador);
        elemento.removeEventListener(tipo, alOcurrir);
        elemento.removeEventListener('error', alFallar);
      };
      const alOcurrir = () => { limpiar(); resolver(); };
      const alFallar = () => { limpiar(); rechazar(new Error(`Error del vídeo esperando "${tipo}"`)); };
      const temporizador = setTimeout(() => { limpiar(); rechazar(new Error(`Tiempo agotado esperando "${tipo}"`)); }, ms);
      elemento.addEventListener(tipo, alOcurrir);
      elemento.addEventListener('error', alFallar);
    });
  }

  /** Vídeo auxiliar (desde la copia local) llevado al mismo instante que el fondo visible. */
  let videoCopia = null;
  async function videoEnElMismoInstante(dataUri) {
    if (!videoCopia) {
      videoCopia = document.createElement('video');
      videoCopia.muted = true;
      videoCopia.playsInline = true;
      videoCopia.preload = 'auto';
      videoCopia.src = dataUri;
    }
    if (videoCopia.readyState < 2) await esperarEvento(videoCopia, 'loadeddata', 8000);
    const buscado = esperarEvento(videoCopia, 'seeked', 3000).catch(() => {}); // si tarda, vale el fotograma que haya
    videoCopia.currentTime = Math.min(video.currentTime, Math.max(0, (videoCopia.duration || 0) - 0.05));
    await buscado;
    return videoCopia;
  }

  function cargarImagen(src) {
    return new Promise((resolver, rechazar) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolver(img);
      img.onerror = () => rechazar(new Error(`No se pudo cargar ${src}`));
      img.src = src;
    });
  }

  async function terminarArbol() {
    if (btnTerminar.getAttribute('aria-busy') === 'true') return;
    seleccionar(null);
    btnTerminar.setAttribute('aria-busy', 'true');
    const textoOriginal = btnTerminar.textContent;
    btnTerminar.textContent = 'Generando…';
    try {
      const lienzo = await componerImagen();
      const [png, jpg] = await Promise.all([aArchivo(lienzo, 'image/png'), aArchivo(lienzo, 'image/jpeg', CALIDAD_JPG)]);
      if (urlVistaPrevia) URL.revokeObjectURL(urlVistaPrevia);
      if (urlJpg) URL.revokeObjectURL(urlJpg);
      urlVistaPrevia = URL.createObjectURL(png);
      urlJpg = URL.createObjectURL(jpg);
      const nombre = `arbol-bonitu-navidad-${new Date().toISOString().slice(0, 10)}`;
      vistaPrevia.src = urlVistaPrevia;
      enlaceDescarga.href = urlVistaPrevia;
      enlaceDescarga.download = `${nombre}.png`;
      enlaceDescargaJpg.href = urlJpg;
      enlaceDescargaJpg.download = `${nombre}.jpg`;
      // «Compartir» solo aparece si el navegador sabe compartir archivos (móviles, sobre todo)
      archivoCompartir = new File([jpg], `${nombre}.jpg`, { type: 'image/jpeg' });
      btnCompartir.hidden = !puedeCompartir(archivoCompartir);
      modal.showModal();
    } catch (err) {
      console.error('Error al generar la imagen:', err);
      anunciar(MODO_ARCHIVO
        ? 'No se pudo preparar la descarga: falta js/recursos-locales.js. Ejecuta «node tools/build-catalog.js» o abre la app con «Abrir Bonitu Navidad.command».'
        : 'No se pudo generar la imagen. Inténtalo de nuevo.');
    } finally {
      btnTerminar.textContent = textoOriginal;
      btnTerminar.removeAttribute('aria-busy');
    }
  }


  /** JPG listo para compartir con la hoja de compartir del sistema (Mail, mensajería...). */
  let archivoCompartir = null;

  function puedeCompartir(archivo) {
    try {
      return Boolean(navigator.canShare?.({ files: [archivo] }));
    } catch {
      return false;
    }
  }

  async function compartirArbol() {
    if (!archivoCompartir) return;
    try {
      await navigator.share({ files: [archivoCompartir], title: 'Mi árbol de Bonitu Navidad' });
    } catch (err) {
      if (err?.name === 'AbortError') return; // el usuario cerró la hoja de compartir
      console.warn('No se pudo compartir la imagen:', err);
      btnCompartir.hidden = true;
      enlaceDescargaJpg.focus();
    }
  }

  /** Cierra el modal al pulsar fuera de la ventana (sobre el fondo oscurecido). */
  function alPulsarModal(evento) {
    if (evento.target !== modal) return;
    const r = modal.getBoundingClientRect();
    if (!dentro(r, evento.clientX, evento.clientY)) modal.close();
  }


  /* ---------- 10. Música de fondo ------------------------------------- */

  /*
   * La música suena en bucle desde el arranque. Los navegadores no dejan
   * reproducir sonido hasta que el usuario interactúa con la página, así que
   * se intenta al cargar y, si se bloquea, en la primera interacción (clic,
   * toque o tecla). El botón del panel (o la tecla M) la silencia, y la
   * preferencia se recuerda entre visitas.
   */

  /** Eventos que los navegadores aceptan como interacción para permitir el sonido. */
  const EVENTOS_ACTIVACION = ['pointerdown', 'pointerup', 'keydown', 'touchend', 'click'];

  /** Preferencia del usuario: true = la música debe sonar. */
  let musicaActiva = true;

  function prepararMusica() {
    try {
      musicaActiva = localStorage.getItem(CLAVE_MUSICA) !== 'no';
    } catch {
      /* sin localStorage: se queda activada */
    }
    musica.volume = VOLUMEN_MUSICA;
    musica.addEventListener('error', () => {
      console.warn('No se pudo cargar assets/bgmusic.mp3: la app sigue sin música.');
      btnMusica.hidden = true;
    });
    actualizarBotonMusica();

    for (const tipo of EVENTOS_ACTIVACION) document.addEventListener(tipo, alPrimeraInteraccion, true);
    // Con la pestaña oculta, la música se pausa; al volver, sigue donde estaba.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) musica.pause();
      else reproducirMusica();
    });
    reproducirMusica();
  }

  function reproducirMusica() {
    if (!musicaActiva || document.hidden || musica.error) return;
    musica.play()
      .then(() => {
        for (const tipo of EVENTOS_ACTIVACION) document.removeEventListener(tipo, alPrimeraInteraccion, true);
      })
      .catch(() => {
        /* El navegador aún no lo permite: se reintentará con la siguiente interacción. */
      });
  }

  function alPrimeraInteraccion(evento) {
    // El botón de música y la tecla M deciden por sí mismos (si no, se encendería y apagaría a la vez).
    if (evento.target instanceof Element && evento.target.closest('#btn-musica')) return;
    if (evento.type === 'keydown' && evento.key?.toLowerCase() === 'm') return;
    reproducirMusica();
  }

  function alternarMusica() {
    // Activada pero bloqueada por el navegador: este gesto ya es una interacción, así que suena.
    if (musicaActiva && musica.paused) {
      reproducirMusica();
      return;
    }
    musicaActiva = !musicaActiva;
    try {
      localStorage.setItem(CLAVE_MUSICA, musicaActiva ? 'si' : 'no');
    } catch {
      /* sin localStorage: la preferencia dura solo esta visita */
    }
    if (musicaActiva) reproducirMusica();
    else musica.pause();
    actualizarBotonMusica();
    anunciar(musicaActiva ? 'Música activada' : 'Música silenciada');
  }

  function actualizarBotonMusica() {
    btnMusica.innerHTML = iconoPixel(ICONOS[musicaActiva ? 'musica-si' : 'musica-no']);
    btnMusica.setAttribute('aria-pressed', String(musicaActiva));
    btnMusica.title = musicaActiva ? 'Silenciar la música (M)' : 'Activar la música (M)';
  }


  /* ---------- 11. Arranque -------------------------------------------- */

  function conectarEventos() {
    // Panel
    btnDeshacer.addEventListener('click', deshacer);
    btnVaciar.addEventListener('click', vaciarArbol);
    btnTerminar.addEventListener('click', terminarArbol);
    btnMusica.addEventListener('click', alternarMusica);
    // Al cerrar la bienvenida («¡A decorar!») empieza la música: ese clic es la interacción que piden los navegadores
    bienvenida.addEventListener('close', reproducirMusica);
    filtro.addEventListener('change', filtrarBiblioteca);
    biblioteca.addEventListener('pointerdown', alPulsarMiniatura);
    biblioteca.addEventListener('click', alActivarMiniatura);
    biblioteca.addEventListener('touchmove', alMoverTactil, { passive: false });
    biblioteca.addEventListener('wheel', alRuedaBiblioteca, { passive: false });

    // Bandeja del móvil: botón «Adornos», gesto de deslizar el asa y cambio de orientación
    tirador.addEventListener('click', alPulsarTirador);
    $('.asa-hoja').addEventListener('click', alPulsarTirador);
    panel.addEventListener('pointerdown', alPulsarAsa);
    window.addEventListener('pointerup', alSoltarAsa);
    window.addEventListener('pointercancel', () => { gestoHoja = null; });
    MODO_MOVIL.addEventListener('change', () => abrirHoja(false));

    // Lienzo
    escena.addEventListener('pointerdown', alPulsarEscena);
    capa.addEventListener('pointerdown', alPulsarAdorno);
    capa.addEventListener('focusin', (e) => {
      const nodo = e.target.closest('.adorno');
      if (nodo && nodo.dataset.uid !== seleccionado) seleccionar(nodo.dataset.uid);
    });
    controles.addEventListener('click', alPulsarControl);

    // Sin menús contextuales ni arrastre nativo de imágenes
    for (const zona of [biblioteca, capa]) {
      zona.addEventListener('contextmenu', (e) => {
        if (e.target.closest('.miniatura, .adorno')) e.preventDefault();
      });
    }
    document.addEventListener('dragstart', (e) => e.preventDefault());

    // Teclado y ventana
    document.addEventListener('keydown', alPulsarTecla);
    window.addEventListener('blur', () => {
      cancelarArrastre();
      terminarRedimension();
    });
    new ResizeObserver(() => {
      colocarArbol();
      sincronizarEscena();
    }).observe(escena);

    // Modal
    btnCerrarModal.addEventListener('click', () => modal.close());
    btnCompartir.addEventListener('click', compartirArbol);
    modal.addEventListener('click', alPulsarModal);
    modal.addEventListener('close', () => btnTerminar.focus({ preventScroll: true }));
  }

  function iniciar() {
    for (const boton of document.querySelectorAll('[data-icono]')) {
      boton.innerHTML = iconoPixel(ICONOS[boton.dataset.icono]);
    }
    construirBiblioteca();
    adornos = cargarEstado();
    prepararVideo();
    prepararMusica();
    prepararArbol();
    sincronizarEscena();
    actualizarBotones();
    conectarEventos();
    bienvenida.showModal(); // instrucciones al cargar
  }

  iniciar();
})();
