/* =====================================================================
 * Meca — lógica del juego
 * ---------------------------------------------------------------------
 * Juego de mecanografía para niños. Una frase avanza de derecha a
 * izquierda, bloque a bloque, y hay que teclearla antes de que sus letras
 * entren en la tubería de la izquierda.
 *
 * Reglas:
 *   - Letra acertada: +1 punto. Letra fallada: −1 punto y un error. En los
 *     dos casos se pasa a la letra siguiente.
 *   - Frase completa: nivel nuevo, +100 puntos y la velocidad sube.
 *   - Fin de la partida: una letra sin teclear entra en la tubería, o se
 *     llega a MAX_ERRORES errores.
 *
 * Unidades: las posiciones y la velocidad van en "celdas" (una celda = un
 * bloque de letra). Así el ritmo es el mismo en cualquier pantalla.
 * Script clásico (no módulo ES), sin dependencias.
 * ===================================================================== */
'use strict';

(() => {
  /* ---------- 1. Configuración ---------------------------------------- */

  /** Velocidad del nivel 1, en letras (celdas) por segundo. */
  const VELOCIDAD_INICIAL = 0.8;
  /** Cada nivel multiplica la velocidad por este factor. */
  const FACTOR_VELOCIDAD = 1.12;
  /** Puntos por cada nivel superado. */
  const PUNTOS_NIVEL = 100;
  /** Errores que acaban la partida. */
  const MAX_ERRORES = 20;
  /** Celdas visibles en la pista: horizontal y vertical (móvil). */
  const CELDAS_HORIZONTAL = 16;
  const CELDAS_VERTICAL = 11;
  /** Ancho de la tubería, en celdas. Una letra sin teclear que llega aquí acaba la partida. */
  const LIMITE = 1.5;
  /** A cuántas celdas de la tubería empieza el aviso de peligro. */
  const DISTANCIA_PELIGRO = 2;
  /** Celdas de hueco entre una frase y la siguiente. */
  const HUECO = 3;

  const CLAVE_RECORD = 'meca:record';
  const CLAVE_SONIDO = 'meca:sonido';
  const CLAVE_NOMBRE = 'meca:nombre';

  /**
   * Clasificación pública: tabla propia de Meca (meca_scores) en el mismo proyecto
   * de Supabase que Bonitu Plays, pero independiente de su tabla scores.
   * La clave es la pública (rol anon), pensada para ir en el navegador.
   */
  const SB_URL = 'https://hhhitgcolifdlbrnfthz.supabase.co';
  const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhoaGl0Z2NvbGlmZGxicm5mdGh6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQwNDMzNjIsImV4cCI6MjA4OTYxOTM2Mn0.LZh0gTPVCpsOSf5liy42z-Qv_AKssBjF-7V3z-KCGFQ';
  const SB_TABLA = `${SB_URL}/rest/v1/meca_scores`;
  const SB_CABECERAS = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' };
  /** Filas que se muestran en la clasificación del mes. */
  const TOP = 10;

  const FRASES = window.MecaFrases ?? { faciles: ['hola'], medias: ['hola'], dificiles: ['hola'] };


  /* ---------- 2. Elementos -------------------------------------------- */

  const $ = (sel) => document.querySelector(sel);

  const pista = $('#pista');
  const capaFrases = $('#capa-frases');
  const tuberia = $('#tuberia');
  const heroe = $('#heroe');
  const teclado = $('#teclado');
  const siguiente = $('#siguiente');
  const anuncio = $('#anuncio');
  const avisoNivel = $('#aviso-nivel');

  const hud = {
    puntos: $('#puntos'),
    nivel: $('#nivel'),
    errores: $('#errores'),
    record: $('#record'),
  };

  const pantallas = {
    inicio: $('#pantalla-inicio'),
    pausa: $('#pantalla-pausa'),
    fin: $('#pantalla-fin'),
  };

  const btnSonido = $('#btn-sonido');


  /* ---------- 3. Estado ----------------------------------------------- */

  let jugando = false;
  let pausado = false;
  let puntos = 0;
  let nivel = 1;
  let errores = 0;
  let aciertos = 0;
  let velocidad = VELOCIDAD_INICIAL;

  /** Frase activa: { texto, chars, el, bloques, offset, cursor }. offset = posición (en celdas) de su primera letra. */
  let frase = null;
  /** Frases ya completadas que siguen saliendo por la tubería. */
  let salientes = [];

  let celda = 64;     // px por celda
  let celdas = CELDAS_HORIZONTAL;
  let idAnimacion = 0;
  let ultimoT = null;

  const usadas = { faciles: new Set(), medias: new Set(), dificiles: new Set() };

  let record = leerNumero(CLAVE_RECORD);
  let sonidoActivo = leer(CLAVE_SONIDO) !== 'no';


  /* ---------- 4. Utilidades ------------------------------------------- */

  function leer(clave) {
    try { return localStorage.getItem(clave); } catch { return null; }
  }

  function guardar(clave, valor) {
    try { localStorage.setItem(clave, String(valor)); } catch { /* modo privado: no pasa nada */ }
  }

  function leerNumero(clave) {
    const n = Number(leer(clave));
    return Number.isFinite(n) ? n : 0;
  }

  /**
   * Compara letras sin distinguir mayúsculas ni tildes ni diéresis (á = a, ü = u),
   * pero la ñ cuenta como letra propia.
   */
  function normalizar(c) {
    const l = c.toLowerCase();
    if (l === 'ñ') return 'ñ';
    return l.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function elegirFrase(n) {
    const tramo = n <= 3 ? 'faciles' : n <= 7 ? 'medias' : 'dificiles';
    const lista = FRASES[tramo];
    if (usadas[tramo].size >= lista.length) usadas[tramo].clear();
    const libres = lista.filter((f) => !usadas[tramo].has(f));
    const elegida = libres[Math.floor(Math.random() * libres.length)];
    usadas[tramo].add(elegida);
    return elegida;
  }


  /* ---------- 5. Frases en la pista ----------------------------------- */

  function crearFrase(texto, offset) {
    const el = document.createElement('div');
    el.className = 'frase';
    const chars = [...texto];
    const bloques = chars.map((c) => {
      const b = document.createElement('span');
      b.className = c === ' ' ? 'bloque bloque--espacio' : 'bloque';
      b.textContent = c === ' ' ? '' : c;
      el.appendChild(b);
      return b;
    });
    capaFrases.appendChild(el);
    const f = { texto, chars, el, bloques, offset, cursor: 0 };
    colocar(f);
    return f;
  }

  function colocar(f) {
    f.el.style.transform = `translate(${f.offset * celda}px, -50%)`;
  }

  /** Recalcula el tamaño de celda según el ancho de la pista. */
  function medir() {
    celdas = matchMedia('(orientation: portrait)').matches ? CELDAS_VERTICAL : CELDAS_HORIZONTAL;
    celda = pista.clientWidth / celdas;
    document.documentElement.style.setProperty('--celda', `${celda}px`);
    if (frase) colocar(frase);
    salientes.forEach(colocar);
  }

  /** Resalta la letra que toca y la muestra en grande. */
  function marcarActual() {
    frase.bloques.forEach((b) => b.classList.remove('bloque--actual'));
    const c = frase.chars[frase.cursor];
    siguiente.classList.remove('siguiente__bloque--espacio', 'siguiente__bloque--vacio');
    if (c === undefined) {
      siguiente.textContent = '';
      siguiente.classList.add('siguiente__bloque--vacio');
      return;
    }
    frase.bloques[frase.cursor].classList.add('bloque--actual');
    if (c === ' ') {
      siguiente.textContent = 'ESPACIO';
      siguiente.classList.add('siguiente__bloque--espacio');
    } else {
      siguiente.textContent = c;
    }
  }

  function actualizarHud() {
    hud.puntos.textContent = puntos;
    hud.nivel.textContent = nivel;
    hud.errores.textContent = `${errores}/${MAX_ERRORES}`;
    hud.record.textContent = record;
  }


  /* ---------- 6. Partida ---------------------------------------------- */

  function empezar() {
    cancelAnimationFrame(idAnimacion);
    capaFrases.textContent = '';
    salientes = [];
    puntos = 0;
    nivel = 1;
    errores = 0;
    aciertos = 0;
    velocidad = VELOCIDAD_INICIAL;
    Object.values(usadas).forEach((s) => s.clear());

    Object.values(pantallas).forEach((p) => { p.hidden = true; });
    medir();
    frase = crearFrase(elegirFrase(nivel), celdas);
    marcarActual();
    actualizarHud();
    anuncio.textContent = `Nivel 1: ${frase.texto}`;
    tuberia.classList.remove('tuberia--peligro');

    jugando = true;
    pausado = false;
    teclado.value = '';
    teclado.focus();
    prepararAudio();
    ultimoT = null;
    idAnimacion = requestAnimationFrame(bucle);
  }

  function bucle(t) {
    if (!jugando || pausado) return;
    if (ultimoT === null) ultimoT = t;
    const dt = Math.min(0.1, (t - ultimoT) / 1000); // tope por si el navegador se atasca
    ultimoT = t;
    const avance = velocidad * dt;

    frase.offset -= avance;
    colocar(frase);

    salientes = salientes.filter((f) => {
      f.offset -= avance;
      if (f.offset + f.chars.length < 0) { f.el.remove(); return false; }
      colocar(f);
      return true;
    });

    const quedan = frase.cursor < frase.chars.length;
    const pos = frase.offset + frase.cursor; // borde izquierdo de la letra que toca
    tuberia.classList.toggle('tuberia--peligro', quedan && pos < LIMITE + DISTANCIA_PELIGRO);

    // El centro de la letra que toca ha entrado en la tubería
    if (quedan && pos + 0.5 < LIMITE) {
      perder('tuberia');
      return;
    }

    idAnimacion = requestAnimationFrame(bucle);
  }

  function teclear(c) {
    if (!jugando || pausado) return;
    const f = frase;
    if (f.cursor >= f.chars.length) return;
    // Aún no se ve la letra que toca: se ignora lo tecleado
    if (f.offset + f.cursor > celdas - 0.5) return;

    const bloque = f.bloques[f.cursor];
    if (normalizar(c) === normalizar(f.chars[f.cursor])) {
      puntos += 1;
      aciertos += 1;
      bloque.classList.add('bloque--ok');
      efecto(bloque, '', 'efecto--moneda');
      efecto(bloque, '+1', 'efecto--mas', 0.2);
      sonidoAcierto();
      saltar();
    } else {
      puntos -= 1;
      errores += 1;
      bloque.classList.add('bloque--mal');
      efecto(bloque, '−1', 'efecto--menos');
      sonidoError();
    }
    bloque.classList.remove('bloque--actual');
    f.cursor += 1;
    actualizarHud();

    if (errores >= MAX_ERRORES) {
      perder('errores');
      return;
    }
    if (f.cursor >= f.chars.length) subirNivel();
    else marcarActual();
  }

  function subirNivel() {
    puntos += PUNTOS_NIVEL;
    nivel += 1;
    velocidad *= FACTOR_VELOCIDAD;
    actualizarHud();
    mostrarAvisoNivel();
    sonidoNivel();

    const anterior = frase;
    salientes.push(anterior);
    frase = crearFrase(elegirFrase(nivel), Math.max(celdas, anterior.offset + anterior.chars.length + HUECO));
    marcarActual();
    anuncio.textContent = `Nivel ${nivel}: ${frase.texto}`;
  }

  function perder(motivo) {
    jugando = false;
    cancelAnimationFrame(idAnimacion);
    tuberia.classList.remove('tuberia--peligro');
    frase.bloques.forEach((b) => b.classList.remove('bloque--actual'));
    teclado.blur();
    sonidoFin();

    const esRecord = puntos > record;
    if (esRecord) {
      record = puntos;
      guardar(CLAVE_RECORD, record);
    }
    actualizarHud();
    $('#record-inicio').textContent = record;

    $('#motivo').textContent = motivo === 'errores'
      ? `¡Has llegado a ${MAX_ERRORES} errores!`
      : '¡Una letra se ha colado en la tubería!';
    $('#nuevo-record').hidden = !esRecord;
    $('#fin-puntos').textContent = puntos;
    $('#fin-nivel').textContent = nivel;
    $('#fin-aciertos').textContent = aciertos;
    $('#fin-errores').textContent = errores;
    prepararGuardado();
    cargarClasificacion();

    // Pequeña espera para que se vea qué ha pasado antes de tapar la pista
    setTimeout(() => {
      pantallas.fin.hidden = false;
      $('#btn-otra').focus();
    }, 700);
  }

  function pausar() {
    if (!jugando || pausado) return;
    pausado = true;
    cancelAnimationFrame(idAnimacion);
    pantallas.pausa.hidden = false;
    $('#btn-seguir').focus();
  }

  function reanudar() {
    if (!jugando || !pausado) return;
    pausado = false;
    pantallas.pausa.hidden = true;
    teclado.value = '';
    teclado.focus();
    ultimoT = null;
    idAnimacion = requestAnimationFrame(bucle);
  }


  /* ---------- 7. Efectos visuales ------------------------------------- */

  function efecto(bloque, texto, clase, retraso = 0) {
    const r = bloque.getBoundingClientRect();
    const d = document.createElement('div');
    d.className = `efecto ${clase}`;
    d.textContent = texto;
    d.style.left = `${r.left + r.width / 2}px`;
    d.style.top = `${r.top - r.height * 0.2}px`;
    if (retraso) d.style.animationDelay = `${retraso}s`;
    d.addEventListener('animationend', () => d.remove());
    document.body.appendChild(d);
  }

  function saltar() {
    heroe.classList.remove('heroe--salta');
    void heroe.getBoundingClientRect(); // reinicia la animación
    heroe.classList.add('heroe--salta');
  }

  function mostrarAvisoNivel() {
    avisoNivel.textContent = `¡NIVEL ${nivel}!\n+${PUNTOS_NIVEL}`;
    avisoNivel.classList.remove('aviso-nivel--visible');
    void avisoNivel.getBoundingClientRect();
    avisoNivel.classList.add('aviso-nivel--visible');
  }


  /* ---------- 8. Sonido (sintetizado con Web Audio, sin archivos) ------ */

  let audio = null;

  function prepararAudio() {
    if (!audio) {
      try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
    }
    if (audio && audio.state === 'suspended') audio.resume();
  }

  function tono(freq, dur, { tipo = 'square', vol = 0.07, inicio = 0, freqFin = 0 } = {}) {
    if (!sonidoActivo || !audio) return;
    const t = audio.currentTime + inicio;
    const osc = audio.createOscillator();
    const gan = audio.createGain();
    osc.type = tipo;
    osc.frequency.setValueAtTime(freq, t);
    if (freqFin) osc.frequency.exponentialRampToValueAtTime(freqFin, t + dur);
    gan.gain.setValueAtTime(vol, t);
    gan.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gan).connect(audio.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  const sonidoAcierto = () => { tono(988, 0.06); tono(1319, 0.16, { inicio: 0.06 }); };
  const sonidoError = () => tono(170, 0.18, { tipo: 'sawtooth', vol: 0.06, freqFin: 90 });
  const sonidoNivel = () => [523, 659, 784, 1047].forEach((f, i) => tono(f, 0.12, { inicio: i * 0.09 }));
  const sonidoFin = () => [392, 330, 262, 196].forEach((f, i) => tono(f, 0.22, { tipo: 'triangle', vol: 0.1, inicio: i * 0.18 }));

  function pintarBotonSonido() {
    btnSonido.textContent = sonidoActivo ? '🔊' : '🔇';
    btnSonido.setAttribute('aria-pressed', String(sonidoActivo));
    btnSonido.title = sonidoActivo ? 'Silenciar el sonido' : 'Activar el sonido';
  }


  /* ---------- 9. Entrada de teclado ----------------------------------- */

  // Todo lo tecleado llega al campo invisible #teclado. Se lee en "input" (no en
  // "keydown") para que funcione también con teclados de móvil y con las teclas
  // muertas de las tildes, que llegan como composición.
  let componiendo = false;

  function procesarEntrada() {
    const valor = teclado.value;
    teclado.value = '';
    for (const c of valor) teclear(c);
  }

  teclado.addEventListener('compositionstart', () => { componiendo = true; });
  teclado.addEventListener('compositionend', () => { componiendo = false; procesarEntrada(); });
  teclado.addEventListener('input', (e) => {
    if (componiendo || e.isComposing) return;
    procesarEntrada();
  });

  teclado.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); pausar(); }
    if (e.key === 'Enter') e.preventDefault();
  });

  // Durante la partida el foco vuelve siempre al campo invisible
  teclado.addEventListener('blur', (e) => {
    if (!jugando || pausado) return;
    if (e.relatedTarget && e.relatedTarget.closest('button, a')) return;
    setTimeout(() => { if (jugando && !pausado) teclado.focus(); }, 0);
  });
  document.addEventListener('pointerup', () => {
    if (jugando && !pausado) teclado.focus();
  });

  // Si se cambia de pestaña o de ventana, pausa
  document.addEventListener('visibilitychange', () => { if (document.hidden) pausar(); });
  window.addEventListener('blur', pausar);

  window.addEventListener('resize', medir);


  /* ---------- 10. Clasificación pública (Supabase) -------------------- */

  /** Partida que se puede guardar: { puntos, nivel, guardada }. */
  let ultimaPartida = null;

  const formGuardar = $('#form-guardar');
  const inputNombre = $('#nombre');
  const casillaAdulto = $('#adulto');
  const btnGuardar = $('#btn-guardar');
  const estadoGuardar = $('#estado-guardar');
  const listaClasificacion = $('#lista-clasificacion');
  const estadoClasificacion = $('#estado-clasificacion');

  /** Primer día del mes actual (AAAA-MM-01): la clasificación es mensual. */
  function inicioDeMes() {
    const hoy = new Date();
    return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-01`;
  }

  async function leerClasificacion() {
    const url = `${SB_TABLA}?select=id,name,score,level&created_at=gte.${inicioDeMes()}&order=score.desc,created_at.asc&limit=${TOP}`;
    const r = await fetch(url, { headers: SB_CABECERAS });
    if (!r.ok) throw new Error(`clasificación: ${r.status}`);
    return r.json();
  }

  async function guardarPuntuacion(nombre, puntosPartida, nivelPartida) {
    const r = await fetch(SB_TABLA, {
      method: 'POST',
      headers: { ...SB_CABECERAS, Prefer: 'return=representation' },
      body: JSON.stringify({ name: nombre, score: puntosPartida, level: nivelPartida }),
    });
    if (!r.ok) throw new Error(`guardar: ${r.status}`);
    const filas = await r.json();
    return filas[0] ?? null;
  }

  /** Pinta la clasificación. idPropio resalta la fila recién guardada. */
  async function cargarClasificacion(idPropio = null) {
    estadoClasificacion.textContent = 'Cargando…';
    listaClasificacion.textContent = '';
    try {
      const filas = await leerClasificacion();
      filas.forEach((f, i) => {
        const li = document.createElement('li');
        li.className = 'clasificacion__fila';
        if (idPropio !== null && f.id === idPropio) li.classList.add('clasificacion__fila--mia');
        const celdasFila = [
          ['clasificacion__pos', `${i + 1}.`],
          ['clasificacion__nombre', f.name],       // textContent: el nombre nunca se interpreta como HTML
          ['clasificacion__nivel', `niv ${f.level}`],
          ['clasificacion__puntos', f.score],
        ];
        celdasFila.forEach(([clase, texto]) => {
          const s = document.createElement('span');
          s.className = clase;
          s.textContent = texto;
          li.appendChild(s);
        });
        listaClasificacion.appendChild(li);
      });
      estadoClasificacion.textContent = filas.length ? '' : 'Aún no hay puntuaciones este mes. ¡Sé el primero!';
    } catch (err) {
      console.warn('No se pudo cargar la clasificación:', err);
      estadoClasificacion.textContent = 'No se pudo cargar la clasificación.';
    }
  }

  /** Al acabar la partida: el formulario solo aparece con más de 0 puntos. */
  function prepararGuardado() {
    ultimaPartida = { puntos, nivel, guardada: false };
    formGuardar.hidden = puntos <= 0;
    btnGuardar.disabled = false;
    estadoGuardar.textContent = '';
    if (!inputNombre.value) inputNombre.value = leer(CLAVE_NOMBRE) ?? '';
  }

  formGuardar.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!ultimaPartida || ultimaPartida.guardada) return;
    const nombre = inputNombre.value.trim().replace(/\s+/g, ' ');
    if (!nombre) {
      estadoGuardar.textContent = 'Escribe un nombre o alias.';
      inputNombre.focus();
      return;
    }
    if (!casillaAdulto.checked) {
      estadoGuardar.textContent = 'Un adulto tiene que marcar la casilla para guardar.';
      casillaAdulto.focus();
      return;
    }
    btnGuardar.disabled = true;
    estadoGuardar.textContent = 'Guardando…';
    try {
      const fila = await guardarPuntuacion(nombre, ultimaPartida.puntos, ultimaPartida.nivel);
      ultimaPartida.guardada = true;
      guardar(CLAVE_NOMBRE, nombre);
      formGuardar.hidden = true;
      await cargarClasificacion(fila?.id ?? null);
      estadoClasificacion.textContent = '¡Puntuación guardada!';
    } catch (err) {
      console.warn('No se pudo guardar la puntuación:', err);
      estadoGuardar.textContent = 'No se pudo guardar. Inténtalo otra vez.';
      btnGuardar.disabled = false;
    }
  });


  /* ---------- 11. Botones y arranque ---------------------------------- */

  $('#btn-jugar').addEventListener('click', empezar);
  $('#btn-otra').addEventListener('click', empezar);
  $('#btn-seguir').addEventListener('click', reanudar);

  btnSonido.addEventListener('click', () => {
    sonidoActivo = !sonidoActivo;
    guardar(CLAVE_SONIDO, sonidoActivo ? 'si' : 'no');
    pintarBotonSonido();
    if (sonidoActivo) prepararAudio();
    if (jugando && !pausado) teclado.focus();
  });

  pintarBotonSonido();
  medir();
  actualizarHud();
  $('#record-inicio').textContent = record;
  siguiente.classList.add('siguiente__bloque--vacio');
})();
