/* =====================================================================
 * Meca — acceso a la clasificación pública (Supabase)
 * ---------------------------------------------------------------------
 * Tabla propia de Meca (meca_scores) en el mismo proyecto de Supabase que
 * Bonitu Plays, pero independiente de su tabla scores: no las mezcles.
 * La clave es la pública (rol anon), pensada para ir en el navegador.
 * La usan el juego (js/app.js) y la página clasificacion/.
 * ===================================================================== */
'use strict';

window.MecaClasificacion = (() => {
  const SB_URL = 'https://hhhitgcolifdlbrnfthz.supabase.co';
  const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhoaGl0Z2NvbGlmZGxicm5mdGh6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQwNDMzNjIsImV4cCI6MjA4OTYxOTM2Mn0.LZh0gTPVCpsOSf5liy42z-Qv_AKssBjF-7V3z-KCGFQ';
  const TABLA = `${SB_URL}/rest/v1/meca_scores`;
  const CABECERAS = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' };

  /**
   * Mejores puntuaciones, de mayor a menor (a igualdad, la más antigua primero).
   * desde: fecha AAAA-MM-DD a partir de la que contar, o null para todas.
   */
  async function leer({ desde = null, limite = 10 } = {}) {
    let url = `${TABLA}?select=id,name,score,level,created_at&order=score.desc,created_at.asc&limit=${limite}`;
    if (desde) url += `&created_at=gte.${desde}`;
    const r = await fetch(url, { headers: CABECERAS });
    if (!r.ok) throw new Error(`clasificación: ${r.status}`);
    return r.json();
  }

  /** Guarda una puntuación y devuelve la fila creada (con su id). */
  async function guardar(nombre, puntos, nivel) {
    const r = await fetch(TABLA, {
      method: 'POST',
      headers: { ...CABECERAS, Prefer: 'return=representation' },
      body: JSON.stringify({ name: nombre, score: puntos, level: nivel }),
    });
    if (!r.ok) throw new Error(`guardar: ${r.status}`);
    const filas = await r.json();
    return filas[0] ?? null;
  }

  return { leer, guardar };
})();
