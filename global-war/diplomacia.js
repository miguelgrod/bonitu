// Motor de conversación diplomática sin conexión de Global War.
// Cada país responde con su propia voz a partir de diplomacia.json: su perfil (tono, posturas, historia, aliados,
// rivales, temas, actualidad a diciembre de 2026), la plantilla de su grupo o subregión, la relación bilateral con tu
// país y los conflictos en curso. Entiende lo que escribes por intenciones (alianza, paz, amenaza, comercio, preguntas…),
// detecta los países y temas que mencionas y decide según la relación, la fuerza de cada uno y su soberanía.
// No depende del DOM: app.js le pasa los datos de cada país con info(id). Todo el texto sale en español.

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[?¿]/g, ' ? ').replace(/[^a-z0-9%?\s]/g, ' ').replace(/\s+/g, ' ').trim();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BLOQUES_HOSTILES = { occidental: ['ruso', 'chino', 'islamico', 'bolivariano'], ruso: ['occidental'], chino: ['occidental'], islamico: ['occidental'], bolivariano: ['occidental'] };

// Formas habituales de nombrar a los países (además de su nombre oficial): capitales, gentilicios y dirigentes
const ALIAS = {
  USA: ['eeuu', 'ee uu', 'estados unidos', 'usa', 'washington', 'trump', 'americanos', 'estadounidenses', 'yanquis', 'norteamericanos', 'casa blanca'],
  RUS: ['rusia', 'rusos', 'moscu', 'kremlin', 'putin'], CHN: ['china', 'chinos', 'pekin', 'beijing', 'xi jinping'],
  UKR: ['ucrania', 'ucranianos', 'kiev', 'kyiv', 'zelenski', 'zelensky'], ISR: ['israel', 'israelies', 'tel aviv', 'netanyahu', 'sionistas', 'eisenkot'],
  IRN: ['iran', 'iranies', 'teheran', 'ayatolas', 'persia'], GBR: ['reino unido', 'gran bretana', 'inglaterra', 'britanicos', 'ingleses', 'londres'],
  FRA: ['francia', 'franceses', 'paris', 'macron'], DEU: ['alemania', 'alemanes', 'berlin', 'merz'], ESP: ['espana', 'espanoles', 'madrid'],
  MAR: ['marruecos', 'marroquies', 'rabat'], DZA: ['argelia', 'argelinos', 'argel'], PRK: ['corea del norte', 'norcoreanos', 'pyongyang', 'kim jong un'],
  KOR: ['corea del sur', 'surcoreanos', 'seul'], TWN: ['taiwan', 'taiwaneses', 'taipei'], JPN: ['japon', 'japoneses', 'tokio'],
  IND: ['india', 'nueva delhi', 'modi'], PAK: ['pakistan', 'pakistanies', 'islamabad'], SAU: ['arabia saudi', 'arabia saudita', 'saudies', 'riad'],
  ARE: ['emiratos', 'emiratis', 'abu dabi', 'dubai'], VEN: ['venezuela', 'venezolanos', 'caracas', 'maduro', 'delcy'], CUB: ['cuba', 'cubanos', 'la habana'],
  PSE: ['palestina', 'palestinos', 'hamas', 'gaza', 'ramala'], TUR: ['turquia', 'turcos', 'ankara', 'erdogan'], POL: ['polonia', 'polacos', 'varsovia'],
  MEX: ['mexico', 'mexicanos'], BRA: ['brasil', 'brasilenos', 'lula'], ARG: ['argentina', 'argentinos', 'milei'], EGY: ['egipto', 'egipcios', 'el cairo'],
  BLR: ['bielorrusia', 'bielorrusos', 'minsk', 'lukashenko'], SYR: ['siria', 'sirios', 'damasco'], LBN: ['libano', 'libaneses', 'beirut', 'hezbola'],
  CAN: ['canada', 'canadienses', 'ottawa'], DNK: ['dinamarca', 'daneses', 'copenhague', 'groenlandia'], ITA: ['italia', 'italianos', 'roma', 'meloni'],
  PRT: ['portugal', 'portugueses', 'lisboa'], GRC: ['grecia', 'griegos', 'atenas'], SRB: ['serbia', 'serbios', 'belgrado'], XKX: ['kosovo', 'kosovares'],
  ESH: ['sahara occidental', 'republica saharaui', 'rasd', 'polisario', 'saharauis'], SOL: ['somalilandia', 'hargeisa'], CYN: ['chipre del norte', 'turcochipriotas', 'republica turca del norte de chipre'],
};
// Capitales en español (los datos las traen en inglés); si no está aquí, se habla del país
const CAPITAL = { London: 'Londres', Moscow: 'Moscú', Tehran: 'Teherán', Riyadh: 'Riad', Beijing: 'Pekín', 'Washington, D.C.': 'Washington', Washington: 'Washington',
  Paris: 'París', Berlin: 'Berlín', Rome: 'Roma', Madrid: 'Madrid', Lisbon: 'Lisboa', Rabat: 'Rabat', Algiers: 'Argel', Cairo: 'El Cairo', Kyiv: 'Kyiv', Kiev: 'Kyiv',
  Warsaw: 'Varsovia', Ankara: 'Ankara', Athens: 'Atenas', Tokyo: 'Tokio', Seoul: 'Seúl', Pyongyang: 'Pyongyang', 'New Delhi': 'Nueva Delhi', Islamabad: 'Islamabad',
  Jerusalem: 'Jerusalén', Damascus: 'Damasco', Beirut: 'Beirut', Baghdad: 'Bagdad', 'Abu Dhabi': 'Abu Dabi', Doha: 'Doha', Havana: 'La Habana', Caracas: 'Caracas',
  'Mexico City': 'Ciudad de México', Ottawa: 'Ottawa', 'Buenos Aires': 'Buenos Aires', Brasília: 'Brasilia', Brasilia: 'Brasilia', Bogotá: 'Bogotá', Bogota: 'Bogotá', Santiago: 'Santiago',
  Lima: 'Lima', Minsk: 'Minsk', Belgrade: 'Belgrado', Stockholm: 'Estocolmo', Helsinki: 'Helsinki', Oslo: 'Oslo', Copenhagen: 'Copenhague', Vienna: 'Viena', Bern: 'Berna',
  Brussels: 'Bruselas', Amsterdam: 'Ámsterdam', Dublin: 'Dublín', Budapest: 'Budapest', Prague: 'Praga', Bucharest: 'Bucarest', Kabul: 'Kabul', Taipei: 'Taipéi', Hanoi: 'Hanói',
  Manila: 'Manila', Jakarta: 'Yakarta', Canberra: 'Canberra', Pretoria: 'Pretoria', Abuja: 'Abuja', Nairobi: 'Nairobi', 'Addis Ababa': 'Adís Abeba', Khartoum: 'Jartum',
  Kinshasa: 'Kinsasa', Kigali: 'Kigali', Bamako: 'Bamako', Ouagadougou: 'Uagadugú', Niamey: 'Niamey', Tunis: 'Túnez', Tripoli: 'Trípoli', Amman: 'Amán', Baku: 'Bakú', Yerevan: 'Ereván', Tbilisi: 'Tiflis' };
const ORGS = { otan: 'la OTAN', nato: 'la OTAN', 'union europea': 'la Unión Europea', ue: 'la Unión Europea', onu: 'la ONU', 'naciones unidas': 'la ONU', brics: 'los BRICS', opep: 'la OPEP' };

