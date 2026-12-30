/* =====================================================================
 * Meca — página de clasificación (clasificacion/index.html)
 * ---------------------------------------------------------------------
 * Muestra las mejores puntuaciones de todos los tiempos: no se reinicia
 * cada mes (la de la pantalla final del juego, sí). Lee de
 * window.MecaClasificacion (js/supabase.js).
 * ===================================================================== */
'use strict';

(() => {
  /** Puntuaciones que se muestran. */
  const LIMITE = 100;
  const MEDALLAS = ['🥇', '🥈', '🥉'];

  const lista = document.querySelector('#lista-clasificacion');
  const estado = document.querySelector('#estado-clasificacion');

  const formatoFecha = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });

  function celda(clase, texto) {
    const s = document.createElement('span');
    s.className = clase;
    s.textContent = texto; // textContent: el nombre nunca se interpreta como HTML
    return s;
  }

  async function cargar() {
    try {
      const filas = await window.MecaClasificacion.leer({ limite: LIMITE });
      filas.forEach((f, i) => {
        const li = document.createElement('li');
        li.className = 'clasificacion__fila';
        if (i < 3) li.classList.add('clasificacion__fila--podio');
        li.append(
          celda('clasificacion__pos', MEDALLAS[i] ?? `${i + 1}.`),
          celda('clasificacion__nombre', f.name),
          celda('clasificacion__nivel', `niv ${f.level}`),
          celda('clasificacion__puntos', f.score),
          celda('clasificacion__fecha', formatoFecha.format(new Date(f.created_at))),
        );
        lista.appendChild(li);
      });
      estado.textContent = filas.length ? '' : 'Aún no hay puntuaciones. ¡Juega y sé el primero!';
    } catch (err) {
      console.warn('No se pudo cargar la clasificación:', err);
      estado.textContent = 'No se pudo cargar la clasificación. Inténtalo más tarde.';
    }
  }

  cargar();
})();