// Intenciones, por orden de prioridad (la primera que aparece manda; las demás matizan)
const INTENTOS = [
  ['guerra_declarada', /declara la guerra/],
  ['rompe_alianza', /rompe su alianza/],
  ['rendicion', /rind|rendicion|capitul/],
  ['alto', /alto el fuego|tregua|cese (de|del|el) fuego|armisticio|detener (los )?(combates|ataques)|parar (los )?(combates|ataques)/],
  ['paz', /\bpaz\b|poner fin a la guerra|terminar (con )?la guerra|acabar (con )?la guerra/],
  ['alianza', /alianz|aliad|aliar|pacto (de defensa|militar)|defensa mutua|unir fuerzas|coalicion/],
  ['no_agresion', /no agresion/],
  ['insulto', /idiota|imbecil|estupid|basura|cobarde|payaso|ridicul|patetic|asesino|mierda|gilipoll|subnormal|inutil|miserable|ratas?\b/],
  ['amenaza', /amenaz|atacar|ataque|ataquemos|invadir|invasion|destruir|destruiremos|aniquil|arrasar|bombarde|ultimatum|consecuencias|lo pagaran|aplastar|borrar del mapa|(haremos|iremos a|entraremos en|declararemos) (la )?guerra|guerra contra (ustedes|vosotros)/],
  ['espionaje', /cuant[oa]s (tanques|soldados|aviones|misiles|tropas|barcos|armas|cabezas)|cifras|arsenal|informacion militar|secretos/],
  ['reconocer', /reconoc|reconoz/],
  ['prisioneros', /prisioner|canje|rehenes|detenidos|presos/],
  ['humanitaria', /humanitari|refugiad|corredor|alimentos|medicinas|evacua/],
  ['cumbre', /cumbre|visita oficial|visitar|reunion|reunirnos|encuentro|vernos|invit/],
  ['disculpa', /perdon|disculp|lo siento|lamentamos|lamento/],
  ['oferta', /ofrec|les enviaremos|podemos (enviar|ayudar|darles|ofrecer)|les daremos|estamos dispuestos a|cuenten con/],
  ['ayuda', /ayuda|apoyo|apoyen|apoyar|armas|enviar tropas|asistencia|necesitamos|necesito|socorro/],
  ['dinero', /dinero|soborn|compensacion|millones|dolares|euros|pagaremos|pagar/],
  ['sanciones', /sancion|embargo|bloqueo/],
  ['interna', /(su|tu|vuestro|vuestra) (gobierno|pais|presidente|presidenta|primer ministro|primera ministra|economia|parlamento|politica)|elecciones|politica interna|situacion interna|oposicion|protestas|como (esta|va|anda) (su|tu|el) pais|quien (gobierna|manda|dirige)/],
  ['comercio', /comerci|inversion|invertir|negocio|export|import|arancel|petroleo|\bgas\b|energia|suministr|economi/],
  ['pregunta', /\?|que opina|que piensa|cual es su postura|como ve|que le parece|por que|que quiere|que desea|que necesita|quien|que pasa|como esta/],
  ['cooperacion', /cooper|colabor|amistad|amigos|relacion|estrechar|mejorar|acercar|dialogo|confianza|vecinos|herman|socios|trabajar juntos/],
  ['elogio', /admir|respeto|gran pais|enhorabuena|felicit|valient|aprecio|bonito|hermoso/],
  ['gracias', /gracias|agradec/],
  ['despedida', /adios|hasta (luego|pronto|otra)|un saludo|atentamente/],
  ['saludo', /^(hola|buen(os|as)|saludos|estimad|querid|senor|excelencia|hey)\b/],
];
// «No vamos a atacar» no es una amenaza: una negación justo antes invierte el sentido
const negado = (t, i) => /(^|\s)(no|nunca|jamas|ni)\s(\S+\s){0,3}$/.test(t.slice(Math.max(0, i - 30), i) + ' ');

export function crearMotor(KB, info) {
  const cache = new Map();
  // Nombres con artículo cuando el español lo pide («el Reino Unido», «los Países Bajos»)
  const ART = { GBR: 'el Reino Unido', NLD: 'los Países Bajos', ARE: 'los Emiratos Árabes Unidos', CAF: 'la República Centroafricana', DOM: 'la República Dominicana',
    COD: 'la República Democrática del Congo', CYN: 'la República Turca del Norte de Chipre', MHL: 'las Islas Marshall', SLB: 'las Islas Salomón', BHS: 'las Bahamas',
    MDV: 'las Maldivas', SYC: 'las Seychelles', VAT: 'la Santa Sede', IRN: 'Irán' };
  const nombre = id => ART[id] || info(id)?.nombre || id;

  // Perfil completo de un país: subregión ← grupo ← perfil propio (lo más concreto manda)
  function perfil(id) {
    if (cache.has(id)) return cache.get(id);
    const i = info(id) || {}, sub = KB.subregiones?.[i.subregion] || {}, gr = KB.grupos?.[KB.miembro?.[id]] || {}, pr = KB.perfiles?.[id] || {};
    const p = { tono: 'cordial', bloque: 'no_alineado', orgullo: 0.5, beli: 0.2, neutral: false, val: [], hist: [], ali: [], riv: [], temas: [], act: [], interna: [], fr: [], g: '', posturas: {} };
    for (const src of [sub, gr, pr]) for (const [k, v] of Object.entries(src)) {
      if (k === 'miembros' || v == null) continue;
      if (k === 'posturas') { p.posturas = { ...p.posturas, ...v }; continue; }
      if (Array.isArray(v) && ['temas', 'act', 'hist', 'interna'].includes(k)) p[k] = [...v, ...p[k]];
      else if (Array.isArray(v) && ['ali', 'riv'].includes(k)) p[k] = [...new Set([...p[k], ...v])].filter(x => x !== id);
      else if (Array.isArray(v) && !v.length) continue;
      else p[k] = v;
    }
    cache.set(id, p); return p;
  }
  const conflictosDe = id => (KB.conflictos || []).filter(c => c.partes.flat().includes(id) || (c.apoyos || []).flat().includes(id));
  // Lado de un país en un conflicto: 0 o 1 si es parte; 'a0'/'a1' si apoya a un bando; null si no participa
  const lado = (c, id) => c.partes[0].includes(id) ? 0 : c.partes[1].includes(id) ? 1 : c.apoyos?.[0]?.includes(id) ? 'a0' : c.apoyos?.[1]?.includes(id) ? 'a1' : null;
  const bando = l => l == null ? null : typeof l === 'number' ? l : +l[1];
  const bil = (a, b) => KB.bilaterales?.[`${a}>${b}`] || null;
  const postura = (id, cid) => perfil(id).posturas?.[cid] || KB.posturas_bloque?.[perfil(id).bloque]?.[cid] || null;

  // Relación inicial de «ai» con «yo» (sin las organizaciones comunes, que suma app.js)
  function relacionInicial(ai, yo) {
    const P = perfil(ai); let r = 0;
    if (P.ali.includes(yo)) r += 15;
    if (P.riv.includes(yo)) r -= 30;
    const Y = perfil(yo);
    if ((BLOQUES_HOSTILES[P.bloque] || []).includes(Y.bloque)) r -= 15;
    else if (P.bloque === Y.bloque && P.bloque !== 'no_alineado' && P.bloque !== 'neutral') r += 10;
    r += bil(ai, yo)?.rel || 0;
    for (const c of KB.conflictos || []) {
      const la = lado(c, ai), ly = lado(c, yo); if (la == null || ly == null) continue;
      const ba = bando(la), by = bando(ly), directo = typeof la === 'number' && typeof ly === 'number';
      if (ba === by) r += directo ? 25 : 10;
      else r -= c.estado === 'guerra' ? (directo ? 60 : 30) : c.estado === 'alto_el_fuego' ? (directo ? 40 : 15) : c.estado === 'tension' ? (directo ? 35 : 12) : 0;
    }
    return r;
  }
  // Estado de partida entre tu país y cada rival de un conflicto vigente: guerra, alto el fuego o tensión
  function situacionInicial(yo) {
    const out = [];
    for (const c of KB.conflictos || []) {
      const ly = lado(c, yo); if (typeof ly !== 'number' || c.estado === 'interno') continue;
      for (const x of c.partes[1 - ly]) out.push({ pais: x, estado: c.estado === 'guerra' ? 'guerra' : c.estado === 'alto_el_fuego' ? 'alto' : 'paz', conflicto: c.nombre, id: c.id });
    }
    return out;
  }

  // --- Lectura del mensaje ---
  let indice = null;
  function paisesEn(t, excluir) {
    if (!indice) {
      indice = [];
      for (const id of info.todos()) {
        const n = norm(info(id).nombre); if (n.length > 3) indice.push([n, id]);
        for (const a of ALIAS[id] || []) indice.push([a, id]);
      }
      indice.sort((a, b) => b[0].length - a[0].length);
    }
    const out = []; let s = ' ' + t + ' ';
    for (const [n, id] of indice) {
      const i = s.indexOf(' ' + n + ' ');
      if (i < 0) continue;
      s = s.slice(0, i) + ' '.repeat(n.length + 2) + s.slice(i + n.length + 2);
      if (!excluir.includes(id) && !out.includes(id)) out.push(id);
    }
    return out;
  }
  function intenciones(t) {
    const out = [];
    for (const [k, re] of INTENTOS) {
      const m = re.exec(t); if (!m) continue;
      if (k === 'amenaza' && negado(t, m.index)) { out.push('tranquiliza'); continue; }
      if ((k === 'alianza' || k === 'paz' || k === 'comercio' || k === 'cooperacion') && negado(t, m.index)) { out.push('rechazo'); continue; }
      out.push(k);
    }
    return out;
  }
  function temasEn(t, P, ai, yo) {
    // Coincide la clave entera, o su raíz si es una sola palabra («bases» encaja con «base», «aranceles» con «arancel»)
    const tokens = t.split(' '), raiz = k => k.slice(0, Math.max(4, k.length - 2));
    const encaja = k => (' ' + t + ' ').includes(' ' + k + ' ') || (k.length > 5 && t.includes(k)) || (!k.includes(' ') && k.length >= 5 && tokens.some(w => w.length >= 4 && w.startsWith(raiz(k))));
    const hits = [], mira = (L, origen) => { for (const x of L || []) if (x.k.some(encaja)) hits.push({ t: x.t, origen }); };
    mira(bil(ai, yo)?.temas, 'bil'); mira(P.temas, 'perfil');
    for (const c of KB.conflictos || []) if (c.claves.some(k => (' ' + t + ' ').includes(' ' + k + ' '))) hits.push({ c, origen: 'conflicto' });
    for (const [k, nom] of Object.entries(ORGS)) if ((' ' + t + ' ').includes(' ' + k + ' ')) hits.push({ org: nom, origen: 'org' });
    return hits;
  }

  // --- Respuesta ---
  function responder(ctx) {
    const { ai, yo, d } = ctx, P = perfil(ai), Y = perfil(yo), N = nombre(ai), YO = nombre(yo);
    const t = norm(ctx.txt), its = intenciones(t), it = its.find(x => x !== 'saludo' && x !== 'gracias' && x !== 'despedida') || its[0] || 'desconocido';
    const terceros = paisesEn(t, [ai, yo]), temas = temasEn(t, P, ai, yo);
    const usados = new Set(d.usados || []);
    const sub = s => s.replace(/\{pais\}/g, N).replace(/\{yo\}/g, YO).replace(/\{jug\}/g, ctx.jugador || 'comandante').replace(/\{cap\}/g, CAPITAL[info(ai)?.capital] || N);
    // Elige una frase que no se haya usado aún en esta conversación (si se agotan, vuelve a empezar)
    const una = arr => {
      const L = (arr || []).filter(Boolean); if (!L.length) return '';
      const libres = L.filter(x => !usados.has(x.slice(0, 40))), x = (libres.length ? libres : L)[Math.floor(Math.random() * (libres.length || L.length))];
      usados.add(x.slice(0, 40)); return sub(x);
    };
    // De varias frases, la que más palabras comparte con lo que has escrito (si ninguna, una cualquiera sin repetir)
    const palabras = new Set(t.split(' ').filter(w => w.length > 4).map(w => w.slice(0, 6)));
    const mejor = L => {
      let best = null, bs = 0;
      for (const x of (L || []).filter(Boolean)) { const sc = norm(x).split(' ').filter(w => w.length > 4 && palabras.has(w.slice(0, 6))).length - (usados.has(x.slice(0, 40)) ? 0.5 : 0); if (sc > bs) { bs = sc; best = x; } }
      if (best) { usados.add(best.slice(0, 40)); return sub(best); }
      return una(L);
    };
    // Un tema puede traer una frase o varias: de varias, la que mejor encaja con lo escrito y no se haya dicho ya
    const frase = t => {
      if (!Array.isArray(t)) return sub(t);
      const L = t.filter(x => !usados.has(x.slice(0, 40))), C = L.length ? L : t;
      const encaje = x => norm(x).split(' ').filter(w => w.length > 4 && palabras.has(w.slice(0, 6))).length;
      const x = C.reduce((m, y) => encaje(y) > encaje(m) ? y : m, C[0]);   // sin coincidencias, la primera: la frase principal del tema
      usados.add(x.slice(0, 40)); return sub(x);
    };
    const estado = ctx.estado, guerra = estado === 'guerra', rel = d.rel;
    const pw = (ctx.poderAi || 1) / Math.max(1, ctx.poderYo || 1), sb = ctx.sbAi ?? 1, sbYo = ctx.sbYo ?? 1;
    const nuclear = (info(ai)?.nucleares || 0) > 0;
    const misConflictos = conflictosDe(ai).filter(c => typeof lado(c, ai) === 'number' && c.estado !== 'interno');
    const enemigoAjeno = misConflictos.map(c => ({ c, x: c.partes[1 - lado(c, ai)].find(x => x !== yo) })).find(o => o.x && !o.c.partes.flat().includes(yo));
    const orgs = ctx.orgsComunes || [];
    let delta = 0, decision = 'ninguna'; const partes = [];

    // Apertura: al empezar la conversación o al saludar
    const primera = !d.msgs.some(m => m.de === 'ellos');
    if (primera || its.includes('saludo')) {
      const A = rel <= -40 || guerra || ['amenaza', 'insulto', 'guerra_declarada', 'rendicion'].includes(it) ? ['Su mensaje ha llegado a {cap}.', 'Diga lo que tenga que decir, comandante.', '{pais} le escucha, aunque no esperamos gran cosa de {yo}.']
        : { cordial: ['El Gobierno de {pais} saluda cordialmente al comandante {jug}.', 'Bienvenido, comandante {jug}; {pais} le escucha con interés.', 'Es un placer recibir noticias de {yo}.'],
          firme: ['{pais} ha recibido su mensaje.', 'Le escuchamos, comandante {jug}.', 'Hable claro, comandante: {pais} también lo hará.'],
          solemne: ['En nombre de {pais}, le transmito nuestro saludo, comandante {jug}.', 'El Gobierno de {pais} toma nota de su mensaje.', 'Desde {cap}, recibimos su mensaje con la debida consideración.'],
          altivo: ['{pais} le concede unos minutos, comandante.', 'Hable, comandante; {pais} escucha.', 'No es habitual que {yo} se dirija a nosotros; le escuchamos.'],
          desafiante: ['¿Qué quiere {yo} de nosotros?', 'Diga lo que tenga que decir, comandante.', '{pais} no tiene tiempo para cortesías vacías.'],
          revolucionario: ['Reciba un saludo del pueblo de {pais}, comandante.', 'Desde {cap}, un saludo a los pueblos que respetan nuestra soberanía.'],
          pragmatico: ['Vayamos al grano, comandante {jug}.', '{pais} le escucha; el tiempo es valioso.', 'Recibido. ¿Qué propone {yo}?'],
          cauto: ['{pais} recibe su mensaje con prudencia.', 'Le escuchamos con atención, comandante.'] }[rel < -10 && ['cordial', 'pragmatico', 'revolucionario'].includes(P.tono) ? 'cauto' : P.tono] || ['{pais} le escucha.'];
      partes.push(una(A));
      if (d.traicion && !usados.has('traicion')) { usados.add('traicion'); partes.push(una(['Usted nos prometió no atacarnos y nos traicionó.', 'No olvidamos que {yo} rompió su promesa de no agresión.'])); }
      if (primera && P.g && Math.random() < .5 && !/quien (gobierna|manda|dirige)|presidente|primer ministro/.test(t)) {
        // Si el dato de gobierno es solo un cargo («El presidente X»), se integra en una frase
        const cargo = /^(El|La|Los) (presidente|presidenta|primer ministro|primera ministra|rey|emir|sultán|canciller|general|capitán|Mariscal|copresidentes|líder supremo|príncipe)/.test(P.g);
        const verbo = /\b(gobierna|gobiernan|dirige|dirigen|preside|presiden|está|impulsa|encabeza|afronta|lleva|sigue|tomó|lidera|intentan|controlan)\b/.test(P.g);
        partes.push(cargo && !verbo ? una([`Al frente de {pais} ${P.g.startsWith('Los') ? 'están' : 'está'} ${(P.g[0].toLowerCase() + P.g.slice(1)).replace(/\.$/, '').replace(/, al frente de /g, ', al mando de ')}.`]) : una([P.g]));
      }
      if (primera && bil(ai, yo)?.t?.length) partes.push(una(bil(ai, yo).t));
      if (primera) delta += 1;
    }

    // Lo que piensa el país de un tercero que mencionas
    const sobreTercero = x => {
      const Nx = nombre(x), b = bil(ai, x);
      // Si su actualidad o su política interna hablan de ese país, eso es lo más concreto que puede decir
      const nx = norm(info(x)?.nombre || Nx), dato = [...P.act, ...P.interna].find(l => norm(l).includes(nx));
      if (dato && !usados.has(dato.slice(0, 40))) { usados.add(dato.slice(0, 40)); return sub(dato); }
      if (P.ali.includes(x)) return (ctx.enGuerraCon || []).includes(x) ? `${Nx} es aliado de {pais}; su guerra contra ${Nx} nos coloca frente a {yo}.` : una([`${Nx} es un socio cercano de {pais}.`, `Con ${Nx} nos une una relación de confianza.`]) + (b?.t?.length ? ' ' + una(b.t) : '');
      if (P.riv.includes(x)) return b?.t?.length ? una(b.t) : una([`No esperamos nada bueno de ${Nx}.`, `${Nx} es un problema para la seguridad de {pais}.`]);
      const c = misConflictos.find(c => c.partes.flat().includes(x));
      if (c) return c.repercusion?.[ai] ? sub(c.repercusion[ai]) : `Sobre ${Nx}, nuestra posición en ${c.nombre} es conocida.`;
      const cx = (KB.conflictos || []).find(c => c.partes.flat().includes(x) && c.estado !== 'interno' && (c.repercusion?.[ai] || postura(ai, c.id)));
      if (cx) return sub(cx.repercusion?.[ai] || postura(ai, cx.id));
      return una([`{pais} respeta la soberanía de ${Nx} y no se inmiscuye en sus asuntos.`, `No tenemos una disputa particular con ${Nx}.`, `Mantenemos con ${Nx} relaciones normales.`]);
    };
    // Lo que piensa de un tema que mencionas
    const sobreTema = h => {
      if (h.origen === 'bil' || h.origen === 'perfil') return frase(h.t);
      if (h.org) return orgs.some(o => o.nombre?.toLowerCase().includes(h.org.replace(/^la |^los /, '').toLowerCase()))
        ? `${h.org[0].toUpperCase() + h.org.slice(1)} es un marco que compartimos con {yo}.` : una([`{pais} tiene su propia visión sobre ${h.org}.`, `${h.org[0].toUpperCase() + h.org.slice(1)} no siempre ha tenido en cuenta los intereses de {pais}.`]);
      const c = h.c, l = lado(c, ai);
      if (c.repercusion?.[ai]) return sub(c.repercusion[ai]);
      const pos = postura(ai, c.id);
      if (pos) return sub(pos);
      if (l != null) return `En ${c.nombre}, {pais} está del lado de ${c.partes[bando(l)].map(nombre).join(' y ')}.`;
      return una([`{pais} sigue con preocupación ${c.nombre} y pide una salida negociada.`, `${c.resumen.split('. ')[0]}. {pais} pide moderación a todas las partes.`]);
    };

    // Núcleo según la intención principal
    const escalaGuerra = () => (d.traicion ? -20 : 0) + (1 - sb) * 120 + rel * 0.3 - P.orgullo * 35 + (pw < 1 ? (1 - pw) * 30 : -Math.min(pw - 1, 2) * 15) + Math.min(ctx.diasGuerra || 0, 60) * 0.4 - P.beli * 20 + (sbYo < 0.5 ? -20 : 0);
    switch (it) {
      case 'guerra_declarada':
        delta -= 15;
        partes.push(pw >= 0.6 || P.orgullo > 0.7 ? una(['{yo} ha elegido la guerra; {pais} se defenderá con todo lo que tiene.', 'Lo lamentará, comandante: {pais} no se dejará intimidar.', 'Si {yo} quiere guerra, la tendrá.'])
          : una(['{pais} condena esta agresión injustificada y apelará a la comunidad internacional.', 'Es un error terrible, comandante; {pais} defenderá cada palmo de su tierra.']));
        if (nuclear) partes.push(una(['Le recuerdo que {pais} es una potencia nuclear.']));
        if (P.ali.length) partes.push(`Nuestros aliados, como ${nombre(P.ali[0])}, tomarán nota.`);
        break;
      case 'rompe_alianza':
        delta -= 10; partes.push(una(['{pais} lamenta su decisión y tomará nota de ella.', 'Las alianzas se rompen fácilmente y se reconstruyen muy despacio.'])); break;
      case 'rendicion': {
        const s = escalaGuerra();
        if (!guerra) { delta -= 15; partes.push(una(['¿Rendirnos? No estamos en guerra con {yo}, y su tono es inaceptable.', '{pais} no se rinde ante nadie, y menos ante una exigencia así.'])); }
        else if (sb <= 0.3 && (s >= 45 || sb <= 0.18)) { decision = 'rendirse'; partes.push(una(['{pais} ya no puede seguir resistiendo. Para evitar más sufrimiento a nuestro pueblo, nos rendimos.', 'Con nuestras fuerzas destruidas, {pais} acepta la rendición.'])); }
        else { delta -= 6; partes.push(una(['{pais} jamás se rendirá.', 'Mientras quede un soldado en pie, {pais} seguirá luchando.', 'La rendición no está en nuestro vocabulario.'])); if (P.hist.length) partes.push(una(P.hist)); }
        break;
      }
      case 'alto': case 'paz': {
        if (!guerra && estado !== 'alto') { delta += 2; partes.push(una(['No estamos en guerra con {yo}; {pais} desea mantener la paz.', '{pais} y {yo} ya estamos en paz; trabajemos para que siga así.'])); break; }
        if (estado === 'alto' && it === 'alto') { partes.push('El alto el fuego ya está en vigor; ahora hay que convertirlo en paz.'); break; }
        const s = escalaGuerra() + (estado === 'alto' ? 25 : 0), umbral = it === 'alto' ? 15 : 30;
        if (s >= umbral) {
          decision = it === 'alto' ? 'aceptar_alto_el_fuego' : 'aceptar_paz'; delta += 10;
          partes.push(it === 'alto' ? una(['{pais} acepta el alto el fuego. Que sus tropas detengan el ataque de inmediato.', 'Aceptamos la tregua; la observaremos mientras {yo} la respete.']) : una(['{pais} acepta poner fin a la guerra. Que la paz sea duradera.', 'Aceptamos la paz. Nuestros pueblos ya han sufrido bastante.']));
        } else {
          delta -= 2;
          partes.push(sb < 0.6 ? una(['No aceptaremos una paz impuesta mientras {yo} ocupe nuestro territorio.', 'Primero retire sus fuerzas; después hablaremos de paz.'])
            : una(['Después de su agresión, {pais} no negociará en estas condiciones.', 'La paz llegará cuando {yo} asuma las consecuencias de lo que ha hecho.', '{pais} va ganando esta guerra; no tiene prisa por firmar nada.']));
        }
        break;
      }
      case 'alianza': case 'no_agresion': {
        const hostil = (BLOQUES_HOSTILES[P.bloque] || []).includes(Y.bloque), comp = P.bloque === Y.bloque && !['no_alineado', 'neutral'].includes(P.bloque) ? 20 : hostil ? -30 : 0;
        const comun = (ctx.enGuerraCon || []).some(x => P.riv.includes(x)) ? 15 : 0;
        const s = rel + comp + comun + (pw < 0.5 ? 10 : 0) + (it === 'no_agresion' ? 25 : 0);
        if (P.neutral) { delta += 2; partes.push(una(['{pais} es neutral y no forma parte de alianzas militares; nuestra amistad no necesita tratados.', 'La neutralidad de {pais} no se negocia, pero puede contar con nuestros buenos oficios.'])); }
        else if (guerra) { delta -= 3; partes.push(una(['¿Una alianza mientras nos atacan? Primero detenga su ofensiva.', 'No se ofrece alianza con una mano y se dispara con la otra.'])); }
        else if (d.traicion) { delta -= 4; partes.push(una(['Después de romper su palabra, {yo} no puede pedir nuestra confianza.', 'Ya nos prometió una vez no atacarnos. No volveremos a creerle tan fácilmente.'])); }
        else if (P.riv.includes(yo)) { delta -= 4; partes.push(una(['{yo} sabe muy bien por qué eso es imposible.', 'Con {yo} hay demasiadas cuentas pendientes para hablar de alianza.'])); if (bil(ai, yo)?.t) partes.push(una(bil(ai, yo).t)); }
        else if (s >= 50 && it === 'alianza') {
          decision = 'aceptar_alianza'; delta += 10;
          partes.push(una(['{pais} acepta. A partir de hoy, {yo} y {pais} serán aliados.', 'Aceptamos su propuesta: juntos seremos más fuertes.', 'Trato hecho, comandante. {pais} estará a su lado.']));
          const org = orgs.find(o => o.defensa_mutua === 'automatica' || o.tipo === 'alianza_militar');
          if (org) partes.push(`Ya nos une ${org.nombre}; esto lo hace aún más sólido.`);
          else if (comun) partes.push('Compartimos los mismos enemigos, y eso une mucho.');
        } else if (s >= 25 && it === 'no_agresion') { delta += 6; d.promesa = true; partes.push(una(['{pais} no tiene intención de atacar a {yo}; puede tomarlo como un compromiso.', 'Un pacto de no agresión es razonable; {pais} no buscará la confrontación con {yo}.'])); }
        else {
          delta += hostil ? -2 : 3;
          partes.push(hostil ? una(['{yo} y {pais} estamos en bloques distintos; una alianza no tiene sentido hoy.', 'Nuestros compromisos internacionales no son compatibles con una alianza con {yo}.'])
            : una(['Agradecemos la propuesta, pero {pais} necesita más confianza antes de comprometerse.', 'Una alianza se construye con hechos. Demuéstrenos que podemos confiar en {yo}.', 'Es pronto para hablar de alianza; empecemos por cooperar.']));
        }
        break;
      }
      case 'insulto':
        delta -= 15;
        partes.push(una(['Los insultos dicen más de quien los pronuncia que de {pais}.', 'No responderemos a ese lenguaje; esperábamos más de {yo}.', 'Así no se habla a una nación soberana.']));
        if (rel - 15 <= -70 && P.beli >= 0.6 && !guerra && Math.random() < P.beli * 0.5) { decision = 'declarar_guerra'; partes.push(una(['Se acabó la paciencia: {pais} declara la guerra a {yo}.'])); }
        break;
      case 'amenaza': {
        if (guerra) { partes.push(sb < 0.3 ? una(['Detengan la ofensiva; nuestro pueblo ya ha sufrido demasiado.']) : una(['Ya estamos en guerra, comandante: sus amenazas no cambian nada.', 'Venga si se atreve; {pais} le espera.'])); break; }
        const propioA = temas.find(h => h.origen === 'bil' || h.origen === 'perfil');
        if (propioA) { delta -= 10; partes.push(sobreTema(propioA)); partes.push(una(['Le recomiendo medir sus palabras, comandante.', '{pais} no aceptará amenazas.'])); if (rel - 10 <= -60 && P.beli >= 0.5 && Math.random() < P.beli * 0.6) { decision = 'declarar_guerra'; partes.push(una(['Si {yo} quiere guerra, {pais} se la declara ahora.'])); } break; }
        if (pw < 0.35 && P.orgullo < 0.8) { delta -= 6; partes.push(una(['{pais} no busca la confrontación con {yo}; hablemos antes de que alguien cometa un error.', 'Tomamos nota de su advertencia, pero creemos que el diálogo es el camino.'])); }
        else {
          delta -= 12;
          partes.push(una(['{pais} no se deja intimidar y responderá a cualquier agresión.', 'Tomamos nota de su amenaza; nuestras fuerzas están en alerta.', 'Le recomiendo medir sus palabras, comandante.']));
          if (nuclear && Math.random() < 0.6) partes.push('No olvide que {pais} es una potencia nuclear.');
          else if (orgs.length === 0 && P.ali.length && Math.random() < 0.5) partes.push(`Y no estamos solos: ${nombre(P.ali[0])} está de nuestro lado.`);
          else if (Math.random() < 0.5) { const H = P.hist.filter(h => /guerra|resisti|derrot|invadi|defend|liber|independ|venci|expuls|sobreviv/i.test(h)); if (H.length) partes.push(una(H)); }
          if (rel - 12 <= -60 && P.beli >= 0.5 && Math.random() < P.beli * 0.6) { decision = 'declarar_guerra'; partes.push(una(['Si {yo} quiere guerra, {pais} se la declara ahora.'])); }
        }
        break;
      }
      case 'tranquiliza': delta += 4; d.promesa = true; partes.push(una(['Nos alegra oírlo; {pais} tampoco busca la confrontación.', 'Tomamos nota de su compromiso; esperamos que los hechos lo confirmen.'])); break;
      case 'espionaje': {
        // «Servicios secretos» dentro de un tema que el país tiene preparado (una investigación, una crisis) no es pedirle cifras
        const propioE = !/cuant[oa]s|cifras|arsenal|informacion militar/.test(t) && temas.find(h => h.origen === 'bil' || h.origen === 'perfil');
        if (propioE) partes.push(sobreTema(propioE));
        else { delta -= 3; partes.push(una(['Las cifras de nuestras fuerzas armadas son secreto de Estado.', '¿De verdad esperaba que {pais} le contara eso? Buen intento, comandante.', 'Nuestros servicios de inteligencia toman nota de su curiosidad.'])); }
        break;
      }
      case 'reconocer': {
        const R = KB.reconocimientos || {};
        const obj = terceros.find(x => R[x]) || (R[yo] ? yo : null);
        if (!obj || obj === ai) { partes.push(una(['{pais} reconoce a quien respeta el derecho internacional.', '¿A qué se refiere exactamente, comandante?'])); break; }
        const e = R[obj], lo = e.modo === 'lista_no' ? !(e.no || []).includes(ai) : (e.si || []).includes(ai);
        const txt = (e.especial?.[ai] || (lo ? e.razon_si : e.razon_no)).replace(/\{pais\}/g, N);
        partes.push(txt);
        if (!lo && /reconozcan|reconozca|deben reconocer|deberian reconocer|pedimos que reconoz|exigimos que reconoz|exijo que reconoz/.test(t)) { delta -= 2; partes.push(una(['No vamos a cambiar nuestra posición por una petición de {yo}.', 'Esa no es una decisión que se tome por presión externa.'])); }
        else if (lo) delta += 1;
        break;
      }
      case 'prisioneros': {
        const propioP = temas.find(h => h.origen === 'bil' || h.origen === 'perfil');
        if (guerra || estado === 'alto') { delta += 6; partes.push(una(['{pais} acepta negociar un canje de prisioneros, todos por todos, bajo supervisión de la Cruz Roja.', 'Un canje de prisioneros es un gesto humano que {pais} no rechazará.'])); if (/ucrania|rusia/.test(norm(N + ' ' + YO))) partes.push('Ya hemos demostrado que es posible: el último canje permitió volver a casa a 3.404 prisioneros.'); }
        else if (propioP) partes.push(sobreTema(propioP));
        else partes.push(una(['{pais} no tiene prisioneros de guerra de {yo}.', 'No hay prisioneros entre nuestros países; esperemos que siga así.']));
        break;
      }
      case 'humanitaria': {
        const sufre = misConflictos.length || (KB.conflictos || []).some(c => c.estado === 'interno' && c.partes[0].includes(ai));
        if (guerra) { delta += 2; partes.push(una(['Si {yo} quiere ayudar a nuestro pueblo, que deje de atacarlo.', 'Aceptaremos un corredor humanitario si lo supervisa la ONU.'])); }
        else if (sufre) { delta += 8; partes.push(una(['{pais} agradece de corazón la ayuda humanitaria; nuestro pueblo la necesita.', 'Toda ayuda humanitaria llega a quien más sufre; {pais} no lo olvidará.'])); }
        else { delta += 4; partes.push(una(['{pais} apoya la ayuda humanitaria allí donde haga falta y la canalizará con la ONU.', 'La ayuda humanitaria debe llegar sin condiciones políticas.'])); }
        break;
      }
      case 'cumbre': {
        if (guerra) { partes.push(una(['Solo nos reuniremos para negociar el fin de su agresión, y en terreno neutral.', 'Una reunión sí, pero para hablar de cómo termina esta guerra.'])); break; }
        if (d.traicion) { delta -= 1; partes.push('Después de su traición, no habrá reuniones al más alto nivel por ahora.'); break; }
        const cap = CAPITAL[info(ai)?.capital] || info(ai)?.capital;
        if (rel >= 20) { delta += 4; partes.push(una([`{pais} acepta una reunión al más alto nivel. Le esperamos en ${cap || '{pais}'}.`, 'Será un honor recibir a una delegación de {yo}; preparemos una cumbre con contenido.'])); }
        else if (rel >= -20) { delta += 2; partes.push(una(['Una reunión es posible, pero hay que prepararla bien: empecemos por nuestros ministros de Exteriores.', 'Antes de una cumbre, nuestros diplomáticos deben acercar posiciones.'])); }
        else { delta -= 1; partes.push(una(['No hay condiciones para una reunión al más alto nivel.', 'Antes de reunirnos, {yo} tiene que cambiar de actitud.'])); }
        break;
      }
      case 'disculpa': delta += rel < 0 ? 6 : 2; partes.push(rel < -60 ? una(['Las palabras no bastan después de lo ocurrido.']) : una(['{pais} acepta sus disculpas.', 'Bien está lo que bien acaba; pasemos página.'])); break;
      case 'oferta': {
        const enApuros = misConflictos.length && !guerra;
        delta += enApuros ? 10 : 5;
        partes.push(enApuros ? una([`Toda ayuda frente a ${nombre(misConflictos[0].partes[1 - lado(misConflictos[0], ai)][0])} será recibida con gratitud.`, '{pais} no olvidará a quien le tienda la mano en estos momentos.']) : una(['Agradecemos su ofrecimiento; {pais} sabrá corresponder.', 'Es un gesto que {pais} valora.']));
        break;
      }
      case 'ayuda': {
        const contra = terceros[0];
        if (guerra) { partes.push('¿Nos pide ayuda mientras nos ataca?'); delta -= 3; }
        else if (contra && P.riv.includes(contra)) { delta += 4; partes.push(una([`Compartimos su preocupación por ${nombre(contra)}; podemos coordinarnos.`, `Frente a ${nombre(contra)}, {yo} puede contar con la comprensión de {pais}.`])); }
        else if (contra && P.ali.includes(contra)) { delta -= 8; partes.push(`No ayudaremos a nadie contra ${nombre(contra)}, que es nuestro aliado.`); }
        else if (rel >= 30) { delta += 2; partes.push(una(['Estudiaremos con buena disposición lo que {yo} necesita.', 'Entre socios nos ayudamos; concrete su petición.'])); }
        else partes.push(una(['{pais} no puede comprometer ayuda sin más confianza.', 'Primero tendríamos que conocernos mejor.']));
        break;
      }
      case 'dinero':
        if (P.orgullo >= 0.7) { delta -= 4; partes.push(una(['{pais} no está en venta.', 'Nuestra soberanía no tiene precio.'])); }
        else { delta += 2; partes.push(una(['Toda cooperación económica será bienvenida, siempre que respete nuestra soberanía.', 'Hablemos de inversiones, no de dádivas.'])); }
        break;
      case 'sanciones':
        if (temas.length) partes.push(sobreTema(temas[0]));
        else { delta -= 4; partes.push(una(['Las sanciones solo castigan a los pueblos.', '{pais} ha sobrevivido a presiones mayores.'])); }
        break;
      case 'comercio':
        if (guerra) { partes.push('No habrá comercio mientras dure su agresión.'); break; }
        delta += rel > -30 ? 5 : 2;
        partes.push(temas.length ? sobreTema(temas[0]) : una(['El comercio es el mejor antídoto contra la desconfianza; en {pais} queremos estudiarlo.', 'Nuestras empresas estarán encantadas de explorar oportunidades con {yo}.', `${P.val[0] ? 'Siempre que se respete ' + P.val[0] + ', ' : ''}{pais} quiere más intercambios con {yo}.`]));
        break;
      case 'interna': {
        const propioI = temas.find(h => h.origen === 'bil' || h.origen === 'perfil');
        if (propioI && !/quien (gobierna|manda|dirige)/.test(t)) { partes.push(sobreTema(propioI)); if (P.interna.length && Math.random() < 0.5) partes.push(mejor(P.interna)); break; }
        if (P.g && /quien (gobierna|manda|dirige)|presidente|presidenta|primer ministro|primera ministra|lider|gobierno/.test(t) && !partes.some(x => x.includes(P.g.slice(0, 30)))) {
          const cargo = /^(El|La|Los) (presidente|presidenta|primer ministro|primera ministra|rey|emir|sultán|canciller|general|capitán|Mariscal|copresidentes|líder supremo|príncipe)/.test(P.g);
          partes.push(cargo ? `Al frente de {pais} ${P.g.startsWith('Los') ? 'están' : 'está'} ${(P.g[0].toLowerCase() + P.g.slice(1)).replace(/\.$/, '').replace(/, al frente de /g, ', al mando de ')}.` : P.g);
          if (P.interna.length) partes.push(mejor(P.interna));
          break;
        }
        const L = P.interna.length ? P.interna : [P.g, ...P.act.slice(0, 2)].filter(Boolean);
        partes.push(L.length ? mejor(L) : una(['Los asuntos internos de {pais} los deciden los ciudadanos de {pais}.']));
        if (partes.length < 3 && Math.random() < 0.5) partes.push(una(P.interna.length > 1 ? P.interna : [P.g].filter(Boolean)));
        if (rel < -30) partes.push(una(['En cualquier caso, no son asuntos que discutamos con {yo}.']));
        break;
      }
      case 'rechazo': delta -= 3; partes.push(una(['Tomamos nota de su posición.', 'Es su decisión; {pais} actuará en consecuencia.'])); break;
      case 'pregunta': case 'cooperacion': case 'elogio': case 'gracias': case 'despedida': case 'saludo': case 'desconocido': default: {
        if (it === 'cooperacion') delta += guerra ? 0 : rel > -40 ? 5 : 2;
        if (it === 'elogio') delta += 3;
        if (it === 'gracias') delta += 1;
        if (it === 'cooperacion' && guerra) { partes.push('Primero detenga la agresión; después hablaremos de cooperación.'); break; }
        const propio = temas.find(h => h.origen === 'bil' || h.origen === 'perfil');   // lo más concreto: un tema propio del país
        if (propio) partes.push(sobreTema(propio));
        else if (terceros.length) partes.push(sobreTercero(terceros[0]));
        else if (temas.length) partes.push(sobreTema(temas[0]));
        else if (it === 'despedida') partes.push(una(['Hasta pronto, comandante.', '{pais} queda a la espera de sus noticias.']));
        else if (it === 'elogio') partes.push(una(['Agradecemos sus palabras; {pais} también valora a {yo}.', 'Palabras amables que {pais} no olvidará.']));
        else if (it === 'cooperacion') {
          partes.push(una(['{pais} quiere estrechar lazos con {yo}.', 'La cooperación entre {yo} y {pais} beneficia a ambos pueblos.', 'Contamos con {yo} para trabajar juntos.']));
          if (orgs.length) partes.push(`Ya compartimos ${orgs.slice(0, 2).map(o => o.nombre).join(' y ')}.`);
          else if (P.val.length) partes.push(`Para {pais} es esencial ${P.val[0]}.`);
        } else if (it === 'pregunta' && /necesit|que piden|que quieren|que desean|como podemos ayudar/.test(t) && (misConflictos.length || P.temas.length)) {
          const tAyuda = P.temas.find(x => x.k.some(k => /arma|ayuda|defensa|garantia|inversion|comercio/.test(k)));
          const enemigo = misConflictos[0] && misConflictos[0].partes[1 - lado(misConflictos[0], ai)].find(x => x !== yo);
          partes.push(tAyuda ? frase(tAyuda.t) : enemigo ? `Lo que más necesita {pais} es apoyo frente a ${nombre(enemigo)}.` : `{pais} necesita socios que respeten ${P.val[0] || 'su soberanía'}.`);
          if (enemigo && tAyuda) partes.push(`Cualquier ayuda frente a ${nombre(enemigo)} será recordada.`);
        } else if (it === 'pregunta' || it === 'desconocido') {
          const opciones = [...P.act, ...P.interna.slice(0, 1), ...(misConflictos.map(c => c.repercusion?.[ai]).filter(Boolean)), P.val.length ? `La prioridad de {pais} es ${P.val.slice(0, 2).join(' y ')}.` : ''].filter(Boolean);
          partes.push(mejor(opciones) || '{pais} sigue con atención la situación internacional.');
          if (it === 'desconocido' && Math.random() < 0.5) partes.push(una(['¿Qué propone exactamente {yo}?', 'Concrete su propuesta, comandante.']));
        }
      }
    }

    // Matiz de contexto: tus guerras con sus aliados o rivales, sus propios conflictos, tus conquistas
    const ctxL = [];
    const contraAliado = (ctx.enGuerraCon || []).find(x => P.ali.includes(x) && x !== ai);
    const contraRival = (ctx.enGuerraCon || []).find(x => P.riv.includes(x) && x !== ai);
    if (contraAliado) { ctxL.push(`No olvidamos que {yo} está en guerra con ${nombre(contraAliado)}, nuestro aliado.`); }
    else if (contraRival) ctxL.push(`Vemos con interés su enfrentamiento con ${nombre(contraRival)}.`);
    const conq = (ctx.conquistas || []).find(x => P.ali.includes(x) || (info(x)?.fronteras || []).includes(ai));
    if (conq) ctxL.push(`Su conquista de ${nombre(conq)} inquieta a {pais}.`);
    if (enemigoAjeno && !temas.length && !terceros.length && ['saludo', 'pregunta', 'cooperacion', 'desconocido', 'elogio', 'gracias', 'oferta'].includes(it) && !partes.some(p => p.includes(nombre(enemigoAjeno.x))))
      ctxL.push(enemigoAjeno.c.repercusion?.[ai] ? sub(enemigoAjeno.c.repercusion[ai]) : `${nombre(enemigoAjeno.x)} sigue siendo nuestra principal preocupación.`);
    const libre = ctxL.filter(x => !usados.has(x.slice(0, 40)) && !partes.includes(sub(x)));
    if (libre.length && partes.length < 3 && Math.random() < 0.55) partes.push(una(libre));
    if (contraAliado && !usados.has('contraAliado')) { delta -= 5; usados.add('contraAliado'); }

    // Cierre: frase propia del país de vez en cuando
    if (partes.length < 3 && P.fr.length && Math.random() < 0.3 && !['espionaje', 'rendicion'].includes(it) && !['aceptar_paz', 'aceptar_alto_el_fuego', 'rendirse'].includes(decision)) partes.push(una(P.fr));
    if (!partes.length) partes.push(una(['{pais} toma nota de su mensaje.']));

    d.usados = [...usados].slice(-120);
    const vistas = new Set();
    const texto = partes.map(s => sub(s).trim()).filter(s => { const k = norm(s).slice(0, 60); if (!s || vistas.has(k)) return false; vistas.add(k); return true; }).map(s => s.replace(/\bde el\b/g, 'del').replace(/\ba el\b/g, 'al')).map(s => s[0].toUpperCase() + s.slice(1)).filter(Boolean).map(s => /[.!?»]$/.test(s) ? s : s + '.').join(' ');
    return { respuesta: texto, relacion: clamp(Math.round(delta), -25, 25), decision };
  }

  // Energía: respuesta a una transferencia o a una exigencia. Lo decide el juego (caso); aquí solo se dice, con el tono del país.
  // caso: 'recibe' (le cedes), 'cede' o 'niega' (se la exiges; menos = cantidad que sí aceptaría), 'mas' (se niega a ampliar lo que ya te cede), 'retira' (dejas de cederle), 'renuncia',
  // 'compra' (se la vendes, por «pago» al año), 'compra_menos' (solo querría «menos»), 'no_compra', 'corta_venta' (dejas de vendérsela)
  function energia({ ai, yo, jugador, caso, mw, menos, pago, d }) {
    const P = perfil(ai), duro = ['firme', 'altivo', 'desafiante', 'revolucionario'].includes(P.tono), n = (d.msgs || []).length;
    const T = {
      recibe: [['{pais} agradece este gesto: con {mw} más llega la luz a muchos hogares y empresas. No lo olvidaremos.', 'Aceptamos con gratitud esta transferencia de {mw}, comandante {jug}. Es la clase de cooperación que une a dos países.'],
        ['{pais} acepta esta energía: {mw}. Reconocemos el gesto de {yo}.', 'Bien. Una transferencia de {mw} nos conviene, y sabremos tenerla en cuenta.']],
      cede: [['Nos cuesta, pero {pais} transferirá {mw} a {yo}. Esperamos que lo valoren.', 'De acuerdo: tendrán {mw}. Preferiríamos que la próxima vez lo pidieran, no que lo exigieran.'],
        ['Tendrán {mw}, comandante. Pero {pais} no olvida cómo se lo han exigido.', '{pais} cede {mw} por ahora. No confundan esto con sumisión.']],
      niega: [['Lo lamentamos, pero {pais} no puede ceder {mw}: nuestra gente necesita esa energía.', 'No podemos aceptar esa exigencia, comandante. Nuestra red eléctrica es para nuestros ciudadanos.'],
        ['{pais} no entrega su energía a nadie que la exija. La respuesta es no.', '¿{mw}? No. Los recursos de {pais} son de {pais}.']],
      menos: [['{mw} es demasiado. Podríamos hablar de {menos}, no más.', 'Esa cantidad dejaría a oscuras a parte de {pais}. Con {menos} quizá habría acuerdo.'],
        ['¿{mw}? De ninguna manera. {menos}, como mucho, y no abusen.', 'Piden demasiado. {pais} solo discutiría {menos}.']],
      mas: [['{pais} ya les transfiere bastante energía. No podemos ceder más.', 'Ya hemos hecho un esfuerzo por {yo}, comandante. No nos pidan otro.'],
        ['Ya tienen nuestra energía. No habrá ni un megavatio más.', '{pais} ya ha cedido suficiente. No insistan.']],
      retira: [['Es una decepción: contábamos con esa energía. Tomamos nota.', 'Lamentamos que {yo} nos retire esa energía. Tendremos que buscar otros socios.'],
        ['{pais} toma nota de lo que valen las promesas de {yo}.', 'Dan y quitan a su antojo. Lo recordaremos.']],
      renuncia: [['{pais} agradece que {yo} renuncie a esa energía. Es un buen paso.', 'Gracias, comandante {jug}: recuperar {mw} es un alivio para nuestra red.'],
        ['Era lo justo. {pais} recupera lo suyo.', 'Bien. Esa energía nunca debió salir de {pais}.']],
      compra: [['Trato hecho: {pais} pagará {pago} al año por {mw}. Es un buen acuerdo para los dos países.', 'Aceptamos, comandante {jug}. Esos {mw} nos vienen bien, y {pago} al año es un precio razonable.'],
        ['{pais} compra {mw}. Pagaremos {pago} al año; esperamos un suministro sin interrupciones.', 'De acuerdo: {pago} al año por {mw}. Son negocios, nada más.']],
      compra_menos: [['{mw} es más de lo que queremos depender de otro país. Con {menos} sí habría trato.', 'Agradecemos la oferta, pero solo nos interesan {menos}.'],
        ['Demasiado. {pais} compraría {menos}, no más.', 'No vamos a depender de {yo} hasta ese punto. {menos}, como mucho.']],
      no_compra: [['Agradecemos la oferta, pero {pais} no comprará energía a {yo} por ahora.', 'De momento preferimos otros proveedores, comandante.'],
        ['{pais} no pondrá su red en manos de {yo}. No hay trato.', 'No compramos energía a quien no nos inspira confianza.']],
      corta_venta: [['Contábamos con ese suministro, y lo estábamos pagando. Es una decepción.', 'Lamentamos que {yo} rompa el contrato. Buscaremos otro proveedor.'],
        ['{yo} no cumple sus contratos. {pais} toma nota.', 'Cortar un suministro pagado no se olvida fácilmente.']],
    }[caso === 'niega' && menos ? 'menos' : caso][duro ? 1 : 0];
    const s = T[(n >> 1) % T.length].replace(/\{pais\}/g, nombre(ai)).replace(/\{yo\}/g, nombre(yo)).replace(/\{jug\}/g, jugador || '').replace(/\{mw\}/g, mw).replace(/\{menos\}/g, menos || '').replace(/\{pago\}/g, pago || '')
      .replace(/ +([,.:])/g, '$1').replace(/\bde el\b/g, 'del').replace(/\ba el\b/g, 'al');
    return s.replace(/(^[¿¡]?|[.!?] [¿¡]?)(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
  }

  return { perfil, responder, energia, relacionInicial, situacionInicial, conflictosDe, lado, bando, norm, bil, postura, paisesEn };
}
